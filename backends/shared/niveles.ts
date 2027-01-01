/** Nivel de un curso según su nombre y cursos que rinden Simce. Lo usan el ingreso (API_CORE) y la web. */
const plain = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Nivel (0 Prekínder, 1 Kínder, 2–9 Básica, 10–13 Media) y letra de un curso. */
export function nivelDeNombre(name: unknown): { nivel: number; letra: string } | null {
  const n = plain(typeof name === 'string' ? name : '').trim();
  if (/^pre.?kinder/.test(n)) return { nivel: 0, letra: /\b([a-z])$/.exec(n)?.[1] ?? '' };
  if (/^kinder/.test(n)) return { nivel: 1, letra: /\b([a-z])$/.exec(n)?.[1] ?? '' };
  const m = /^(\d)\s*[°ºo]?\s*(?:ano\s+)?(basico|medio)\s*([a-z])?$/.exec(n);
  if (!m) return null;
  return { nivel: (m[2] === 'basico' ? 1 : 9) + Number(m[1]), letra: m[3] ?? '' };
}

/** Rinden Simce 4°, 6° y 8° Básico y 2° Medio (confirmado por el colegio, 01-01-2027). */
const NIVELES_SIMCE = new Set([5, 7, 9, 11]);

interface Curso {
  id: string;
  name?: unknown;
  status?: unknown;
}

/** Nivel del curso si rinde Simce; `null` si no. */
export function nivelSimce(course: Curso): number | null {
  const n = nivelDeNombre(course.name)?.nivel;
  return n !== undefined && NIVELES_SIMCE.has(n) ? n : null;
}

/**
 * Cursos que un docente lee sin tenerlos asignados: los demás del mismo nivel cuando hace clases en uno que rinde Simce.
 * `assigned` son sus cursos asignados (incluidos los del titular a quien reemplaza).
 */
export function cursosDeLectura(courses: Curso[], assigned: readonly string[]): string[] {
  const activos = courses.filter((c) => c.status !== 'inactivo');
  const niveles = new Set(activos.filter((c) => assigned.includes(c.id)).map(nivelSimce).filter((n) => n !== null));
  return activos.filter((c) => !assigned.includes(c.id) && niveles.has(nivelSimce(c) ?? -1)).map((c) => c.id);
}

/**
 * Tablas que se leen en esos cursos: lo que muestra la ficha del curso y del estudiante. Quedan fuera salud, traspaso,
 * evaluaciones, apuntes y casos.
 */
export const TABLAS_LECTURA: ReadonlySet<string> = new Set(['students', 'student_events', 'course_events', 'attendance', 'agreements', 'evidences', 'grades', 'plans', 'results']);
