/**
 * Talleres (`workshops`, docs/02): inscripción y asistencia de un taller de `weekly_matrix`, una fila por taller y año.
 *
 * - UTP y administración (`libro.edit_fichas`) inscriben y definen a los responsables.
 * - Cada responsable ve su taller completo, aunque reúna estudiantes de cursos que no tiene asignados, y solo escribe
 *   las sesiones. Como no recibe la ficha de esos estudiantes, la inscripción guarda su nombre y curso.
 * - No se eliminan: se cierran (`status: 'cerrado'`).
 */
import { validation } from '../../shared/errors';
import { hasPerm, type SessionClaims } from '../../shared/jwt_auth';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import { clave, entero, fecha, ids, lista, objeto, opcion, RE, sinRepetir, texto, type Data } from '../../shared/validar';

const PROPIOS = new Set(['id', 'rev', 'author_id', 'updated_at', 'updated_by', 'deleted_at', 'schema_v', 'sesiones']);
const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const gestiona = (u: SessionClaims) => hasPerm(u, 'libro.edit_fichas');
const responsable = (u: SessionClaims, r: Data) => Array.isArray(r.responsible_ids) && r.responsible_ids.includes(u.sub);

export function workshopVisible(u: SessionClaims, r: HeadlessRecord): HeadlessRecord | null {
  return gestiona(u) || responsable(u, r) ? r : null;
}

export function workshopAuthorize(u: SessionClaims, op: MutateOp, cur: HeadlessRecord | undefined): boolean {
  if (op.op === 'delete' || (op.expectedRev > 0 && !cur)) return false;
  if (gestiona(u)) return true;
  if (!cur || !responsable(u, cur)) return false;
  const data = op.data ?? {};
  return [...new Set([...Object.keys(cur), ...Object.keys(data)])].every((k) => PROPIOS.has(k) || igual(cur[k], data[k]));
}

export function prepareWorkshop(u: SessionClaims, op: MutateOp, cur: Data | undefined, year: number | undefined): Data {
  const d = op.data ?? {};
  const taller_id = clave(d.taller_id, 'taller_id', /^mtx_[A-Za-z0-9_-]{1,100}$/);
  if (op.id !== `wsh_${taller_id.slice(4)}`) throw validation('El id no corresponde al taller', { id: op.id, field: 'id' });
  const estudiantes = lista(d.estudiantes, 'estudiantes', 150).map((raw) => {
    const e = objeto(raw, 'estudiantes');
    const desde = fecha(e.desde, 'desde', true);
    const hasta = fecha(e.hasta, 'hasta');
    if (hasta && hasta < desde) throw validation('La fecha de retiro es anterior a la de inscripción', { field: 'hasta' });
    return { student_id: clave(e.student_id, 'student_id', RE.student), nombre: texto(e.nombre, 'nombre', 160, true), curso: texto(e.curso, 'curso', 60), desde, hasta };
  });
  sinRepetir(estudiantes.map((e) => e.student_id), 'estudiantes', 'Un estudiante está inscrito dos veces');
  const cupos = d.cupos === undefined || d.cupos === '' || d.cupos === null ? '' : entero(d.cupos, 'cupos', 1, 150);
  if (cupos !== '' && estudiantes.filter((e) => !e.hasta).length > cupos) throw validation(`El taller tiene ${cupos} cupos`, { field: 'estudiantes' });

  const inscritos = new Set(estudiantes.map((e) => e.student_id));
  const sesiones = lista(d.sesiones, 'sesiones', 250).map((raw) => {
    const s = objeto(raw, 'sesiones');
    const dia = fecha(s.fecha, 'fecha', true);
    if (year && !dia.startsWith(`${year}-`)) throw validation(`El libro de ${year} solo recibe sesiones de ${year}`, { field: 'fecha' });
    const ausentes = ids(s.ausentes, 'ausentes', RE.student, 150);
    const justificados = ids(s.justificados, 'justificados', RE.student, 150);
    if ([...ausentes, ...justificados].some((id) => !inscritos.has(id))) throw validation('Hay asistencia de estudiantes que no están inscritos', { field: 'sesiones' });
    if (justificados.some((id) => ausentes.includes(id))) throw validation('Un estudiante no puede estar ausente y justificado a la vez', { field: 'sesiones' });
    return { fecha: dia, ausentes, justificados, nota: texto(s.nota, 'nota', 500) };
  });
  sinRepetir(sesiones.map((s) => s.fecha), 'sesiones', 'Hay dos sesiones en la misma fecha');
  return {
    taller_id,
    status: opcion(d.status, 'status', ['abierto', 'cerrado'], 'abierto'),
    author_id: cur ? cur.author_id : u.sub,
    titulo: texto(d.titulo, 'titulo', 160, true),
    responsible_ids: ids(d.responsible_ids, 'responsible_ids', RE.user, 10),
    cupos,
    estudiantes,
    sesiones,
  };
}
