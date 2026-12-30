import { describe, expect, it } from 'vitest';
import type { Catalog, CatOa } from '../../apps/web/src/lib/catalog';
import { ordenarGrupos } from '../../apps/web/src/lib/bancoCiclos';
import { lessonOptions } from '../../apps/web/src/lib/banco';
import { filas } from '../../apps/web/src/lib/cronograma';
import { normalizePlanHistory } from '../../apps/web/src/lib/historialPlan';
import { diaVigente, leerInformes, logroPorOa, materialPorOa, simceDeCurso } from '../../apps/web/src/lib/informesMaterial';
import { basePorReforzar, cursoAnterior, oasReutilizables, objetivoDesdeOa, propuestaCronograma, ubicacionEnCatalogo, usosPrevios } from '../../apps/web/src/lib/oaPlanificacion';
import type { Rec } from '../../apps/web/src/lib/sync';

const oa = (curso: string, asignatura: string, numero: number, unidades: string[], descripcion = `Objetivo ${numero}: • viñeta`): CatOa => ({ id: `oa_${curso}_${asignatura}_${numero}`, codigo: `OA ${numero}`, numero, curso, asignatura, eje: 'Eje', descripcion, unidades, estandares_simce: [] });
const MAT = 'matematica';
const cat: Catalog = {
  catalog_version: 't', fuente: '', actualizado: '',
  cursos: [], asignaturas: [], estandares_simce: [],
  unidades: ['1', '2', '3'].map((unidad) => ({ curso: '4b', asignatura: MAT, unidad, etiqueta: `Unidad ${unidad}` })),
  oas: [
    oa('3b', MAT, 1, ['1']), oa('3b', MAT, 2, ['1']),
    oa('4b', MAT, 1, ['1', '2']), oa('4b', MAT, 2, ['1']), oa('4b', MAT, 3, ['2']), oa('4b', MAT, 4, ['3']),
    oa('6b', 'lenguaje-y-comunicacion', 1, ['1']), oa('7b', 'lengua-y-literatura', 1, ['1']),
  ],
};
const id = (n: number, c = '4b') => `oa_${c}_${MAT}_${n}`;
const dia = (letra: string, anio: number, periodo: string, estudiantes: number, oas: [string, number, number][], curso = '4b') =>
  ({ id: `rpt_${curso}${letra}${anio}${periodo}`, rev: 1, kind: 'dia', anio, periodo, curso, asignatura: MAT, letra, estudiantes, oas: oas.map(([x, logro, preguntas]) => ({ oa: x, codigo: 'OA', eje: 'E', logro, preguntas })) }) as unknown as Rec;
const plan = (r: Record<string, unknown>) => normalizePlanHistory({ id: `plh_${JSON.stringify(r).length}_${r.anio}_${r.unidad}`, rev: 1, anio: 2026, curso: '4b', asignatura: MAT, tipo: 'unidad', estado: 'completa', unidad: '', oas: [], ...r });

describe('logro por OA', () => {
  it('pondera por estudiantes y no mezcla mediciones de distinta fecha', () => {
    const { dia: d } = leerInformes([dia('A', 2026, 'cierre', 20, [[id(1), 30, 4]]), dia('B', 2026, 'cierre', 10, [[id(1), 60, 2]]), dia('A', 2026, 'diagnostico', 20, [[id(1), 90, 4], [id(2), 10, 1]])]);
    const l = logroPorOa(d);
    expect(l.get(id(1))).toMatchObject({ logro: 40, preguntas: 4, periodo: 'cierre' });
    expect(l.get(id(1))!.secciones.map((x) => x.letra)).toEqual(['A', 'B']);
    // Un OA que solo se midió antes conserva esa medición.
    expect(l.get(id(2))).toMatchObject({ logro: 10, periodo: 'diagnostico' });
    expect(diaVigente(d)).toHaveLength(2);
  });

  it('lee datos incompletos sin fallar y toma el SIMCE más reciente', () => {
    const inf = leerInformes([{ id: 'rpt_1', rev: 1, kind: 'dia' }, { id: 'rpt_2', rev: 1, kind: 'simce', anio: 2023, curso: '4b', asignatura: 'Lectura', puntaje: 1 }, { id: 'rpt_3', rev: 1, kind: 'simce', anio: 2025, curso: '4b', asignatura: 'Lectura', puntaje: 2, niveles: {} }, { id: 'rpt_4', rev: 1, kind: 'otro' }] as Rec[]);
    expect(inf.dia[0]).toMatchObject({ oas: [], niveles: null });
    expect(simceDeCurso(inf.simce, '4b', 'Lectura')).toMatchObject({ puntaje: 2, niveles: null });
    expect(inf.importacion).toBeNull();
  });

  it('cuenta solo material publicado y una vez por archivo', () => {
    expect(materialPorOa([{ id: 'a', rev: 1, status: 'activo', oas: [id(1), id(1)] }, { id: 'b', rev: 1, status: 'pendiente', oas: [id(1)] }] as Rec[]).get(id(1))).toBe(1);
  });
});

describe('OA reutilizables', () => {
  it('ofrece los del programa y los de cada año, sin plantillas vacías ni OA fuera del catálogo', () => {
    const h = [plan({ unidad: '1', oas: [id(3), 'oa_inventado'] }), plan({ unidad: '1', anio: 2025, oas: [id(2), id(1)] }), plan({ unidad: '1', anio: 2025, estado: 'vacia', oas: [id(4)] })];
    expect(oasReutilizables(cat, h, '4b', MAT, '1')).toEqual([{ origen: 'programa', oas: [id(1), id(2)] }, { origen: 2026, oas: [id(3)] }, { origen: 2025, oas: [id(1), id(2)] }]);
    expect(oasReutilizables(cat, h, '4b', MAT, '')).toEqual([]);
  });

  it('junta por año y unidad las planificaciones de varias letras', () => {
    const h = [plan({ unidad: '2', oas: [id(1)], letras: ['A'] }), plan({ unidad: '2', oas: [id(1)], letras: ['B'] }), plan({ unidad: '1', anio: 2025, oas: [id(1)] })];
    expect(usosPrevios(h, '4b', MAT).get(id(1))!.map((x) => [x.anio, x.unidad])).toEqual([[2026, '2'], [2025, '1']]);
  });

  it('lleva Física de 1° medio a su eje de Ciencias Naturales', () => {
    expect(ubicacionEnCatalogo({ curso: '1m', asignatura: 'fisica', unidad: '2' })).toEqual({ curso: '1m', asignatura: 'ciencias-naturales', unidad: 'fisica-2' });
    expect(ubicacionEnCatalogo({ curso: '3m', asignatura: 'fisica', unidad: '2' }).asignatura).toBe('fisica');
  });

  it('propone reforzar la base crítica del curso anterior', () => {
    const l = logroPorOa(leerInformes([dia('A', 2026, 'cierre', 20, [[id(1, '3b'), 49.9, 3], [id(2, '3b'), 50, 3]], '3b')]).dia);
    expect(basePorReforzar(cat, l, '4b', MAT).map((x) => x.oa.id)).toEqual([id(1, '3b')]);
    expect(cursoAnterior(cat, '7b', 'lengua-y-literatura')).toEqual({ curso: '6b', asignatura: 'lenguaje-y-comunicacion' });
    expect(cursoAnterior(cat, '1b', MAT)).toBeNull();
  });

  it('usa la descripción oficial sin viñetas como objetivo de clase', () => {
    expect(objetivoDesdeOa(cat.oas[2]!)).toBe('OA 1 · Objetivo 1');
  });

  it('sugiere primero la cesta y el material con los OA elegidos', () => {
    const m = [{ id: 'unidad', status: 'activo', curso: '4b', asignatura: MAT, unidad: '1', oas: [] }, { id: 'con_oa', status: 'activo', curso: '3b', asignatura: MAT, unidad: '1', oas: [id(1, '3b')] }, { id: 'cesta', status: 'activo', curso: '1b', oas: [] }].map((x) => ({ rev: 1, name: x.id, ...x })) as Rec[];
    expect(lessonOptions(m, { curso: '4b', asignatura: MAT, unidad: '1', oas: [id(1, '3b')] }, ['cesta']).map((x) => x.id)).toEqual(['cesta', 'con_oa', 'unidad']);
  });
});

describe('cronograma desde el año anterior', () => {
  const a = { curso: '4b', asignatura: MAT, anio: 2027, author_id: 'u' };
  const cron = plan({ tipo: 'cronograma', cronograma: [{ oa: id(1), meses: [3, 4, 5, 6] }, { oa: 'OA 2', meses: [3, 4] }, { oa: id(3), meses: [5, 6] }] });

  it('da a cada unidad los meses de sus OA propios, las fechas mandan y no pisa lo marcado', () => {
    const p = propuestaCronograma(cat, [cron, plan({ unidad: '3', oas: [id(4)], inicio: '2026-09-01', termino: '2026-10-15', sesiones_previstas: 9 })], filas(cat, [], a), a)!;
    expect(p.anio).toBe(2026);
    expect(p.cambios).toEqual({ 'nueva:1': { meses: [3, 4] }, 'nueva:2': { meses: [5, 6] }, 'nueva:3': { meses: [9, 10], sesiones: 9 } });
    const marcada = filas(cat, [{ id: 'upl_1', rev: 1, curso: '4b', asignatura: MAT, anio: 2027, author_id: 'u', unidad: '1', meses: [12], sesiones: 4 } as Rec], a);
    expect(Object.keys(propuestaCronograma(cat, [cron], marcada, a)!.cambios)).toEqual(['nueva:2']);
  });

  it('lee cronogramas por unidad y omite la que solo tiene OA compartidos todo el año', () => {
    const anual = [3, 4, 5, 6, 7, 8, 9, 10];
    const p = propuestaCronograma(cat, [plan({ tipo: 'cronograma', cronograma: [{ oa: 'Unidad 1', meses: [3] }, { oa: 'OA 1 / OA 3', meses: [5] }] })], filas(cat, [], a), a)!;
    expect(p.cambios).toEqual({ 'nueva:1': { meses: [3] }, 'nueva:2': { meses: [5] } });
    const q = propuestaCronograma(cat, [plan({ tipo: 'cronograma', cronograma: [{ oa: 'OA 1', meses: anual }, { oa: 'OA 2', meses: [3] }] })], filas(cat, [], a), a)!;
    expect(q.cambios).toEqual({ 'nueva:1': { meses: [3] } });
  });

  it('usa el último año con datos, nunca el mismo que se planifica', () => {
    expect(propuestaCronograma(cat, [{ ...cron, anio: 2025 }], filas(cat, [], a), a)?.anio).toBe(2025);
    expect(propuestaCronograma(cat, [{ ...cron, anio: 2027 }], filas(cat, [], a), a)).toBeNull();
  });
});

describe('orden del banco', () => {
  it('ordena por fecha del nombre o por año, y por nombre sin la fecha', () => {
    const g = ['2025-03-01_Zorro.pdf', '2026-01-02_Beta.pdf', 'Alfa.pdf'].map((name, i) => ({ primary: { id: String(i), rev: 1, name, anio: 2024 + i } as Rec, versions: [] }));
    const ver = (o: 'recientes' | 'nombre') => ordenarGrupos(g, o).map((x) => x.primary.name);
    expect(ver('recientes')).toEqual(['2026-01-02_Beta.pdf', 'Alfa.pdf', '2025-03-01_Zorro.pdf']);
    expect(ver('nombre')).toEqual(['Alfa.pdf', '2026-01-02_Beta.pdf', '2025-03-01_Zorro.pdf']);
  });
});
