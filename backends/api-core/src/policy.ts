/**
 * Política RBAC de API_CORE sobre `DB_CORE` y `DB_GESTION_<AAAA>` (docs/05 §2). Siempre en el servidor.
 *
 * Lectura (`sync`):
 * - Todo funcionario autenticado lee cursos, espacios, variables y la operación diaria de Gestión.
 * - `users`: directorio para todos, sin datos internos (horas, permisos, versión de sesión) salvo `core.users`.
 * - `students`: solo con `libro.view_fichas`, `libro.quick_only`, `libro.attendance_edit`, `core.imports` o admin, y dentro de sus cursos.
 *   Sin `libro.edit_fichas`/`core.imports` no se entregan RUT ni dirección.
 * - `enrollments` y `enrollment_forms`: exclusivos para `core.enrollment_read` o admin en `sync` (docs/15c §3.3).
 * - `enrollment_invites` y `enrollment_declarations` (prematrícula familiar): nadie las recibe por `sync`, tampoco admin;
 *   se consultan con `enrollment.inviteList` y `enrollment.declarationGet` (docs/15g).
 * - `pme_*`: `core.pme_view` o `core.pme_edit`.
 * - `staffing_*` (planificación de dotación: contratos y carga): solo `core.dotacion`.
 * - `plan_*` (plan de trabajo UTP): los mismos permisos que `pme_*`. Además, el perfil Convivencia ve y edita las tareas
 *   de los códigos 36 (Convivencia escolar) y 50 (Consejo Escolar), con las que se arma el Plan de Gestión.
 * - `libro_config` (plantillas, firmantes, metas y normativas del Libro; sin datos de estudiantes): quien usa el Libro.
 * - `student_health` (ficha de salud): completa para enfermería; «qué hacer» para quien ve al estudiante (`health_rules.ts`).
 * - `leave_requests`: las propias, o todas con `core.gestion_edit`. En `absences`, la nota solo al afectado y a gestión.
 *
 * Escritura (`mutate`):
 * - `users` → `core.users`; `students` → `core.imports` o `libro.edit_fichas` (sin `core.imports`/admin no puede alterar campos
 *   derivados de matrícula/promoción/identidad formal); `courses`/`spaces`/`variables` → `core.admin`.
 * - `enrollments` y `enrollment_forms`: bloqueadas en `mutate` y `admin.importBatch` para todos los perfiles (incluso `admin` y `secretaria`);
 *   toda escritura pasa por `enrollment.save` o `enrollment.applyBatch`.
 * - Gestión → `core.gestion_edit`; `pme_*` y `plan_*` → `core.pme_edit`; `staffing_*` → `core.dotacion` (validados en `corePrepareOps`).
 * - `class_suspensions` y los datos del personal (`cumpleanos`, `horas`) se validan en `corePrepareOps`.
 * - `leave_requests` y `space_bookings`: cada funcionario crea y edita solo las suyas; una solicitud propia
 *   solo puede quedar `pendiente` (la resuelve gestión con `leave.resolve`).
 */
import { isApiError, validation } from '../../shared/errors';
import { canon, isEmpty } from '../../shared/fill';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { AccessContext, RouterConfig } from '../../shared/router';
import type { HeadlessRecord, MutateOp, PreFilter, RecordFilter } from '../../shared/sheets_engine';
import { filtrarRetiro, prepareNoticia, prepareStudent } from './student_rules';
import { prepareStaffingAssignment, prepareStaffingSession, prepareStaffingConfig, prepareStaffingTeacher } from './dotacion_rules';
import { canReadHealth, healthAuthorize, healthVisible, prepareHealth } from './health_rules';
import { preparePlanConfig, preparePlanTask } from './plan_rules';
import { coversFor, normBirthday, normHours, prepareSuspension, sameBlock, validateSpaceBookingOverlaps } from './gestion_rules';

const ALL_STAFF_READ = new Set([
  'users',
  'courses',
  'spaces',
  'variables',
  'school_weeks',
  'calendar_events',
  'weekly_matrix',
  'schedule_blocks',
  'absences',
  'leave_requests',
  'space_bookings',
  'class_suspensions',
]);

const WRITE_PERM: Record<string, string[]> = {
  users: ['core.users'],
  students: ['core.imports', 'libro.edit_fichas'],
  courses: ['core.admin'],
  spaces: ['core.admin'],
  variables: ['core.admin'],
  school_weeks: ['core.gestion_edit'],
  calendar_events: ['core.gestion_edit'],
  weekly_matrix: ['core.gestion_edit'],
  schedule_blocks: ['core.gestion_edit'],
  absences: ['core.gestion_edit'],
  class_suspensions: ['core.gestion_edit'],
  pme_projects: ['core.pme_edit'],
  pme_tasks: ['core.pme_edit'],
  plan_config: ['core.pme_edit'],
  plan_tasks: ['core.pme_edit'],
  staffing_config: ['core.dotacion'],
  staffing_teachers: ['core.dotacion'],
  staffing_assignments: ['core.dotacion'],
  staffing_sessions: ['core.dotacion'],
  libro_config: ['libro.edit_fichas'],
  leave_requests: ['core.gestion_edit'],
  space_bookings: ['core.gestion_edit'],
};

/** Códigos del plan de trabajo que forman el Plan de Gestión de la Convivencia. */
export const CODIGOS_CONVIVENCIA: ReadonlySet<string> = new Set(['36', '50']);
const esPlanGestion = (r: Record<string, unknown> | undefined) => CODIGOS_CONVIVENCIA.has(String(r?.codigo ?? ''));

/** Tablas donde, sin el permiso de escritura, cada funcionario opera solo sobre sus filas (`user_id`). */
const OWN_ROWS = new Set(['leave_requests', 'space_bookings']);

const USER_INTERNAL_FIELDS = ['cursos_por_anio', 'horas', 'perms', 'revoked_perms', 'session_ver', 'password_hash', 'salt', 'last_invite_at'];
/** `ficha_matricula`: datos completos de la matrícula (salud, familia, previsión). Solo admin, UTP y quien importa. */
const STUDENT_SENSITIVE_FIELDS = ['rut', 'rut_norm', 'rutes_anteriores', 'direccion', 'ficha_matricula'];
/** De cada contacto, lo que usa el Libro para ubicar a la familia. El RUN, el domicilio y los datos de madre y padre quedan en la matrícula. */
const CONTACTO_LIBRO = ['nombre', 'parentesco', 'relacion', 'telefono', 'telefono2', 'email', 'correo'];
function contactoLibro(r: HeadlessRecord): HeadlessRecord {
  if (!r.contacto || typeof r.contacto !== 'object' || Array.isArray(r.contacto)) return r;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r.contacto)) {
    if (k === 'telefono' || k === 'email') out[k] = v;
    else if (/^(?:titular|suplente|emergencia\d*)$/.test(k)) out[k] = Object.fromEntries(Object.entries(asObj(v)).filter(([c]) => CONTACTO_LIBRO.includes(c)));
  }
  return { ...r, contacto: out };
}
/** Tablas de matrícula anual: bloqueadas en `mutate` y `admin.importBatch` incluso para `admin` y `secretaria`. */
const ENROLLMENT_ONLY_TABLES = new Set(['enrollments', 'enrollment_forms', 'enrollment_invites', 'enrollment_declarations']);
/** Prematrícula familiar: fuera de `sync` para todos los perfiles. */
const SIN_SYNC = new Set(['enrollment_invites', 'enrollment_declarations']);
/** Campos derivados de matrícula, promoción e identidad formal en `students`: protegidos en `mutate` sin `core.imports` ni `admin`. */
const STUDENT_PROTECTED_FIELDS = [
  'promoted_year',
  'paso_curso',
  'historial_cursos',
  'ficha_matricula',
  'rut',
  'rut_norm',
  'rutes_anteriores',
] as const;
/** Subclaves derivadas de `students.matricula`: protegidas siempre en `mutate` sin `core.imports` ni `admin`. */
const MATRICULA_ALWAYS_PROTECTED_KEYS = [
  'enrollment_id',
  'anio',
  'numero',
  'nivel',
  'fecha_matricula',
  'fecha_reincorporacion',
  'procedencia',
  'curso_previo',
  'curso_previo_dudoso',
  'origen',
] as const;
/** Subclaves de `students.matricula` protegidas cuando el estudiante ya tiene una matrícula gestionada en `enrollments`. */
const MATRICULA_MANAGED_PROTECTED_KEYS = ['estado', 'fecha_ingreso', 'fecha_retiro', 'motivo_retiro'] as const;

const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function anyPerm(u: SessionClaims, perms: string[]): boolean {
  return isAdmin(u) || perms.some((p) => hasPerm(u, p));
}

function inScope(u: SessionClaims, courseId: unknown): boolean {
  return u.courses.includes('*') || (typeof courseId === 'string' && u.courses.includes(courseId));
}

/** Para leer fichas de estudiantes también valen los cursos de solo lectura; para editarlas, no. */
const leeFicha = (u: SessionClaims, courseId: unknown) => inScope(u, courseId) || (typeof courseId === 'string' && !!u.readCourses?.includes(courseId));

function canReadStudents(u: SessionClaims): boolean {
  return anyPerm(u, ['libro.view_fichas', 'libro.quick_only', 'libro.attendance_edit', 'core.imports']);
}

const canReadEnrollmentFull = (u: SessionClaims) => anyPerm(u, ['core.enrollment_read']);

interface EnrolledIds {
  active: Set<string>;
  anyYear: Set<string>;
}

/** Lee `enrollments` en modo fail-closed: solo tolera que aún no exista la pestaña `enrollments` (`missingTables`). */
function readEnrolledStudentIds(ctx: AccessContext): EnrolledIds {
  const active = new Set<string>();
  const anyYear = new Set<string>();
  try {
    for (const r of ctx.current('enrollments').values()) {
      if (r.status === 'anulada') continue;
      if (typeof r.student_id !== 'string' || r.student_id.trim() === '') continue;
      anyYear.add(r.student_id);
      if (ctx.activeYear === undefined || Number(r.anio) === ctx.activeYear) active.add(r.student_id);
    }
    return { active, anyYear };
  } catch (err) {
    if (isApiError(err) && Array.isArray(err.details?.missingTables) && err.details.missingTables.includes('enrollments')) {
      return { active, anyYear };
    }
    throw err;
  }
}

function hasEnrollmentId(cur: HeadlessRecord | undefined): boolean {
  const eid = asObj(cur?.matricula).enrollment_id;
  return typeof eid === 'string' && eid.trim() !== '';
}

function isManagedStudent(cur: HeadlessRecord | undefined, getEnrolled: () => EnrolledIds): boolean {
  if (!cur) return false;
  if (hasEnrollmentId(cur) || cur.status === 'prematricula') return true;
  return getEnrolled().active.has(cur.id);
}

function differs(prev: unknown, next: unknown): boolean {
  if (isEmpty(prev) && isEmpty(next)) return false;
  return canon(prev) !== canon(next);
}

function touchesProtectedStudentFields(cur: HeadlessRecord | undefined, data: Record<string, unknown> | undefined, managed: boolean): boolean {
  if (!data) return false;
  for (const field of STUDENT_PROTECTED_FIELDS) {
    if (!(field in data)) continue;
    if (differs(cur?.[field], data[field])) return true;
  }
  if ('matricula' in data) {
    const rawMat = data.matricula;
    if (rawMat !== undefined && rawMat !== null && (typeof rawMat !== 'object' || Array.isArray(rawMat))) return true;
    const prevMat = asObj(cur?.matricula);
    const nextMat = asObj(rawMat);
    const keys = managed ? [...MATRICULA_ALWAYS_PROTECTED_KEYS, ...MATRICULA_MANAGED_PROTECTED_KEYS] : MATRICULA_ALWAYS_PROTECTED_KEYS;
    for (const k of keys) {
      if (differs(prevMat[k], nextMat[k])) return true;
    }
  }
  if (managed) {
    if ('course_id' in data && differs(cur?.course_id ?? '', data.course_id ?? '')) return true;
    if ('status' in data && differs(cur?.status ?? '', data.status ?? '')) return true;
  }
  return false;
}

function canReadTable(u: SessionClaims, table: string): boolean {
  if (SIN_SYNC.has(table)) return false;
  if (ALL_STAFF_READ.has(table)) return true;
  if (table === 'students') return canReadStudents(u);
  if (table === 'enrollments' || table === 'enrollment_forms') return canReadEnrollmentFull(u);
  if (table === 'student_health') return canReadHealth(u);
  if (table.startsWith('plan_') && u.role === 'convivencia') return true;
  if (table.startsWith('pme_') || table.startsWith('plan_')) return anyPerm(u, ['core.pme_view', 'core.pme_edit']);
  if (table.startsWith('staffing_')) return anyPerm(u, ['core.dotacion']);
  if (table === 'libro_config') return anyPerm(u, ['libro.view_fichas', 'libro.course_events', 'libro.create_events', 'libro.attendance_edit']);
  return isAdmin(u);
}

function omit(r: HeadlessRecord, fields: string[]): HeadlessRecord {
  const out = { ...r };
  for (const f of fields) delete out[f];
  return out;
}

/** Pre-filtro sobre columnas índice antes de parsear el payload JSON de cada fila. */
export function corePreFilter(u: SessionClaims): PreFilter | undefined {
  const allCourses = isAdmin(u) || u.courses.includes('*');
  const gestion = anyPerm(u, ['core.gestion_edit']);
  if (allCourses && gestion) return undefined;
  return (table, getCol) => {
    if (table === 'students' && !allCourses) return leeFicha(u, getCol('course_id'));
    if (table === 'leave_requests' && !gestion) return getCol('user_id') === u.sub;
    return true;
  };
}

export function coreRecordFilter(u: SessionClaims, current: AccessContext['current']): RecordFilter {
  const admin = isAdmin(u);
  const gestion = anyPerm(u, ['core.gestion_edit']);
  const userAdmin = anyPerm(u, ['core.users']);
  const planCompleto = anyPerm(u, ['core.pme_view', 'core.pme_edit']);
  const fullStudents = anyPerm(u, ['libro.edit_fichas', 'core.imports']);
  const enrollmentFull = canReadEnrollmentFull(u);
  return (table, r) => {
    switch (table) {
      case 'users':
        return userAdmin || r.id === u.sub ? r : omit(r, USER_INTERNAL_FIELDS);
      case 'students':
        if (!admin && !leeFicha(u, r.course_id)) return null;
        return filtrarRetiro(u, fullStudents ? r : contactoLibro(omit(r, STUDENT_SENSITIVE_FIELDS)));
      case 'enrollments':
      case 'enrollment_forms':
        return enrollmentFull ? r : null;
      case 'enrollment_invites':
      case 'enrollment_declarations':
        return null;
      case 'plan_tasks':
        return planCompleto || esPlanGestion(r) ? r : null;
      case 'student_health':
        return healthVisible(u, r, current);
      case 'leave_requests':
        return gestion || r.user_id === u.sub ? r : null;
      case 'absences':
        return gestion || r.user_id === u.sub ? r : absenceForStaff(u, r);
      default:
        return r;
    }
  };
}

/** Ausencia ajena: todos ven quién falta y quién cubre; el material, solo quien cubre ese bloque ese día. */
function absenceForStaff(u: SessionClaims, r: HeadlessRecord): HeadlessRecord {
  const out = omit(r, ['note']);
  if (coversFor(u, r.replacement_user_id)) return out;
  const covers = Array.isArray(r.block_coverages) ? (r.block_coverages as Record<string, unknown>[]) : [];
  if (covers.length > 0) out.block_coverages = covers.map((c) => (c.material && !coversFor(u, c.user_id) ? { ...c, material: null } : c));
  if (Array.isArray(r.block_materials)) {
    out.block_materials = (r.block_materials as Record<string, unknown>[]).filter((m) => covers.some((c) => coversFor(u, c.user_id) && sameBlock(m, c)));
  }
  return out;
}

function ownRowOpAllowed(u: SessionClaims, table: string, op: MutateOp, current: Map<string, HeadlessRecord>): boolean {
  const cur = current.get(op.id);
  if (op.expectedRev === 0) {
    if (cur) return false;
  } else if (!cur || cur.user_id !== u.sub || cur.rev !== op.expectedRev) {
    // Fila ajena, eliminada o desactualizada: sin permiso (el cliente debe sincronizar).
    return false;
  }
  if (op.op === 'delete') return table === 'space_bookings' || cur?.status === 'pendiente';
  const data = op.data ?? {};
  if (data.user_id !== u.sub) return false;
  if (table === 'leave_requests') {
    if (data.status !== 'pendiente') return false;
    if (cur && cur.status !== 'pendiente') return false;
  }
  return true;
}

export function coreAuthorize(u: SessionClaims, ctx: AccessContext): boolean {
  if (ctx.action === 'sync') return ctx.tables.every((t) => canReadTable(u, t));
  // Una sola lectura por tabla con todos los ids que habrá que comprobar (el lector los recuerda).
  const needed = new Map<string, string[]>();
  for (const op of ctx.ops ?? []) {
    const perms = WRITE_PERM[op.table];
    const byPerm = !!perms && anyPerm(u, perms);
    const scoped = byPerm && op.table === 'students' && !isAdmin(u) && !hasPerm(u, 'core.imports');
    if (scoped || (!byPerm && OWN_ROWS.has(op.table))) needed.set(op.table, [...(needed.get(op.table) ?? []), op.id]);
  }
  for (const [table, ids] of needed) ctx.currentByIds(table, ids);
  let enrolledCache: EnrolledIds | null = null;
  const getEnrolled = () => (enrolledCache ??= readEnrolledStudentIds(ctx));
  for (const op of ctx.ops ?? []) {
    // `enrollments` y `enrollment_forms` nunca se mutan por `mutate` genérico (solo `enrollment.save` / `enrollment.applyBatch`).
    if (ENROLLMENT_ONLY_TABLES.has(op.table)) return false;
    if (op.table === 'student_health') {
      if (!healthAuthorize(u, op, ctx)) return false;
      continue;
    }
    const perms = WRITE_PERM[op.table];
    if (perms && anyPerm(u, perms)) {
      if (op.table === 'students' && !isAdmin(u) && !hasPerm(u, 'core.imports')) {
        // `libro.edit_fichas` sin importación: solo estudiantes de sus cursos y sin alterar campos derivados de matrícula/identidad.
        const cur = ctx.currentByIds('students', [op.id]).get(op.id);
        if (!inScope(u, op.op === 'delete' ? cur?.course_id : op.data?.course_id) || (cur && !inScope(u, cur.course_id))) return false;
        if (op.op === 'delete') {
          if (cur && (hasEnrollmentId(cur) || cur.status === 'prematricula' || getEnrolled().anyYear.has(cur.id))) return false;
        } else if (op.op === 'upsert') {
          const esPrematricula = cur?.status === 'prematricula';
          const necesitaMatricula = !!cur && !hasEnrollmentId(cur) && !esPrematricula && !!op.data && ('course_id' in op.data || 'status' in op.data || 'matricula' in op.data);
          const managed = necesitaMatricula ? isManagedStudent(cur, getEnrolled) : hasEnrollmentId(cur) || esPrematricula;
          if (touchesProtectedStudentFields(cur, op.data, managed)) return false;
        }
      }
      continue;
    }
    if (op.table === 'plan_tasks' && u.role === 'convivencia' && op.op === 'upsert' && esPlanGestion(op.data)) {
      // No puede tomar una tarea de otra área cambiándole el código.
      const cur = ctx.currentByIds('plan_tasks', [op.id]).get(op.id);
      if (!cur || esPlanGestion(cur)) continue;
    }
    if (OWN_ROWS.has(op.table) && ownRowOpAllowed(u, op.table, op, ctx.currentByIds(op.table, [op.id]))) continue;
    return false;
  }
  return true;
}

/**
 * Tablas que admite `admin.importBatch` en API_CORE y el permiso que lo habilita (además de admin).
 * `enrollments` y `enrollment_forms` quedan excluidas deliberadamente: los lotes de matrícula usan `enrollment.applyBatch`.
 */
export const CORE_IMPORT_TABLES: Record<string, string[]> = {
  users: ['core.users'],
  students: ['core.imports'],
  courses: ['core.imports'],
  spaces: ['core.imports'],
  school_weeks: ['core.imports'],
  calendar_events: ['core.imports'],
  weekly_matrix: ['core.imports'],
  schedule_blocks: ['core.imports'],
  absences: ['core.imports'],
  leave_requests: ['core.imports'],
  space_bookings: ['core.imports'],
  class_suspensions: ['core.imports'],
  pme_projects: ['core.imports'],
  pme_tasks: ['core.imports'],
  staffing_config: ['core.dotacion'],
  staffing_teachers: ['core.dotacion'],
  staffing_assignments: ['core.dotacion'],
  staffing_sessions: ['core.dotacion'],
  libro_config: ['core.imports'],
};

/** Campos que una importación no borra si no los trae: una nómina nueva no debe hacer pasar de curso dos veces. */
export const CORE_PRESERVE_FIELDS: Record<string, string[]> = {
  students: ['promoted_year', 'paso_curso', 'historial_cursos', 'ficha_matricula', 'matricula', 'rutes_anteriores', 'nombre_social', 'retiro'],
  users: ['cursos_por_anio'],
};

/** Tablas en que `admin.importBatch` acepta `revive: true` (restaurar un respaldo de la dotación borrada). */
export const CORE_REVIVE_TABLES = ['staffing_config', 'staffing_teachers', 'staffing_assignments', 'staffing_sessions'];

/** Choques de reservas: se comprueban dentro del lock, con lo vigente y lo reservado en el libro anterior. */
export const coreLockedCheck: RouterConfig['lockedCheck'] = (ops, previous) => {
  if (!ops.some((o) => o.table === 'space_bookings' && o.op === 'upsert')) return undefined;
  const before = previous('space_bookings');
  return (current) => {
    const rows = new Map(before.map((r) => [r.id, r]));
    // Con el mismo id manda el libro activo (la copia que continúa o anula lo del año cerrado).
    for (const [id, r] of current('space_bookings')) rows.set(id, r);
    validateSpaceBookingOverlaps(ops, rows);
  };
};

function leaveFileIds(data: unknown): string[] {
  const mats = (data as Record<string, unknown> | undefined)?.block_materials;
  if (!Array.isArray(mats)) return [];
  return mats.flatMap((m) => {
    const atts = (m as Record<string, unknown> | null)?.attachments;
    return Array.isArray(atts) ? atts.map((a) => (a as Record<string, unknown> | null)?.fileId).filter((id): id is string => typeof id === 'string' && id !== '') : [];
  });
}

/** Nadie puede adjuntar a su solicitud un archivo de la solicitud de otra persona (y con eso descargarlo). */
function assertOwnLeaveFiles(u: SessionClaims, ops: MutateOp[], current: Map<string, HeadlessRecord>): void {
  if (anyPerm(u, ['core.gestion_edit'])) return;
  const foreign = new Set([...current.values()].filter((r) => r.user_id !== u.sub).flatMap(leaveFileIds));
  for (const o of ops) {
    if (o.table === 'leave_requests' && o.op === 'upsert' && leaveFileIds(o.data).some((id) => foreign.has(id))) throw validation('Un adjunto pertenece a otra solicitud', { id: o.id });
  }
}

/** Normaliza y valida cursos sin clases, los datos del personal (cumpleaños `MM-DD`, horas) y la dotación. */
export function corePrepareOps(_u: SessionClaims, ctx: AccessContext): MutateOp[] {
  const ops = ctx.ops ?? [];
  if (ops.some((o) => o.table === 'leave_requests' && o.op === 'upsert' && leaveFileIds(o.data).length > 0)) assertOwnLeaveFiles(_u, ops, ctx.current('leave_requests'));
  // Docentes vigentes referenciados en `staffing_assignments`, más los que se crean o modifican en el mismo lote.
  let teachers: Map<string, HeadlessRecord> | null = null;
  const teacherMap = () => {
    if (!teachers) {
      const refIds = ops
        .filter((o) => o.table === 'staffing_assignments' && o.op === 'upsert' && typeof o.data?.docente_id === 'string' && o.data.docente_id !== '')
        .map((o) => o.data!.docente_id as string);
      teachers = new Map(ctx.currentByIds('staffing_teachers', refIds));
      for (const o of ops) {
        if (o.table !== 'staffing_teachers') continue;
        if (o.op === 'delete') teachers.delete(o.id);
        else if (o.data) teachers.set(o.id, { ...(o.data as HeadlessRecord), id: o.id, deleted_at: '' });
      }
    }
    return teachers;
  };
  let enrolledCache: EnrolledIds | null = null;
  const getEnrolled = () => (enrolledCache ??= readEnrolledStudentIds(ctx));
  return ops.map((op) => {
    // Id fijo por año (`stc_<AAAA>`): si se eliminara, el año no podría volver a crearse con `expectedRev: 0`.
    if (op.table === 'staffing_config' && op.op === 'delete') throw validation('La configuración del año no se elimina: guárdela vacía para reiniciarla', { id: op.id });
    if (op.table === 'plan_config' && op.op === 'delete') throw validation('El equipo del plan no se elimina: edítelo', { id: op.id });
    if (op.op === 'delete' || !op.data) return op;
    if (op.table === 'plan_config') return { ...op, data: preparePlanConfig(op.id, op.data) };
    if (op.table === 'student_health') return { ...op, data: prepareHealth(op) };
    if (op.table === 'plan_tasks') return { ...op, data: preparePlanTask(op.data, () => ctx.currentByIds('plan_tasks', [op.id]).get(op.id)) };
    if (op.table === 'students') {
      const prepared = prepareStudent(op.data);
      // Preserva campos derivados si un cliente con `libro.edit_fichas` (sin `core.imports`/admin) envía una edición parcial.
      if (!isAdmin(_u) && !hasPerm(_u, 'core.imports')) {
        const cur = ctx.currentByIds('students', [op.id]).get(op.id);
        if (cur) {
          for (const field of STUDENT_PROTECTED_FIELDS) {
            if (!(field in prepared) && cur[field] !== undefined) prepared[field] = cur[field];
          }
          const necesitaMatricula =
            !hasEnrollmentId(cur) &&
            cur.status !== 'prematricula' &&
            (!('course_id' in prepared) ||
              !('status' in prepared) ||
              ('matricula' in prepared && cur.matricula !== undefined && cur.matricula !== null && typeof cur.matricula === 'object' && !Array.isArray(cur.matricula)));
          const managed = necesitaMatricula ? isManagedStudent(cur, getEnrolled) : hasEnrollmentId(cur) || cur.status === 'prematricula';
          if (!('matricula' in prepared)) {
            if (cur.matricula !== undefined) prepared.matricula = cur.matricula;
          } else if (cur.matricula !== undefined && cur.matricula !== null && typeof cur.matricula === 'object' && !Array.isArray(cur.matricula)) {
            const curMat = asObj(cur.matricula);
            const nextMat = { ...asObj(prepared.matricula) };
            const keys = managed ? [...MATRICULA_ALWAYS_PROTECTED_KEYS, ...MATRICULA_MANAGED_PROTECTED_KEYS] : MATRICULA_ALWAYS_PROTECTED_KEYS;
            for (const k of keys) {
              if (!(k in nextMat) && curMat[k] !== undefined) nextMat[k] = curMat[k];
            }
            prepared.matricula = nextMat;
          }
          if (managed) {
            if (!('course_id' in prepared) && cur.course_id !== undefined) prepared.course_id = cur.course_id;
            if (!('status' in prepared) && cur.status !== undefined) prepared.status = cur.status;
          }
        }
      }
      return { ...op, data: prepared };
    }
    if (op.table === 'libro_config' && op.id.startsWith('lcf_noticia_')) return { ...op, data: prepareNoticia(op.id, op.data, new Date().toISOString(), _u.sub) };
    if (op.table === 'class_suspensions') return { ...op, data: prepareSuspension(op.data) };
    if (op.table === 'staffing_config') return { ...op, data: prepareStaffingConfig(op.id, op.data) };
    if (op.table === 'staffing_teachers') return { ...op, data: prepareStaffingTeacher(op.data) };
    if (op.table === 'staffing_assignments') return { ...op, data: prepareStaffingAssignment(op.data, teacherMap()) };
    if (op.table === 'staffing_sessions') return { ...op, data: prepareStaffingSession(op.data) };
    if (op.table === 'users') {
      const data: Record<string, unknown> = { ...op.data };
      if ('cumpleanos' in data) data.cumpleanos = normBirthday(data.cumpleanos);
      if ('horas' in data) data.horas = normHours(data.horas);
      return { ...op, data };
    }
    return op;
  });
}
