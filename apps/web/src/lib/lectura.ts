/**
 * Cursos de solo lectura: quien hace clases en un curso que rinde Simce abre las fichas de todo el nivel. Sus listas,
 * alertas y formularios siguen siendo los de sus propios cursos; lo demás aparece solo al abrir esas fichas o al buscar.
 */
import { TABLAS_LECTURA } from '../../../../backends/shared/niveles';
import type { SessionUser } from './session';
import type { Rec } from './sync';

/** Lo que se puede hacer en un curso propio y no en uno de solo lectura. */
const ESCRIBEN = new Set(['libro.create_events', 'libro.course_events', 'libro.edit_fichas', 'libro.attendance_edit']);

const cursoDe = (r: Rec): unknown => (r.scope_type === 'course' ? r.scope_id || r.course_id : r.course_id);

/** Filas de una tabla sin las de los cursos que solo se leen. Misma referencia si no hay nada que quitar. */
export function sinSoloLectura(table: string, rows: Rec[], ajenos: string[] | undefined): Rec[] {
  if (!ajenos?.length || !TABLAS_LECTURA.has(table)) return rows;
  const propias = rows.filter((r) => !ajenos.includes(String(cursoDe(r) ?? '')));
  return propias.length === rows.length ? rows : propias;
}

/** La misma persona mirando también los cursos de solo lectura: los ve, pero sin nada que escribir. */
export function comoLector(u: SessionUser): SessionUser {
  const { readCourses = [], ...resto } = u;
  return { ...resto, courses: [...u.courses, ...readCourses], perms: u.perms.filter((p) => !ESCRIBEN.has(p)) };
}
