/** Docente elegido en «Ver como»: su lista y su sesión, armada como lo hace el servidor al ingresar. */
import { cursosDeLectura } from '../../../../backends/shared/niveles';
import { courseScope, effectivePerms, ROLE_PERMS } from '../../../../backends/shared/rbac';
import { shortName } from './semana';
import type { SessionUser } from './session';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export const docentesVigentes = (users: Rec[]): Rec[] =>
  users.filter((u) => u.role === 'docente' && (u.status === undefined || u.status === 'active')).sort((a, b) => shortName(a).localeCompare(shortName(b), 'es'));

/** El elegido o, si no es docente (en Actividades se puede mirar a cualquiera), el primero que tenga cursos. */
export const docenteElegido = (docentes: Rec[], id: string): Rec | undefined => docentes.find((d) => d.id === id) ?? docentes.find((d) => lista(d.assigned_courses).length > 0) ?? docentes[0];

export function sesionDocente(p: Rec, users: Rec[], todos: Rec[]): SessionUser {
  const titularId = s(p.replaces_user_id) || null;
  const titular = titularId ? users.find((u) => u.id === titularId && u.status === 'active') : undefined;
  const courses = courseScope('docente', [...lista(p.assigned_courses), ...lista(titular?.assigned_courses)]);
  const lectura = cursosDeLectura(todos, courses);
  return {
    id: p.id,
    email: s(p.email),
    nombres: s(p.nombres),
    apellidos: s(p.apellidos),
    role: 'docente',
    perms: effectivePerms('docente', p.perms, p.revoked_perms),
    courses,
    ...(lectura.length ? { readCourses: lectura } : {}),
    replacesUserId: titularId,
  };
}

/** Un docente cualquiera, para saber qué páginas existen en su menú. */
export const DOCENTE_BASE: SessionUser = { id: '', email: '', nombres: '', apellidos: '', role: 'docente', perms: [...ROLE_PERMS.docente], courses: [], replacesUserId: null };
