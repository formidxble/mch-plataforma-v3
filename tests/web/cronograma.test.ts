import { describe, expect, it } from 'vitest';
import type { Catalog } from '../../apps/web/src/lib/catalog';
import { anioPorDefecto, cambiadas, filas, mesesDe, opsCronograma, resumenes, sesionesDe, totales } from '../../apps/web/src/lib/cronograma';
import type { Rec } from '../../apps/web/src/lib/sync';

const cat = {
  unidades: [
    { curso: '1b', asignatura: 'matematica', unidad: '1', etiqueta: 'Unidad 1' },
    { curso: '1b', asignatura: 'matematica', unidad: '2', etiqueta: 'Unidad 2', nombre: 'Fracciones' },
    { curso: '1b', asignatura: 'matematica', unidad: 'transversal', etiqueta: 'Transversal' },
    { curso: '2b', asignatura: 'matematica', unidad: '1', etiqueta: 'Unidad 1' },
  ],
} as unknown as Catalog;
const a = { curso: '1b', asignatura: 'matematica', anio: 2027, author_id: 'usr_1' };
const plan = (id: string, extra: Record<string, unknown> = {}): Rec => ({ id, rev: 3, ...a, unidad: '1', title: `Plan ${id}`, lessons: [{}, {}], observations: 'Propias', ...extra });

describe('cronograma anual', () => {
  it('parte de las unidades del programa y suma las del docente, sin las de otros años o personas', () => {
    const f = filas(cat, [plan('p1', { meses: [4, 3, 3, 1, 'x'], sesiones: 12 }), plan('otro', { author_id: 'usr_2' }), plan('viejo', { anio: 2026 }), plan('mia', { unidad: '', title: 'Repaso', lessons: [] })], a);
    expect(f.map((x) => [x.key, x.titulo, x.meses, x.sesiones, x.planificadas])).toEqual([
      ['p1', 'Plan p1', [3, 4], 12, 2],
      ['nueva:2', 'Unidad 2: Fracciones', [], 0, 0],
      ['mia', 'Repaso', [], 0, 0],
    ]);
    expect(totales(f)).toEqual({ previstas: 12, planificadas: 2 });
    // «Transversal» aparece solo si ya tiene registro.
    expect(filas(cat, [plan('t', { unidad: 'transversal' })], a).map((x) => x.key)).toEqual(['nueva:1', 'nueva:2', 't']);
  });

  it('valores dañados cuentan como vacíos', () => {
    expect(mesesDe({ id: 'x', rev: 1, meses: 'marzo' })).toEqual([]);
    expect(sesionesDe({ id: 'x', rev: 1, sesiones: -4 })).toBe(0);
    expect(sesionesDe({ id: 'x', rev: 1, sesiones: 5000 })).toBe(0);
  });

  it('guarda solo lo que cambió: conserva las clases del planificador y crea borradores nuevos', () => {
    const f = filas(cat, [plan('p1', { meses: [3], sesiones: 8, status: 'revisada' })], a);
    expect(cambiadas(f, { p1: { meses: [3], sesiones: 8 } })).toEqual([]);
    const ops = opsCronograma(cambiadas(f, { p1: { meses: [3, 4] }, 'nueva:2': { sesiones: 10 } }), a);
    expect(ops).toHaveLength(2);
    expect(ops[0]).toMatchObject({ table: 'unit_plannings', id: 'p1', expectedRev: 3, data: { title: 'Plan p1', meses: [3, 4], sesiones: 8, status: 'revisada', observations: 'Propias', lessons: [{}, {}] } });
    expect(ops[1]).toMatchObject({ expectedRev: 0, data: { curso: '1b', asignatura: 'matematica', unidad: '2', anio: 2027, title: 'Unidad 2: Fracciones', status: 'borrador', lessons: [], meses: [], sesiones: 10 } });
    expect(String(ops[1]!.id)).toMatch(/^upl_/);
  });

  it('resumen de UTP: una línea por docente, curso y asignatura con algo anotado', () => {
    const r = resumenes([plan('p1', { meses: [3], sesiones: 8 }), plan('p2', { unidad: '2', sesiones: 6, lessons: [] }), plan('p3', { author_id: 'usr_2' }), plan('p4', { anio: 2026, sesiones: 5 })], 2027);
    expect(r).toEqual([{ ...a, key: 'usr_1|1b|matematica', unidades: 2, previstas: 14, planificadas: 2 }]);
  });

  it('en diciembre propone el año siguiente', () => {
    expect(anioPorDefecto(2026, '2026-11-30')).toBe(2026);
    expect(anioPorDefecto(2026, '2026-12-29')).toBe(2027);
    expect(anioPorDefecto(2027, '2026-12-29')).toBe(2027);
  });
});
