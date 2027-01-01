/** Cursos de un docente, agrupados: su jefatura, donde hace clases (por ciclo) y lo que falta de cada nivel que rinde Simce. */
import { nivelDe } from './pasoCurso';
import { cicloDeCurso, CICLOS } from './secciones';
import type { Rec } from './sync';

/** Niveles que rinden Simce: 4°, 6° y 8° Básico y 2° Medio (en la escala de `nivelDe`, Kínder es 1 y 1° Medio es 10). */
const NIVELES_SIMCE = new Set([5, 7, 9, 11]);
const nivelSimce = (c: Rec): number | null => {
  const n = nivelDe(c)?.nivel;
  return n !== undefined && NIVELES_SIMCE.has(n) ? n : null;
};
export const rindeSimce = (c: Rec): boolean => nivelSimce(c) !== null;

export interface GrupoCursos {
  titulo: string;
  cursos: Rec[];
}

/** Cursos en que la persona (o el titular a quien reemplaza) es profesor jefe. */
export const jefaturasDe = (courses: Rec[], u: { id: string; replacesUserId: string | null }): Rec[] => courses.filter((c) => !!c.profesor_jefe_id && (c.profesor_jefe_id === u.id || c.profesor_jefe_id === u.replacesUserId));

/**
 * Cada curso aparece una sola vez. Las clases salen del horario; quien aún no tiene clases en él conserva sus cursos
 * asignados. `courses` viene activo y ordenado.
 */
export function agruparCursos(courses: Rec[], bloques: Rec[], u: { id: string; replacesUserId: string | null; courses: string[] }): GrupoCursos[] {
  const jefatura = jefaturasDe(courses, u);
  const enHorario = new Set(bloques.filter((b) => b.type === 'clase' && b.course_id && (b.user_id === u.id || (u.replacesUserId && b.user_id === u.replacesUserId))).map((b) => b.course_id));
  const conClases = courses.filter((c) => (enHorario.size ? enHorario.has(c.id) : u.courses.includes(c.id)));
  const clases = conClases.filter((c) => !jefatura.includes(c));
  const niveles = new Set([...jefatura, ...conClases].map(nivelSimce).filter((n) => n !== null));
  const simce = courses.filter((c) => niveles.has(nivelSimce(c) ?? -1) && !jefatura.includes(c) && !clases.includes(c));
  return [
    { titulo: 'Jefatura', cursos: jefatura },
    ...CICLOS.map((k) => ({ titulo: `Clases · ${k.label}`, cursos: clases.filter((c) => cicloDeCurso(c) === k.id) })),
    { titulo: 'Clases · Otros cursos', cursos: clases.filter((c) => !cicloDeCurso(c)) },
    { titulo: 'Simce · Resto del nivel', cursos: simce },
  ].filter((g) => g.cursos.length);
}
