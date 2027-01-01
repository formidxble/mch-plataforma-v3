/**
 * Política RBAC y de confidencialidad de API_LIBRO (docs/05 §2-3, docs/04). Siempre en el servidor.
 *
 * Alcance: todo registro pertenece a un curso (`course_id`, o `scope_id` si `scope_type = 'course'`);
 * solo se ve y se escribe dentro de los cursos del JWT (`'*'` = todo el colegio). En `agreements`, `plans`
 * y `evidences` de un estudiante, el cliente debe enviar también `course_id`.
 *
 * Asistencia: el servidor valida los días y calcula los totales (`shared/attendance.ts`, `asistencia_rules.ts`).
 * Un certificado sin estudiante (`evidences` con `scope_type: 'por_asignar'`) solo lo manejan quienes tienen todos los cursos.
 *
 * Calendario de evaluaciones (`evaluations`): lo ven quienes ven el curso (`libro.course_events` o
 * `libro.view_fichas`); lo registran quienes tienen `libro.course_events`, y cada autor edita las suyas
 * (UTP con `libro.edit_fichas` y admin, todas).
 *
 * Ficha de curso por secciones (`course_sections`): la ve quien ve el curso; UTP con `libro.edit_fichas` y admin crean,
 * asignan y editan todo; quien tiene una sección asignada solo escribe la suya y no la reasigna. Reglas por tipo de
 * ficha (traspaso, curso nuevo, riesgos) en `traspaso_rules.ts`.
 *
 * Resultados de evaluaciones externas (`results`: DIA, dominio lector, prebásica…): los ve `libro.view_fichas` en sus
 * cursos; los carga quien tiene `libro.course_events`, y cada autor corrige los suyos. Las conclusiones y la lista de
 * atención las edita cualquiera de ellos en su curso (`results_rules.ts`).
 *
 * Reuniones de curso y consejo de promoción: quién dirige, qué escriben los participantes y el cierre están en
 * `reuniones_rules.ts`.
 *
 * Planes (`plans`): quién edita, quién aprueba y qué puede actualizar un responsable, en `plan_rules.ts`.
 *
 * Confidencialidad (`student_events`, `evidences`, `plans`). Un plan PIE o de convivencia es siempre, al menos, `area`,
 * y además lo ve su equipo (`shared_with[]`: responsables de acciones y participantes).
 * Un acuerdo hereda la reserva del registro del que nace (`event_id`): quien no puede leer ese registro no recibe el
 * acuerdo, salvo que sea su responsable.
 * - `normal`: cualquiera con acceso al curso (los perfiles `libro.quick_only` solo ven su área y lo propio).
 * - `area`: autor, funcionarios de la misma área, `shared_with[]` y quienes tienen `libro.protocolos`. El resto con acceso al
 *   curso recibe el mismo redactado que `restricted` (marcado `confidentiality: 'area'`), para saber que
 *   existe un registro reservado de otra área sin ver su contenido.
 * - `restricted`: autor, `shared_with[]` y `libro.protocolos`. El resto con acceso al curso recibe solo
 *   `{ id, rev, date, area, kind, student_id, course_id, restricted: true }`. Forzado con `kind = 'protocolo'`
 *   o el flag `confidencial`. Un reemplazo no hereda acceso a lo reservado del titular.
 * - Pedir y dar acceso a lo reservado: `entrevistas_rules.ts`.
 *
 * Retiros, certificados, informes al hogar y salidas pedagógicas: `tramites_rules.ts`. Inspectoría (`libro.attendance_edit`
 * sin `libro.view_fichas`) recibe de `student_events` solo los retiros.
 *
 * `teacher_records`, `cases` y `workshops` tienen reglas propias, que se aplican antes que cualquier excepción de
 * administración: `teacher_rules.ts`, `case_rules.ts` y `workshop_rules.ts`.
 */
import catalog from '../../../schemas/event-catalog.json' with { type: 'json' };
import { porAsignar, prepareAttendanceRecord, prepareCertificate } from './asistencia_rules';
import { adjuntoAuthorize, adjuntoVisible, caseAuthorize, caseVisible, esDeCaso, prepareAdjunto, prepareCase, reenviarAdjuntos } from './case_rules';
import { conMiSolicitud, sellarCompartir, sinSolicitudes } from './entrevistas_rules';
import { prepareEvaluation } from './evaluation_rules';
import { authorizeAcuerdo, authorizeReunion, prepareReunion } from './reuniones_rules';
import { planAuthorize, preparePlan } from './plan_rules';
import { esLectorDeNuevo, esNuevo, nuevoVisible, prepareSeccion, seccionPermitida } from './traspaso_rules';
import { prepareResult, soloNotasDeResultado } from './results_rules';
import { prepareTeacherRecord, teacherAuthorize, teacherVisible, usaLibro } from './teacher_rules';
import { prepareTramite, soloRetiros, tramiteAuthorize } from './tramites_rules';
import { prepareWorkshop, workshopAuthorize, workshopVisible } from './workshop_rules';
import { validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import { TABLAS_LECTURA } from '../../shared/niveles';
import { roleAreas } from '../../shared/rbac';
import type { AccessContext, RouterConfig } from '../../shared/router';
import type { HeadlessRecord, MutateOp, PreFilter, RecordFilter } from '../../shared/sheets_engine';

type Kinds = Record<string, { areas: string[]; defaultConfidentiality?: string; lockConfidentiality?: boolean }>;
const STUDENT_KINDS = catalog.studentEvents.kinds as Kinds;
const COURSE_KINDS = catalog.courseEvents.kinds as Kinds;

/** Lo único que puede registrar un perfil `libro.quick_only` (enfermería): atención del área enfermería. */
export const QUICK_KINDS: Record<string, string[]> = { enfermeria: ['atencion'] };

const REDACTED_FIELDS = ['id', 'rev', 'date', 'area', 'kind', 'student_id', 'course_id', 'status', 'updated_at', 'updated_by', 'deleted_at', 'schema_v'];
const CONFIDENTIAL_TABLES = new Set(['student_events', 'evidences', 'plans']);
/** Áreas cuyos planes contienen diagnósticos o situaciones familiares. */
const SENSITIVE_PLAN_AREAS = new Set(['pie', 'convivencia']);
const LEVELS = ['normal', 'area', 'restricted'];
/** Tablas con reglas propias: ser administrador no da acceso por sí solo. */
const REGLAS_PROPIAS = new Set(['teacher_records', 'cases', 'workshops']);

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

export function courseOf(r: Record<string, unknown>): string {
  if (r.scope_type === 'course') return str(r.scope_id) || str(r.course_id);
  return str(r.course_id);
}

function inScope(u: SessionClaims, course: string): boolean {
  return course !== '' && (u.courses.includes('*') || u.courses.includes(course));
}

/** Alcance para leer: los cursos propios y, en las tablas de la ficha, los de solo lectura. Escribir siempre usa `inScope`. */
function lee(u: SessionClaims, table: string, course: string): boolean {
  return inScope(u, course) || (TABLAS_LECTURA.has(table) && !!u.readCourses?.includes(course));
}

const quick = (u: SessionClaims) => hasPerm(u, 'libro.quick_only') && !isAdmin(u);
// Nunca implícito por ser admin: debe venir explícito en el token (docs/05 §2).
const protocolos = (u: SessionClaims) => u.perms.includes('libro.protocolos');

function sharedWith(r: Record<string, unknown>): string[] {
  return Array.isArray(r.shared_with) ? r.shared_with.filter((x): x is string => typeof x === 'string') : [];
}

/** Nivel de un plan: el guardado, pero nunca menos que `area` en las áreas sensibles (vale para lo ya cargado). */
export function planLevel(r: Record<string, unknown>): string {
  const stored = str(r.confidentiality) || 'normal';
  return stored === 'normal' && SENSITIVE_PLAN_AREAS.has(str(r.area)) ? 'area' : stored;
}

/** PAI y PACI (también con el nombre largo de la plataforma anterior). */
const PLAN_AULA = /^(pai|paci)\b/i;

/**
 * Un plan con el nivel que le corresponde y el acceso a él. Su equipo lo ve también cuando es de área. Un PAI o PACI de
 * nivel `area` lo leen quienes ven el curso (decisión del colegio, 25-12-2026: el docente los necesita para adecuar sus
 * clases); para reservarlo hay que marcarlo `restricted`. Leer no es editar: eso lo decide `planAuthorize`.
 */
function planAccess(u: SessionClaims, r: Record<string, unknown>): 'full' | 'redacted' | 'none' {
  const level = planLevel(r);
  const access = confidentialAccess(u, { ...r, confidentiality: level });
  return access === 'redacted' && (sharedWith(r).includes(u.sub) || (level === 'area' && PLAN_AULA.test(str(r.type)))) ? 'full' : access;
}

/** Nivel de acceso a un registro con confidencialidad: completo, redactado u oculto. */
export function confidentialAccess(u: SessionClaims, r: Record<string, unknown>): 'full' | 'redacted' | 'none' {
  const author = r.author_id === u.sub || r.uploaded_by === u.sub;
  const level = str(r.confidentiality) || 'normal';
  if (author || protocolos(u)) return 'full';
  // Enfermería ve todo lo de su área (lo sensible de otras, ni siquiera que existe) y nada restringido por otra persona.
  if (quick(u)) return level !== 'restricted' && roleAreas(u.role).includes(str(r.area)) ? 'full' : 'none';
  if (level === 'normal') return 'full';
  if (sharedWith(r).includes(u.sub)) return 'full';
  if (level === 'area') return roleAreas(u.role).includes(str(r.area)) ? 'full' : 'redacted';
  return 'redacted';
}

function redact(r: HeadlessRecord): HeadlessRecord {
  const confidentiality = str(r.confidentiality) === 'area' ? 'area' : 'restricted';
  const out: Record<string, unknown> = { restricted: true, confidentiality };
  for (const f of REDACTED_FIELDS) if (r[f] !== undefined) out[f] = r[f];
  return out as HeadlessRecord;
}

function canReadTable(u: SessionClaims, table: string): boolean {
  if (REGLAS_PROPIAS.has(table)) return usaLibro(u); // el filtro entrega solo lo de cada uno
  if (isAdmin(u)) return true;
  if (quick(u)) return table === 'student_events' || table === 'attendance' || table === 'evidences';
  switch (table) {
    case 'attendance':
      return hasPerm(u, 'libro.view_fichas') || hasPerm(u, 'libro.attendance_edit');
    case 'student_events':
      return hasPerm(u, 'libro.view_fichas') || soloRetiros(u);
    case 'grades':
    case 'plans':
    case 'agreements':
    case 'evidences':
    case 'results':
      return hasPerm(u, 'libro.view_fichas');
    case 'course_events':
    case 'course_sections':
    case 'evaluations':
      return hasPerm(u, 'libro.course_events') || hasPerm(u, 'libro.view_fichas');
    default:
      return false;
  }
}

/** ¿Puede leer el acuerdo? Sin poder comprobar su registro de origen, no se entrega. */
function canReadAgreement(u: SessionClaims, r: Record<string, unknown>, current?: AccessContext['current']): boolean {
  const eventId = str(r.event_id);
  if (!eventId || r.responsible_id === u.sub) return true;
  if (r.scope_type === 'course') return true; // nace de una reunión del curso, que no tiene reserva
  const event = current?.('student_events').get(eventId);
  return !!event && confidentialAccess(u, event) === 'full';
}

const PREFILTER_COURSE_TABLES = new Set(['student_events', 'course_events', 'attendance', 'grades', 'evaluations', 'results']);

/** Pre-filtro sobre columnas índice antes de parsear el payload JSON de cada fila. */
export function libroPreFilter(u: SessionClaims): PreFilter | undefined {
  if (isAdmin(u) || u.courses.includes('*')) return undefined;
  return (table, getCol) => {
    if (!PREFILTER_COURSE_TABLES.has(table)) return true;
    return lee(u, table, str(getCol('course_id')));
  };
}

/**
 * Filtro de `sync` sin releer `student_events` completo cuando llegan `agreements`: usa los registros que ya trae la
 * misma carga y pide por id solo los que falten (en un delta, o de un curso ajeno que `libroPreFilter` dejó fuera).
 */
export const libroSyncFilter: NonNullable<RouterConfig['syncFilter']> = (u, ctx) => {
  const agreements = ctx.rawByTable.get('agreements');
  if (!agreements) return libroRecordFilter(u, ctx.current);
  const events = new Map(ctx.full ? ctx.rawByTable.get('student_events') : undefined);
  const missing: string[] = [];
  for (const r of agreements.values()) {
    const eventId = str(r.event_id);
    if (eventId && !events.has(eventId) && r.responsible_id !== u.sub && r.scope_type !== 'course' && (isAdmin(u) || lee(u, 'agreements', courseOf(r)))) missing.push(eventId);
  }
  if (missing.length > 0) for (const [id, r] of ctx.currentByIds('student_events', missing)) events.set(id, r);
  return libroRecordFilter(u, (t) => (t === 'student_events' ? events : ctx.current(t)));
};

export function libroRecordFilter(u: SessionClaims, current?: AccessContext['current']): RecordFilter {
  return (table, r) => {
    if (table === 'teacher_records') return teacherVisible(u, r, isAdmin(u) || inScope(u, courseOf(r)));
    if (table === 'cases') return caseVisible(u, r);
    if (table === 'workshops') return workshopVisible(u, r);
    if (table === 'evidences' && esDeCaso(r)) return adjuntoVisible(u, r, (id) => current?.('cases').get(id));
    if (table === 'course_sections' && esLectorDeNuevo(u.sub, r)) return r;
    if (!isAdmin(u) && !lee(u, table, courseOf(r)) && !porAsignar(u, table, r)) return null;
    if (table === 'course_sections' && esNuevo(r) && !nuevoVisible(u.sub, u.courses.includes('*') || hasPerm(u, 'libro.edit_fichas'), r)) return null;
    if (table === 'course_events') {
      const { pin_hash: _pin, ...rest } = r;
      return rest as HeadlessRecord;
    }
    if (table === 'plans' && quick(u)) return null;
    if (table === 'agreements') return canReadAgreement(u, r, current) ? r : null;
    if (table === 'student_events' && r.kind !== 'salida' && soloRetiros(u) && !isAdmin(u)) return null;
    if (!CONFIDENTIAL_TABLES.has(table)) return r;
    const rec = table === 'plans' ? { ...r, confidentiality: planLevel(r) } : r;
    const access = table === 'plans' ? planAccess(u, r) : confidentialAccess(u, r);
    if (access === 'none') return null;
    if (access === 'full') return table === 'student_events' ? sinSolicitudes(u, rec) : rec;
    if (table === 'plans') return { ...redact(rec), scope_type: r.scope_type, scope_id: r.scope_id };
    return table === 'student_events' ? conMiSolicitud(u, rec, redact(rec)) : redact(rec);
  };
}

function writePerm(u: SessionClaims, table: string): boolean {
  if (isAdmin(u)) return true;
  switch (table) {
    case 'student_events':
    case 'agreements':
    case 'evidences':
      return hasPerm(u, 'libro.create_events');
    case 'course_events':
    case 'course_sections':
    case 'evaluations':
    case 'results':
      return hasPerm(u, 'libro.course_events');
    case 'attendance':
      return hasPerm(u, 'libro.attendance_edit');
    case 'plans':
      return hasPerm(u, 'libro.edit_fichas') || hasPerm(u, 'libro.create_events');
    default:
      return false; // grades: solo por importación (admin.importBatch)
  }
}

function areaAllowed(u: SessionClaims, table: string, area: string, kind: string): boolean {
  if (table === 'student_events') {
    if (quick(u)) return (QUICK_KINDS[area] ?? []).includes(kind);
    const def = STUDENT_KINDS[kind];
    return !!def && def.areas.includes(area) && (isAdmin(u) || roleAreas(u.role).includes(area));
  }
  if (table === 'course_events') {
    const def = COURSE_KINDS[kind];
    return !!def && def.areas.includes(area) && (isAdmin(u) || roleAreas(u.role).includes(area));
  }
  return true;
}

/** Campo de autoría por tabla (solo el autor o quien tenga `libro.edit_fichas` edita lo ajeno). */
const AUTHOR_FIELD: Record<string, string> = { student_events: 'author_id', course_events: 'author_id', evaluations: 'author_id', results: 'author_id', evidences: 'uploaded_by' };

export function libroAuthorize(u: SessionClaims, ctx: AccessContext): boolean {
  if (ctx.action === 'sync') return ctx.tables.every((t) => canReadTable(u, t));
  const idsByTable = new Map<string, string[]>();
  for (const op of ctx.ops ?? []) {
    const list = idsByTable.get(op.table) ?? [];
    list.push(op.id);
    idsByTable.set(op.table, list);
  }
  for (const [table, ids] of idsByTable) ctx.currentByIds(table, ids);
  for (const op of ctx.ops ?? []) {
    const cur = ctx.currentByIds(op.table, [op.id]).get(op.id);
    if (REGLAS_PROPIAS.has(op.table)) {
      const ok =
        op.table === 'cases'
          ? caseAuthorize(u, op, cur)
          : op.table === 'workshops'
            ? workshopAuthorize(u, op, cur)
            : teacherAuthorize(u, op, cur, (course) => isAdmin(u) || inScope(u, course));
      if (!ok) return false;
      continue;
    }
    if (op.table === 'evidences' && (esDeCaso(cur) || esDeCaso(op.data))) {
      if (!adjuntoAuthorize(u, op, cur, (id) => ctx.currentByIds('cases', [id]).get(id))) return false;
      continue;
    }
    const tramite = tramiteAuthorize(u, op, cur);
    if (tramite === false || (tramite === undefined && !writePerm(u, op.table))) return false;
    const reunion = authorizeReunion(u, op, cur, !!cur && inScope(u, courseOf(cur)));
    if (reunion !== undefined) {
      if (!reunion) return false;
      continue;
    }
    if (!authorizeAcuerdo(op, cur, (id) => ctx.currentByIds('course_events', [id]).get(id))) return false;
    // Eliminado: sin permiso. Desactualizado: sigue hasta el motor, que responde CONFLICT (409), después de comprobar el
    // acceso al registro vigente; así el cliente distingue un choque de una falta de permiso.
    if (op.expectedRev > 0 && !cur) return false;
    if (cur && !isAdmin(u) && !inScope(u, courseOf(cur)) && !porAsignar(u, op.table, cur)) return false;
    const authorField = AUTHOR_FIELD[op.table];
    if (cur && authorField && tramite === undefined && cur[authorField] !== u.sub && !isAdmin(u) && !hasPerm(u, 'libro.edit_fichas') && !(op.table === 'results' && op.op !== 'delete' && soloNotasDeResultado(cur, op.data ?? {}))) return false;
    if (op.table === 'course_sections' && !isAdmin(u) && !hasPerm(u, 'libro.edit_fichas') && !seccionPermitida(u.sub, op, cur)) return false;
    if (cur && CONFIDENTIAL_TABLES.has(op.table) && (op.table === 'plans' ? planAccess(u, cur) : confidentialAccess(u, cur)) !== 'full') return false;
    if (op.table === 'plans' && !planAuthorize(u, cur && { ...cur, confidentiality: planLevel(cur) }, op.op, op.data ?? {})) return false;
    // Quien no puede leer un acuerdo reservado tampoco lo cambia.
    if (op.table === 'agreements' && cur && !canReadAgreement(u, cur, (t) => (t === 'student_events' && cur.event_id ? ctx.currentByIds(t, [str(cur.event_id)]) : ctx.current(t)))) return false;
    if (op.op === 'delete') continue;
    const data = op.data ?? {};
    if (!isAdmin(u) && !inScope(u, courseOf(data)) && !porAsignar(u, op.table, data)) return false;
    if (!areaAllowed(u, op.table, str(data.area), str(data.kind))) return false;
  }
  return true;
}

/**
 * Los acuerdos heredan la reserva de su registro, pero la sincronización solo reenvía lo que cambió: si cambia quién puede
 * ver el registro (o se elimina), sus acuerdos se vuelven a guardar para que el delta los entregue o los retire.
 */
function resendAgreements(ctx: AccessContext, ops: MutateOp[]): MutateOp[] {
  const access = (r: Record<string, unknown> | undefined) => JSON.stringify([str(r?.confidentiality) || 'normal', str(r?.area), sharedWith(r ?? {}).sort()]);
  const changed = new Set(
    ops
      .filter((op) => {
        const cur = op.table === 'student_events' ? ctx.currentByIds('student_events', [op.id]).get(op.id) : undefined;
        return !!cur && (op.op === 'delete' || access(cur) !== access(op.data));
      })
      .map((op) => op.id),
  );
  if (changed.size === 0) return ops;
  const already = new Set(ops.filter((op) => op.table === 'agreements').map((op) => op.id));
  const extra = [...ctx.current('agreements').values()].filter((a) => changed.has(str(a.event_id)) && !already.has(a.id));
  return [...ops, ...extra.map((a): MutateOp => ({ table: 'agreements', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...a } }))];
}

/** Sella autoría y fuerza la confidencialidad según el catálogo (el cliente no puede rebajarla). */
export function libroPrepareOps(u: SessionClaims, ctx: AccessContext): MutateOp[] {
  const ops = (ctx.ops ?? []).map((op): MutateOp => {
    if (op.op === 'delete' || !op.data) return op;
    const data: Record<string, unknown> = { ...op.data };
    const cur = ctx.currentByIds(op.table, [op.id]).get(op.id);
    if (op.table === 'teacher_records') return { ...op, data: prepareTeacherRecord(u, op, cur, ctx.year, new Date().toISOString()) };
    if (op.table === 'cases') return { ...op, data: prepareCase(u, op, cur, ctx.year) };
    if (op.table === 'workshops') return { ...op, data: prepareWorkshop(u, op, cur, ctx.year) };
    const authorField = AUTHOR_FIELD[op.table];
    if (authorField) data[authorField] = cur ? cur[authorField] : u.sub;
    if (op.table === 'student_events') {
      const def = STUDENT_KINDS[str(data.kind)];
      const flags = (data.flags && typeof data.flags === 'object' ? data.flags : {}) as Record<string, unknown>;
      let level = str(data.confidentiality) || def?.defaultConfidentiality || 'normal';
      if (!['normal', 'area', 'restricted'].includes(level)) throw validation('confidentiality inválida');
      if (def?.lockConfidentiality || str(data.kind) === 'protocolo' || flags.confidencial === true) level = 'restricted';
      data.confidentiality = level;
      const tramite = prepareTramite(u, op, data, cur, ctx.year, new Date().toISOString());
      if (tramite) return { ...op, data: tramite };
      sellarCompartir(u, data, cur);
    }
    if (op.table === 'plans') {
      if (!LEVELS.includes(str(data.confidentiality) || 'normal')) throw validation('confidentiality inválida');
      data.confidentiality = planLevel(data);
      return { ...op, data: preparePlan(u, data, cur) };
    }
    if (op.table === 'evidences') {
      if (esDeCaso(data)) return { ...op, data: prepareAdjunto(u, data, cur) };
      if (!['normal', 'area', 'restricted'].includes(str(data.confidentiality) || 'normal')) throw validation('confidentiality inválida');
      // El archivo en Drive solo lo fija files.upload (o una importación): no se puede apuntar a otro archivo.
      for (const f of ['drive_id', 'file_name', 'mime_type', 'size']) data[f] = cur ? (cur[f] ?? null) : null;
      return { ...op, data: prepareCertificate(data) };
    }
    if (op.table === 'attendance') {
      const att = prepareAttendanceRecord(data, cur);
      // Los totales son del año: tras el cierre, marcar un día de diciembre no puede sumar al año nuevo.
      if (ctx.year && !str(att.month).startsWith(`${ctx.year}-`)) throw validation(`El libro de ${ctx.year} solo recibe asistencia de ${ctx.year}`, { field: 'month' });
      return { ...op, data: att };
    }
    if (op.table === 'results') return { ...op, data: prepareResult(u, data, cur, new Date().toISOString()) };
    if (op.table === 'evaluations') return { ...op, data: prepareEvaluation(data) };
    if (op.table === 'course_sections') return { ...op, data: prepareSeccion(data) };
    if (op.table === 'course_events') {
      if ('pin' in data) throw validation('El PIN de asistencia se define con course.setPin, no en el registro');
      // El hash del PIN y la asistencia por PIN solo los escribe el servidor (course.setPin / course.checkInPin).
      for (const f of ['pin_hash', 'pin_expires_at', 'attendees']) {
        if (cur && cur[f] !== undefined) data[f] = cur[f];
        else delete data[f];
      }
      const salida = prepareTramite(u, op, data, cur, ctx.year, new Date().toISOString());
      return { ...op, data: salida ?? prepareReunion(u, data, cur) };
    }
    return { ...op, data };
  });
  return reenviarAdjuntos(
    resendAgreements(ctx, ops),
    (id) => ctx.currentByIds('cases', [id]).get(id),
    () => ctx.current('evidences').values(),
  );
}
