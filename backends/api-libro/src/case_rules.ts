/**
 * Casos de convivencia (`cases`, docs/02).
 *
 * - Los ve y los edita quien tiene `libro.protocolos` de forma explícita (ser administrador no basta). Si esa persona
 *   tiene cursos asignados, solo los casos en que todos los cursos involucrados son suyos.
 * - Las personas de `shared_with[]` (y el responsable) lo leen, sin editarlo.
 * - Para el resto no hay rastro: ni redactado ni aviso de eliminación. Por eso no son `student_events`.
 * - No se eliminan: se anulan, para que su número (`cas_<AAAA>_<NNNN>`) no se repita.
 */
import { validation } from '../../shared/errors';
import { isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import { clave, fecha, ids, opcion, RE, type Data } from '../../shared/validar';

export const CASE_STATUS = ['recepcion', 'investigacion', 'resolucion', 'seguimiento', 'cerrado', 'anulado'] as const;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const protocolos = (u: SessionClaims) => u.perms.includes('libro.protocolos');

function gestiona(u: SessionClaims, r: Data): boolean {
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
