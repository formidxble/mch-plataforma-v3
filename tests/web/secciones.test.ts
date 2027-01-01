import { describe, expect, it } from 'vitest';
import { ciclosDe, ciclosDelTexto, claseCursos, claseEvento, isWeekly, sectionOf } from '../../apps/web/src/lib/secciones';
import type { Rec } from '../../apps/web/src/lib/sync';

const e = (extra: Record<string, unknown>): Rec => ({ id: 'cal_1', rev: 1, section: 'ESTUDIANTES', ...extra });
const courses = new Map<string, Rec>([
  ['crs_k', { id: 'crs_k', rev: 1, name: 'Kínder', ciclo: 'Educación Parvularia' }],
  ['crs_1a', { id: 'crs_1a', rev: 1, name: '1° Básico A', ciclo: 'Primer ciclo' }],
  ['crs_2m', { id: 'crs_2m', rev: 1, name: '2° Medio A', ciclo: 'Enseñanza media' }],
]);

describe('secciones', () => {
  it('las antiguas UTP y PIE son de Colegio; una desconocida, de Estudiantes', () => {
    expect(['INFO', 'UTP', 'PIE', 'COLEGIO', 'EXTERNA', 'TALLERES', 'OTRA', ''].map((section) => sectionOf(e({ section })))).toEqual(['INFO', 'COLEGIO', 'COLEGIO', 'COLEGIO', 'EXTERNA', 'TALLERES', 'ESTUDIANTES', 'ESTUDIANTES']);
  });

  it('color de cada sección', () => {
    const clase = (section: string, title = 'Acto') => claseEvento(e({ section, title }));
    expect([clase('INFO'), clase('EXTERNA', 'Reunión RED PIE'), clase('TALLERES'), clase('COLEGIO'), clase('UTP')]).toEqual(['k-nota', 'k-ext', 'k-tal', 'k-col', 'k-col']);
    expect([clase('COLEGIO', 'Reunión equipo PIE'), clase('COLEGIO', 'Trabajo colaborativo 2° ciclo'), clase('PIE', 'Jornada')]).toEqual(['k-pie', 'k-pie', 'k-pie']);
    expect(clase('COLEGIO', 'Caminata a pie')).toBe('k-col');
  });
});

describe('ciclos de una actividad de estudiantes', () => {
  it.each([
    ['Ensayo general SIMCE 4° básicos', ['C1']],
    ['Kínder y NT1', ['C1']],
    ['Reunión de apoderados 2 ciclo', ['C2']],
    ['Spelling Bee 2° Ciclo', ['C2']],
    ['SIMCE 6°', ['C2']],
    ['5° y 6° tentativo', ['C2']],
    ['ENSAYO SIMCE 2M', ['EM']],
    ['Taller Vocacional UST (3MB, 4MA)', ['EM']],
    ['Casa abierta USS - IV° Medios', ['EM']],
    ['Reunión de apoderados media', ['EM']],
    ['Ciclo 3: Visita Trabun', ['EM']],
    ['Audición (1° a 8°)', ['C1', 'C2']],
    ['Párvulo, 1° Ciclo y E. Media', ['C1', 'EM']],
    ['Todos los cursos', ['C1', 'C2', 'EM']],
    ['Actividad 1° recreo', []],
    ['1° Simulacro SISMO', []],
    ['Inicio clases 2° Semestre', []],
    ['Aniversario N°70', []],
    ['Media jornada de reflexión', []],
    ['Día Mundial del Medio Ambiente', []],
  ])('%s', (texto, ciclos) => {
    expect(ciclosDelTexto(texto)).toEqual(ciclos);
  });

  it('un ciclo lleva su color; varios o ninguno, azul', () => {
    expect(claseEvento(e({ title: 'Salida 1° básicos' }))).toBe('k-c1');
    expect(claseEvento(e({ title: 'Salida', detail_lines: ['09:00 | 7° Básico A | Museo |'] }))).toBe('k-c2');
    expect(claseEvento(e({ title: 'Salida', courses: ['crs_2m'] }), courses)).toBe('k-em');
    expect(claseEvento(e({ title: 'Salida', courses: ['crs_k', 'crs_1a'] }), courses)).toBe('k-c1');
    expect(claseEvento(e({ title: 'Salida', courses: ['crs_1a', 'crs_2m'] }), courses)).toBe('k-est');
    expect(claseEvento(e({ title: 'Día del libro' }))).toBe('k-est');
  });

  it('lo marcado a mano manda sobre lo que dice el título', () => {
    expect(ciclosDe(e({ title: 'Salida 1° básicos', ciclos: ['EM', 'C2'] }))).toEqual(['C2', 'EM']);
    expect(claseEvento(e({ title: 'Salida 1° básicos', ciclos: [] }))).toBe('k-est');
  });
});

it('sin la casilla Semana guardada, la actividad sí aparece en la semana', () => {
  expect([e({}), e({ weekly: true }), e({ weekly: false })].map(isWeekly)).toEqual([true, true, false]);
});

describe('claseCursos (horarios, evaluaciones y citas)', () => {
  it('usa el ciclo de la ficha o del nombre del curso, y azul si son varios', () => {
    expect(claseCursos([{ ciclo: 'Educación Parvularia', name: 'Kínder' }])).toBe('k-c1');
    expect(claseCursos([{ nombre: '7° Básico A' }, { nombre: '8° Básico B' }])).toBe('k-c2');
    expect(claseCursos([{ ciclo: 'Enseñanza media', name: '1° Medio A' }])).toBe('k-em');
    expect(claseCursos([{ name: '4° Básico A' }, { name: '5° Básico A' }])).toBe('k-est');
    expect(claseCursos([])).toBe('k-est');
  });
});
