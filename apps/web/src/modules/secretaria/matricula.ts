/**
 * Reglas de pantalla de la matrícula anual (V3.1 C1–C5, docs/15c): panel, acciones disponibles, ficha y armado de
 * `enrollment.save`. Lógica pura: sin red ni React. El servidor vuelve a comprobar permisos, estados y revisiones.
 */
import {
  ENROLLMENT_ACTION_PERM,
  ENROLLMENT_ACTIONS,
  esFechaIso,
  esTransicionValida,
  integraNomina,
  type Enrollment,
  type EnrollmentAction,
  type EnrollmentForm,
  type EnrollmentListResult,
  type EnrollmentRequest,
  type EnrollmentStatus,
  type EnrollmentStudentInput,
  type EnrollmentStudentRecord,
} from '../../../../../backends/shared/enrollment';
import { nivelDeNombre } from '../../../../../backends/shared/niveles';
import type { DeclaracionFamiliar, EstadoInvitacion, ResumenInvitacion } from '../../../../../backends/shared/prematricula';
import { runValido } from '../../lib/libroPlanillas';
import { can } from '../../lib/nav';
import type { SessionUser } from '../../lib/session';
import type { Rec } from '../../lib/sync';

type Usuario = Pick<SessionUser, 'role' | 'perms'>;

// ---------- Texto ----------

export const texto = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
export const objeto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arreglo = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const textos = (v: unknown): string[] => arreglo(v).map(texto).filter(Boolean);
const sinTildes = (v: unknown) => texto(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Identificadores y números comparables: sin puntos, guiones ni espacios. */
export const claveId = (v: unknown) => sinTildes(v).replace(/[^a-z0-9]/g, '');

export const ESTADOS: Record<EnrollmentStatus, string> = {
  pendiente: 'Pendiente',
  borrador: 'Borrador',
  enviada: 'Enviada',
  matriculada: 'Matriculada',
  retirada: 'Retirada',
  anulada: 'Anulada',
};
export const TONO_ESTADO: Record<EnrollmentStatus, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = {
  pendiente: 'warn',
  borrador: 'neutral',
  enviada: 'info',
  matriculada: 'ok',
  retirada: 'danger',
  anulada: 'neutral',
};
export const ACCIONES: Record<EnrollmentAction, string> = {
  registrar_pendiente: 'Registrar seguimiento',
  guardar: 'Guardar borrador',
  enviar: 'Marcar como enviada',
  formalizar: 'Formalizar matrícula',
  corregir: 'Guardar corrección',
  asignar: 'Asignar o cambiar curso',
  retirar: 'Retirar o trasladar',
  reincorporar: 'Reincorporar',
  anular: 'Anular matrícula',
  corregir_run: 'Corregir RUN',
};
export const NIVELES = ['Pre-Kínder', 'Kínder', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${n}° Básico`), ...[1, 2, 3, 4].map((n) => `${n}° Medio`)];

/** Nombre que se ve en pantalla (con nombre social si lo hay). */
export function nombreVisible(s: EnrollmentStudentRecord | undefined): string {
  if (!s) return '';
  return [texto(s.nombre_social).trim() || s.nombres, s.apellido_paterno, s.apellido_materno].map(texto).filter(Boolean).join(' ') || s.id;
}
/** Nombre legal: el de los documentos oficiales. */
export const nombreLegal = (s: EnrollmentStudentRecord | undefined): string => (s ? [s.nombres, s.apellido_paterno, s.apellido_materno].map(texto).filter(Boolean).join(' ') : '');

export const identificadores = (s: EnrollmentStudentRecord): string[] => [s.rut, s.rut_norm, ...textos(s.rutes_anteriores)].map(claveId).filter(Boolean);
export const tieneIdentidad = (s: EnrollmentStudentRecord, rut: string): boolean => claveId(rut) !== '' && identificadores(s).includes(claveId(rut));

// ---------- Año ----------

export const aniosPanel = (activo: number): number[] => [activo - 1, activo, activo + 1];
export const soloLectura = (anio: number, activo: number): boolean => anio < activo || anio > activo + 1;

// ---------- C1 · Panel ----------

export interface FiltrosPanel {
  q: string;
  estado: '' | EnrollmentStatus | 'sin_matricula';
  nivel: string;
  /** Id de curso o `sin` (sin letra). */
  curso: string;
  pendientes: boolean;
  sinLetra: boolean;
  nuevos: boolean;
  /** Estudiantes activos hoy que aún no tienen matrícula del año siguiente. */
  sinProceso: boolean;
}
export const SIN_FILTROS: FiltrosPanel = { q: '', estado: '', nivel: '', curso: '', pendientes: false, sinLetra: false, nuevos: false, sinProceso: false };

export interface FilaPanel {
  student: EnrollmentStudentRecord;
  matricula?: Enrollment;
}

export const esPendiente = (e: Enrollment | undefined): boolean => !!e && (e.status === 'pendiente' || e.status === 'borrador' || e.status === 'enviada');
export const esSinLetra = (e: Enrollment | undefined): boolean => !!e && e.status === 'matriculada' && !texto(e.course_id).trim();

/** Estudiante que entra al colegio en el año: prematriculado o marcado como matrícula nueva de ese año. */
export function esNuevo(s: EnrollmentStudentRecord, anio: number): boolean {
  const paso = objeto(s.paso_curso);
  return s.status === 'prematricula' || (paso.accion === 'nuevo' && paso.anio === anio);
}

/** Matrícula del año de cada estudiante: la vigente; si solo hay anuladas, la última anulada. */
export function matriculaDe(enrollments: Enrollment[], studentId: string, anio: number): Enrollment | undefined {
  const suyas = enrollments.filter((e) => e.student_id === studentId && e.anio === anio && !e.deleted_at);
  return suyas.find((e) => e.status !== 'anulada') ?? suyas.at(-1);
}

export function coincideBusqueda(s: EnrollmentStudentRecord, e: Enrollment | undefined, q: string): boolean {
  const palabras = sinTildes(q).split(/\s+/).filter(Boolean);
  if (!palabras.length) return true;
  const nombre = sinTildes(`${texto(s.nombres)} ${texto(s.nombre_social)} ${texto(s.apellido_paterno)} ${texto(s.apellido_materno)}`);
  if (palabras.every((p) => nombre.includes(p))) return true;
  const id = claveId(q);
  return id.length >= 3 && /\d/.test(id) && [...identificadores(s), claveId(e?.numero)].some((x) => x.includes(id));
}

const ordenNivel = (nivel: string | undefined) => {
  const n = nivelDeNombre(nivel ?? '')?.nivel;
  return n === undefined ? 99 : n;
};

/**
 * Filas del panel. Sin búsqueda se ven las matrículas del año; al buscar (o pedir «sin matrícula») aparece todo el padrón
 * histórico, con sus RUN anteriores.
 */
export function filasPanel(datos: EnrollmentListResult, f: FiltrosPanel, anio: number, porContinuar: ReadonlySet<string> = new Set()): FilaPanel[] {
  const porEstudiante = new Map<string, Enrollment[]>();
  for (const e of datos.enrollments) {
    if (e.anio !== anio || e.deleted_at) continue;
    porEstudiante.set(e.student_id, [...(porEstudiante.get(e.student_id) ?? []), e]);
  }
  const filas: FilaPanel[] = [];
  for (const student of datos.students) {
    if (student.deleted_at) continue;
    const suyas = porEstudiante.get(student.id) ?? [];
    const vigente = suyas.find((e) => e.status !== 'anulada');
    const e = f.estado === 'anulada' ? suyas.find((x) => x.status === 'anulada') : (vigente ?? suyas.at(-1));
    if (f.sinProceso && !porContinuar.has(student.id)) continue;
    if (!e && !f.q.trim() && f.estado !== 'sin_matricula' && !f.sinProceso) continue;
    if (!coincideBusqueda(student, e, f.q)) continue;
    if (f.estado === 'sin_matricula' ? !!vigente : f.estado !== '' && e?.status !== f.estado) continue;
    if (f.nivel && e?.nivel !== f.nivel) continue;
    if (f.curso === 'sin' ? !esSinLetra(e) : f.curso !== '' && e?.course_id !== f.curso) continue;
    if (f.pendientes && !esPendiente(e)) continue;
    if (f.sinLetra && !esSinLetra(e)) continue;
    if (f.nuevos && (!e || !esNuevo(student, anio))) continue;
    filas.push({ student, ...(e ? { matricula: e } : {}) });
  }
  return filas.sort((a, b) => ordenNivel(a.matricula?.nivel) - ordenNivel(b.matricula?.nivel) || `${texto(a.student.apellido_paterno)} ${texto(a.student.apellido_materno)} ${texto(a.student.nombres)}`.localeCompare(`${texto(b.student.apellido_paterno)} ${texto(b.student.apellido_materno)} ${texto(b.student.nombres)}`, 'es'));
}

export interface Resumen {
  matriculadas: number;
  pendientes: number;
  sinLetra: number;
  nuevos: number;
  retiradas: number;
}
export function resumenAnio(datos: EnrollmentListResult, anio: number): Resumen {
  const del = datos.enrollments.filter((e) => e.anio === anio && !e.deleted_at);
  const alumnos = new Map(datos.students.map((s) => [s.id, s]));
  return {
    matriculadas: del.filter((e) => e.status === 'matriculada').length,
    pendientes: del.filter(esPendiente).length,
    sinLetra: del.filter(esSinLetra).length,
    nuevos: del.filter((e) => e.status !== 'anulada' && alumnos.has(e.student_id) && esNuevo(alumnos.get(e.student_id)!, anio)).length,
    retiradas: del.filter((e) => e.status === 'retirada').length,
  };
}

// ---------- Coexistencia con el año siguiente ----------

/** Nivel que sigue al de un curso; vacío tras 4° Medio o si el nombre no dice el nivel. Es una sugerencia, no la promoción. */
export function nivelSiguiente(nombreCurso: unknown): string {
  const n = nivelDeNombre(nombreCurso)?.nivel;
  return n === undefined ? '' : (NIVELES[n + 1] ?? '');
}

/** Estudiantes activos hoy, sin contar 4° Medio, que no tienen matrícula vigente en `anio` (el año siguiente). */
export function sinProceso(datos: EnrollmentListResult, cursos: Rec[], anio: number): Set<string> {
  const con = new Set(datos.enrollments.filter((e) => e.anio === anio && !e.deleted_at && e.status !== 'anulada').map((e) => e.student_id));
  const egresan = new Set(cursos.filter((c) => nivelDeNombre(c.name)?.nivel === NIVELES.length - 1).map((c) => c.id));
  return new Set(datos.students.filter((s) => !s.deleted_at && s.status === 'activo' && !!s.course_id && !egresan.has(s.course_id) && !con.has(s.id)).map((s) => s.id));
}

/** Matriculados con curso que la nómina del año activo todavía no refleja. El recuento exacto lo da el servidor. */
export function porActivar(datos: EnrollmentListResult, anio: number): number {
  const alumnos = new Map(datos.students.map((s) => [s.id, s]));
  return datos.enrollments.filter((e) => {
    const s = alumnos.get(e.student_id);
    return !!s && integraNomina(e, anio) && (s.status !== 'activo' || s.course_id !== e.course_id);
  }).length;
}

export function capacidadCurso(curso: Rec): number | null {
  const n = Number(curso.capacity ?? curso.cupos ?? curso.capacidad);
  return Number.isInteger(n) && n > 0 ? n : null;
}
/** Cupos del curso; `null` si el curso no declara capacidad. */
export function vacantesCurso(curso: Rec, enrollments: Enrollment[], anio: number): { capacidad: number; ocupadas: number; libres: number } | null {
  const capacidad = capacidadCurso(curso);
  if (capacidad === null) return null;
  const ocupadas = enrollments.filter((e) => e.course_id === curso.id && integraNomina(e, anio)).length;
  return { capacidad, ocupadas, libres: capacidad - ocupadas };
}

/** Cursos activos del nivel; si el nivel no calza con ninguno (o está vacío), todos los activos. */
export function cursosDeNivel(cursos: Rec[], nivel: string): Rec[] {
  const activos = cursos.filter((c) => c.status !== 'inactivo');
  const n = nivelDeNombre(nivel)?.nivel;
  const suyos = n === undefined ? [] : activos.filter((c) => nivelDeNombre(c.name)?.nivel === n);
  return [...(suyos.length ? suyos : activos)].sort((a, b) => ordenNivel(texto(a.name)) - ordenNivel(texto(b.name)) || texto(a.name).localeCompare(texto(b.name), 'es'));
}

// ---------- Acciones disponibles ----------

/** Acciones que la persona puede pedir: permiso del contrato y transición válida, en un año abierto. */
export function accionesDisponibles(user: Usuario, matricula: Pick<Enrollment, 'status'> | undefined, anio: number, activo: number): EnrollmentAction[] {
  if (soloLectura(anio, activo)) return [];
  return ENROLLMENT_ACTIONS.filter((a) => can(user, ENROLLMENT_ACTION_PERM[a]) && esTransicionValida(matricula?.status, a));
}

/** Acciones que se envían con la ficha completa; el resto son movimientos con su propio formulario. */
export const ACCIONES_FICHA: readonly EnrollmentAction[] = ['registrar_pendiente', 'guardar', 'corregir', 'enviar', 'formalizar'];
export const ACCIONES_MOVIMIENTO: readonly EnrollmentAction[] = ['asignar', 'retirar', 'reincorporar', 'corregir_run', 'anular'];

/** Botones bajo la ficha. En un borrador, «corregir» hace lo mismo que «guardar» y no se repite. */
export const accionesFicha = (acciones: EnrollmentAction[], estado: EnrollmentStatus | undefined): EnrollmentAction[] =>
  acciones.filter((a) => ACCIONES_FICHA.includes(a) && !(a === 'corregir' && estado === 'borrador' && acciones.includes('guardar')));

// ---------- C3 · Ficha ----------

export interface PersonaFicha {
  nombre: string;
  run: string;
  parentesco: string;
  telefono: string;
  telefono2: string;
  correo: string;
  direccion: string;
  comuna: string;
}
export interface ContactoBreve {
  nombre: string;
  parentesco: string;
  telefono: string;
}
export interface Autorizado extends ContactoBreve {
  run: string;
}
export interface FichaForm {
  rut: string;
  nombres: string;
  apellido_paterno: string;
  apellido_materno: string;
  fecha_nacimiento: string;
  sexo: string;
  direccion: string;
  comuna: string;
  telefono: string;
  correo: string;
  vive_con: string;
  madre: PersonaFicha;
  padre: PersonaFicha;
  titular: PersonaFicha;
  suplente: PersonaFicha;
  emergencias: ContactoBreve[];
  autorizados: Autorizado[];
  nivel: string;
  course_id: string;
  numero: string;
  fecha_matricula: string;
  fecha_ingreso: string;
  procedencia: string;
  aceptaciones: string[];
  /** Códigos de `DOCUMENTOS_REQUERIDOS` ya entregados. */
  recibidos: string[];
}

export const PERSONAS = ['titular', 'suplente', 'madre', 'padre'] as const;
export type QuienFicha = (typeof PERSONAS)[number];
export const TITULO_PERSONA: Record<QuienFicha, string> = { titular: 'Apoderado titular', suplente: 'Apoderado suplente', madre: 'Madre', padre: 'Padre' };
const CLAVE_DATOS: Record<QuienFicha, string> = { titular: 'apoderado_titular', suplente: 'apoderado_suplente', madre: 'madre', padre: 'padre' };
const CAMPOS_PERSONA = ['nombre', 'run', 'parentesco', 'telefono', 'telefono2', 'correo', 'direccion', 'comuna'] as const;

export const personaVacia = (): PersonaFicha => ({ nombre: '', run: '', parentesco: '', telefono: '', telefono2: '', correo: '', direccion: '', comuna: '' });

const CLINICO = /salud|diagnost|alerg|medic|enfermedad|clinic|prevision|sangu|discapac|tratamiento|vacuna|psic|psiqu|neurol|fonoaud|^nee$|^pie$/;
/** La ficha de matrícula no lleva datos clínicos (son de Enfermería): quita esas claves, también anidadas. */
export function sinClinicos(v: Record<string, unknown>): Record<string, unknown> {
  const limpio = (x: unknown): unknown => (Array.isArray(x) ? x.map(limpio) : x && typeof x === 'object' ? sinClinicos(x as Record<string, unknown>) : x);
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k]) => !CLINICO.test(sinTildes(k)))
      .map(([k, x]) => [k, limpio(x)]),
  );
}

/** Última versión de la declaración. */
export const ultimaVersion = (forms: EnrollmentForm[]): EnrollmentForm | undefined => forms.filter((f) => !f.deleted_at).reduce<EnrollmentForm | undefined>((a, b) => (!a || b.version > a.version ? b : a), undefined);

function personaDe(declarada: unknown, operativa: unknown): PersonaFicha {
  const d = objeto(declarada);
  const o = objeto(operativa);
  const origen = Object.keys(d).length ? d : o;
  const p = personaVacia();
  for (const k of CAMPOS_PERSONA) p[k] = texto(k === 'correo' ? (origen.correo ?? origen.email) : origen[k]);
  return p;
}
const breveDe = (v: unknown): ContactoBreve => ({ nombre: texto(objeto(v).nombre), parentesco: texto(objeto(v).parentesco ?? objeto(v).relacion), telefono: texto(objeto(v).telefono) });
const autorizadoDe = (v: unknown): Autorizado => ({ ...breveDe(v), run: texto(objeto(v).run) });
const conContenido = (p: object) => Object.values(p).some((x) => texto(x).trim() !== '');

const emergenciasDe = (contacto: Record<string, unknown>): ContactoBreve[] =>
  Object.keys(contacto)
    .filter((k) => /^emergencia\d*$/.test(k))
    .sort()
    .map((k) => breveDe(contacto[k]))
    .filter(conContenido);

/** Solo si tiene formato válido: un dato antiguo mal escrito no debe bloquear el formulario (en la ficha se conserva). */
function ingresoDeFicha(student?: EnrollmentStudentRecord): string {
  const v = texto(objeto(student?.matricula).fecha_ingreso);
  return esFechaIso(v) ? v : '';
}

/** Ficha editable: la declaración vigente del año manda; lo que no trae se toma de la ficha del estudiante. */
export function fichaDesde(student?: EnrollmentStudentRecord, matricula?: Enrollment, form?: EnrollmentForm): FichaForm {
  const d = sinClinicos(objeto(form?.datos));
  const contacto = objeto(student?.contacto);
  const propio = objeto(d.contacto_estudiante);
  return {
    rut: texto(student?.rut),
    nombres: texto(student?.nombres),
    apellido_paterno: texto(student?.apellido_paterno),
    apellido_materno: texto(student?.apellido_materno),
    fecha_nacimiento: texto(student?.fecha_nacimiento),
    sexo: texto(student?.sexo),
    direccion: texto(student?.direccion) || texto(objeto(d.domicilio).direccion),
    comuna: texto(student?.comuna) || texto(objeto(d.domicilio).comuna),
    telefono: texto(propio.telefono ?? contacto.telefono),
    correo: texto(propio.correo ?? contacto.email),
    vive_con: texto(d.vive_con ?? objeto(student?.matricula).vive_con),
    madre: personaDe(d.madre, contacto.madre),
    padre: personaDe(d.padre, contacto.padre),
    titular: personaDe(d.apoderado_titular, contacto.titular),
    suplente: personaDe(d.apoderado_suplente, contacto.suplente),
    emergencias: Array.isArray(d.contactos_emergencia) ? d.contactos_emergencia.map(breveDe) : emergenciasDe(contacto),
    autorizados: arreglo(d.autorizados_retiro ?? objeto(student?.retiro).autorizados).map(autorizadoDe),
    nivel: texto(matricula?.nivel),
    course_id: texto(matricula?.course_id),
    numero: texto(matricula?.numero),
    fecha_matricula: texto(matricula?.fecha_matricula),
    // En continuidad la fecha puede estar solo en la ficha del estudiante: se muestra para no perderla de vista.
    fecha_ingreso: texto(matricula?.fecha_ingreso ?? ingresoDeFicha(student)),
    procedencia: texto(matricula?.procedencia),
    aceptaciones: [...(form?.aceptaciones ?? [])],
    recibidos: textos(d.documentos_recibidos),
  };
}

/** JSON con claves ordenadas: dos objetos con el mismo contenido dan el mismo texto. */
export function huella(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(huella).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.entries(v as Record<string, unknown>)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, x]) => `${JSON.stringify(k)}:${huella(x)}`)
      .join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

const compacto = (p: object): Record<string, string> => Object.fromEntries(Object.entries(p).flatMap(([k, x]) => (texto(x).trim() ? [[k, texto(x).trim()]] : [])));
const filasUtiles = (l: object[]) => l.map(compacto).filter((x) => Object.keys(x).length > 0);

/** `datos` de la nueva versión de la declaración; conserva las claves que esta pantalla no edita. */
export function datosDeclaracion(ficha: FichaForm, previos: Record<string, unknown> = {}): Record<string, unknown> {
  const out = sinClinicos(previos);
  const poner = (k: string, v: unknown) => {
    const vacio = v === '' || (Array.isArray(v) ? v.length === 0 : !!v && typeof v === 'object' && Object.keys(v).length === 0);
    if (vacio) delete out[k];
    else out[k] = v;
  };
  poner('vive_con', ficha.vive_con.trim());
  poner('domicilio', compacto({ direccion: ficha.direccion, comuna: ficha.comuna }));
  poner('contacto_estudiante', compacto({ telefono: ficha.telefono, correo: ficha.correo }));
  for (const q of PERSONAS) poner(CLAVE_DATOS[q], compacto(ficha[q]));
  poner('contactos_emergencia', filasUtiles(ficha.emergencias));
  poner('autorizados_retiro', filasUtiles(ficha.autorizados));
  poner('documentos_recibidos', [...ficha.recibidos]);
  return out;
}

/** Un campo que la persona no tocó no pisa lo que ya está en la ficha operativa. */
const combinar = (mia: string, base: string, actual: string) => (mia !== base ? mia.trim() : actual === '' ? mia.trim() : actual);

/** `students.contacto` resultante: parte de lo existente (con sus claves desconocidas) y aplica solo lo editado. */
export function contactoOperativo(ficha: FichaForm, base: FichaForm, existente: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = { ...existente };
  const campo = (destino: Record<string, unknown>, k: string, mia: string, antes: string) => {
    const v = combinar(mia, antes, texto(destino[k]));
    if (v) destino[k] = v;
    else if (mia !== antes) delete destino[k];
  };
  campo(out, 'telefono', ficha.telefono, base.telefono);
  campo(out, 'email', ficha.correo, base.correo);
  for (const q of PERSONAS) {
    const cambioPersona =
      claveId(base[q].nombre) !== claveId(ficha[q].nombre) ||
      (claveId(base[q].run) !== '' && claveId(ficha[q].run) !== '' && claveId(base[q].run) !== claveId(ficha[q].run)) ||
      (conContenido(base[q]) && !conContenido(ficha[q]));
    // Una declaración aceptada puede nombrar a otra persona que la ficha vigente: sin editarla aquí no se aplica, y nunca se
    // mezclan los datos de ambas.
    const vigente = objeto(out[q]);
    const distinta = (k: 'nombre' | 'run') => claveId(vigente[k]) !== '' && claveId(ficha[q][k]) !== '' && claveId(vigente[k]) !== claveId(ficha[q][k]);
    const esOtra = distinta('nombre') || distinta('run');
    if (esOtra && huella(ficha[q]) === huella(base[q])) continue;
    let persona: Record<string, unknown>;
    if (cambioPersona || esOtra) {
      persona = {};
      for (const k of CAMPOS_PERSONA) {
        const v = ficha[q][k].trim();
        if (v) persona[k === 'correo' ? 'email' : k] = v;
      }
    } else {
      persona = { ...objeto(out[q]) };
      for (const k of CAMPOS_PERSONA) campo(persona, k === 'correo' ? 'email' : k, ficha[q][k], base[q][k]);
      if (ficha[q].correo !== base[q].correo) delete persona.correo;
    }
    if (Object.keys(persona).length) out[q] = persona;
    else delete out[q];
  }
  if (huella(ficha.emergencias) !== huella(base.emergencias) || emergenciasDe(existente).length === 0) {
    const nuevas = filasUtiles(ficha.emergencias);
    if (nuevas.length || huella(ficha.emergencias) !== huella(base.emergencias)) {
      for (const k of Object.keys(out)) if (/^emergencia\d*$/.test(k)) delete out[k];
      nuevas.forEach((p, i) => (out[i ? `emergencia${i + 1}` : 'emergencia'] = p));
    }
  }
  return out;
}

/** Añade `null` explícito para toda clave existente en `antes` que ya no esté en `despues` (el servidor borra con `null`). */
function conBorrados(antes: Record<string, unknown>, despues: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(despues)) {
    const prev = antes[k];
    const ambosObj =
      v && typeof v === 'object' && !Array.isArray(v) && prev && typeof prev === 'object' && !Array.isArray(prev);
    out[k] = ambosObj ? conBorrados(prev as Record<string, unknown>, v as Record<string, unknown>) : v;
  }
  for (const k of Object.keys(antes)) {
    if (!(k in despues)) out[k] = null;
  }
  return out;
}

const CAMPOS_IDENTIDAD = ['nombres', 'apellido_paterno', 'apellido_materno', 'fecha_nacimiento', 'sexo', 'direccion', 'comuna'] as const;

/** Cambios sobre la identidad. El RUN solo viaja en un alta: después se cambia con `corregir_run`. */
export function estudianteEntrada(ficha: FichaForm, base: FichaForm, student?: EnrollmentStudentRecord): EnrollmentStudentInput | undefined {
  const out: EnrollmentStudentInput = {};
  if (!student) {
    out.rut = ficha.rut.trim();
    for (const k of CAMPOS_IDENTIDAD) if (ficha[k].trim()) out[k] = ficha[k].trim();
  } else {
    for (const k of CAMPOS_IDENTIDAD) {
      const v = combinar(ficha[k], base[k], texto(student[k]));
      if (v !== texto(student[k])) out[k] = v;
    }
  }
  const existente = objeto(student?.contacto);
  const contacto = contactoOperativo(ficha, base, existente);
  if (huella(contacto) !== huella(existente)) out.contacto = conBorrados(existente, contacto);
  return Object.keys(out).length ? out : undefined;
}

/**
 * Apoderados que esta solicitud cambia en la ficha de hoy. Titular y suplente son también quienes pueden retirar al
 * estudiante (`lib/libroRetiros.ts`): al preparar el año siguiente, ese efecto inmediato se confirma.
 */
export function cambiosDeRetiro(student: EnrollmentStudentRecord, entrada: EnrollmentStudentInput | undefined): { sale: string; entra: string }[] {
  const nuevo = objeto(entrada?.contacto);
  return (['titular', 'suplente'] as const).flatMap((q) => {
    if (!(q in nuevo)) return [];
    const antes = objeto(objeto(student.contacto)[q]);
    const cambio = objeto(nuevo[q]);
    const [sale, entra] = [texto(antes.nombre), nuevo[q] === null ? '' : texto('nombre' in cambio ? cambio.nombre : antes.nombre)];
    return claveId(sale) === claveId(entra) ? [] : [{ sale, entra }];
  });
}

/** La declaración viaja cuando aporta algo: primera versión con contenido o cambios sobre la vigente. */
export function declaracionEntrada(ficha: FichaForm, base: FichaForm, previo?: EnrollmentForm): EnrollmentRequest['form'] {
  const anterior = objeto(previo?.datos);
  const datosDe = (f: FichaForm) => {
    const datos = datosDeclaracion(f, anterior);
    // La pantalla muestra el domicilio vigente; si nadie lo tocó, el declarado se conserva.
    if (anterior.domicilio && f.direccion === base.direccion && f.comuna === base.comuna) datos.domicilio = anterior.domicilio;
    return datos;
  };
  const datos = datosDe(ficha);
  const hay = Object.keys(datos).length > 0 || ficha.aceptaciones.length > 0;
  const cambia = previo ? huella(datos) !== huella(datosDe(base)) || huella([...ficha.aceptaciones].sort()) !== huella([...base.aceptaciones].sort()) : hay;
  return cambia ? { datos, aceptaciones: [...ficha.aceptaciones], documentos: [...(previo?.documentos ?? [])] } : undefined;
}

/** Cambió la persona que es apoderado titular: hay que revisar sus contactos. */
export function cambioDeTitular(base: FichaForm, ficha: FichaForm): boolean {
  const antes = claveId(base.titular.nombre) || claveId(base.titular.run);
  if (!antes) return false;
  const [a, b] = [base.titular, ficha.titular];
  if (a.run && b.run) return claveId(a.run) !== claveId(b.run);
  return claveId(a.nombre) !== claveId(b.nombre);
}

export function avisoTitular(base: FichaForm, ficha: FichaForm): string {
  if (!cambioDeTitular(base, ficha)) return '';
  const iguales = (['telefono', 'telefono2', 'correo'] as const).filter((k) => ficha.titular[k] && ficha.titular[k] === base.titular[k]);
  const detalle = iguales.length ? ` Siguen los datos del titular anterior en: ${iguales.map((k) => ({ telefono: 'teléfono', telefono2: 'segundo teléfono', correo: 'correo' })[k]).join(', ')}.` : '';
  return `Cambió el apoderado titular: revise teléfonos, correos, contactos de emergencia y autorizados de retiro.${detalle}`;
}

// ---------- C2 · Búsqueda previa al alta ----------

export interface Coincidencia {
  student: EnrollmentStudentRecord;
  motivo: 'identificador' | 'nombre';
}

/** Personas del padrón (incluidas retiradas) que podrían ser la que se va a crear. */
export function coincidencias(students: EnrollmentStudentRecord[], f: Pick<FichaForm, 'rut' | 'nombres' | 'apellido_paterno' | 'fecha_nacimiento'>): Coincidencia[] {
  const primero = (v: unknown) => sinTildes(v).trim().split(/\s+/)[0] ?? '';
  const [nombre, paterno] = [primero(f.nombres), sinTildes(f.apellido_paterno).trim()];
  return students.flatMap((s): Coincidencia[] => {
    if (s.deleted_at) return [];
    if (tieneIdentidad(s, f.rut)) return [{ student: s, motivo: 'identificador' }];
    if (!paterno || sinTildes(s.apellido_paterno).trim() !== paterno) return [];
    const mismoNombre = nombre !== '' && primero(s.nombres) === nombre;
    const mismaFecha = f.fecha_nacimiento !== '' && s.fecha_nacimiento === f.fecha_nacimiento;
    return mismoNombre || mismaFecha ? [{ student: s, motivo: 'nombre' }] : [];
  });
}

// ---------- C4/C5 · Validaciones y solicitud ----------

export type Errores = Record<string, string>;

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Solo se verifica el dígito de lo que tiene forma de RUN; IPE y pasaportes pasan tal cual. */
const runMalEscrito = (v: string) => /^\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]$/.test(v.trim()) && !runValido(v);

export function validarFicha(accion: EnrollmentAction, f: FichaForm, opts: { nuevo: boolean }): Errores {
  const e: Errores = {};
  if (opts.nuevo) {
    if (!f.rut.trim()) e.rut = 'Escriba el RUN o el identificador provisorio.';
    else if (runMalEscrito(f.rut)) e.rut = 'El dígito verificador del RUN no corresponde.';
  }
  if (!f.nombres.trim()) e.nombres = 'Escriba los nombres.';
  if (!f.apellido_paterno.trim()) e.apellido_paterno = 'Escriba el apellido paterno.';
  for (const k of ['fecha_nacimiento', 'fecha_ingreso', 'fecha_matricula'] as const) if (f[k] && !esFechaIso(f[k])) e[k] = 'La fecha no existe o no está completa.';
  if (accion === 'formalizar') {
    if (!f.nivel.trim()) e.nivel = 'Elija el nivel para formalizar.';
    if (!esFechaIso(f.fecha_matricula)) e.fecha_matricula = 'Indique la fecha de matrícula.';
  }
  if (f.correo.trim() && !CORREO.test(f.correo.trim())) e.correo = 'El correo está mal escrito.';
  for (const q of PERSONAS) if (f[q].correo.trim() && !CORREO.test(f[q].correo.trim())) e[`${q}.correo`] = 'El correo está mal escrito.';
  return e;
}

export interface Movimiento {
  nivel: string;
  course_id: string;
  fecha: string;
  motivo: string;
  rut: string;
  /** Solo en `retirar`: un traslado exige decir a dónde o por qué. */
  traslado: boolean;
}
export const movimientoVacio = (fecha: string, nivel = ''): Movimiento => ({ nivel, course_id: '', fecha, motivo: '', rut: '', traslado: false });

export function validarMovimiento(accion: EnrollmentAction, m: Movimiento, ctx: { matricula: Enrollment; student: EnrollmentStudentRecord; students: EnrollmentStudentRecord[] }): Errores {
  const e: Errores = {};
  if (accion === 'asignar') {
    const nivel = m.nivel.trim() || ctx.matricula.nivel;
    if (!m.course_id) e.course_id = 'Elija el curso.';
    else if (m.course_id === ctx.matricula.course_id && nivel === ctx.matricula.nivel) e.course_id = 'Ya está en ese curso y nivel.';
  }
  if (accion === 'retirar' || accion === 'reincorporar') {
    if (!esFechaIso(m.fecha)) e.fecha = 'Indique una fecha válida.';
  }
  if ((accion === 'retirar' && m.traslado) || accion === 'anular' || accion === 'corregir_run') {
    if (!m.motivo.trim()) e.motivo = 'Escriba el motivo.';
  }
  if (accion === 'corregir_run') {
    if (!claveId(m.rut)) e.rut = 'Escriba el RUN o identificador correcto.';
    else if (runMalEscrito(m.rut)) e.rut = 'El dígito verificador del RUN no corresponde.';
    else if (claveId(m.rut) === claveId(ctx.student.rut)) e.rut = 'Es el mismo identificador actual.';
    else if (ctx.students.some((s) => s.id !== ctx.student.id && tieneIdentidad(s, m.rut))) e.rut = 'Ese identificador ya está en la ficha de otra persona.';
  }
  return e;
}

export type SolicitudSinId = Omit<EnrollmentRequest, 'requestId'>;

export interface DatosSolicitud {
  accion: EnrollmentAction;
  anio: number;
  matricula?: Enrollment | undefined;
  student?: EnrollmentStudentRecord | undefined;
  ficha?: FichaForm;
  base?: FichaForm;
  formPrevio?: EnrollmentForm | undefined;
  movimiento?: Movimiento;
  /** Fecha de hoy (`AAAA-MM-DD`), para `fecha_envio`. */
  hoy?: string;
}

/** Arma `enrollment.save` con solo los campos que la acción admite y una sola fecha por acción. */
export function armarSolicitud(d: DatosSolicitud): SolicitudSinId {
  const { accion, matricula, student } = d;
  const req: SolicitudSinId = {
    accion,
    anio: d.anio,
    expectedRev: matricula?.rev ?? 0,
    expectedStudentRev: student?.rev ?? 0,
    ...(matricula ? { id: matricula.id } : {}),
    ...(student ? { student_id: student.id } : {}),
  };
  if (ACCIONES_FICHA.includes(accion)) {
    const { ficha, base } = d;
    if (!ficha || !base) throw new Error('Falta la ficha para armar la solicitud.');
    // Con la matrícula formalizada o retirada, el curso, el nivel y el número no se cambian desde la ficha.
    const fija = matricula?.status === 'matriculada' || matricula?.status === 'retirada';
    if (!fija) {
      if (ficha.nivel || ficha.nivel !== base.nivel) req.nivel = ficha.nivel;
      if (accion === 'formalizar' || ficha.course_id || ficha.course_id !== base.course_id) req.course_id = ficha.course_id;
    }
    if (ficha.procedencia.trim() || ficha.procedencia !== base.procedencia) req.procedencia = ficha.procedencia.trim();
    if (ficha.fecha_ingreso || ficha.fecha_ingreso !== base.fecha_ingreso) req.fecha_ingreso = ficha.fecha_ingreso;
    if (accion === 'formalizar') {
      req.fecha_matricula = ficha.fecha_matricula;
      if (!matricula?.numero && ficha.numero.trim()) req.numero = ficha.numero.trim();
    }
    if (accion === 'corregir' && fija && ficha.fecha_matricula && ficha.fecha_matricula !== base.fecha_matricula) req.fecha_matricula = ficha.fecha_matricula;
    if (accion === 'enviar' && d.hoy) req.fecha_envio = d.hoy;
    const entrada = estudianteEntrada(ficha, base, student);
    if (entrada) req.student = entrada;
    const form = declaracionEntrada(ficha, base, d.formPrevio);
    if (form) req.form = form;
    return req;
  }
  const m = d.movimiento;
  if (!m || !matricula) throw new Error('Falta la matrícula o los datos del movimiento.');
  const motivo = m.motivo.trim();
  if (accion === 'asignar') {
    req.course_id = m.course_id;
    if (m.nivel.trim() && m.nivel.trim() !== matricula.nivel) req.nivel = m.nivel.trim();
  }
  if (accion === 'retirar' || accion === 'reincorporar') req.fecha = m.fecha;
  if (accion === 'retirar' && m.traslado) req.motivo = `Traslado: ${motivo}`;
  else if (motivo) req.motivo = motivo;
  if (accion === 'corregir_run') req.student = { rut: m.rut.trim() };
  return req;
}

// ---------- requestId estable ----------

/**
 * Un `requestId` por intención de envío: el mismo contenido (doble clic o reintento tras un corte) reutiliza el número,
 * aunque se hayan recargado las revisiones; editar el formulario da otro, y un éxito empieza de cero.
 */
export function crearGestorEnvio(nuevoId: () => string) {
  const usados = new Map<string, string>();
  return {
    idPara(solicitud: SolicitudSinId): string {
      const { expectedRev: _r, expectedStudentRev: _s, ...intencion } = solicitud;
      const clave = huella(intencion);
      let id = usados.get(clave);
      if (!id) {
        id = nuevoId();
        usados.set(clave, id);
      }
      return id;
    },
    confirmar(): void {
      usados.clear();
    },
  };
}
export type GestorEnvio = ReturnType<typeof crearGestorEnvio>;

export const nuevoRequestId = (): string => `mat-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

// ---------- Conflicto de edición ----------

const ETIQUETAS: Record<string, string> = {
  rut: 'RUN', nombres: 'Nombres', apellido_paterno: 'Apellido paterno', apellido_materno: 'Apellido materno', fecha_nacimiento: 'Fecha de nacimiento',
  sexo: 'Sexo', direccion: 'Dirección', comuna: 'Comuna', telefono: 'Teléfono', telefono2: 'Segundo teléfono', correo: 'Correo', vive_con: 'Vive con',
  nombre: 'Nombre', run: 'RUN', parentesco: 'Parentesco', emergencias: 'Contactos de emergencia', autorizados: 'Autorizados de retiro', nivel: 'Nivel',
  course_id: 'Curso', numero: 'N° de matrícula', fecha_matricula: 'Fecha de matrícula', fecha_ingreso: 'Fecha de ingreso', procedencia: 'Procedencia',
  aceptaciones: 'Compromisos aceptados', recibidos: 'Documentos entregados',
};

export interface Diferencia {
  campo: string;
  etiqueta: string;
  servidor: string;
  mio: string;
  /** Ambas personas cambiaron el mismo campo: se conserva lo escrito aquí, salvo que se descarte. */
  choque: boolean;
}

const verValor = (v: unknown): string => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : Object.values(objeto(x)).map(texto).filter(Boolean).join(' · '))).join('; ') : texto(v));

/** Fusión de tres vías: lo que la persona no tocó toma el valor del servidor. */
export function fusionarFicha(base: FichaForm, mia: FichaForm, servidor: FichaForm): { ficha: FichaForm; diferencias: Diferencia[] } {
  const diferencias: Diferencia[] = [];
  const unir = (b: unknown, m: unknown, s: unknown, ruta: string[]): unknown => {
    if (m && typeof m === 'object' && !Array.isArray(m)) return Object.fromEntries(Object.keys(m).map((k) => [k, unir(objeto(b)[k], objeto(m)[k], objeto(s)[k], [...ruta, k])]));
    const cambioMio = huella(m) !== huella(b);
    if (huella(s) !== huella(m) && huella(s) !== huella(b)) {
      const [uno, dos] = ruta;
      const etiqueta = dos ? `${TITULO_PERSONA[uno as QuienFicha] ?? uno}: ${ETIQUETAS[dos] ?? dos}` : (ETIQUETAS[uno!] ?? uno!);
      diferencias.push({ campo: ruta.join('.'), etiqueta, servidor: verValor(s), mio: verValor(m), choque: cambioMio });
    }
    return cambioMio ? m : s;
  };
  return { ficha: unir(base, mia, servidor, []) as FichaForm, diferencias };
}

// ---------- Prematrícula familiar (docs/15g) ----------

export const ESTADOS_INVITACION: Record<EstadoInvitacion, string> = { activa: 'Código vigente', vencida: 'Código vencido', revocada: 'Código revocado', bloqueada: 'Código bloqueado por intentos' };

/** Formalizada o retirada: la declaración de la familia ya no se puede aceptar ni devolver. */
export const tramiteCerrado = (m: Enrollment | undefined): boolean => m?.status === 'matriculada' || m?.status === 'retirada';

/** En qué va la prematrícula de un estudiante, en una frase. */
export function situacionPrematricula(i: ResumenInvitacion | undefined, cerrado = false): { label: string; tone: 'neutral' | 'ok' | 'warn' | 'danger' | 'info' } {
  if (!i) return { label: 'Sin invitación', tone: 'neutral' };
  const d = i.declaracion?.estado;
  if (d === 'enviada' && cerrado) return { label: 'Formalizada sin revisar lo declarado', tone: 'neutral' };
  if (d === 'enviada') return { label: 'Por revisar', tone: 'warn' };
  if (d === 'aceptada') return { label: 'Aceptada', tone: 'ok' };
  if (i.estado !== 'activa') return { label: ESTADOS_INVITACION[i.estado], tone: i.estado === 'bloqueada' ? 'danger' : 'neutral' };
  if (d === 'devuelta') return { label: 'Devuelta a la familia', tone: 'info' };
  return d === 'borrador' ? { label: 'La familia la está completando', tone: 'info' } : { label: 'Invitación sin usar', tone: 'neutral' };
}

/**
 * Lo declarado que difiere de lo vigente hoy. Contactos y domicilio se comparan con la ficha del estudiante, que es lo que
 * usa el colegio a diario; con quién vive y los autorizados, con la última declaración de matrícula.
 */
export function comparaDeclaracion(student: EnrollmentStudentRecord, form: EnrollmentForm | undefined, d: Pick<DeclaracionFamiliar, 'datos'>): Diferencia[] {
  const anual = fichaDesde(student, undefined, form);
  const hoy = { ...fichaDesde(student), vive_con: anual.vive_con, autorizados: anual.autorizados };
  const declarada = fichaDesde(undefined, undefined, { datos: d.datos } as unknown as EnrollmentForm);
  const { direccion, comuna, telefono, correo, vive_con, madre, padre, titular, suplente, emergencias, autorizados } = declarada;
  return fusionarFicha(hoy, hoy, { ...hoy, direccion, comuna, telefono, correo, vive_con, madre, padre, titular, suplente, emergencias, autorizados }).diferencias;
}
