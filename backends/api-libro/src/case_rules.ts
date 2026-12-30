/**
 * Casos de convivencia (`cases`, docs/02).
 *
 * - Los ve y los edita quien tiene `libro.protocolos` de forma explícita (ser administrador no basta). Si esa persona
 *   tiene cursos asignados, solo los casos en que todos los cursos involucrados son suyos.
 * - Las personas de `shared_with[]` (y el responsable) lo leen, sin editarlo.
 * - Para el resto no hay rastro: ni redactado ni aviso de eliminación. Por eso no son `student_events`.
 * - No se eliminan: se anulan, para que su número (`cas_<AAAA>_<NNNN>`) no se repita.
 * - Sus archivos son `evidences` con `scope_type: 'case'` y `scope_id` = id del caso: los ve quien ve el caso y nadie más.
 *   No llevan estudiante ni curso, para que no aparezcan en otra parte, y tampoco se eliminan: se retiran (`retirado`),
 *   porque el aviso de eliminación llega a todos.
 */
import { validation } from '../../shared/errors';
import { isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import { clave, fecha, ids, opcion, RE, texto, type Data } from '../../shared/validar';

export const CASE_STATUS = ['recepcion', 'investigacion', 'resolucion', 'seguimiento', 'cerrado', 'anulado'] as const;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const protocolos = (u: SessionClaims) => u.perms.includes('libro.protocolos');

export function gestiona(u: SessionClaims, r: Data): boolean {
  if (!protocolos(u)) return false;
  if (isAdmin(u) || u.courses.includes('*')) return true;
  const courses = strings(r.course_ids);
  return courses.length > 0 && courses.every((c) => u.courses.includes(c));
}

export function caseVisible(u: SessionClaims, r: HeadlessRecord): HeadlessRecord | null | undefined {
  if (gestiona(u, r)) return r;
  const { acceso_previo, ...rest } = r;
  if (strings(r.shared_with).includes(u.sub)) return rest as HeadlessRecord;
  // Quien tuvo acceso debe retirarlo de su copia local; a los demás no se les informa nada.
  return protocolos(u) || strings(acceso_previo).includes(u.sub) ? null : undefined;
}

export function caseAuthorize(u: SessionClaims, op: MutateOp, cur: HeadlessRecord | undefined): boolean {
  if (op.op === 'delete' || !gestiona(u, op.data ?? {})) return false;
  // Número ya tomado: el motor responde CONFLICT y se usa el siguiente.
  if (op.expectedRev === 0) return true;
  return !!cur && gestiona(u, cur);
}

/** Valida lo que decide el acceso y el orden. El detalle del caso (etapas, plazos, relato) se guarda tal como llega. */
export function prepareCase(u: SessionClaims, op: MutateOp, cur: Data | undefined, year: number | undefined): Data {
  const d = op.data ?? {};
  if (!/^cas_\d{4}_\d{4}$/.test(op.id) || (year && !op.id.startsWith(`cas_${year}_`))) throw validation('El número del caso debe ser cas_AAAA_NNNN, con el año del libro', { id: op.id, field: 'id' });
  const responsible_id = clave(d.responsible_id, 'responsible_id', RE.user, false);
  const shared_with = [...new Set([...ids(d.shared_with, 'shared_with', RE.user, 30), ...(responsible_id ? [responsible_id] : [])])];
  return {
    ...d,
    status: opcion(d.status, 'status', CASE_STATUS),
    date: fecha(d.date, 'date', true),
    author_id: cur ? cur.author_id : u.sub,
    responsible_id,
    student_ids: ids(d.student_ids, 'student_ids', RE.student, 60),
    course_ids: ids(d.course_ids, 'course_ids', RE.course, 40),
    shared_with,
    acceso_previo: [...new Set([...strings(cur?.acceso_previo), ...strings(cur?.shared_with), ...shared_with])],
  };
}

export const esDeCaso = (r: Data | undefined): boolean => r?.scope_type === 'case';

type Casos = (id: string) => HeadlessRecord | undefined;
const casoDe = (r: Data, casos: Casos) => (typeof r.scope_id === 'string' ? casos(r.scope_id) : undefined);

export function adjuntoVisible(u: SessionClaims, r: HeadlessRecord, casos: Casos): HeadlessRecord | null | undefined {
  const caso = casoDe(r, casos);
  const visto = caso && caseVisible(u, caso);
  return visto ? r : visto;
}

/** Solo quien gestiona el caso agrega o retira archivos; ninguno cambia de caso ni sale de él. */
export function adjuntoAuthorize(u: SessionClaims, op: MutateOp, cur: HeadlessRecord | undefined, casos: Casos): boolean {
  if (op.op === 'delete' || !op.data || !esDeCaso(op.data)) return false;
  if (cur ? !esDeCaso(cur) || cur.scope_id !== op.data.scope_id : op.expectedRev > 0) return false;
  const caso = casoDe(op.data, casos);
  return !!caso && gestiona(u, caso);
}

export function prepareAdjunto(u: SessionClaims, d: Data, cur: Data | undefined): Data {
  const out: Data = {
    scope_type: 'case',
    scope_id: d.scope_id,
    kind: 'caso',
    title: texto(d.title, 'title', 200),
    date: fecha(d.date, 'date'),
    confidentiality: 'restricted',
    uploaded_by: cur ? cur.uploaded_by : u.sub,
    retirado: d.retirado === true,
  };
  // El archivo en Drive solo lo fija `files.upload`.
  for (const f of ['drive_id', 'file_name', 'mime_type', 'size']) out[f] = cur?.[f] ?? null;
  return out;
}

const acceso = (r: Data | undefined) => JSON.stringify([strings(r?.shared_with).sort(), strings(r?.course_ids).sort()]);

/** Si cambia quién ve un caso, sus archivos se guardan otra vez: la sincronización solo reenvía lo que cambió. */
export function reenviarAdjuntos(ops: MutateOp[], casos: Casos, evidencias: () => Iterable<HeadlessRecord>): MutateOp[] {
  const cambiaAcceso = (op: MutateOp) => {
    const cur = op.table === 'cases' && op.data ? casos(op.id) : undefined;
    return !!cur && acceso(cur) !== acceso(op.data);
  };
  const cambiados = new Set(ops.filter(cambiaAcceso).map((op) => op.id));
  if (!cambiados.size) return ops;
  const ya = new Set(ops.filter((op) => op.table === 'evidences').map((op) => op.id));
  const extra = [...evidencias()].filter((e) => esDeCaso(e) && cambiados.has(e.scope_id as string) && !ya.has(e.id));
  return [...ops, ...extra.map((e): MutateOp => ({ table: 'evidences', op: 'upsert', id: e.id, expectedRev: e.rev, data: { ...e } }))];
}
