/**
 * Contrato compartido de matrícula anual de `API_CORE` (`docs/15c-contrato-matricula.md`).
 *
 * Define estados, acciones, permisos, estructuras de entrada/salida y helpers puros
 * consumidos por `API_CORE`, el frontend y las pruebas unitarias.
 */

export const ENROLLMENT_STATUSES = [
  'pendiente',
  'borrador',
  'enviada',
  'matriculada',
  'retirada',
  'anulada',
] as const;

export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

export const ENROLLMENT_ACTIONS = [
  'registrar_pendiente',
  'guardar',
  'enviar',
  'formalizar',
  'corregir',
  'asignar',
  'retirar',
  'reincorporar',
  'anular',
  'corregir_run',
] as const;

export type EnrollmentAction = (typeof ENROLLMENT_ACTIONS)[number];

export const ENROLLMENT_PERMS = [
  'core.enrollment_read',
  'core.enrollment_edit',
  'core.enrollment_formalize',
  'core.enrollment_cancel',
  'core.enrollment_identity',
  'core.enrollment_export',
] as const;

export type EnrollmentPerm = (typeof ENROLLMENT_PERMS)[number];

/** Permiso requerido para ejecutar cada acción de `enrollment.save`. */
export const ENROLLMENT_ACTION_PERM: Record<EnrollmentAction, EnrollmentPerm> = {
  registrar_pendiente: 'core.enrollment_edit',
  guardar: 'core.enrollment_edit',
  enviar: 'core.enrollment_edit',
  formalizar: 'core.enrollment_formalize',
  corregir: 'core.enrollment_edit',
  asignar: 'core.enrollment_edit',
  retirar: 'core.enrollment_formalize',
  reincorporar: 'core.enrollment_formalize',
  anular: 'core.enrollment_cancel',
  corregir_run: 'core.enrollment_identity',
};

/** Permiso base por operación de API de matrícula (`applyBatch` exige además `core.imports`). */
export const ENROLLMENT_OPERATION_PERM = {
  'enrollment.list': 'core.enrollment_read',
  'enrollment.get': 'core.enrollment_read',
  'enrollment.applyBatch': 'core.imports',
  'enrollment.activateYear': 'core.year_close',
} as const;

/** Límite máximo de filas por lote en `enrollment.applyBatch`. */
export const ENROLLMENT_BATCH_MAX = 50;

/** Formato válido de `requestId` (1 a 80 caracteres alfanuméricos, guion o guion bajo). */
export const ENROLLMENT_REQUEST_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

/** Referencia trazable de origen en importaciones o conciliaciones por lote. */
export interface EnrollmentSource {
  lote: string;
  hoja: string;
  fila: number;
  estadoOriginal: string;
  modificacion?: string;
}

/** Resultado canónico de una operación de escritura sobre matrícula. */
export interface EnrollmentResult {
  id: string;
  student_id: string;
  rev: number;
  studentRev: number;
  numero: string;
  status: EnrollmentStatus;
}

/** Entrada del historial inmutable de movimientos de una matrícula. */
export interface EnrollmentMovement {
  accion: EnrollmentAction;
  fecha: string;
  actor: string;
  motivo?: string;
  requestId: string;
  origen?: EnrollmentSource;
  anterior?: {
    status: EnrollmentStatus;
    course_id: string;
    numero: string;
    version?: number;
  };
  resultado: EnrollmentResult;
}

/** Registro anual de matrícula en `DB_CORE.enrollments` (`enr_*`). */
export interface Enrollment {
  id: string;
  rev: number;
  student_id: string;
  anio: number;
  numero: string;
  nivel: string;
  course_id: string;
  status: EnrollmentStatus;
  fecha_envio?: string;
  fecha_matricula?: string;
  fecha_ingreso?: string;
  fecha_retiro?: string;
  fecha_reincorporacion?: string;
  procedencia?: string;
  movimientos: EnrollmentMovement[];
  updated_at?: number;
  updated_by?: string;
  deleted_at?: number | '';
  schema_v?: number;
}

/** Versión inmutable de declaración de matrícula en `DB_CORE.enrollment_forms` (`enf_*`). */
export interface EnrollmentForm {
  id: string;
  rev: number;
  enrollment_id: string;
  student_id: string;
  anio: number;
  version: number;
  datos: Record<string, unknown>;
  aceptaciones: string[];
  documentos: string[];
  updated_at?: number;
  updated_by?: string;
  deleted_at?: number | '';
  schema_v?: number;
}

/** Datos de identidad y contacto enviados en `enrollment.save` / `enrollment.applyBatch`. */
export interface EnrollmentStudentInput {
  rut?: string;
  nombres?: string;
  apellido_paterno?: string;
  apellido_materno?: string;
  fecha_nacimiento?: string;
  sexo?: string;
  direccion?: string;
  comuna?: string;
  contacto?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Registro de estudiante devuelto por `enrollment.list` y `enrollment.get`. */
export interface EnrollmentStudentRecord extends EnrollmentStudentInput {
  id: string;
  rev: number;
  rut_norm?: string;
  rutes_anteriores?: string[];
  course_id?: string;
  status?: string;
  deleted_at?: number | '';
}

/** Payload de entrada para `enrollment.save` y cada fila de `enrollment.applyBatch`. */
export interface EnrollmentRequest
  extends Partial<
    Pick<
      Enrollment,
      | 'id'
      | 'student_id'
      | 'numero'
      | 'nivel'
      | 'course_id'
      | 'procedencia'
      | 'fecha_envio'
      | 'fecha_matricula'
      | 'fecha_ingreso'
      | 'fecha_retiro'
      | 'fecha_reincorporacion'
    >
  > {
  requestId: string;
  expectedRev: number;
  expectedStudentRev: number;
  anio: number;
  accion: EnrollmentAction;
  student?: EnrollmentStudentInput;
  fecha?: string;
  motivo?: string;
  form?: Pick<EnrollmentForm, 'datos' | 'aceptaciones' | 'documentos'>;
  origen?: EnrollmentSource;
}

/** Salida de `enrollment.list` (incluye identidades históricas aun sin matrícula en el año). */
export interface EnrollmentListResult {
  enrollments: Enrollment[];
  students: EnrollmentStudentRecord[];
  /** Solo si la prematrícula familiar está habilitada para ese año (docs/15g). */
  prematricula?: true;
}

/** Salida de `enrollment.get` con el detalle de la matrícula, sus declaraciones y la identidad. */
export interface EnrollmentDetailResult {
  enrollment: Enrollment;
  forms: EnrollmentForm[];
  student: EnrollmentStudentRecord;
}

/** Entrada de `enrollment.applyBatch` (máximo 50 filas por solicitud). */
export interface EnrollmentBatchRequest {
  lote: string;
  rows: EnrollmentRequest[];
}

/** Detalle de error individual de una fila en `enrollment.applyBatch`. */
export interface EnrollmentBatchRowError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

/** Resultado discriminado por fila en `enrollment.applyBatch` (permite aislar conflictos `409` sin abortar filas válidas). */
export type EnrollmentBatchRowOutcome =
  | { index: number; requestId: string; ok: true; result: EnrollmentResult }
  | { index: number; requestId: string; ok: false; error: EnrollmentBatchRowError };

/** Salida de `enrollment.applyBatch` con resumen de aplicación y resultado individual por fila. */
export interface EnrollmentBatchResult {
  lote: string;
  applied: number;
  failed: number;
  results: EnrollmentBatchRowOutcome[];
}

/** Entrada de `enrollment.activateYear` para traspasar matrículas formalizadas al iniciar un año escolar. */
export interface EnrollmentActivateYearRequest {
  anio: number;
  dryRun?: boolean;
  /** `student_id` confirmados por una persona como repitentes (ver `porConfirmar`). */
  repiten?: string[];
}

/** Salida idempotente de `enrollment.activateYear`. */
export interface EnrollmentActivateYearResult {
  anio: number;
  activated: number;
  /** `student_id` con la matrícula de `anio` retirada antes de comenzar el año: salen de la nómina. */
  retirados: string[];
  alreadyActive: number;
  skipped: number;
  /** `student_id` de quienes siguen en el mismo nivel sin prueba del año anterior: no reciben historial hasta confirmarlos. */
  porConfirmar: string[];
  /** `student_id` con la matrícula ya aplicada cuyo curso o estado se cambió después desde el paso de curso: no se pisan. */
  distintos: string[];
  /**
   * `student_id` que entran como matrícula nueva aunque su ficha ya tenía curso, porque su fecha de ingreso es de `anio` y no
   * consta que cursaran el anterior. Si en realidad continúan, hay que corregir esa fecha antes de activar.
   */
  nuevosConCurso: string[];
  rev: number;
}

/** Contrato tipado de las operaciones de matrícula expuestas por `API_CORE`. */
export interface EnrollmentOperations {
  'enrollment.list': { input: { anio: number }; output: EnrollmentListResult };
  'enrollment.get': { input: { id: string }; output: EnrollmentDetailResult };
  'enrollment.save': { input: EnrollmentRequest; output: EnrollmentResult };
  'enrollment.applyBatch': { input: EnrollmentBatchRequest; output: EnrollmentBatchResult };
  'enrollment.activateYear': { input: EnrollmentActivateYearRequest; output: EnrollmentActivateYearResult };
}

/**
 * Indica si una matrícula integra la nómina diaria vigente de un año escolar:
 * activa (sin baja lógica), correspondiente al año, formalizada (`matriculada`) y con curso asignado.
 */
export function integraNomina(
  e: Pick<Enrollment, 'anio' | 'status' | 'course_id' | 'deleted_at'>,
  anio: number,
): boolean {
  return !e.deleted_at && e.anio === anio && e.status === 'matriculada' && e.course_id.trim() !== '';
}

const VALID_FROM: Record<EnrollmentAction, ReadonlySet<EnrollmentStatus | undefined>> = {
  registrar_pendiente: new Set<EnrollmentStatus | undefined>([undefined]),
  guardar: new Set<EnrollmentStatus | undefined>([undefined, 'pendiente', 'borrador', 'enviada']),
  enviar: new Set<EnrollmentStatus | undefined>([undefined, 'pendiente', 'borrador']),
  formalizar: new Set<EnrollmentStatus | undefined>([undefined, 'pendiente', 'borrador', 'enviada']),
  corregir: new Set<EnrollmentStatus | undefined>(['pendiente', 'borrador', 'enviada', 'matriculada', 'retirada']),
  asignar: new Set<EnrollmentStatus | undefined>(['matriculada']),
  retirar: new Set<EnrollmentStatus | undefined>(['matriculada']),
  reincorporar: new Set<EnrollmentStatus | undefined>(['retirada']),
  anular: new Set<EnrollmentStatus | undefined>(['pendiente', 'borrador', 'enviada', 'matriculada', 'retirada']),
  corregir_run: new Set<EnrollmentStatus | undefined>(['pendiente', 'borrador', 'enviada', 'matriculada', 'retirada']),
};

/** Verifica si una acción de matrícula es válida desde el estado actual (`undefined` para alta inicial). */
export function esTransicionValida(from: EnrollmentStatus | undefined, accion: EnrollmentAction): boolean {
  return VALID_FROM[accion].has(from);
}

/**
 * Calcula el estado resultante al aplicar `accion` sobre `from`.
 * Lanza error si la transición no está permitida por el contrato.
 */
export function estadoResultante(from: EnrollmentStatus | undefined, accion: EnrollmentAction): EnrollmentStatus {
  if (!esTransicionValida(from, accion)) {
    throw new Error(`Transición de matrícula inválida: ${from ?? 'nueva'} -> ${accion}`);
  }
  switch (accion) {
    case 'registrar_pendiente':
      return 'pendiente';
    case 'guardar':
      return 'borrador';
    case 'enviar':
      return 'enviada';
    case 'formalizar':
    case 'reincorporar':
      return 'matriculada';
    case 'retirar':
      return 'retirada';
    case 'anular':
      return 'anulada';
    case 'corregir':
    case 'asignar':
    case 'corregir_run':
      return from as EnrollmentStatus;
  }
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Valida que `v` sea una fecha ISO `YYYY-MM-DD` existente en el calendario real (p. ej. rechaza `2027-02-30`). */
export function esFechaIso(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const m = ISO_DATE_RE.exec(v);
  if (!m) return false;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
}
