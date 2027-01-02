/**
 * Prematrícula familiar en `DB_CORE` (V3.2, docs/15g-prematricula-familiar.md).
 *
 * - Familia, sin sesión: `family.status` (si está habilitada) y `family.open`, `family.save` y `family.submit`, cada una con
 *   el código de su invitación.
 * - Inspectoría: `enrollment.inviteList`, `.inviteCreate`, `.inviteRevoke`, `.declarationGet` y `.declarationReview`.
 *
 * Apagado por defecto: sin la propiedad `PREMATRICULA_FAMILIAR_ANIO` todas responden `FORBIDDEN` antes de leer nada.
 *
 * El código nunca se guarda ni se anota: la hoja tiene su HMAC con `JWT_SECRET`, así que rotar ese secreto invalida todas
 * las invitaciones. No es un JWT y no lo acepta ninguna otra acción; al revés, una sesión del personal no abre nada aquí.
 *
 * La familia escribe solo en `enrollment_declarations`. Nada de lo que hace toca `students`, `enrollments` ni
 * `enrollment_forms`: eso ocurre recién cuando Inspectoría acepta.
 */
import { base64urlEncode } from '../../shared/base64url';
import { ENROLLMENT_REQUEST_ID_RE, type Enrollment, type EnrollmentForm } from '../../shared/enrollment';
import { ApiError, validation } from '../../shared/errors';
import type { SessionClaims } from '../../shared/jwt_auth';
import {
  ALFABETO_CODIGO,
  anioPrematricula,
  CAMPOS_FAMILIA,
  CLAVES_FAMILIA,
  compromisos,
  DIAS_INVITACION,
  faltaParaEnviar,
  LARGO_CODIGO,
  LARGO_LOCALIZADOR,
  mostrarCodigo,
  normalizarCodigo,
  PREMATRICULA_PROP,
  type DatosFamilia,
  type DeclaracionFamiliar,
  type EstadoDeclaracion,
  type EstadoInvitacion,
  type ResultadoFamilia,
  type ResumenDeclaracion,
  type ResumenInvitacion,
  type VistaFamilia,
} from '../../shared/prematricula';
import type { ActionContext, ActionDef } from '../../shared/router';
import type { HeadlessBook, HeadlessRecord } from '../../shared/sheets_engine';
import { entero, lista, objeto, opcion, texto, type Data } from '../../shared/validar';
import { cargar, conBloqueo, darDeBaja, escribir, exigir, hoy, leer, leerSolicitud, nuevoId, planificar } from './enrollment_actions';

const INVITACIONES = 'enrollment_invites';
const DECLARACIONES = 'enrollment_declarations';
const TABLAS = [INVITACIONES, DECLARACIONES];

/** Códigos equivocados sobre una misma invitación antes de bloquearla. */
export const MAX_FALLOS = 10;
const VENTANA_MS = 10 * 60_000;
/** Códigos desconocidos por ventana en todo el colegio: después se rechazan sin anotarlos. */
export const MAX_FALLOS_VENTANA = 60;
/** Operaciones por ventana de una invitación. */
export const MAX_USOS_VENTANA = 60;
/** Solicitudes que se recuerdan en cada versión para reconocer reintentos. */
const MAX_SOLICITUDES = 20;

interface Invitacion extends HeadlessRecord {
  student_id: string;
  anio: number;
  localizador: string;
  status: 'activa' | 'revocada' | 'bloqueada';
  hash: string;
  /**
   * Quiénes comparten una misma declaración: una invitación nueva parte un hilo propio, salvo que Inspectoría indique que es
   * para la misma persona. Así un cambio de apoderado no muestra lo que escribió el anterior.
   */
  hilo: string;
  vence: number;
  fallos: number;
  creada_at: number;
  creada_por: string;
}

interface Solicitud {
  requestId: string;
  accion: 'save' | 'submit';
  huella: string;
  resultado: ResultadoFamilia;
}

interface Declaracion extends HeadlessRecord {
  student_id: string;
  anio: number;
  hilo: string;
  version: number;
  status: EstadoDeclaracion;
  datos: DatosFamilia;
  aceptaciones: string[];
  solicitudes: Solicitud[];
  revisiones: DeclaracionFamiliar['revisiones'];
  mensaje?: string;
  enviada_at?: number;
}

// ───────────── Habilitación ─────────────

/** Primera línea de todas las operaciones de este archivo. */
function exigirHabilitada(ctx: ActionContext): number {
  const anio = anioPrematricula(ctx.deps.props.get(PREMATRICULA_PROP), ctx.activeYear());
  if (anio === null) throw new ApiError('FORBIDDEN', 'La prematrícula familiar no está disponible.');
  return anio;
}

// ───────────── Código ─────────────

const hmac = (ctx: ActionContext, uso: string, v: string): number[] => {
  const secreto = ctx.deps.props.get('JWT_SECRET') ?? '';
  if (secreto.length < 32) throw new ApiError('INTERNAL_ERROR', 'JWT_SECRET no configurado.');
  // Los dos puntos no existen en un JWT: una firma de aquí nunca vale como firma de sesión.
  return [...Array.from(ctx.deps.hmac(`prematricula:${uso}:${v}`, secreto))].map((b) => b & 0xff);
};
const localizadorDe = (ctx: ActionContext, codigo: string) => base64urlEncode(hmac(ctx, 'localizador', codigo.slice(0, LARGO_LOCALIZADOR))).slice(0, 22);
const hashDe = (ctx: ActionContext, codigo: string) => base64urlEncode(hmac(ctx, 'codigo', codigo));

function codigoNuevo(ctx: ActionContext, azar: (() => string) | undefined): string {
  const semilla = azar?.() ?? '';
  if (semilla.length < 32) throw new ApiError('INTERNAL_ERROR', 'Falta la fuente aleatoria segura.');
  return hmac(ctx, 'nuevo', semilla).slice(0, LARGO_CODIGO).map((b) => ALFABETO_CODIGO[b & 31]).join('');
}

/** Un solo mensaje para código desconocido, vencido, revocado, bloqueado o de otro año. */
const codigoInvalido = () => new ApiError('AUTH_INVALID', 'El código no es válido o ya no está vigente. Revíselo o pida uno nuevo a Inspectoría.');

const ventana = (ctx: ActionContext) => Math.floor(ctx.deps.clock.now() / VENTANA_MS);

/** Suma uno en la ventana actual. CacheService no es atómico: el límite es aproximado, suficiente para frenar abusos. */
function contar(ctx: ActionContext, clave: string): number {
  const k = `mch:prematricula:${clave}:${ventana(ctx)}`;
  const n = Number(ctx.deps.cache.get(k) ?? 0) + 1;
  ctx.deps.cache.put(k, String(n), (2 * VENTANA_MS) / 1000);
  return n;
}

const estadoDe = (i: Invitacion, now: number): EstadoInvitacion => (i.status === 'activa' && i.vence <= now ? 'vencida' : i.status);

const anotarFamilia = (ctx: ActionContext, i: Pick<Invitacion, 'id'> | undefined, action: string, summary: string, record = '') =>
  ctx.audit([{ user_id: i?.id ?? '', email: '', role: 'familia', action, table: record ? DECLARACIONES : INVITACIONES, record_id: record || (i?.id ?? ''), summary }]);

/** Invitación vigente que corresponde al código, o el mismo error para todo lo demás. */
function autenticar(ctx: ActionContext, anio: number): Invitacion {
  const now = ctx.deps.clock.now();
  const codigo = normalizarCodigo(ctx.payload.codigo);
  const book = ctx.openBook('DB_CORE');
  const localizador = codigo && localizadorDe(ctx, codigo);
  const inv = localizador ? (leer(book, [INVITACIONES], (_t, col) => col('localizador') === localizador).filas[INVITACIONES]![0] as Invitacion | undefined) : undefined;
  const acreditada = !!inv && !!codigo && inv.hash === hashDe(ctx, codigo);
  if (inv && acreditada && inv.anio === anio && estadoDe(inv, now) === 'activa') {
    if (contar(ctx, `uso:${inv.id}`) > MAX_USOS_VENTANA) throw new ApiError('RATE_LIMIT', 'Demasiadas solicitudes seguidas. Espere unos minutos y vuelva a intentarlo.');
    return inv;
  }
  if (contar(ctx, 'fallos') > MAX_FALLOS_VENTANA) throw new ApiError('RATE_LIMIT', 'Demasiados intentos. Espere unos minutos y vuelva a intentarlo.');
  let motivo = 'codigo_desconocido';
  if (inv && !acreditada) motivo = estadoDe(inv, now) === 'activa' ? sumarFallo(ctx, inv.id) : 'codigo_errado';
  else if (inv) motivo = inv.anio === anio ? estadoDe(inv, now) : 'otro_anio';
  anotarFamilia(ctx, inv, 'family.denied', `motivo=${motivo}`);
  throw codigoInvalido();
}

function sumarFallo(ctx: ActionContext, id: string): string {
  return conBloqueo(ctx, (book) => {
    const i = book.readByIds(INVITACIONES, [id]).get(id) as Invitacion | undefined;
    if (!i || i.status !== 'activa') return 'codigo_errado';
    const fallos = i.fallos + 1;
    const bloquear = fallos >= MAX_FALLOS;
    escribir(book, [{ table: INVITACIONES, op: 'upsert', id, expectedRev: i.rev, data: { ...i, fallos, ...(bloquear ? { status: 'bloqueada' } : {}) } }], id, TABLAS);
    return bloquear ? 'bloqueada_por_intentos' : `codigo_errado intentos=${fallos}`;
  });
}

// ───────────── Lectura ─────────────

const ultima = (filas: HeadlessRecord[]): Declaracion | undefined => (filas as Declaracion[]).reduce<Declaracion | undefined>((a, b) => (!a || b.version > a.version ? b : a), undefined);

/** Mensaje de Inspectoría vigente: el de la devuelta o, si la familia ya guarda un borrador de la corrección, el de la versión que corrige. */
function mensajeVigente(filas: HeadlessRecord[]): string {
  const d = ultima(filas);
  const m = d?.status === 'borrador' ? (filas as Declaracion[]).find((x) => x.version === d.version - 1 && x.status === 'devuelta') : d;
  return m?.mensaje ?? '';
}

/** La de mayor `rev` de creación: al crear otra, la anterior queda revocada. */
const masReciente = (a: Invitacion | undefined, b: Invitacion): Invitacion => (!a || b.creada_at > a.creada_at || (b.creada_at === a.creada_at && b.status === 'activa') ? b : a);

/** Matrícula vigente del estudiante en el año. */
function matriculaVigente(book: HeadlessBook, studentId: string, anio: number): Enrollment | undefined {
  const filas = leer(book, ['enrollments'], (_t, col) => col('student_id') === studentId && col('anio') === anio && col('status') !== 'anulada').filas.enrollments!;
  return filas[0] as unknown as Enrollment | undefined;
}
/** Formalizada o retirada: el trámite ya lo lleva Inspectoría y la declaración no cambia. */
const cerrada = (m: Enrollment | undefined) => m?.status === 'matriculada' || m?.status === 'retirada';

const delHilo = (book: HeadlessBook, hilo: string) => leer(book, [DECLARACIONES], (_t, col) => col('hilo') === hilo);

/** Bajo bloqueo: antes de escribir retira lo que dejó una escritura interrumpida. */
function limpio(book: HeadlessBook, userId: string, filtro: (col: (c: string) => unknown) => boolean, tablas: string[]): Record<string, HeadlessRecord[]> {
  let l = leer(book, tablas, (_t, col) => filtro(col));
  if (l.sueltas.length) {
    darDeBaja(book, l.sueltas, userId);
    l = leer(book, tablas, (_t, col) => filtro(col));
  }
  return l.filas;
}

// ───────────── Solicitud de la familia ─────────────

function recortar(v: unknown, campos: Record<string, number>, ruta: string): Record<string, string> {
  const d = objeto(v, ruta);
  const out: Record<string, string> = {};
  for (const [k, x] of Object.entries(d)) {
    if (!Object.prototype.hasOwnProperty.call(campos, k)) throw validation(`El formulario no admite ${ruta}.${k.slice(0, 40)}`, { field: ruta });
    const t = texto(x, `${ruta}.${k}`, campos[k]!);
    if (t) out[k] = t;
  }
  return out;
}

/** Arma la declaración campo por campo. Salud, curso, número o cualquier clave ajena al formulario se rechaza. */
function leerDatos(raw: unknown): DatosFamilia {
  const d = objeto(raw, 'datos');
  const out: Data = {};
  for (const [k, v] of Object.entries(d)) {
    if (!CLAVES_FAMILIA.includes(k)) throw validation(`El formulario no admite ${k.slice(0, 40)}`, { field: 'datos' });
    if (v === undefined || v === null) continue;
    if (k in CAMPOS_FAMILIA.textos) {
      const t = texto(v, k, CAMPOS_FAMILIA.textos[k as 'vive_con']);
      if (t) out[k] = t;
    } else if (k in CAMPOS_FAMILIA.objetos) {
      const o = recortar(v, CAMPOS_FAMILIA.objetos[k as keyof typeof CAMPOS_FAMILIA.objetos], k);
      if (Object.keys(o).length) out[k] = o;
    } else {
      const { max, campos } = CAMPOS_FAMILIA.listas[k as keyof typeof CAMPOS_FAMILIA.listas];
      const filas = lista(v, k, max).map((x) => recortar(x, campos, k)).filter((x) => Object.keys(x).length);
      if (filas.length) out[k] = filas;
    }
  }
  return out as DatosFamilia;
}

function leerAceptaciones(raw: unknown, anio: number): string[] {
  const validas = compromisos(anio).map((c) => c.codigo);
  const pedidas = lista(raw, 'aceptaciones', 20);
  if (!pedidas.every((x) => validas.includes(x as string))) throw validation('Compromiso desconocido', { field: 'aceptaciones' });
  return validas.filter((c) => pedidas.includes(c));
}

function leerRequestId(v: unknown): string {
  if (typeof v !== 'string' || !ENROLLMENT_REQUEST_ID_RE.test(v)) throw validation('requestId es obligatorio (1 a 80 letras, números, guion o guion bajo)', { field: 'requestId' });
  return v;
}

function guardarFamilia(ctx: ActionContext, accion: 'save' | 'submit') {
  const anio = exigirHabilitada(ctx);
  const previa = autenticar(ctx, anio);
  const requestId = leerRequestId(ctx.payload.requestId);
  const expectedRev = entero(ctx.payload.expectedRev, 'expectedRev', 0, Number.MAX_SAFE_INTEGER);
  const datos = leerDatos(ctx.payload.datos);
  const aceptaciones = leerAceptaciones(ctx.payload.aceptaciones, anio);
  const huella = base64urlEncode(hmac(ctx, 'huella', JSON.stringify([accion, Object.entries(datos).sort(([a], [b]) => (a < b ? -1 : 1)), aceptaciones])));
  if (accion === 'submit') {
    const falta = faltaParaEnviar(datos, aceptaciones, anio);
    if (falta.length) throw validation(`Falta completar: ${falta.join(', ')}.`, { falta });
  }

  const r = conBloqueo(ctx, (book) => {
    // Pudo revocarse, vencer o bloquearse mientras esperaba el turno.
    const inv = book.readByIds(INVITACIONES, [previa.id]).get(previa.id) as Invitacion | undefined;
    const now = ctx.deps.clock.now();
    if (!inv || inv.hash !== previa.hash || estadoDe(inv, now) !== 'activa') throw codigoInvalido();
    const filas = limpio(book, inv.id, (col) => col('hilo') === inv.hilo, [DECLARACIONES])[DECLARACIONES]! as Declaracion[];
    for (const f of filas) {
      const s = f.solicitudes.find((x) => x.requestId === requestId);
      if (!s) continue;
      if (s.huella !== huella) throw validation('Este requestId ya se usó con otro contenido: genere uno nuevo', { field: 'requestId' });
      return { resultado: s.resultado, id: '', version: f.version };
    }
    const actual = ultima(filas);
    if (expectedRev !== (actual?.rev ?? 0)) throw new ApiError('CONFLICT', 'El formulario cambió desde otro dispositivo.', { serverRev: actual?.rev ?? 0 });
    if (actual?.status === 'enviada' || actual?.status === 'aceptada' || cerrada(matriculaVigente(book, inv.student_id, anio))) {
      throw validation('La declaración ya no admite cambios. Comuníquese con Inspectoría.');
    }
    const nueva = !actual || actual.status === 'devuelta';
    const version = nueva ? (actual?.version ?? 0) + 1 : actual.version;
    const id = nueva ? nuevoId('edc_', new Set(filas.map((f) => f.id)), now) : actual.id;
    const estado: EstadoDeclaracion = accion === 'submit' ? 'enviada' : 'borrador';
    const resultado: ResultadoFamilia = { rev: book.getMeta(true).globalRev + 1, estado };
    const data: Data = {
      student_id: inv.student_id,
      anio,
      hilo: inv.hilo,
      version,
      status: estado,
      datos,
      aceptaciones,
      solicitudes: [...(nueva ? [] : actual.solicitudes), { requestId, accion, huella, resultado }].slice(-MAX_SOLICITUDES),
      revisiones: [],
      ...(accion === 'submit' ? { enviada_at: now } : {}),
    };
    escribir(book, [{ table: DECLARACIONES, op: 'upsert', id, expectedRev: nueva ? 0 : actual.rev, data }], inv.id, TABLAS);
    return { resultado, id, version };
  });
  if (r.id) anotarFamilia(ctx, previa, `family.${accion}`, `invitacion=${previa.id} version=${r.version} estado=${r.resultado.estado} rev=${r.resultado.rev}`, r.id);
  return { ok: true as const, data: r.resultado };
}

// ───────────── Inspectoría ─────────────

const resumen = (d: Declaracion, mensaje = d.mensaje): ResumenDeclaracion => ({
  id: d.id,
  rev: d.rev,
  version: d.version,
  estado: d.status,
  ...(d.enviada_at ? { enviada_at: d.enviada_at } : {}),
  ...(mensaje ? { mensaje } : {}),
});

/** Declaración de la familia sobre lo que ya tenía el formulario anual: se conserva lo que solo anota Inspectoría. */
function formularioCon(d: Declaracion, previo: EnrollmentForm | undefined, anio: number) {
  const propias = new Set(compromisos(anio).map((c) => c.codigo));
  const deSecretaria = Object.fromEntries(Object.entries(previo?.datos ?? {}).filter(([k]) => !CLAVES_FAMILIA.includes(k)));
  return {
    datos: { ...deSecretaria, ...d.datos },
    aceptaciones: [...(previo?.aceptaciones ?? []).filter((c) => !propias.has(c)), ...d.aceptaciones],
    documentos: previo?.documentos ?? [],
  };
}

export function prematriculaActions(azar?: () => string): Record<string, ActionDef> {
  const auditar = (ctx: ActionContext, u: SessionClaims, action: string, table: string, record_id: string, summary: string) => ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action, table, record_id, summary }]);

  return {
    // ───── Familia (sin sesión: solo el código) ─────

    /** `{}` → `{ anio }`: la página pregunta antes de mostrar nada. No lee hojas. */
    'family.status': { public: true, handler: (ctx) => ({ ok: true, data: { anio: exigirHabilitada(ctx) } }) },

    /** `{ codigo }` → `VistaFamilia`. */
    'family.open': {
      public: true,
      handler(ctx) {
        const anio = exigirHabilitada(ctx);
        const inv = autenticar(ctx, anio);
        const book = ctx.openBook('DB_CORE');
        const s = book.readByIds('students', [inv.student_id]).get(inv.student_id);
        if (!s) throw codigoInvalido();
        const filas = delHilo(book, inv.hilo).filas[DECLARACIONES]!;
        const d = ultima(filas);
        const mensaje = d?.status === 'devuelta' || d?.status === 'borrador' ? mensajeVigente(filas) : '';
        const estado = d?.status ?? 'nueva';
        const inicial = String(s.apellido_paterno ?? '').trim().slice(0, 1);
        const data: VistaFamilia = {
          anio,
          // El nombre social no se muestra: su uso con la familia lo decide el equipo que acompaña al estudiante.
          estudiante: [String(s.nombres ?? '').trim(), inicial ? `${inicial}.` : ''].filter(Boolean).join(' '),
          vence: inv.vence,
          estado,
          editable: estado !== 'enviada' && estado !== 'aceptada' && !cerrada(matriculaVigente(book, inv.student_id, anio)),
          rev: d?.rev ?? 0,
          datos: d?.datos ?? {},
          aceptaciones: d?.aceptaciones ?? [],
          ...(mensaje ? { mensaje } : {}),
          ...(d?.enviada_at ? { enviada_at: d.enviada_at } : {}),
        };
        anotarFamilia(ctx, inv, 'family.open', `estado=${estado}`);
        return { ok: true, data };
      },
    },

    /** `EnvioFamilia` → `ResultadoFamilia`: guarda el borrador, aunque esté incompleto. */
    'family.save': { public: true, handler: (ctx) => guardarFamilia(ctx, 'save') },

    /** `EnvioFamilia` → `ResultadoFamilia`: guarda y envía a Inspectoría. Desde ahí la familia solo puede mirar. */
    'family.submit': { public: true, handler: (ctx) => guardarFamilia(ctx, 'submit') },

    // ───── Inspectoría ─────

    /** `{ anio }` → `ResumenInvitacion[]`: la última invitación de cada estudiante. Nunca trae códigos ni contenido. */
    'enrollment.inviteList': {
      handler(ctx) {
        const abierto = exigirHabilitada(ctx);
        exigir(ctx.user, 'core.enrollment_read');
        const anio = entero(ctx.payload.anio, 'anio', 2000, 2100);
        if (anio !== abierto) throw validation(`La prematrícula familiar está habilitada para ${abierto}`, { field: 'anio' });
        const { rev, filas } = leer(ctx.openBook('DB_CORE'), TABLAS, (_t, col) => col('anio') === anio);
        const now = ctx.deps.clock.now();
        const porEstudiante = new Map<string, Invitacion>();
        for (const i of filas[INVITACIONES]! as Invitacion[]) porEstudiante.set(i.student_id, masReciente(porEstudiante.get(i.student_id), i));
        const data = [...porEstudiante.values()].map((i): ResumenInvitacion => {
          const suyas = filas[DECLARACIONES]!.filter((x) => x.hilo === i.hilo);
          const d = ultima(suyas);
          return { id: i.id, rev: i.rev, student_id: i.student_id, estado: estadoDe(i, now), vence: i.vence, creada_at: i.creada_at, creada_por: i.creada_por, ...(d ? { declaracion: resumen(d, mensajeVigente(suyas)) } : {}) };
        });
        return { ok: true, rev, data };
      },
    },

    /**
     * `{ student_id, anio, anterior, continuar?, dias? }` → `{ id, codigo, vence }`. El código viaja solo en esta respuesta.
     * Reemplaza a la invitación anterior, cuyo id se indica en `anterior` (`''` si no había): si no es la vigente, 409.
     * `continuar`: es para la misma persona, que seguirá viendo lo que ya declaró.
     */
    'enrollment.inviteCreate': {
      handler(ctx) {
        const abierto = exigirHabilitada(ctx);
        const u = exigir(ctx.user, 'core.enrollment_edit');
        const studentId = texto(ctx.payload.student_id, 'student_id', 140, true);
        const anio = entero(ctx.payload.anio, 'anio', 2000, 2100);
        if (anio !== abierto) throw validation(`La prematrícula familiar está habilitada para ${abierto}`, { field: 'anio' });
        const anterior = texto(ctx.payload.anterior, 'anterior', 140);
        const continuar = ctx.payload.continuar === true;
        const dias = entero(ctx.payload.dias ?? DIAS_INVITACION.porDefecto, 'dias', 1, DIAS_INVITACION.max);
        const r = conBloqueo(ctx, (book) => {
          if (!book.readByIds('students', [studentId]).has(studentId)) throw validation('El estudiante indicado no existe', { studentId });
          const filas = limpio(book, u.sub, (col) => col('anio') === anio, TABLAS);
          const invitaciones = filas[INVITACIONES]! as Invitacion[];
          const previa = invitaciones.filter((i) => i.student_id === studentId).reduce<Invitacion | undefined>(masReciente, undefined);
          if ((previa?.id ?? '') !== anterior) throw new ApiError('CONFLICT', 'Otra persona ya creó una invitación para este estudiante. Actualice antes de reemplazarla.', { id: previa?.id ?? '' });
          if (cerrada(matriculaVigente(book, studentId, anio))) throw validation('La matrícula ya está formalizada: no corresponde una prematrícula');
          if (continuar && !previa) throw validation('No hay una invitación anterior que continuar', { field: 'continuar' });
          const d = previa && ultima(filas[DECLARACIONES]!.filter((x) => x.hilo === previa.hilo));
          if (!continuar && d?.status === 'enviada') throw validation('Hay una declaración enviada sin revisar: acéptela o devuélvala antes de invitar a otra persona');
          const usados = new Set(invitaciones.map((i) => i.localizador));
          let codigo = codigoNuevo(ctx, azar);
          for (let n = 0; usados.has(localizadorDe(ctx, codigo)); n++) {
            if (n > 20) throw new ApiError('INTERNAL_ERROR', 'No se pudo generar un código.');
            codigo = codigoNuevo(ctx, azar);
          }
          const now = ctx.deps.clock.now();
          const id = nuevoId('inv_', new Set(invitaciones.map((i) => i.id)), now);
          const vence = now + dias * 86_400_000;
          // `+1`: dos invitaciones en el mismo milisegundo conservan su orden.
          const creada_at = Math.max(now, (previa?.creada_at ?? 0) + 1);
          const data: Data = { student_id: studentId, anio, localizador: localizadorDe(ctx, codigo), hash: hashDe(ctx, codigo), status: 'activa', hilo: continuar ? previa!.hilo : id, vence, fallos: 0, creada_at, creada_por: u.sub };
          const rev = escribir(
            book,
            [
              { table: INVITACIONES, op: 'upsert', id, expectedRev: 0, data },
              ...(previa?.status === 'activa' ? [{ table: INVITACIONES, op: 'upsert' as const, id: previa.id, expectedRev: previa.rev, data: { ...previa, status: 'revocada' } }] : []),
            ],
            u.sub,
            TABLAS,
          );
          return { rev, id, codigo, vence, reemplaza: previa?.id ?? '' };
        });
        auditar(ctx, u, 'enrollment.inviteCreate', INVITACIONES, r.id, `anio=${anio} estudiante=${studentId} dias=${dias}${r.reemplaza ? ` reemplaza=${r.reemplaza} continua=${continuar}` : ''} rev=${r.rev}`);
        return { ok: true, rev: r.rev, data: { id: r.id, codigo: mostrarCodigo(r.codigo), vence: r.vence } };
      },
    },

    /** `{ id, expectedRev }`: el código deja de servir de inmediato. Lo declarado se conserva. */
    'enrollment.inviteRevoke': {
      handler(ctx) {
        exigirHabilitada(ctx);
        const u = exigir(ctx.user, 'core.enrollment_edit');
        const id = texto(ctx.payload.id, 'id', 140, true);
        const expectedRev = entero(ctx.payload.expectedRev, 'expectedRev', 1, Number.MAX_SAFE_INTEGER);
        const r = conBloqueo(ctx, (book) => {
          const i = book.readByIds(INVITACIONES, [id]).get(id) as Invitacion | undefined;
          if (!i) throw validation('La invitación indicada no existe', { id });
          // Revocar de nuevo no es un error: quien reintenta ya logró lo que quería.
          if (i.status === 'revocada') return { rev: i.rev, nueva: false };
          // Un intento fallido también sube `rev`: no debe impedir cerrar el acceso si la invitación sigue siendo la misma.
          if (expectedRev > i.rev) throw new ApiError('CONFLICT', 'La invitación cambió. Actualice antes de revocarla.', { id, serverRev: i.rev });
          return { rev: escribir(book, [{ table: INVITACIONES, op: 'upsert', id, expectedRev: i.rev, data: { ...i, status: 'revocada' } }], u.sub, TABLAS), nueva: true };
        });
        if (r.nueva) auditar(ctx, u, 'enrollment.inviteRevoke', INVITACIONES, id, `rev=${r.rev}`);
        return { ok: true, rev: r.rev, data: { id, rev: r.rev, estado: 'revocada' } };
      },
    },

    /** `{ id }` → `DeclaracionFamiliar[]`: las versiones de esa declaración, de la primera a la última. */
    'enrollment.declarationGet': {
      handler(ctx) {
        exigirHabilitada(ctx);
        const u = exigir(ctx.user, 'core.enrollment_read');
        const id = texto(ctx.payload.id, 'id', 140, true);
        const book = ctx.openBook('DB_CORE');
        const d = leer(book, [DECLARACIONES], (_t, col) => col('id') === id).filas[DECLARACIONES]![0] as Declaracion | undefined;
        if (!d) throw validation('La declaración indicada no existe', { id });
        const { rev, filas } = delHilo(book, d.hilo);
        const data = (filas[DECLARACIONES]! as Declaracion[])
          // Mientras la familia no envía, su borrador es solo suyo.
          .filter((x) => x.status !== 'borrador')
          .sort((a, b) => a.version - b.version)
          .map((x): DeclaracionFamiliar => ({ ...resumen(x), student_id: x.student_id, anio: x.anio, datos: x.datos, aceptaciones: x.aceptaciones, revisiones: x.revisiones }));
        auditar(ctx, u, 'enrollment.declarationGet', DECLARACIONES, id, `versiones=${data.length}`);
        return { ok: true, rev, data };
      },
    },

    /**
     * `{ id, requestId, expectedRev, decision: 'aceptar' | 'devolver', mensaje?, expectedEnrollmentRev?, expectedStudentRev? }`.
     * Aceptar lleva la declaración a la matrícula del año como versión nueva y la deja `enviada`: no la formaliza ni cambia la
     * ficha del estudiante. Devolver exige un mensaje, que la familia lee, y reabre también una aceptada aún no formalizada.
     */
    'enrollment.declarationReview': {
      handler(ctx) {
        exigirHabilitada(ctx);
        const u = exigir(ctx.user, 'core.enrollment_edit');
        const p = ctx.payload;
        const id = texto(p.id, 'id', 140, true);
        const requestId = leerRequestId(p.requestId);
        const expectedRev = entero(p.expectedRev, 'expectedRev', 1, Number.MAX_SAFE_INTEGER);
        const decision = opcion(p.decision, 'decision', ['aceptar', 'devolver'] as const);
        const mensaje = decision === 'devolver' ? texto(p.mensaje, 'mensaje', 500, true) : '';
        const r = conBloqueo(ctx, (book) => {
          const d = limpio(book, u.sub, (col) => col('id') === id, [DECLARACIONES])[DECLARACIONES]![0] as Declaracion | undefined;
          if (!d) throw validation('La declaración indicada no existe', { id });
          if (d.anio < ctx.activeYear()) throw new ApiError('READONLY_ARCHIVE', `La prematrícula de ${d.anio} es solo de consulta.`, { activeYear: ctx.activeYear() });
          const hecha = d.revisiones.find((x) => x.requestId === requestId);
          if (hecha) {
            if (hecha.decision !== decision) throw validation('Este requestId ya se usó en otra operación: genere uno nuevo', { field: 'requestId' });
            return { rev: d.rev, estado: d.status, audit: '' };
          }
          if (d.rev !== expectedRev) throw new ApiError('CONFLICT', 'La declaración cambió. Actualice antes de revisarla.', { id, serverRev: d.rev });
          if (d.status !== 'enviada' && !(decision === 'devolver' && d.status === 'aceptada')) throw validation(`No se puede ${decision} una declaración ${d.status}`, { status: d.status });
          const e = cargar(ctx, book, u.sub, true);
          const m = [...e.enrollments.values()].find((x) => x.student_id === d.student_id && x.anio === d.anio && x.status !== 'anulada');
          if (cerrada(m)) throw validation('La matrícula ya está formalizada: los cambios se hacen en su ficha');
          const now = ctx.deps.clock.now();
          let audit = `decision=${decision} version=${d.version}`;
          if (decision === 'aceptar') {
            const previo = e.forms.filter((f) => f.enrollment_id === m?.id).reduce<EnrollmentForm | undefined>((a, b) => (!a || b.version > a.version ? b : a), undefined);
            const aplicada = planificar(
              e,
              leerSolicitud(
                {
                  requestId,
                  accion: m?.status === 'enviada' ? 'corregir' : 'enviar',
                  anio: d.anio,
                  student_id: d.student_id,
                  ...(m ? { id: m.id } : {}),
                  expectedRev: p.expectedEnrollmentRev,
                  expectedStudentRev: p.expectedStudentRev,
                  fecha_envio: hoy(d.enviada_at ?? now),
                  form: formularioCon(d, previo, d.anio),
                },
                u,
              ),
              u,
            );
            if (!aplicada.audit) throw validation('Este requestId ya se usó en otra operación: genere uno nuevo', { field: 'requestId' });
            audit += ` matricula=${aplicada.result.id} ${aplicada.audit.summary}`;
          }
          const status: EstadoDeclaracion = decision === 'aceptar' ? 'aceptada' : 'devuelta';
          const { mensaje: _m, ...resto } = d;
          const data: Data = { ...resto, status, revisiones: [...d.revisiones, { decision, fecha: now, actor: u.sub, requestId, ...(mensaje ? { mensaje } : {}) }], ...(mensaje ? { mensaje } : {}) };
          const rev = escribir(book, [...e.ops.values(), { table: DECLARACIONES, op: 'upsert', id, expectedRev: d.rev, data }], u.sub);
          return { rev, estado: status, audit };
        });
        if (r.audit) auditar(ctx, u, 'enrollment.declarationReview', DECLARACIONES, id, r.audit);
        return { ok: true, rev: r.rev, data: { id, rev: r.rev, estado: r.estado } };
      },
    },
  };
}
