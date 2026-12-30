/**
 * Ficha de salud (`student_health`, docs/02). Dura de un año a otro; una por estudiante (`shl_<id del estudiante>`).
 *
 * - Enfermería la ve completa y es quien la edita.
 * - Quien ve la ficha del estudiante (`libro.view_fichas`, en sus cursos) recibe solo «qué hacer», sin diagnóstico,
 *   medicamentos ni observaciones. Vale también para UTP y administración.
 * - El curso es siempre el actual del estudiante (`students.course_id`): no se copia aquí, porque quedaría desactualizado
 *   al pasar de curso.
 * - No se elimina: se deja vacía.
 */
import { validation } from '../../shared/errors';
import { hasPerm, type SessionClaims } from '../../shared/jwt_auth';
import { roleAreas } from '../../shared/rbac';
import type { AccessContext } from '../../shared/router';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import { clave, fecha, lista, objeto, opcion, RE, texto, type Data } from '../../shared/validar';

const BASICO = ['id', 'rev', 'student_id', 'que_hacer', 'updated_at', 'updated_by', 'deleted_at', 'schema_v'];

const enfermeria = (u: SessionClaims) => roleAreas(u.role).includes('enfermeria') && u.perms.includes('libro.create_events');
const inScope = (u: SessionClaims, course: unknown) => u.courses.includes('*') || (typeof course === 'string' && u.courses.includes(course));

export const canReadHealth = (u: SessionClaims) => enfermeria(u) || hasPerm(u, 'libro.view_fichas');

export function healthVisible(u: SessionClaims, r: HeadlessRecord, current: AccessContext['current']): HeadlessRecord | null {
  const student = current('students').get(String(r.student_id));
  if (!student || !inScope(u, student.course_id)) return null;
  if (enfermeria(u)) return r;
  if (!hasPerm(u, 'libro.view_fichas') || !r.que_hacer) return null;
  return Object.fromEntries(BASICO.map((f) => [f, r[f]])) as HeadlessRecord;
}

export function healthAuthorize(u: SessionClaims, op: MutateOp, ctx: AccessContext): boolean {
  if (op.op === 'delete' || !enfermeria(u)) return false;
  const id = String(op.data?.student_id ?? '');
  const student = ctx.currentByIds('students', [id]).get(id);
  return !!student && inScope(u, student.course_id);
}

export function prepareHealth(op: MutateOp): Data {
  const d = op.data ?? {};
  const student_id = clave(d.student_id, 'student_id', RE.student);
  if (op.id !== `shl_${student_id.slice(4)}`) throw validation('El id no corresponde al estudiante', { id: op.id, field: 'id' });
  return {
    student_id,
    que_hacer: texto(d.que_hacer, 'que_hacer', 600),
    condiciones: lista(d.condiciones, 'condiciones', 30).map((raw) => {
      const c = objeto(raw, 'condiciones');
      return { tipo: opcion(c.tipo, 'tipo', ['alergia', 'enfermedad', 'medicamento', 'otra']), detalle: texto(c.detalle, 'detalle', 500, true) };
    }),
    medicamentos: texto(d.medicamentos, 'medicamentos', 1500),
    centro: texto(d.centro, 'centro', 200),
    observaciones: texto(d.observaciones, 'observaciones', 3000),
    confirmada_el: fecha(d.confirmada_el, 'confirmada_el'),
  };
}
