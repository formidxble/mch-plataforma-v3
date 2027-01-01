import { describe, expect, it } from 'vitest';
import { agruparCursos, rindeSimce } from '../../apps/web/src/lib/misCursos';
import type { Rec } from '../../apps/web/src/lib/sync';

const curso = (id: string, name: string, ciclo: string, jefe = '') => ({ id, rev: 1, name, ciclo, status: 'activo', profesor_jefe_id: jefe }) as Rec;
const CURSOS = [
  curso('4a', '4° Básico A', 'Primer ciclo'),
  curso('5a', '5° Básico A', 'Segundo ciclo', 'doc'),
  curso('6a', '6° Básico A', 'Segundo ciclo'),
  curso('6b', '6° Básico B', 'Segundo ciclo'),
  curso('1ma', '1° Medio A', 'Enseñanza media'),
  curso('2ma', '2° Medio A', 'Enseñanza media'),
];
const clase = (course_id: string, user_id = 'doc', type = 'clase') => ({ id: `${user_id}${course_id}${type}`, rev: 1, user_id, course_id, type }) as Rec;
const DOC = { id: 'doc', replacesUserId: null, courses: ['5a', '6a', '1ma'] };
const ver = (g: ReturnType<typeof agruparCursos>) => g.map((x) => [x.titulo, x.cursos.map((c) => c.id)]);

describe('cursos del docente', () => {
  it('separa jefatura, clases por ciclo y el resto del nivel Simce, sin repetir cursos', () => {
    expect(ver(agruparCursos(CURSOS, [clase('5a'), clase('6a'), clase('1ma'), clase('4a', 'otro'), clase('2ma', 'doc', 'turno')], DOC))).toEqual([
      ['Jefatura', ['5a']],
      ['Clases · Segundo ciclo', ['6a']],
      ['Clases · Media', ['1ma']],
      ['Simce · Resto del nivel', ['6b']],
    ]);
  });

  it('sin clases en el horario usa los cursos asignados; quien reemplaza ve los del titular', () => {
    expect(ver(agruparCursos(CURSOS, [], { ...DOC, courses: ['1ma'] }))).toEqual([['Jefatura', ['5a']], ['Clases · Media', ['1ma']]]);
    expect(ver(agruparCursos(CURSOS, [clase('1ma')], { id: 'ree', replacesUserId: 'doc', courses: ['5a', '1ma'] }))).toEqual([['Jefatura', ['5a']], ['Clases · Media', ['1ma']]]);
  });

  it('rinden Simce 4°, 6° y 8° Básico y 2° Medio', () => {
    expect(CURSOS.filter(rindeSimce).map((c) => c.id)).toEqual(['4a', '6a', '6b', '2ma']);
  });
});
