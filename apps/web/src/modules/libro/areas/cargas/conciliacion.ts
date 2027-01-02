/**
 * Conciliación de la matrícula anual (V3.1 D, docs/15c §4.5): de la vista previa (`matriculaAnual.ts`) y de lo que una persona
 * decide en cada fila salen las solicitudes de `enrollment.applyBatch`. Sin React ni red propia.
 *
 * Tres reglas sostienen todo lo demás:
 * - Una celda vacía se omite: aquí nunca se arma un `''` ni un `null`, que en el servidor significan borrar.
 * - El `requestId` sale del lote, la fila y lo aprobado: reenviar lo mismo nunca escribe dos veces.
 * - Se envían las revisiones que la persona vio al aprobar. Si otro corrigió la ficha después, el servidor responde 409.
 */
import {
  ENROLLMENT_ACTION_PERM,
  ENROLLMENT_BATCH_MAX,
  esFechaIso,
  esTransicionValida,
  type EnrollmentAction,
  type EnrollmentBatchRequest,
  type EnrollmentBatchResult,
  type EnrollmentDetailResult,
  type EnrollmentForm,
  type EnrollmentRequest,
  type EnrollmentResult,
  type EnrollmentSource,
  type EnrollmentStudentRecord,
} from '../../../../../../../backends/shared/enrollment';
import { chunks } from '../../../../lib/csv';
import { aCsv, campoLabel } from '../../../../lib/libroCargas';
import { runFormato, runNorm, runValido, txt, type HojaLeida } from '../../../../lib/libroPlanillas';
import { claveFila, MENSAJES, type DiferenciaCampo, type Enrollment, type EnrollmentStatus, type FilaAnual } from '../../../../lib/matriculaAnual';
import type { Rec } from '../../../../lib/sync';
import { datosDeclaracion, fichaDesde, huella, objeto, ultimaVersion, type FichaForm, type PersonaFicha, type QuienFicha } from '../../../secretaria/matricula';

// ---------- Lote y solicitudes estables ----------

/** Resumen corto y estable de un texto (106 bits, sin uso criptográfico). */
export function resumen(t: string): string {
  const mitad = (semilla: number): string => {
    let a = 0xdeadbeef ^ semilla;
    let b = 0x41c6ce57 ^ semilla;
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0');
  };
  return mitad(0) + mitad(0x9e3779b9);
}

/** El mismo archivo para el mismo año es siempre el mismo lote, aunque se cargue otro día. */
export const loteDe = (hojas: HojaLeida[], anio: number): string => `mat-${anio}-${resumen(JSON.stringify(hojas.map((h) => [h.name, h.rows]).sort(([a], [b]) => (String(a) < String(b) ? -1 : 1))))}`;
/** Clave de una fila para guardar su decisión: no deja el nombre de la hoja a la vista. */
export const claveGuardada = (f: { hoja: string; fila: number }): string => resumen(claveFila(f));

const corto = (v: string, max: number) => v.trim().slice(0, max).trim();
const origenDe = (lote: string, f: FilaAnual): EnrollmentSource => ({ lote, hoja: corto(f.hoja, 120), fila: f.fila, estadoOriginal: corto(f.estadoOriginal, 120), ...(f.modificacion ? { modificacion: corto(f.modificacion, 40) } : {}) });

// ---------- Decisiones ----------

export interface Paso {
  accion: EnrollmentAction;
  requestId: string;
  ok?: EnrollmentResult;
}
/** Lo que se guarda de una fila: identificadores internos, nombres de campos y revisiones. Ningún dato del archivo ni de la ficha. */
export interface Decision {
  tipo: 'vincular' | 'alta' | 'omitir';
  student_id: string;
  /** Diferencias aprobadas, por nombre de campo. */
  campos: string[];
  /** Fecha de la acción que el archivo no trae y escribió la persona. */
  fecha: string;
  /** Revisiones vigentes al aprobar. */
  rev: number;
  studentRev: number;
  pasos: Paso[];
  error?: { code: string; message: string };
}
/** Lo que se está eligiendo en pantalla, antes de aprobar. */
export type Eleccion = Pick<Decision, 'tipo' | 'student_id' | 'campos' | 'fecha'>;

export interface Entorno {
  anio: number;
  lote: string;
  puede: (permiso: string) => boolean;
  estudiantes: Map<string, Rec>;
  /** Matrículas vigentes del año. */
  matriculas: Map<string, Enrollment>;
  /** Estudiantes cuya matrícula del año se anuló y que no tienen otra vigente → última anulada y su revisión. */
  anuladas: Map<string, string>;
}
/** Matrículas del año tal como las usa la conciliación. */
export function matriculasDe(todas: Enrollment[]): Pick<Entorno, 'matriculas' | 'anuladas'> {
  const vigentes = todas.filter((m) => m.status !== 'anulada' && !m.deleted_at);
  const con = new Set(vigentes.map((m) => m.student_id));
  return { matriculas: new Map(vigentes.map((m) => [m.id, m])), anuladas: new Map([...todas].sort((a, b) => a.rev - b.rev).filter((m) => m.status === 'anulada' && !con.has(m.student_id)).map((m) => [m.student_id, `${m.id}.${m.rev}`])) };
}

/** Conflictos del propio archivo: nadie puede saber cuál es el dato correcto, así que solo cabe corregirlo u omitir la fila. */
const DEL_ARCHIVO = new Set(['anio_distinto', 'anio_ilegible', 'columnas_contradictorias', 'estado_no_reconocido', 'fecha_ilegible', 'matriculas_multiples', 'nivel_contradictorio', 'nivel_no_reconocido', 'numero_ocupado', 'reincorporacion_contradictoria', 'retiro_contradictorio', 'sin_identidad']);
export const soloOmitir = (f: FilaAnual): string[] => f.conflictos.filter((c) => DEL_ARCHIVO.has(c));

const AVANCE: Record<EnrollmentStatus, number> = { pendiente: 0, borrador: 1, enviada: 2, matriculada: 3, retirada: 4, anulada: 5 };
/** Un estado en curso conserva su etapa: solo «Matriculada» formaliza. */
const ACCION_DE: Partial<Record<EnrollmentStatus, EnrollmentAction>> = { pendiente: 'registrar_pendiente', borrador: 'guardar', enviada: 'enviar', matriculada: 'formalizar' };
const formalizada = (m: Enrollment | undefined) => m?.status === 'matriculada' || m?.status === 'retirada';
const matriculaDe = (f: FilaAnual, e: Entorno) => (f.id ? e.matriculas.get(f.id) : undefined);

/** Movimiento que llevaría la matrícula de la plataforma al estado del archivo; vacío si no avanza. */
function movimiento(f: FilaAnual, m: Enrollment): EnrollmentAction | '' {
  if (f.conflictos.includes('estado_distinto') || m.status === f.status) return '';
  if (m.status === 'matriculada') return f.status === 'retirada' ? 'retirar' : '';
  if (m.status === 'retirada') return f.status === 'matriculada' ? 'reincorporar' : '';
  const a = ACCION_DE[f.status];
  return a && AVANCE[f.status] > AVANCE[m.status] && esTransicionValida(m.status, a) ? a : '';
}

const DE_FICHA = /^(?:nombres|apellido_paterno|apellido_materno|fecha_nacimiento|sexo|direccion|comuna|contacto\..+)$/;
const SOLO_DECLARACION = new Set(['matricula.vive_con', 'retiro.autorizados']);

/** Por qué una diferencia no se puede aprobar aquí; vacío si se puede. */
export function impedimento(d: DiferenciaCampo, f: FilaAnual, m: Enrollment | undefined): string {
  const { campo } = d;
  if (d.origen_vacio) return 'El archivo viene vacío: se conserva lo guardado';
  if (DE_FICHA.test(campo) || SOLO_DECLARACION.has(campo) || campo === 'matricula.fecha_ingreso') return '';
  if (!m) return 'No se guarda desde aquí';
  const mov = movimiento(f, m);
  switch (campo) {
    case 'status':
      return mov ? '' : 'Se conserva el estado de la plataforma';
    case 'nivel':
    case 'procedencia':
    case 'fecha_envio':
    case 'fecha_ingreso':
      return '';
    case 'course_id':
      return mov === 'retirar' ? 'Se retira: el curso no se cambia' : m.status === 'retirada' && mov !== 'reincorporar' ? 'Está retirada en la plataforma' : '';
    case 'numero':
      return m.numero ? 'El número de una matrícula no se cambia' : mov === 'formalizar' ? 'Se guarda al formalizar' : 'El número se asigna al formalizar';
    case 'fecha_matricula':
      return formalizada(m) ? '' : mov === 'formalizar' ? 'Se guarda al formalizar' : 'La fecha se registra al formalizar';
    case 'fecha_retiro':
      return mov === 'retirar' ? 'Se guarda con el retiro' : m.fecha_retiro ? '' : 'No hay un retiro registrado';
    case 'fecha_reincorporacion':
      return mov === 'reincorporar' ? 'Se guarda con la reincorporación' : m.fecha_reincorporacion ? '' : 'No hay una reincorporación registrada';
    default:
      return 'No se guarda desde aquí';
  }
}
export const aprobables = (f: FilaAnual, e: Entorno): DiferenciaCampo[] => f.diferencias.filter((d) => !impedimento(d, f, matriculaDe(f, e)));
const INGRESO = new Set(['fecha_ingreso', 'matricula.fecha_ingreso']);
/**
 * La ficha ya tiene un curso (o lo tenía antes de retirar o anular la matrícula de este año) y el archivo dice que ingresó en el año de la matrícula. Muchas planillas repiten ahí el inicio
 * de clases: guardarla haría pasar por matrícula nueva a quien continúa, y saldría de su curso del año anterior.
 */
export function ingresoDudoso(f: FilaAnual, e: Entorno): boolean {
  const s = e.estudiantes.get(f.student_id);
  if (!s || !f.fecha_ingreso.startsWith(`${e.anio}-`) || !aprobables(f, e).some((d) => INGRESO.has(d.campo))) return false;
  const paso = objeto(s.paso_curso);
  if (paso.anio === e.anio) return paso.accion !== 'nuevo';
  const o = objeto(objeto(s.matricula).origen);
  return !!(s.course_id || (o.anio === e.anio && o.status !== 'prematricula' && o.course_id));
}
/** Se propone completar lo que falta; cambiar un dato ya guardado, o un ingreso dudoso, lo marca la persona. */
export const propuestos = (f: FilaAnual, e: Entorno): string[] => {
  const dudoso = ingresoDudoso(f, e);
  return aprobables(f, e).filter((d) => (d.campo === 'status' || d.actual === '') && !(dudoso && INGRESO.has(d.campo))).map((d) => d.campo);
};

// ---------- De la decisión a las acciones ----------

type Cuerpo = Omit<EnrollmentRequest, 'requestId' | 'expectedRev' | 'expectedStudentRev' | 'origen'>;

function accionesDe(f: FilaAnual, x: Eleccion, e: Entorno): EnrollmentAction[] {
  const m = x.tipo === 'vincular' ? matriculaDe(f, e) : undefined;
  if (!m) return ACCION_DE[f.status] ? [ACCION_DE[f.status]!] : [];
  const elegidos = aprobables(f, e).map((d) => d.campo).filter((c) => x.campos.includes(c));
  const mov = elegidos.includes('status') ? movimiento(f, m) : '';
  if (mov && !formalizada(m)) return [mov];
  const corrige = elegidos.some((c) => c !== 'status' && !(c === 'course_id' && formalizada(m)));
  const out: EnrollmentAction[] = corrige ? ['corregir'] : [];
  if (mov) out.push(mov);
  else if (m.status === 'matriculada' && elegidos.includes('course_id')) out.push('asignar');
  return out;
}

const fechaDe = (f: FilaAnual, a: EnrollmentAction): string | undefined => (a === 'enviar' ? f.fecha_envio : a === 'formalizar' ? f.fecha_matricula : a === 'retirar' ? f.fecha_retiro : a === 'reincorporar' ? f.fecha_reincorporacion : undefined);
/** Acción cuya fecha no viene en el archivo y debe escribir la persona (no se inventa la de hoy). */
export const faltaFecha = (f: FilaAnual, x: Eleccion, e: Entorno): EnrollmentAction | undefined => accionesDe(f, x, e).find((a) => fechaDe(f, a) === '');

/** Autorizados para retirar que trae la fila, en el orden del archivo. */
function autorizados(f: FilaAnual): FichaForm['autorizados'] {
  const por = new Map<string, Record<string, string>>();
  for (const [k, v] of Object.entries(f.datos)) {
    const r = /^retiro\.autorizados\.(\d+)\.(\w+)$/.exec(k);
    if (r) por.set(r[1]!, { ...por.get(r[1]!), [r[2]!]: v });
  }
  return [...por.entries()].sort(([a], [b]) => Number(a) - Number(b)).map(([, p]) => ({ nombre: p.nombre ?? '', parentesco: p.relacion ?? '', telefono: p.telefono ?? '', run: p.run ?? '' })).filter((p) => p.nombre);
}

/** Datos del archivo que van a la ficha: todos en un alta, solo los aprobados si la ficha ya existe. */
function datosElegidos(f: FilaAnual, x: Eleccion): [string, string][] {
  return Object.entries(f.datos).filter(([k, v]) => v.trim() && (x.tipo === 'alta' || x.campos.includes(k)));
}

function fichaEntrada(f: FilaAnual, x: Eleccion): NonNullable<EnrollmentRequest['student']> | undefined {
  const out: Record<string, unknown> = {};
  if (x.tipo === 'alta') out.rut = identificador(f);
  for (const [ruta, v] of datosElegidos(f, x)) {
    if (!DE_FICHA.test(ruta)) continue;
    const partes = ruta.split('.');
    let destino = out;
    for (const k of partes.slice(0, -1)) destino = (destino[k] ??= {}) as Record<string, unknown>;
    destino[partes.at(-1)!] = v.trim();
  }
  return Object.keys(out).length ? out : undefined;
}
/** RUN válido o identificador provisorio; vacío si la fila no sirve para crear una ficha. */
export const identificador = (f: FilaAnual): string => (runValido(f.run) ? runFormato(f.run) : f.run ? '' : f.provisorio);

/**
 * Declaración con lo que queda vigente tras aplicar la fila. Parte de la última versión para no perder lo que el archivo no
 * trae. Los datos de salud de la planilla no pasan por aquí: `f.salud` nunca se lee.
 */
function declaracion(f: FilaAnual, x: Eleccion, accion: EnrollmentAction, student: Rec | undefined, m: Enrollment | undefined, previa: EnrollmentForm | undefined): EnrollmentRequest['form'] {
  const base = fichaDesde(student as EnrollmentStudentRecord | undefined, m, previa);
  const ficha = structuredClone(base);
  for (const [ruta, v] of datosElegidos(f, x)) {
    if (ruta === 'direccion' || ruta === 'comuna') ficha[ruta] = v;
    else if (ruta === 'contacto.telefono') ficha.telefono = v;
    else if (ruta === 'contacto.email') ficha.correo = v;
    else if (ruta === 'matricula.vive_con') ficha.vive_con = v;
    const p = /^contacto\.(madre|padre|titular|suplente)\.(\w+)$/.exec(ruta);
    if (p) ficha[p[1] as QuienFicha][(p[2] === 'email' ? 'correo' : p[2]) as keyof PersonaFicha] = v;
    const em = /^contacto\.emergencia(\d*)\.(nombre|parentesco|telefono)$/.exec(ruta);
    if (em) {
      const i = Number(em[1] || 1) - 1;
      while (ficha.emergencias.length <= i) ficha.emergencias.push({ nombre: '', parentesco: '', telefono: '' });
      ficha.emergencias[i]![em[2] as 'nombre'] = v;
    }
  }
  const lista = autorizados(f);
  if (lista.length && (x.tipo === 'alta' || x.campos.includes('retiro.autorizados'))) ficha.autorizados = lista;
  const previos = objeto(previa?.datos);
  const datos = datosDeclaracion(ficha, previos);
  const aporta = previa ? huella(datos) !== huella(datosDeclaracion(base, previos)) : accion !== 'corregir' || x.campos.some((c) => SOLO_DECLARACION.has(c));
  return aporta && Object.keys(datos).length ? { datos, aceptaciones: [...(previa?.aceptaciones ?? [])], documentos: [...(previa?.documentos ?? [])] } : undefined;
}

/** Cuerpo de una acción, solo con lo que esa acción admite y con valores no vacíos. */
function cuerpoDe(f: FilaAnual, x: Eleccion, accion: EnrollmentAction, e: Entorno): Cuerpo {
  const m = x.tipo === 'vincular' ? matriculaDe(f, e) : undefined;
  const out: Cuerpo = { accion, anio: e.anio, ...(m ? { id: m.id } : {}), ...(x.tipo === 'vincular' ? { student_id: x.student_id } : {}) };
  const elegido = (c: string) => x.campos.includes(c);
  const suya = fechaDe(f, accion);
  const fecha = suya === undefined ? undefined : suya || x.fecha;
  // El motivo escrito en la planilla es texto libre y puede traer antecedentes de salud: se completa en Inspectoría.
  if (accion === 'asignar') return { ...out, course_id: f.course_id };
  if (accion === 'retirar') return { ...out, fecha_retiro: fecha!, motivo: 'Retiro informado en la planilla de matrícula' };
  const poner = (k: 'nivel' | 'course_id' | 'procedencia' | 'fecha_envio' | 'fecha_ingreso' | 'fecha_matricula' | 'fecha_retiro' | 'fecha_reincorporacion' | 'numero', vale: boolean, v: string = f[k]) => {
    if (vale && v.trim()) out[k] = v.trim();
  };
  if (accion === 'reincorporar') {
    poner('course_id', elegido('course_id'));
    poner('fecha_reincorporacion', true, fecha);
    return out;
  }
  poner('nivel', !m || elegido('nivel'));
  poner('course_id', (!m || elegido('course_id')) && !formalizada(m));
  poner('procedencia', !m || elegido('procedencia'));
  poner('fecha_envio', accion === 'enviar' || !m || elegido('fecha_envio'), accion === 'enviar' ? fecha : f.fecha_envio);
  // La fecha histórica puede estar solo en la ficha: la del archivo la reemplaza únicamente si se aprobó.
  poner('fecha_ingreso', m ? elegido('fecha_ingreso') : elegido('matricula.fecha_ingreso') || !f.diferencias.some((d) => d.campo === 'matricula.fecha_ingreso'));
  if (accion === 'formalizar') {
    poner('fecha_matricula', true, fecha);
    poner('numero', !m?.numero);
  } else if (accion === 'corregir' && m) {
    const mov = elegido('status') ? movimiento(f, m) : '';
    poner('fecha_matricula', formalizada(m) && elegido('fecha_matricula'));
    poner('fecha_retiro', !!m.fecha_retiro && mov !== 'retirar' && elegido('fecha_retiro'));
    poner('fecha_reincorporacion', !!m.fecha_reincorporacion && mov !== 'reincorporar' && elegido('fecha_reincorporacion'));
  }
  const student = fichaEntrada(f, x);
  if (student) out.student = student;
  return out;
}

/** Incluye las revisiones aprobadas y la matrícula anulada que reemplaza: volver a aprobar después de un cambio ajeno es otra solicitud, no la repetición de la anterior. */
const requestIdDe = (lote: string, f: FilaAnual, cuerpo: Cuerpo, revs: string): string => `cm-${resumen(`${lote}\n${claveFila(f)}`).slice(0, 16)}-${resumen(`${lote}\n${claveFila(f)}\n${revs}\n${huella(cuerpo)}`)}`;

// ---------- Validación y aprobación ----------

/** Lo que impide aprobar la fila con esa elección. `usadas`: fichas e identificadores que ya ocupan otras filas aprobadas. */
export function problemas(f: FilaAnual, x: Eleccion, e: Entorno, usadas: Usadas = NADIE): string[] {
  if (x.tipo === 'omitir') return [];
  const out = soloOmitir(f).map((c) => `${MENSAJES[c]}. Corrija el archivo u omita la fila.`);
  if (out.length) return out;
  const m = x.tipo === 'vincular' ? matriculaDe(f, e) : undefined;
  if (x.tipo === 'vincular') {
    if (!x.student_id || !e.estudiantes.has(x.student_id)) return ['Elija la ficha del estudiante.'];
    if (usadas.fichas.has(x.student_id)) out.push('Otra fila del archivo ya se aprobó para este estudiante.');
  } else {
    const id = identificador(f);
    if (!id) out.push(f.run ? 'El RUN no es válido: corríjalo en el archivo antes de crear la ficha.' : 'Sin RUN ni identificador provisorio no se puede crear una ficha.');
    else if (usadas.ids.has(runNorm(id) || id)) out.push('Otra fila del archivo ya crea a esta persona.');
    if (!f.datos.nombres || !f.datos.apellido_paterno) out.push('Falta el nombre o el apellido paterno.');
    if (f.student_id || f.conflictos.includes('run_ambiguo') || f.conflictos.includes('identidad_ambigua')) out.push('Ese identificador ya está en una ficha: vincule la fila en lugar de crear otra.');
  }
  const acciones = accionesDe(f, x, e);
  if (!acciones.length) out.push(m ? 'No hay cambios marcados para esta fila.' : 'Figura retirada o anulada y no tiene matrícula en la plataforma: no se incorpora.');
  if (acciones.includes('formalizar')) {
    if (!(m ? (x.campos.includes('nivel') && f.nivel) || m.nivel : f.nivel)) out.push('Falta el nivel para formalizar.');
    if (f.numero && usadas.numeros.has(claveNumero(f.numero))) out.push('Otra fila aprobada usa el mismo número de matrícula.');
  }
  if (faltaFecha(f, x, e) && !esFechaIso(x.fecha)) out.push('El archivo no trae la fecha de esta acción: escríbala.');
  if (acciones.some((a) => !e.puede(ENROLLMENT_ACTION_PERM[a]))) out.push('Su perfil no tiene permiso para esta acción de matrícula.');
  return out;
}

const claveNumero = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^0+(?=\d)/, '');
export interface Usadas {
  fichas: Set<string>;
  ids: Set<string>;
  numeros: Set<string>;
}
const NADIE: Usadas = { fichas: new Set(), ids: new Set(), numeros: new Set() };
/** Lo que ocupan las demás filas ya aprobadas o aplicadas. */
export function usadasPor(filas: FilaAnual[], decisiones: Decisiones, menos: FilaAnual): Usadas {
  const out: Usadas = { fichas: new Set(), ids: new Set(), numeros: new Set() };
  for (const f of filas) {
    const d = decisiones[claveGuardada(f)];
    if (!d || d.tipo === 'omitir' || claveFila(f) === claveFila(menos)) continue;
    const ficha = d.pasos.find((p) => p.ok)?.ok?.student_id ?? d.student_id;
    if (ficha) out.fichas.add(ficha);
    if (d.tipo === 'alta') out.ids.add(runNorm(identificador(f)) || identificador(f));
    if (f.numero && d.pasos.some((p) => p.accion === 'formalizar')) out.numeros.add(claveNumero(f.numero));
  }
  return out;
}

export type Decisiones = Record<string, Decision>;

/** Fija lo elegido junto con las revisiones que la persona tiene a la vista. */
export function aprobar(f: FilaAnual, x: Eleccion, e: Entorno): Decision {
  if (x.tipo === 'omitir') return { ...x, student_id: '', campos: [], fecha: '', rev: 0, studentRev: 0, pasos: [] };
  const vincula = x.tipo === 'vincular';
  const revs = vincula ? `${f.expectedRev}.${f.expectedStudentRev}.${e.anuladas.get(x.student_id) ?? ''}` : '';
  return {
    tipo: x.tipo,
    student_id: vincula ? x.student_id : '',
    campos: vincula ? aprobables(f, e).map((d) => d.campo).filter((c) => x.campos.includes(c)) : [],
    fecha: faltaFecha(f, x, e) ? x.fecha : '',
    rev: vincula ? f.expectedRev : 0,
    studentRev: vincula ? f.expectedStudentRev : 0,
    pasos: accionesDe(f, x, e).map((accion) => ({ accion, requestId: requestIdDe(e.lote, f, cuerpoDe(f, x, accion, e), revs) })),
  };
}

// ---------- Estado de cada fila ----------

export type EstadoFila = 'aplicada' | 'lista' | 'omitida' | 'cambio' | 'rechazada' | 'revisar' | 'bloqueada' | 'por_aprobar' | 'al_dia' | 'no_aplica';
export const ESTADO_FILA: Record<EstadoFila, string> = {
  revisar: 'Requiere su decisión',
  bloqueada: 'Corregir en el archivo',
  por_aprobar: 'Por aprobar',
  cambio: 'Cambió en la plataforma',
  rechazada: 'No se pudo aplicar',
  lista: 'Aprobada, sin aplicar',
  aplicada: 'Aplicada',
  omitida: 'Omitida',
  al_dia: 'Sin cambios',
  no_aplica: 'No se incorpora',
};

/** Movimientos que este mismo lote ya dejó en la plataforma, por fila. Permite reanudar aunque no quede nada en el equipo. */
export function aplicadasEn(matriculas: Enrollment[], lote: string): Map<string, { student_id: string; movimientos: Enrollment['movimientos'] }> {
  const out = new Map<string, { student_id: string; movimientos: Enrollment['movimientos'] }>();
  for (const m of matriculas) {
    for (const x of m.movimientos ?? []) {
      if (x.origen?.lote !== lote) continue;
      const k = claveFila(x.origen);
      out.set(k, { student_id: m.student_id, movimientos: [...(out.get(k)?.movimientos ?? []), x] });
    }
  }
  return out;
}
export const propias = (f: FilaAnual, hechas: ReturnType<typeof aplicadasEn>) => hechas.get(claveFila({ hoja: corto(f.hoja, 120), fila: f.fila }));

/** Da por hechos los pasos que el servidor ya registró (p. ej. si la respuesta se perdió). */
export function ponerAlDia(d: Decision, hechos: Enrollment['movimientos'] = []): Decision {
  if (!d.pasos.some((p) => !p.ok && hechos.some((x) => x.requestId === p.requestId))) return d;
  const pasos = d.pasos.map((p) => (p.ok ? p : { ...p, ...(hechos.some((x) => x.requestId === p.requestId) ? { ok: hechos.find((x) => x.requestId === p.requestId)!.resultado } : {}) }));
  const { error: _e, ...resto } = d;
  return pasos.every((p) => p.ok) ? { ...resto, pasos } : { ...d, pasos };
}

const revisionesDe = (d: Decision) => {
  const ultimo = d.pasos.filter((p) => p.ok).at(-1)?.ok;
  return ultimo ? { rev: ultimo.rev, studentRev: ultimo.studentRev } : { rev: d.rev, studentRev: d.studentRev };
};

export function estadoDe(f: FilaAnual, d: Decision | undefined, hecha: boolean, e: Entorno): EstadoFila {
  if (d?.tipo === 'omitir') return 'omitida';
  if (d) {
    if (d.pasos.length && d.pasos.every((p) => p.ok)) return e.anuladas.has(d.pasos[0]!.ok!.student_id) ? 'revisar' : 'aplicada';
    if (d.error) return d.error.code === 'CONFLICT' ? 'cambio' : 'rechazada';
    const v = revisionesDe(d);
    return v.rev === f.expectedRev && v.studentRev === f.expectedStudentRev ? 'lista' : 'cambio';
  }
  // Sin la decisión guardada no se sabe si quedó un paso a medias: si algo todavía difiere, lo revisa una persona.
  if (hecha) return e.anuladas.has(f.student_id) || aprobables(f, e).length ? 'revisar' : 'aplicada';
  if (f.duplicadaDe) return 'no_aplica';
  if (soloOmitir(f).length) return 'bloqueada';
  if (f.conflictos.length) return 'revisar';
  const m = matriculaDe(f, e);
  if (!m) return ACCION_DE[f.status] ? 'por_aprobar' : 'no_aplica';
  return aprobables(f, e).length ? 'por_aprobar' : f.status === 'anulada' || (f.status === 'retirada' && m.status !== 'retirada') ? 'no_aplica' : 'al_dia';
}

/** Aprobación en grupo: solo filas sin conflictos, que no retiran ni reincorporan y sin nada pendiente de escribir. */
export function aprobableEnGrupo(f: FilaAnual, e: Entorno, usadas: Usadas): Eleccion | undefined {
  if (f.conflictos.length || f.resultado === 'reincorporacion' || f.resultado === 'exclusion' || f.resultado === 'conflicto') return undefined;
  const x: Eleccion = { tipo: f.student_id ? 'vincular' : 'alta', student_id: f.student_id, campos: f.student_id ? propuestos(f, e) : [], fecha: '' };
  return problemas(f, x, e, usadas).length ? undefined : x;
}

/** Sin número en el archivo, el servidor asigna el siguiente: podría tomar el de una fila que aún no se decide. */
export const esperaNumero = (f: FilaAnual, d: Decision): boolean => !f.numero && d.pasos.some((p) => p.accion === 'formalizar' && !p.ok);

// ---------- Aplicación ----------

/** Detalles que se piden a la vez. */
const DETALLES = 5;
const EN_DECLARACION = /^(?:direccion|comuna|contacto\..+|matricula\.vive_con|retiro\.autorizados)$/;

export interface PorAplicar {
  f: FilaAnual;
  d: Decision;
}
export interface Servidor {
  lote: (b: EnrollmentBatchRequest) => Promise<EnrollmentBatchResult>;
  detalle: (id: string) => Promise<EnrollmentDetailResult>;
}

/**
 * Aplica las filas aprobadas en lotes. Cada respuesta se entrega a `alAvanzar` antes de seguir, para guardarla. Si la red se
 * corta, lanza el error: las filas sin respuesta conservan su `requestId` y basta con llamar otra vez.
 */
export async function aplicar(filas: PorAplicar[], e: Entorno, servidor: Servidor, alAvanzar: (hechas: PorAplicar[]) => Promise<void> | void, seguir: () => boolean = () => true): Promise<void> {
  // Primero las que traen número, para que uno automático no ocupe el de otra fila.
  let cola = [...filas].sort((a, b) => Number(!a.f.numero) - Number(!b.f.numero));
  while (cola.length) {
    const siguientes: PorAplicar[] = [];
    for (const grupo of chunks(cola, ENROLLMENT_BATCH_MAX)) {
      if (!seguir()) return;
      const rows: EnrollmentRequest[] = [];
      for (const parte of chunks(grupo, DETALLES)) rows.push(...(await Promise.all(parte.map(({ f, d }) => solicitud(f, d, e, servidor)))));
      const { results } = await servidor.lote({ lote: e.lote, rows });
      const hechas = grupo.map(({ f, d }, i): PorAplicar => {
        const r = results.find((x) => x.requestId === rows[i]!.requestId);
        if (!r) return { f, d };
        const { error: _e, ...limpia } = d;
        if (!r.ok) return { f, d: { ...d, error: { code: r.error.code, message: r.error.message } } };
        return { f, d: { ...limpia, pasos: d.pasos.map((p) => (p.requestId === r.requestId ? { ...p, ok: r.result } : p)) } };
      });
      await alAvanzar(hechas);
      hechas.forEach((h, i) => {
        if (!h.d.error && h.d.pasos.some((p) => !p.ok) && h.d.pasos.filter((p) => p.ok).length > grupo[i]!.d.pasos.filter((p) => p.ok).length) siguientes.push(h);
      });
    }
    cola = siguientes;
  }
}

async function solicitud(f: FilaAnual, d: Decision, e: Entorno, servidor: Servidor): Promise<EnrollmentRequest> {
  const paso = d.pasos.find((p) => !p.ok)!;
  const previo = d.pasos.filter((p) => p.ok).at(-1)?.ok;
  const v = revisionesDe(d);
  const req: EnrollmentRequest = { ...cuerpoDe(f, d, paso.accion, e), ...(previo ? { id: previo.id, student_id: previo.student_id } : {}), requestId: paso.requestId, expectedRev: v.rev, expectedStudentRev: v.studentRev, origen: origenDe(e.lote, f) };
  const m = d.tipo === 'vincular' ? matriculaDe(f, e) : undefined;
  if (paso.accion === 'asignar' || paso.accion === 'retirar' || paso.accion === 'reincorporar') return req;
  if (paso.accion === 'corregir' && !d.campos.some((c) => EN_DECLARACION.test(c))) return req;
  // La declaración vigente solo viene en el detalle; sin ella, una versión nueva perdería lo que el archivo no trae.
  const previa = m ? ultimaVersion((await servidor.detalle(m.id)).forms) : undefined;
  const form = declaracion(f, d, paso.accion, d.tipo === 'vincular' ? e.estudiantes.get(d.student_id) : undefined, m, previa);
  return form ? { ...req, form } : req;
}

// ---------- Textos y reporte ----------

const PERSONA: Record<string, string> = { madre: 'Madre', padre: 'Padre', titular: 'Apoderado titular', suplente: 'Apoderado suplente' };
const DATO: Record<string, string> = { nombre: 'nombre', run: 'RUN', telefono: 'teléfono', telefono2: 'segundo teléfono', email: 'correo', parentesco: 'parentesco', direccion: 'dirección', comuna: 'comuna' };
const CAMPO: Record<string, string> = { status: 'Estado', numero: 'N° de matrícula', nivel: 'Nivel', course_id: 'Curso', procedencia: 'Procedencia', colegio_procedencia: 'Colegio de procedencia', fecha_envio: 'Fecha de envío', fecha_matricula: 'Fecha de matrícula', fecha_ingreso: 'Fecha de ingreso', fecha_retiro: 'Fecha de retiro', fecha_reincorporacion: 'Fecha de reincorporación', 'matricula.motivo_retiro': 'Motivo de retiro', 'retiro.autorizados': 'Autorizados para retirar' };
export function etiqueta(campo: string): string {
  if (CAMPO[campo]) return CAMPO[campo];
  const p = /^contacto\.(?:(\w+)\.)?(\w+)$/.exec(campo);
  if (!p) return campoLabel(campo);
  const quien = !p[1] ? 'Estudiante' : (PERSONA[p[1]] ?? `Contacto de emergencia ${p[1].replace(/\D/g, '')}`.trim());
  return `${quien}: ${DATO[p[2]!] ?? p[2]}`;
}

/** Asuntos que la conciliación no resuelve y debe ver otro equipo. Nunca incluye el dato de salud ni de qué columna salió. */
export function pendientes(f: FilaAnual, d: Decision | undefined): string[] {
  const out: string[] = [];
  if (Object.keys(f.salud).length) out.push('Enfermería: el archivo trae datos de salud u observaciones en esta fila');
  if (d?.tipo === 'omitir') return out;
  if (f.advertencias.includes('run_distinto')) out.push('Administración: confirmar el RUN con «Corregir RUN»');
  if (f.advertencias.includes('formalizacion_previa')) out.push('Inspectoría: trae número o fecha de matrícula y no figura matriculada');
  if (Object.keys(f.datos).some((k) => k.startsWith('retiro.autorizados.'))) out.push('Inspectoría: revisar los autorizados para retirar en la ficha');
  return out;
}

const ACCION: Record<EnrollmentAction, string> = { registrar_pendiente: 'Queda pendiente', guardar: 'Queda en borrador', enviar: 'Queda enviada', formalizar: 'Se formaliza', corregir: 'Se corrigen datos', asignar: 'Cambia de curso', retirar: 'Se retira', reincorporar: 'Se reincorpora', anular: 'Se anula', corregir_run: 'Se corrige el RUN' };
export const queHace = (acciones: EnrollmentAction[]): string => acciones.map((a) => ACCION[a]).join(' y después ').replace(/ y después S/g, ' y después s').replace(/ y después C/g, ' y después c');
export const prevista = (f: FilaAnual, x: Eleccion, e: Entorno): string => queHace(accionesDe(f, x, e));

export interface FilaReporte {
  f: FilaAnual;
  d?: Decision | undefined;
  estado: EstadoFila;
  hechos: Enrollment['movimientos'];
}
const DECISION: Record<Decision['tipo'], string> = { vincular: 'Vincular a ficha existente', alta: 'Ficha nueva', omitir: 'Omitir' };

/** Una línea por fila del archivo. Se ubica por hoja y fila: no repite nombres, RUN ni los valores en conflicto. */
export function reporte(filas: FilaReporte[], lote: string): string {
  const celda = (v: string) => v.replace(/[\s\u0000-\u001f]+/g, ' ').trim();
  const rows = filas.map(({ f, d, estado, hechos }) => {
    const ultimo = d?.pasos.filter((p) => p.ok).at(-1)?.ok ?? hechos.at(-1)?.resultado;
    const acciones = d?.pasos.length ? d.pasos.map((p) => p.accion) : hechos.map((x) => x.accion);
    const motivos = [...(d?.error ? [d.error.message] : []), ...(f.duplicadaDe ? [`Repite la hoja ${f.duplicadaDe.hoja}, fila ${f.duplicadaDe.fila}`] : []), ...[...f.conflictos, ...f.advertencias].map((c) => MENSAJES[c] ?? c)];
    const sinAplicar = f.diferencias.filter((x) => !x.origen_vacio && !d?.campos.includes(x.campo)).map((x) => etiqueta(x.campo));
    return [lote, f.hoja, String(f.fila), String(f.anio), f.estadoOriginal, ESTADO_FILA[estado], d ? DECISION[d.tipo] : '', queHace(acciones), ultimo?.status ?? '', ultimo?.numero ?? '', ultimo?.id ?? '', motivos.join(' · '), estado === 'omitida' ? '' : sinAplicar.join(' · '), pendientes(f, d).join(' · ')].map(celda);
  });
  return aCsv([['Lote', 'Hoja', 'Fila', 'Año', 'Estado en el archivo', 'Resultado', 'Decisión', 'Acción', 'Estado en la plataforma', 'N° de matrícula', 'Identificador de matrícula', 'Observaciones', 'Diferencias sin aplicar', 'Pendientes'], ...rows]);
}

/**
 * Fichas para comparar: las revisiones y la identidad salen de `enrollment.list` (recién leída) y se completan con lo que solo
 * está en la ficha sincronizada (autorizados, con quién vive, retiro anterior).
 */
export function fichasParaComparar(lista: EnrollmentStudentRecord[], sincronizadas: Rec[]): Rec[] {
  const por = new Map(sincronizadas.map((s) => [s.id, s]));
  return lista.map((s) => {
    const otra = por.get(s.id);
    return { ...(otra ?? {}), ...s, matricula: { ...objeto(otra?.matricula), ...objeto(s.matricula) } } as Rec;
  });
}
export const nombreArchivo = (f: FilaAnual): string => [f.datos.nombres, f.datos.apellido_paterno, f.datos.apellido_materno].map(txt).filter(Boolean).join(' ');
