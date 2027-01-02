/**
 * Matrícula anual en `DB_CORE` (docs/15c-contrato-matricula.md): `enrollment.list`, `.get`, `.save`, `.applyBatch` y
 * `.activateYear`.
 *
 * Cada escritura lee, valida y guarda bajo un mismo bloqueo, y persiste `students`, `enrollments` y `enrollment_forms`
 * con una sola llamada a `book.mutate`. Así el correlativo, el RUN y la matrícula vigente son únicos aunque dos
 * funcionarios guarden a la vez, y el `rev` que queda en cada movimiento es exactamente el que confirma el lote.
 *
 * Si una escritura se corta después de agregar filas y antes de confirmar `_meta`, esas filas quedan con un `rev` mayor
 * que el de su tabla. Aquí nunca se muestran ni se usan (`sinConfirmar`) y se dan de baja antes de volver a escribir.
 */
import {
  ENROLLMENT_ACTION_PERM,
  ENROLLMENT_ACTIONS,
  ENROLLMENT_BATCH_MAX,
  ENROLLMENT_OPERATION_PERM,
  ENROLLMENT_REQUEST_ID_RE,
  esFechaIso,
  estadoResultante,
  esTransicionValida,
  type Enrollment,
  type EnrollmentAction,
  type EnrollmentActivateYearResult,
  type EnrollmentBatchResult,
  type EnrollmentBatchRowOutcome,
  type EnrollmentDetailResult,
  type EnrollmentForm,
  type EnrollmentListResult,
  type EnrollmentMovement,
  type EnrollmentResult,
  type EnrollmentSource,
  type EnrollmentStudentRecord,
} from '../../shared/enrollment';
import { ApiError, isApiError, validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { ActionContext, ActionDef } from '../../shared/router';
import { bookPropertyKey } from '../../shared/schema';
import { ENGINE_LIMITS, HeadlessBook, type HeadlessRecord, type MutateOp, type PreFilter } from '../../shared/sheets_engine';
import { clave, entero, lista, objeto, texto, type Data } from '../../shared/validar';
import { applyDecision } from './promotion';

type AuditItem = Parameters<ActionContext['audit']>[0][number];

const CONFLICTO = 'La matrícula o la ficha del estudiante fue modificada por otro usuario. Actualice antes de guardar.';

/** Campos de la ficha que se guardan desde la matrícula, con su largo máximo. El resto de `students` no se toca por aquí. */
const CAMPOS_FICHA = { nombres: 120, apellido_paterno: 80, apellido_materno: 80, fecha_nacimiento: 10, sexo: 40, direccion: 240, comuna: 80 } as const;
/** Lo único de `students` que entregan `enrollment.list` y `.get`: sin salud, retiro autorizado ni otros datos del Libro. */
const CAMPOS_IDENTIDAD = ['id', 'rev', 'rut', 'rut_norm', 'rutes_anteriores', 'nombre_social', ...Object.keys(CAMPOS_FICHA), 'contacto', 'course_id', 'status', 'paso_curso'];

const FECHAS = ['fecha_envio', 'fecha_matricula', 'fecha_ingreso', 'fecha_retiro', 'fecha_reincorporacion'] as const;
type CampoFecha = (typeof FECHAS)[number];

/** Campo que fija la fecha de cada acción. Si viene junto con `fecha`, ambos deben coincidir. */
const FECHA_DE: Partial<Record<EnrollmentAction, CampoFecha>> = { enviar: 'fecha_envio', formalizar: 'fecha_matricula', retirar: 'fecha_retiro', reincorporar: 'fecha_reincorporacion' };
const EXIGE_FECHA = new Set<EnrollmentAction>(['formalizar', 'retirar', 'reincorporar']);
const EXIGE_MOTIVO = new Set<EnrollmentAction>(['anular', 'corregir_run']);
/** Fechas que puede fijar cada acción (`corregir`, además, solo las de etapas que ya ocurrieron). */
const FECHAS_DE: Record<EnrollmentAction, readonly CampoFecha[]> = {
  registrar_pendiente: ['fecha_envio', 'fecha_ingreso'],
  guardar: ['fecha_envio', 'fecha_ingreso'],
  enviar: ['fecha_envio', 'fecha_ingreso'],
  formalizar: ['fecha_envio', 'fecha_matricula', 'fecha_ingreso'],
  corregir: FECHAS,
  asignar: [],
  retirar: ['fecha_retiro'],
  reincorporar: ['fecha_reincorporacion'],
  anular: [],
  corregir_run: [],
};
/** Acciones que pueden cambiar la ficha del estudiante, la procedencia y la declaración. */
const CON_FICHA = new Set<EnrollmentAction>(['registrar_pendiente', 'guardar', 'enviar', 'formalizar', 'corregir', 'reincorporar']);
const CON_NIVEL = new Set<EnrollmentAction>(['registrar_pendiente', 'guardar', 'enviar', 'formalizar', 'corregir', 'asignar']);
/** Acciones que dejan en `students` el curso y el estado de la matrícula del año activo. */
const ACTIVA = new Set<EnrollmentAction>(['formalizar', 'asignar', 'reincorporar']);

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const obj = (v: unknown): Data => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Data) : {});
const igual = (a: unknown, b: unknown): boolean => estable(a) === estable(b);

/** JSON con las claves ordenadas, para comparar contenido sin depender del orden. */
function estable(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? '';
}

// ───────────── Identificadores y números ─────────────

/** RUN o identificador provisorio sin separadores, prefijo ni ceros iniciales, en mayúsculas (`rut_norm`). */
export function normalizarRun(v: unknown): string {
  return str(v)
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/^(?:RU[NT](?=[0-9A-Z])|IP[AE](?=\d))/, '')
    .replace(/^0+/, '');
}

const runsDe = (s: HeadlessRecord): string[] => [s.rut_norm, s.rut, ...(Array.isArray(s.rutes_anteriores) ? s.rutes_anteriores : [])].map(normalizarRun).filter((r) => r !== '');
const runVigente = (s: HeadlessRecord): string => normalizarRun(s.rut) || normalizarRun(s.rut_norm);

/** «2027-001», «2027-1» y « 2027 - 01 » son el mismo número. */
const claveNumero = (v: string): string => v.toUpperCase().replace(/\s/g, '').replace(/(^|\D)0+(?=\d)/g, '$1');

/**
 * Siguiente correlativo del año. Cuenta también los números de matrículas anuladas: reutilizarlos queda como decisión
 * expresa de Secretaría (D-02) y nunca ocurre solo.
 */
function siguienteNumero(e: Estado, anio: number): string {
  const re = new RegExp(`^(?:${anio}-)?(\\d{1,6})$`);
  let max = 0;
  for (const x of e.enrollments.values()) if (x.anio === anio) max = Math.max(max, Number(re.exec(claveNumero(x.numero))?.[1] ?? 0));
  return `${anio}-${String(max + 1).padStart(3, '0')}`;
}

function nuevoId(prefijo: string, usados: { has(id: string): boolean }, now: number): string {
  for (;;) {
    const azar = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
    const id = `${prefijo}${now.toString(36)}${azar()}${azar()}`;
    if (!usados.has(id)) return id;
  }
}

/** Fecha de hoy en Chile (UTC−3, igual que `santiagoYear`). */
const hoy = (now: number): string => new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);

// ───────────── Permisos ─────────────

const puede = (u: SessionClaims, perms: readonly string[]): boolean => isAdmin(u) || perms.some((p) => hasPerm(u, p));

function exigir(u: SessionClaims | null, ...perms: string[]): SessionClaims {
  if (!u || !puede(u, perms)) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
  return u;
}

// ───────────── Lectura ─────────────

interface Leido {
  rev: number;
  filas: Record<string, HeadlessRecord[]>;
  /** Filas de una escritura que nunca se confirmó. */
  sueltas: { table: string; id: string; rev: number }[];
}

function leer(book: HeadlessBook, tables: string[], preFilter?: PreFilter): Leido {
  const res = book.sync({ sinceRev: 0, tables, ...(preFilter ? { preFilter } : {}) });
  const filas: Leido['filas'] = Object.fromEntries(tables.map((t) => [t, res.changes[t]?.upserts ?? []]));
  const sueltas = sinConfirmar(book, filas);
  const ids = new Set(sueltas.map((x) => x.id));
  if (ids.size) for (const t of tables) filas[t] = filas[t]!.filter((r) => !ids.has(r.id));
  return { rev: res.rev, filas, sueltas };
}

/**
 * Filas con un `rev` mayor que el de su tabla. Como la lectura no toma el bloqueo, antes de descartarlas se relee `_meta`:
 * pudo ser una escritura que terminó entretanto. De `students` solo cuentan las fichas creadas en ese mismo lote (igual
 * `rev` y hora): otra escritura posterior pudo avanzar el `rev` de la tabla, y las de otros módulos no se tocan.
 */
function sinConfirmar(book: HeadlessBook, filas: Record<string, HeadlessRecord[]>): Leido['sueltas'] {
  const buscar = (revs: Record<string, number>) => {
    const out: Leido['sueltas'] = [];
    const fichas = new Set<string>();
    for (const table of ['enrollments', 'enrollment_forms']) {
      for (const r of filas[table] ?? []) {
        if (r.rev <= (revs[table] ?? 0)) continue;
        out.push({ table, id: r.id, rev: r.rev });
        fichas.add(`${str(r.student_id)}|${r.rev}|${r.updated_at}`);
      }
    }
    for (const s of filas.students ?? []) if (fichas.has(`${s.id}|${s.rev}|${s.updated_at}`)) out.push({ table: 'students', id: s.id, rev: s.rev });
    return out;
  };
  return buscar(book.getMeta().tableRevs).length ? buscar(book.getMeta(true).tableRevs) : [];
}

function identidad(s: HeadlessRecord): EnrollmentStudentRecord {
  // De `matricula` solo se entrega la fecha de ingreso histórica; el resto son metadatos internos.
  const ingreso = str(obj(s.matricula).fecha_ingreso);
  const campos = Object.fromEntries(CAMPOS_IDENTIDAD.filter((k) => s[k] !== undefined).map((k) => [k, s[k]]));
  return { ...campos, ...(ingreso ? { matricula: { fecha_ingreso: ingreso } } : {}) } as unknown as EnrollmentStudentRecord;
}

// ───────────── Escritura bajo bloqueo ─────────────

/** El bloqueo ya está tomado: en Apps Script, soltarlo dentro de `mutate` dejaría el resto de la operación sin protección. */
const YA_TOMADO = { withLock: <T>(_ms: number, fn: () => T): T => fn() };

function conBloqueo<T>(ctx: ActionContext, fn: (book: HeadlessBook) => T): T {
  return ctx.deps.lock.withLock(ENGINE_LIMITS.lockTimeoutMs, () => {
    ctx.deps.props.refresh?.();
    const { book, spreadsheetId } = ctx.openBook('DB_CORE');
    return fn(new HeadlessBook(book, spreadsheetId, { ...ctx.deps, lock: YA_TOMADO }, ctx.schema.engine));
  });
}

/** Da de baja lo que dejó una escritura interrumpida, para que una confirmación posterior no lo haga visible. */
function darDeBaja(book: HeadlessBook, sueltas: Leido['sueltas'], userId: string): void {
  // El índice en caché es anterior a estas filas.
  book.invalidateCache();
  for (let i = 0; i < sueltas.length; i += ENGINE_LIMITS.maxOpsPerBatch) {
    book.mutate(sueltas.slice(i, i + ENGINE_LIMITS.maxOpsPerBatch).map(({ table, id, rev }) => ({ table, op: 'delete' as const, id, expectedRev: rev })), { userId });
  }
}

/** Las altas se agregan tabla por tabla en este orden: si se corta, una ficha nueva nunca queda sin la matrícula que la delata. */
const ORDEN = ['enrollment_forms', 'enrollments', 'students'];

function escribir(book: HeadlessBook, ops: MutateOp[], userId: string): number {
  try {
    return book.mutate([...ops].sort((a, b) => ORDEN.indexOf(a.table) - ORDEN.indexOf(b.table)), { userId }).rev;
  } catch (err) {
    if (!isApiError(err) || err.code === 'UPSTREAM_ERROR') {
      try {
        const { sueltas } = leer(book, ORDEN, soloSueltas(book));
        if (sueltas.length) darDeBaja(book, sueltas, userId);
      } catch {
        // Sheets sigue sin responder: la próxima escritura de matrícula las retira antes de guardar.
      }
    }
    throw err;
  }
}

/** Evita releer el contenido de todo el libro: las filas sin confirmar superan el `rev` general. */
function soloSueltas(book: HeadlessBook): PreFilter {
  const { globalRev } = book.getMeta(true);
  return (_table, col) => Number(col('rev')) > globalRev;
}

/** Lo vigente, leído bajo el bloqueo, más lo que se va agregando al planificar (un lote ve sus propias filas). */
interface Estado {
  anioActivo: number;
  /** `true` si existe el libro anual `DB_GESTION` de `anioActivo - 1`. Sin año previo no se infiere historial. */
  anioAnterior: boolean;
  /** `rev` que recibirá lo que se escriba. */
  rev: number;
  now: number;
  students: Map<string, HeadlessRecord>;
  enrollments: Map<string, Enrollment>;
  /** Solo si alguna fila trae declaración. */
  forms: EnrollmentForm[];
  courses: Map<string, HeadlessRecord>;
  ops: Map<string, MutateOp>;
  validarTamano(table: string, data: Data): void;
}

function tieneAnioAnterior(ctx: ActionContext, anio: number): boolean {
  const gestion = ctx.schema.books.DB_GESTION;
  return !!gestion && !!ctx.deps.props.get(bookPropertyKey(gestion, anio - 1));
}

function cargar(ctx: ActionContext, book: HeadlessBook, userId: string, conFormularios: boolean): Estado {
  const anioActivo = ctx.activeYear();
  const tables = ['students', 'enrollments', 'courses', ...(conFormularios ? ['enrollment_forms'] : [])];
  const desdeActivo: PreFilter = (table, col) => (table !== 'enrollments' && table !== 'enrollment_forms') || Number(col('anio')) >= anioActivo;
  let leido = leer(book, tables, desdeActivo);
  if (leido.sueltas.length) {
    darDeBaja(book, leido.sueltas, userId);
    leido = leer(book, tables, desdeActivo);
  }
  const { students, enrollments, courses, enrollment_forms } = leido.filas;
  const porId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
  return {
    anioActivo,
    anioAnterior: tieneAnioAnterior(ctx, anioActivo),
    rev: book.getMeta(true).globalRev + 1,
    now: ctx.deps.clock.now(),
    students: porId(students!),
    enrollments: porId(enrollments as unknown as Enrollment[]),
    forms: (enrollment_forms ?? []) as unknown as EnrollmentForm[],
    courses: porId(courses!),
    ops: new Map(),
    validarTamano(table, data) {
      const max = book.book.tables[table]!.payloadColumns.length * ctx.schema.engine.maxCellChars;
      if (JSON.stringify(data).length > max) throw validation(`El registro supera el tamaño máximo (${max} caracteres).`, { table });
    },
  };
}

/** Anota una escritura. Si el registro ya se escribió en este lote, se guarda una sola vez con su `rev` original. */
function anotar(e: Estado, table: string, id: string, expectedRev: number, data: Data): HeadlessRecord {
  const previa = e.ops.get(id);
  e.ops.set(id, { table, op: 'upsert', id, expectedRev: previa ? previa.expectedRev : expectedRev, data });
  return { ...data, id, rev: e.rev, deleted_at: '' } as HeadlessRecord;
}

// ───────────── Solicitud ─────────────

interface Solicitud {
  requestId: string;
  anio: number;
  accion: EnrollmentAction;
  id: string;
  student_id: string;
  expectedRev: number;
  expectedStudentRev: number;
  /** `undefined` = no viene en la solicitud (se conserva lo guardado). */
  numero?: string;
  nivel?: string;
  course_id?: string;
  procedencia?: string;
  fechas: Partial<Record<CampoFecha, string>>;
  fecha: string;
  motivo: string;
  rut?: string;
  ficha: Data;
  contacto?: Data;
  form?: Pick<EnrollmentForm, 'datos' | 'aceptaciones' | 'documentos'>;
  origen?: EnrollmentSource;
}

/** Revisa la forma de la solicitud y el permiso de su acción. No depende de lo guardado. */
function leerSolicitud(raw: unknown, u: SessionClaims): Solicitud {
  const p = objeto(raw, 'solicitud');
  const requestId = p.requestId;
  if (typeof requestId !== 'string' || !ENROLLMENT_REQUEST_ID_RE.test(requestId)) throw validation('requestId es obligatorio (1 a 80 letras, números, guion o guion bajo)', { field: 'requestId' });
  const accion = p.accion as EnrollmentAction;
  if (!ENROLLMENT_ACTIONS.includes(accion)) throw validation('accion de matrícula inválida', { field: 'accion' });
  exigir(u, ENROLLMENT_ACTION_PERM[accion]);

  const opcional = (k: string, max: number): string | undefined => (p[k] === undefined || p[k] === null ? undefined : texto(p[k], k, max));
  const fechaDe = (k: string): string | undefined => {
    const v = opcional(k, 10);
    if (v && !esFechaIso(v)) throw validation(`${k} debe ser una fecha real AAAA-MM-DD`, { field: k });
    return v;
  };
  const fechas: Solicitud['fechas'] = {};
  for (const k of FECHAS) {
    const v = fechaDe(k);
    if (v !== undefined) fechas[k] = v;
  }
  const suelta = fechaDe('fecha') ?? '';
  const propia = FECHA_DE[accion];
  const especifica = (propia && fechas[propia]) || '';
  if (suelta && especifica && suelta !== especifica) throw validation(`fecha y ${propia} no coinciden: envíe solo una o el mismo valor en ambas`, { field: propia });
  const fecha = suelta || especifica;
  if (EXIGE_FECHA.has(accion) && !fecha) throw validation(`Falta la fecha para ${accion} (AAAA-MM-DD)`, { field: propia });
  const motivo = opcional('motivo', 500) ?? '';
  if (EXIGE_MOTIVO.has(accion) && !motivo) throw validation(`Falta el motivo para ${accion}`, { field: 'motivo' });

  const s: Solicitud = {
    requestId,
    accion,
    anio: p.anio as number,
    id: opcional('id', 140) ?? '',
    student_id: opcional('student_id', 140) ?? '',
    expectedRev: entero(p.expectedRev, 'expectedRev', 0, Number.MAX_SAFE_INTEGER),
    expectedStudentRev: entero(p.expectedStudentRev, 'expectedStudentRev', 0, Number.MAX_SAFE_INTEGER),
    fechas,
    fecha,
    motivo,
    ficha: {},
  };
  for (const [k, max] of [['numero', 40], ['nivel', 60], ['course_id', 140], ['procedencia', 200]] as const) {
    const v = opcional(k, max);
    if (v !== undefined) s[k] = v;
  }
  if (p.student !== undefined && p.student !== null) leerFicha(objeto(p.student, 'student'), s);
  if (p.form !== undefined && p.form !== null) s.form = leerFormulario(objeto(p.form, 'form'));
  if (p.origen !== undefined && p.origen !== null) {
    const o = objeto(p.origen, 'origen');
    const modificacion = texto(o.modificacion, 'origen.modificacion', 40);
    s.origen = {
      lote: texto(o.lote, 'origen.lote', 120, true),
      hoja: texto(o.hoja, 'origen.hoja', 120),
      fila: entero(o.fila, 'origen.fila', 0, 1_000_000),
      estadoOriginal: texto(o.estadoOriginal, 'origen.estadoOriginal', 120),
      ...(modificacion ? { modificacion } : {}),
    };
  }
  return s;
}

function leerFicha(d: Data, s: Solicitud): void {
  for (const [k, v] of Object.entries(d)) {
    if (v === undefined || v === null) continue;
    if (k === 'rut') s.rut = texto(v, 'student.rut', 40);
    else if (k === 'contacto') {
      s.contacto = objeto(v, 'student.contacto');
      if (JSON.stringify(s.contacto).length > 12_000) throw validation('student.contacto es demasiado extenso', { field: 'contacto' });
    } else if (Object.prototype.hasOwnProperty.call(CAMPOS_FICHA, k)) {
      const t = texto(v, `student.${k}`, CAMPOS_FICHA[k as keyof typeof CAMPOS_FICHA]);
      if (k === 'fecha_nacimiento' && t && !esFechaIso(t)) throw validation('student.fecha_nacimiento debe ser una fecha real AAAA-MM-DD', { field: k });
      s.ficha[k] = t;
    } else {
      // Curso, estado, historial y demás los escribe el servidor: aceptarlos en silencio haría creer que se guardaron.
      throw validation(`La matrícula no modifica student.${k}`, { field: k });
    }
  }
}

function leerFormulario(d: Data): NonNullable<Solicitud['form']> {
  const datos = objeto(d.datos, 'form.datos');
  if (/"data:[^",]{0,100};base64,/i.test(JSON.stringify(datos))) throw validation('Los archivos de la declaración van a Drive: indique su identificador en documentos', { field: 'form.datos' });
  return {
    datos,
    aceptaciones: [...new Set(lista(d.aceptaciones, 'form.aceptaciones', 50).map((x) => texto(x, 'form.aceptaciones', 120, true)))],
    documentos: [...new Set(lista(d.documentos, 'form.documentos', 50).map((x) => clave(x, 'form.documentos', /^[A-Za-z0-9_-]{1,140}$/)))],
  };
}

// ───────────── Planificación de una fila ─────────────

interface Aplicada {
  result: EnrollmentResult;
  /** Ausente si la solicitud ya se había aplicado (no se escribe nada). */
  audit?: Pick<AuditItem, 'table' | 'record_id' | 'summary'>;
}

function conflicto(e: Estado, mensaje: string, actual: Enrollment | undefined, s: HeadlessRecord | undefined): ApiError {
  return new ApiError('CONFLICT', mensaje, {
    id: actual?.id ?? '',
    serverRev: actual?.rev ?? 0,
    studentId: s?.id ?? '',
    serverStudentRev: s?.rev ?? 0,
  });
}

function validarAnio(anio: unknown, activo: number, siguiente: boolean): number {
  if (!Number.isInteger(anio)) throw validation('anio es obligatorio (entero)', { field: 'anio' });
  if ((anio as number) < activo) throw new ApiError('READONLY_ARCHIVE', `La matrícula de ${String(anio)} es solo de consulta: el año activo es ${activo}.`, { activeYear: activo });
  if ((anio as number) > activo + (siguiente ? 1 : 0)) throw validation(siguiente ? `Solo se matricula en ${activo} o ${activo + 1}` : `Solo se activa el año en curso (${activo})`, { field: 'anio', activeYear: activo });
  return anio as number;
}

/** Valida una solicitud contra `e` y anota sus escrituras. Si lanza, `e` queda como estaba. */
function planificar(e: Estado, r: Solicitud, u: SessionClaims): Aplicada {
  const anio = validarAnio(r.anio, e.anioActivo, true);
  const repetida = buscarSolicitud(e, r);
  if (repetida) return { result: repetida };

  // 1. Matrícula y estudiante vigentes, con control optimista doble.
  let actual: Enrollment | undefined;
  let student: HeadlessRecord | undefined;
  if (r.id) {
    actual = e.enrollments.get(r.id);
    if (!actual || actual.anio !== anio) throw validation(`La matrícula indicada no existe en ${anio}`, { id: r.id });
    if (r.student_id && r.student_id !== actual.student_id) throw validation('La matrícula pertenece a otro estudiante', { id: r.id });
    student = e.students.get(actual.student_id);
    if (!student) throw validation('La ficha del estudiante de esta matrícula no existe', { id: r.id });
  } else if (r.student_id) {
    student = e.students.get(r.student_id);
    if (!student) throw validation('El estudiante indicado no existe', { studentId: r.student_id });
  }
  if (!actual && esTransicionValida(undefined, r.accion) && student) {
    const vigente = [...e.enrollments.values()].find((x) => x.student_id === student!.id && x.anio === anio && x.status !== 'anulada');
    if (vigente) throw conflicto(e, `El estudiante ya tiene una matrícula vigente en ${anio}. Actualice y continúe sobre ella.`, vigente, student);
  }
  if (r.expectedRev !== (actual?.rev ?? 0) || r.expectedStudentRev !== (student?.rev ?? 0)) throw conflicto(e, CONFLICTO, actual, student);
  const from = actual?.status;
  if (!esTransicionValida(from, r.accion)) {
    throw validation(from ? `No se puede ${r.accion} una matrícula ${from}` : `Para ${r.accion} indique el id de una matrícula existente`, { accion: r.accion, status: from ?? '' });
  }
  const status = estadoResultante(from, r.accion);

  // 2. Lo que cada acción puede cambiar.
  const rut = planRut(e, r, student);
  const ficha = planFicha(r, student);
  const formalizada = from === 'matriculada' || from === 'retirada';
  const nivel = r.nivel ?? actual?.nivel ?? '';
  if (nivel !== (actual?.nivel ?? '') && !CON_NIVEL.has(r.accion)) throw validation(`${r.accion} no cambia el nivel: use corregir`, { field: 'nivel' });
  if (!nivel && (r.accion === 'formalizar' || formalizada)) throw validation('Falta el nivel de la matrícula', { field: 'nivel' });
  const procedencia = r.procedencia ?? actual?.procedencia ?? '';
  if (procedencia !== (actual?.procedencia ?? '') && !CON_FICHA.has(r.accion)) throw validation(`${r.accion} no cambia la procedencia: use corregir`, { field: 'procedencia' });
  const course_id = planCurso(e, r, actual, formalizada);
  const numero = planNumero(e, r, actual, anio);
  const fechas = planFechas(e, r, actual, formalizada, student);

  // 3. Declaración: solo se agrega una versión si trae contenido distinto del último.
  const versiones = actual ? e.forms.filter((f) => f.enrollment_id === actual!.id) : [];
  const ultima = versiones.reduce<EnrollmentForm | undefined>((m, f) => (!m || f.version > m.version ? f : m), undefined);
  let form = r.form;
  if (form) {
    const conContenido = Object.keys(form.datos).length + form.aceptaciones.length + form.documentos.length > 0;
    if (!conContenido || (ultima && igual(form, { datos: ultima.datos, aceptaciones: ultima.aceptaciones, documentos: ultima.documentos }))) form = undefined;
    else if (!CON_FICHA.has(r.accion)) throw validation(`${r.accion} no registra declaraciones: use corregir`, { field: 'form' });
  }

  // 4. Registros resultantes.
  const id = actual?.id ?? nuevoId('enr_', e.enrollments, e.now);
  const studentId = student?.id ?? nuevoId('stu_', e.students, e.now);
  const matricula: Omit<Enrollment, 'rev' | 'movimientos'> = { ...sinSistema(actual), id, student_id: studentId, anio, numero, nivel, course_id, status, ...fechas, ...(procedencia || actual?.procedencia ? { procedencia } : {}) };
  const base: Data = student ? { ...student, ...ficha, ...rut } : { course_id: '', status: 'prematricula', ...ficha, ...rut };
  const futura = anio !== e.anioActivo ? base : reflejar(base, matricula as Enrollment, r.accion, from, e.courses, e.anioAnterior);
  const escribeFicha = !student || !igual(futura, student);

  const result: EnrollmentResult = { id, student_id: studentId, rev: e.rev, studentRev: escribeFicha ? e.rev : student!.rev, numero, status };
  const movimiento: EnrollmentMovement = {
    accion: r.accion,
    fecha: r.fecha || hoy(e.now),
    actor: u.sub,
    ...(r.motivo ? { motivo: r.motivo } : {}),
    requestId: r.requestId,
    ...(r.origen ? { origen: r.origen } : {}),
    ...(actual ? { anterior: { status: actual.status, course_id: actual.course_id, numero: actual.numero, ...(form && ultima ? { version: ultima.version } : {}) } } : {}),
    resultado: result,
  };
  const registro: Data = { ...matricula, movimientos: [...(actual?.movimientos ?? []), movimiento] };
  const version = (ultima?.version ?? 0) + 1;
  const declaracion: Data | undefined = form && { enrollment_id: id, student_id: studentId, anio, version, ...form };
  e.validarTamano('enrollments', registro);
  e.validarTamano('students', futura);
  if (declaracion) e.validarTamano('enrollment_forms', declaracion);

  // 5. Desde aquí nada falla.
  if (declaracion) e.forms.push(anotar(e, 'enrollment_forms', nuevoId('enf_', e.ops, e.now), 0, declaracion) as unknown as EnrollmentForm);
  e.enrollments.set(id, anotar(e, 'enrollments', id, actual?.rev ?? 0, registro) as unknown as Enrollment);
  if (escribeFicha) e.students.set(studentId, anotar(e, 'students', studentId, student?.rev ?? 0, futura));
  return {
    result,
    audit: {
      table: 'enrollments',
      record_id: id,
      summary: `accion=${r.accion} anio=${anio} estado=${from ?? 'nueva'}>${status} estudiante=${studentId}${escribeFicha ? ' ficha=actualizada' : ''}${declaracion ? ` declaracion=v${version}` : ''} rev=${e.rev}`,
    },
  };
}

/** Resultado ya guardado para este `requestId`. Reutilizarlo en otra operación es un error del cliente, no un reintento. */
function buscarSolicitud(e: Estado, r: Solicitud): EnrollmentResult | undefined {
  for (const x of e.enrollments.values()) {
    if (x.anio !== r.anio) continue;
    const m = (x.movimientos ?? []).find((y) => y.requestId === r.requestId);
    if (!m) continue;
    if (m.accion !== r.accion || (r.id && r.id !== x.id) || (r.student_id && r.student_id !== x.student_id)) throw validation('Este requestId ya se usó en otra operación: genere uno nuevo', { field: 'requestId', id: x.id });
    return m.resultado;
  }
  return undefined;
}

function sinSistema(x: Enrollment | undefined): Partial<Enrollment> {
  if (!x) return {};
  const { rev: _r, updated_at: _a, updated_by: _b, deleted_at: _d, movimientos: _m, ...resto } = x;
  return resto;
}

/** RUN: se fija al crear la ficha y después solo cambia con `corregir_run`. */
function planRut(e: Estado, r: Solicitud, student: HeadlessRecord | undefined): Data {
  const norm = normalizarRun(r.rut);
  if (r.accion === 'corregir_run') {
    if (!norm) throw validation('Falta el nuevo RUN (student.rut)', { field: 'rut' });
    if (norm === runVigente(student!)) throw validation('El RUN indicado es el que ya tiene la ficha', { field: 'rut' });
  } else if (student) {
    if (r.rut !== undefined && norm !== runVigente(student)) throw validation('El RUN solo se cambia con corregir_run', { field: 'rut' });
    return {};
  } else if (!norm) throw validation('Falta el RUN o identificador provisorio del estudiante', { field: 'rut' });
  for (const s of e.students.values()) {
    if (s.id !== student?.id && runsDe(s).includes(norm)) throw validation('Ya existe una ficha con ese RUN (actual o anterior): selecciónela en lugar de crear otra', { field: 'rut', studentId: s.id });
  }
  if (!student) return { rut: r.rut, rut_norm: norm };
  const anteriores = [...(Array.isArray(student.rutes_anteriores) ? (student.rutes_anteriores as unknown[]) : []), student.rut || student.rut_norm].map(str).filter((x) => normalizarRun(x) && normalizarRun(x) !== norm);
  return { rut: r.rut, rut_norm: norm, rutes_anteriores: anteriores.filter((x, i) => anteriores.findIndex((y) => normalizarRun(y) === normalizarRun(x)) === i) };
}

function planFicha(r: Solicitud, student: HeadlessRecord | undefined): Data {
  if (!student) {
    for (const k of ['nombres', 'apellido_paterno']) if (!r.ficha[k]) throw validation(`Falta student.${k}`, { field: k });
  }
  const cambios: Data = {};
  for (const [k, v] of Object.entries(r.ficha)) if (v !== (student?.[k] ?? '')) cambios[k] = v;
  if (student) for (const k of ['nombres', 'apellido_paterno']) if (cambios[k] === '') throw validation(`student.${k} no puede quedar vacío`, { field: k });
  // Un contacto parcial completa el guardado: no borra al suplente ni a quien no venga en la solicitud.
  if (r.contacto) {
    const contacto = combinar(obj(student?.contacto), r.contacto);
    if (!igual(contacto, obj(student?.contacto))) cambios.contacto = contacto;
  }
  const [campo] = Object.keys(cambios);
  if (campo && !CON_FICHA.has(r.accion)) throw validation(`${r.accion} no cambia la ficha del estudiante: use corregir`, { field: campo });
  return cambios;
}

function combinar(a: Data, b: Data): Data {
  const out: Data = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') throw validation(`Campo no permitido: ${k}`);
    if (v === undefined) continue;
    if (v === null || v === '') {
      delete out[k];
      continue;
    }
    if (typeof v === 'object' && !Array.isArray(v)) {
      const sub = combinar(obj(a[k]), v as Data);
      if (Object.keys(sub).length) out[k] = sub;
      else delete out[k];
    } else {
      out[k] = v;
    }
  }
  return out;
}

function planCurso(e: Estado, r: Solicitud, actual: Enrollment | undefined, formalizada: boolean): string {
  const antes = actual?.course_id ?? '';
  const course = r.course_id ?? antes;
  if (r.accion === 'asignar' && !r.course_id) throw validation('Falta el curso que se asigna', { field: 'course_id' });
  if (course !== antes && formalizada && r.accion !== 'asignar' && r.accion !== 'reincorporar') throw validation('El curso de una matrícula formalizada solo se cambia con asignar', { field: 'course_id' });
  if (course !== antes && (r.accion === 'anular' || r.accion === 'corregir_run')) throw validation(`${r.accion} no cambia el curso`, { field: 'course_id' });
  // También el que ya traía: al formalizar o reincorporar, el estudiante entra a la nómina de ese curso.
  if (course && (course !== antes || ACTIVA.has(r.accion)) && !cursoVigente(e.courses, course)) throw validation(`El curso ${course} no existe o está inactivo`, { field: 'course_id' });
  return course;
}

function cursoVigente(courses: Map<string, HeadlessRecord>, id: string): boolean {
  const c = courses.get(id);
  return !!c && c.status !== 'inactivo';
}

function planNumero(e: Estado, r: Solicitud, actual: Enrollment | undefined, anio: number): string {
  const antes = actual?.numero ?? '';
  const pedido = r.numero ?? '';
  if (r.accion !== 'formalizar') {
    if (r.numero !== undefined && r.numero !== antes) throw validation(antes ? 'El número de una matrícula formalizada no se cambia' : 'El número se asigna al formalizar', { field: 'numero' });
    return antes;
  }
  if (!pedido) return siguienteNumero(e, anio);
  // Provisional (D-02): el número de una matrícula anulada puede volver a usarse si se escribe expresamente.
  const ocupado = [...e.enrollments.values()].find((x) => x.anio === anio && x.status !== 'anulada' && x.id !== actual?.id && claveNumero(x.numero) === claveNumero(pedido));
  if (ocupado) throw validation(`El número ${pedido} ya está en uso en ${anio}`, { field: 'numero', id: ocupado.id });
  return pedido;
}

function planFechas(e: Estado, r: Solicitud, actual: Enrollment | undefined, formalizada: boolean, student: Data | undefined): Partial<Record<CampoFecha, string>> {
  const out: Partial<Record<CampoFecha, string>> = {};
  const permitidas = FECHAS_DE[r.accion];
  for (const k of FECHAS) {
    const antes = actual?.[k] ?? '';
    const v = r.fechas[k];
    // La fecha de ingreso puede venir solo de la ficha (continuidad): un '' expreso la borra y queda anotado en la matrícula.
    const borraHeredada = k === 'fecha_ingreso' && v === '' && actual?.[k] === undefined && str(obj(student?.matricula).fecha_ingreso) !== '';
    if (v === undefined || (v === antes && !borraHeredada)) continue;
    const etapa = k === 'fecha_envio' || k === 'fecha_ingreso';
    const corregible = r.accion !== 'corregir' || etapa || (v !== '' && (k === 'fecha_matricula' ? formalizada : antes !== ''));
    if (!permitidas.includes(k) || !corregible) throw validation(`${r.accion} no puede cambiar ${k} en este estado`, { field: k });
    out[k] = v;
  }
  const propia = FECHA_DE[r.accion];
  if (propia) out[propia] = r.fecha || hoy(e.now);
  return out;
}

/** Retiro durante `anio - 1` o en enero/febrero de `anio` (antes del inicio escolar): corresponde a quien cursó `anio - 1`. */
function retiroEnTransicion(fechaRetiro: string, anio: number): boolean {
  return fechaRetiro.startsWith(`${anio - 1}-`) || (fechaRetiro >= `${anio}-01-01` && fechaRetiro < `${anio}-03-01`);
}

/** Fecha de ingreso que vale para `m`: la de la matrícula (un `''` expreso la borra) o, si no la trae, la de la ficha. */
const ingresoDe = (s: Data, m: Enrollment): string => m.fecha_ingreso ?? str(obj(s.matricula).fecha_ingreso);

/** Retiro anterior a la matrícula de este año y a su ingreso: el que escribe la propia matrícula no prueba nada de `anio - 1`. */
function retiroPrevio(s: Data, m: Enrollment): boolean {
  const antes = obj(s.matricula);
  const retiro = str(antes.fecha_retiro);
  const ingreso = ingresoDe(s, m);
  return Number(antes.anio) !== m.anio && retiroEnTransicion(retiro, m.anio) && !(ingreso.startsWith(`${m.anio}-`) && retiro >= ingreso);
}

/**
 * Hay prueba específica de que el estudiante cursó `m.anio - 1`. Un ingreso o un historial más antiguos solo prueban que
 * pasó antes por el colegio, no en qué curso estuvo el año anterior.
 */
function evidenciaAnioAnterior(s: Data, m: Enrollment): boolean {
  const antes = obj(s.matricula);
  const historial = Array.isArray(s.historial_cursos) ? (s.historial_cursos as Data[]) : [];
  return (
    Number(s.promoted_year) === m.anio - 1 ||
    Number(antes.anio) === m.anio - 1 ||
    (Number(antes.anio) === m.anio && antes.previo_confirmado === true) ||
    historial.some((h) => Number(h?.anio) === m.anio - 1) ||
    retiroPrevio(s, m)
  );
}

/**
 * Determina si quien se matricula en `m.anio` entra como estudiante nuevo o reingreso sin trayectoria pendiente en
 * `m.anio - 1` (prematrícula, ingreso del mismo año sin evidencia previa, sin curso, o retirado/egresado antes de ese año).
 */
function esNuevoOReingreso(s: Data, m: Enrollment): boolean {
  if (s.status === 'prematricula') return true;
  if (ingresoDe(s, m).startsWith(`${m.anio}-`) && !evidenciaAnioAnterior(s, m)) return true;
  const antes = obj(s.matricula);
  if (Number(antes.anio) === m.anio && str(antes.curso_previo) !== '') return false;
  const curso = str(s.course_id);
  if (s.status === 'retirado' || s.status === 'egresado') {
    const historial = Array.isArray(s.historial_cursos) ? (s.historial_cursos as Data[]) : [];
    const yaEnHistorial = historial.some((h) => Number(h?.anio) === m.anio - 1);
    const fueDeAnioPrevio = !yaEnHistorial && curso !== '' && (Number(antes.anio) === m.anio - 1 || retiroPrevio(s, m) || Number(s.promoted_year) === m.anio - 1);
    return !fueDeAnioPrevio;
  }
  return curso === '';
}

/**
 * Curso de `m.anio - 1` antes de que la matrícula de `m.anio` mueva al estudiante. Si no existe el libro anual de
 * `m.anio - 1`, no se infiere curso previo ni historial.
 */
function cursoPrevioDe(s: Data, m: Enrollment, hayAnioAnterior: boolean): string {
  if (!hayAnioAnterior || s.promoted_year === m.anio || esNuevoOReingreso(s, m)) return '';
  const antes = obj(s.matricula);
  // Con una matrícula de este año ya aplicada, `course_id` es el curso de este año y no el anterior.
  if (Number(antes.anio) === m.anio && (str(antes.curso_previo) || str(antes.enrollment_id))) return str(antes.curso_previo);
  return str(s.course_id);
}

/** «1° Básico A» → «1° Básico». */
const sinParalelo = (nombre: string): string => nombre.trim().replace(/(?:\s+|(?<=°))[A-Za-z]$/, '').toLowerCase();

/** La matrícula deja al estudiante en el mismo nivel que `previo`: repite, o la nómina del año nuevo ya se había cargado. */
function mismoNivel(previo: string, m: Enrollment, courses: Map<string, HeadlessRecord>): boolean {
  if (previo === m.course_id) return true;
  const antes = sinParalelo(str(courses.get(previo)?.name));
  return antes !== '' && antes === (sinParalelo(str(courses.get(m.course_id)?.name)) || m.nivel.trim().toLowerCase());
}

/** Continuidad en el mismo nivel sin prueba de `m.anio - 1`: no se escribe historial y se informa para que alguien la confirme. */
function porConfirmar(s: Data, m: Enrollment, courses: Map<string, HeadlessRecord>, hayAnioAnterior: boolean): boolean {
  const previo = cursoPrevioDe(s, m, hayAnioAnterior);
  return previo !== '' && mismoNivel(previo, m, courses) && !evidenciaAnioAnterior(s, m);
}

/** Situación de cierre de `m.anio - 1` para quien estaba retirado/egresado antes de formalizar en `m.anio`. */
function estadoPrevioDe(s: Data, m: Enrollment, previo: string): string {
  if (!previo) return '';
  const antes = obj(s.matricula);
  if (Number(antes.anio) === m.anio && (antes.estado_previo === 'retirado' || antes.estado_previo === 'egresado')) return str(antes.estado_previo);
  if (Number(antes.anio) !== m.anio && (s.status === 'retirado' || s.status === 'egresado')) {
    const retiro = str(antes.fecha_retiro);
    if (retiro >= `${m.anio}-01-01` && retiro < `${m.anio}-03-01`) return '';
    return str(s.status);
  }
  return '';
}

/**
 * Ficha del estudiante después de una acción sobre la matrícula del año activo. Conserva historial, RUN anteriores,
 * nombre social, retiro autorizado y paso de curso. Lo que no está formalizado nunca llega a la nómina.
 */
function reflejar(s: Data, m: Enrollment, accion: EnrollmentAction, from: Enrollment['status'] | undefined, courses: Map<string, HeadlessRecord>, hayAnioAnterior: boolean): Data {
  const previo = cursoPrevioDe(s, m, hayAnioAnterior);
  const confirmado = previo !== '' && evidenciaAnioAnterior(s, m);
  const estadoPrevio = estadoPrevioDe(s, m, previo);
  const transicion = { previo, confirmado, estadoPrevio };
  if (m.status === 'matriculada') {
    if (!ACTIVA.has(accion)) return { ...s, matricula: resumenMatricula(s, m, transicion) };
    const nuevo = s.promoted_year !== m.anio && esNuevoOReingreso(s, m);
    const paso = obj(s.paso_curso);
    return {
      ...s,
      course_id: m.course_id,
      status: 'activo',
      matricula: resumenMatricula(s, m, nuevo ? { previo: '' } : transicion),
      ...(nuevo ? { promoted_year: m.anio, paso_curso: pasoNuevo(m) } : paso.anio === m.anio && paso.accion === 'nuevo' ? { paso_curso: { ...paso, curso_actual: m.course_id } } : {}),
    };
  }
  if (m.status === 'retirada' && accion !== 'retirar') return { ...s, matricula: resumenMatricula(s, m, transicion) };
  // Anular un borrador no toca a quien ya estaba en un curso: esa matrícula nunca llegó a la nómina.
  if (accion === 'retirar' || (accion === 'anular' && (from === 'matriculada' || from === 'retirada'))) {
    let nuevoHistorial: Data[] | undefined;
    const repite = previo !== '' && mismoNivel(previo, m, courses);
    if (previo && (!repite || confirmado)) {
      const historial = Array.isArray(s.historial_cursos) ? (s.historial_cursos as Data[]) : [];
      if (!historial.some((h) => Number(h?.anio) === m.anio - 1)) {
        const situacion = estadoPrevio || (accion === 'retirar' ? (repite ? 'repitente' : 'promovido') : 'retirado');
        nuevoHistorial = [...historial, { anio: m.anio - 1, curso: previo, curso_nombre: str(courses.get(previo)?.name) || previo, situacion }];
      }
    }
    return {
      ...s,
      course_id: '',
      status: 'retirado',
      matricula: resumenMatricula(s, m, transicion),
      ...(nuevoHistorial ? { historial_cursos: nuevoHistorial } : {}),
    };
  }
  return s;
}

const pasoNuevo = (m: Enrollment): Data => ({ anio: m.anio, desde: '', curso_actual: m.course_id, estado: 'activo', accion: 'nuevo' });

/** Metadatos derivados en `students.matricula`. Conserva lo que no viene de aquí (p. ej. `vive_con` o `fecha_ingreso` previa). */
function resumenMatricula(s: Data, m: Enrollment, transicion?: { previo: string; confirmado?: boolean; estadoPrevio?: string }): Data {
  const { curso_previo: previoAntes, previo_confirmado: confAntes, estado_previo: estAntes, fecha_ingreso: ingresoAntes, fecha_retiro: _f, fecha_reincorporacion: _g, procedencia: _p, ...antes } = obj(s.matricula);
  const previo = transicion ? transicion.previo : Number(antes.anio) === m.anio ? str(previoAntes) : '';
  const confirmado = previo ? (transicion ? !!transicion.confirmado : Number(antes.anio) === m.anio && confAntes === true) : false;
  const estadoPrevio = previo ? (transicion ? str(transicion.estadoPrevio) : Number(antes.anio) === m.anio ? str(estAntes) : '') : '';
  const fechaIngreso = m.fecha_ingreso !== undefined ? m.fecha_ingreso : str(ingresoAntes);
  return {
    ...antes,
    enrollment_id: m.id,
    anio: m.anio,
    numero: m.numero,
    nivel: m.nivel,
    estado: m.status === 'matriculada' ? 'Matriculado' : m.status === 'retirada' ? 'Retirado' : 'Anulado',
    fecha_matricula: m.fecha_matricula ?? '',
    ...(fechaIngreso ? { fecha_ingreso: fechaIngreso } : {}),
    ...(m.status === 'retirada' ? { fecha_retiro: m.fecha_retiro ?? '' } : {}),
    ...(m.fecha_reincorporacion ? { fecha_reincorporacion: m.fecha_reincorporacion } : {}),
    ...(m.procedencia ? { procedencia: m.procedencia } : {}),
    ...(previo ? { curso_previo: previo } : {}),
    ...(confirmado ? { previo_confirmado: true } : {}),
    ...(estadoPrevio ? { estado_previo: estadoPrevio } : {}),
  };
}

// ───────────── Activación del año ─────────────

/** Ficha con la matrícula del año recién activado, o `null` si ya la tenía. `repite`: una persona confirmó que cursó ese nivel el año anterior. */
function activar(s: HeadlessRecord, m: Enrollment, courses: Map<string, HeadlessRecord>, hayAnioAnterior: boolean, repite = false): Data | null {
  const datos = obj(s.matricula);
  const alDia = datos.enrollment_id === m.id && s.status === 'activo' && s.course_id === m.course_id;
  const destino = { course_id: m.course_id, status: 'activo', matricula: resumenMatricula(s, m, { previo: '' }) };
  // Ya había pasado a este año: solo se pone al día su curso y matrícula.
  if (s.promoted_year === m.anio) return alDia ? null : { ...s, ...destino };
  if (esNuevoOReingreso(s, m)) return { ...s, ...destino, promoted_year: m.anio, paso_curso: pasoNuevo(m) };
  const previo = cursoPrevioDe(s, m, hayAnioAnterior);
  if (!previo) return alDia ? null : { ...s, ...destino };
  const estadoPrevio = estadoPrevioDe(s, m, previo);
  if (!repite && porConfirmar(s, m, courses, hayAnioAnterior)) return alDia ? null : { ...s, ...destino, matricula: resumenMatricula(s, m, { previo, estadoPrevio }) };

  const estadoOrigen = estadoPrevio || (Number(datos.anio) === m.anio && s.status === 'retirado' ? 'activo' : str(s.status));
  const origen = { ...s, course_id: previo, status: estadoOrigen };
  const desde = previo;
  const paso = applyDecision(origen, { accion: mismoNivel(previo, m, courses) ? 'repite' : 'promueve', destino: m.course_id }, m.anio, courses);
  const historial = Array.isArray(s.historial_cursos) ? (s.historial_cursos as Data[]) : [];
  const existente = historial.find((h) => Number(h?.anio) === m.anio - 1 && h?.curso === desde);
  if (existente && !(Number(datos.anio) === m.anio && !estadoPrevio && existente.situacion === 'retirado')) paso.historial_cursos = historial;
  else if (!existente && (estadoOrigen === 'retirado' || estadoOrigen === 'egresado')) {
    paso.historial_cursos = (paso.historial_cursos as Data[]).map((h, i, l) => (i === l.length - 1 ? { ...h, situacion: estadoOrigen } : h));
  }
  return { ...paso, ...destino };
}

// ───────────── Acciones ─────────────

export function enrollmentActions(): Record<string, ActionDef> {
  const auditar = (ctx: ActionContext, u: SessionClaims, action: string, items: Pick<AuditItem, 'table' | 'record_id' | 'summary'>[]) => {
    if (items.length) ctx.audit(items.map((x) => ({ user_id: u.sub, email: u.email, role: u.role, action, ...x })));
  };

  return {
    /** `{ anio }`: matrículas del año y todas las identidades, también las que no tienen matrícula ese año. */
    'enrollment.list': {
      handler(ctx) {
        exigir(ctx.user, ENROLLMENT_OPERATION_PERM['enrollment.list']);
        const anio = entero(ctx.payload.anio, 'anio', 2000, 2100);
        const { rev, filas } = leer(ctx.openBook('DB_CORE'), ['students', 'enrollments'], (table, col) => table !== 'enrollments' || col('anio') === anio);
        const data: EnrollmentListResult = { enrollments: filas.enrollments as unknown as Enrollment[], students: filas.students!.map(identidad) };
        return { ok: true, rev, data };
      },
    },

    /** `{ id }`: la matrícula, sus declaraciones (de la primera a la última) y la identidad. */
    'enrollment.get': {
      handler(ctx) {
        exigir(ctx.user, ENROLLMENT_OPERATION_PERM['enrollment.get']);
        const id = texto(ctx.payload.id, 'id', 140, true);
        const book = ctx.openBook('DB_CORE');
        const { rev, filas } = leer(book, ['enrollments', 'enrollment_forms'], (table, col) => col(table === 'enrollments' ? 'id' : 'enrollment_id') === id);
        const enrollment = filas.enrollments![0] as unknown as Enrollment | undefined;
        if (!enrollment) throw validation('La matrícula indicada no existe', { id });
        const student = book.readByIds('students', [enrollment.student_id]).get(enrollment.student_id);
        if (!student) throw validation('La ficha del estudiante de esta matrícula no existe', { id });
        const forms = (filas.enrollment_forms as unknown as EnrollmentForm[]).sort((a, b) => a.version - b.version);
        const data: EnrollmentDetailResult = { enrollment, forms, student: identidad(student) };
        return { ok: true, rev, data };
      },
    },

    /** `EnrollmentRequest` → `EnrollmentResult`. Repetir el mismo `requestId` devuelve el resultado guardado. */
    'enrollment.save': {
      handler(ctx) {
        const u = exigir(ctx.user, ...Object.values(ENROLLMENT_ACTION_PERM));
        const r = leerSolicitud(ctx.payload, u);
        const { fila, rev } = conBloqueo(ctx, (book) => {
          const e = cargar(ctx, book, u.sub, !!r.form);
          const fila = planificar(e, r, u);
          return { fila, rev: e.ops.size ? escribir(book, [...e.ops.values()], u.sub) : e.rev - 1 };
        });
        if (fila.audit) auditar(ctx, u, 'enrollment.save', [fila.audit]);
        return { ok: true, rev, data: fila.result };
      },
    },

    /**
     * `{ lote, rows }` (hasta 50): cada fila se valida por separado y las que fallan no detienen a las demás. Las válidas se
     * guardan juntas: si esa escritura falla, no queda ninguna y basta reenviar el mismo lote.
     */
    'enrollment.applyBatch': {
      handler(ctx) {
        const u = exigir(ctx.user, ENROLLMENT_OPERATION_PERM['enrollment.applyBatch']);
        const lote = texto(ctx.payload.lote, 'lote', 120, true);
        const rows = ctx.payload.rows;
        if (!Array.isArray(rows) || rows.length === 0 || rows.length > ENROLLMENT_BATCH_MAX) throw validation(`rows debe traer entre 1 y ${ENROLLMENT_BATCH_MAX} filas`, { field: 'rows' });
        const intentar = <T>(fn: () => T): { valor: T } | { error: ApiError } => {
          try {
            return { valor: fn() };
          } catch (err) {
            if (isApiError(err)) return { error: err };
            throw err;
          }
        };
        const leidas = rows.map((raw) => intentar(() => leerSolicitud(raw, u)));
        const { filas, rev } = conBloqueo(ctx, (book) => {
          const e = cargar(ctx, book, u.sub, leidas.some((x) => 'valor' in x && !!x.valor.form));
          const filas = leidas.map((x) => ('error' in x ? x : intentar(() => planificar(e, x.valor, u))));
          return { filas, rev: e.ops.size ? escribir(book, [...e.ops.values()], u.sub) : e.rev - 1 };
        });
        const results = filas.map((x, index): EnrollmentBatchRowOutcome => {
          const requestId = str(obj(rows[index]).requestId);
          if ('valor' in x) return { index, requestId, ok: true, result: x.valor.result };
          const { code, message, details } = x.error;
          return { index, requestId, ok: false, error: { code, message, ...(details ? { details } : {}) } };
        });
        const applied = results.filter((x) => x.ok).length;
        const data: EnrollmentBatchResult = { lote, applied, failed: results.length - applied, results };
        const escritas = filas.flatMap((x) => ('valor' in x && x.valor.audit ? [x.valor.audit] : []));
        auditar(ctx, u, 'enrollment.applyBatch', [
          ...escritas,
          { table: 'enrollments', record_id: '', summary: `lote=${lote} filas=${rows.length} guardadas=${escritas.length} repetidas=${applied - escritas.length} fallidas=${data.failed} rev=${rev}` },
        ]);
        return { ok: true, rev, data };
      },
    },

    /** `{ anio, dryRun?, repiten? }`: al comenzar el año, lleva a `students` las matrículas formalizadas con curso. Se puede repetir. */
    'enrollment.activateYear': {
      handler(ctx) {
        const u = exigir(ctx.user, ENROLLMENT_OPERATION_PERM['enrollment.activateYear'], 'core.year_close');
        const dryRun = ctx.payload.dryRun === true;
        const pedidos = ctx.payload.repiten ?? [];
        if (!Array.isArray(pedidos) || pedidos.some((x) => typeof x !== 'string')) throw validation('repiten debe ser una lista de estudiantes', { field: 'repiten' });
        const repiten = new Set(pedidos as string[]);
        validarAnio(ctx.payload.anio, ctx.activeYear(), false);
        const data = conBloqueo(ctx, (book): EnrollmentActivateYearResult => {
          const anio = validarAnio(ctx.payload.anio, ctx.activeYear(), false);
          const tables = ['students', 'enrollments', 'courses'];
          const delAnio: PreFilter = (table, col) => table !== 'enrollments' || col('anio') === anio;
          let leido = leer(book, tables, delAnio);
          if (leido.sueltas.length && !dryRun) {
            darDeBaja(book, leido.sueltas, u.sub);
            leido = leer(book, tables, delAnio);
          }
          const students = new Map(leido.filas.students!.map((s) => [s.id, s]));
          const courses = new Map(leido.filas.courses!.map((c) => [c.id, c]));
          const ops: MutateOp[] = [];
          let alreadyActive = 0;
          let skipped = 0;
          const revisar: string[] = [];
          const hayAnioAnterior = tieneAnioAnterior(ctx, anio);
          for (const m of leido.filas.enrollments as unknown as Enrollment[]) {
            const s = students.get(m.student_id);
            if (m.status !== 'matriculada' || !s || !cursoVigente(courses, m.course_id)) {
              skipped++;
              continue;
            }
            if (!repiten.has(s.id) && porConfirmar(s, m, courses, hayAnioAnterior)) revisar.push(s.id);
            const data = activar(s, m, courses, hayAnioAnterior, repiten.has(s.id));
            if (data) ops.push({ table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data });
            else alreadyActive++;
          }
          let rev = leido.rev;
          if (!dryRun) for (let i = 0; i < ops.length; i += ENGINE_LIMITS.maxOpsPerBatch) rev = escribir(book, ops.slice(i, i + ENGINE_LIMITS.maxOpsPerBatch), u.sub);
          return { anio, activated: ops.length, alreadyActive, skipped, porConfirmar: revisar, rev };
        });
        if (!dryRun && data.activated) auditar(ctx, u, 'enrollment.activateYear', [{ table: 'students', record_id: '', summary: `anio=${data.anio} activados=${data.activated} ya_activos=${data.alreadyActive} omitidos=${data.skipped} por_confirmar=${data.porConfirmar.length} rev=${data.rev}` }]);
        return { ok: true, rev: data.rev, data };
      },
    },
  };
}
