import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  descripcionCorta,
  ejeDeHabilidad,
  enfoqueSimce,
  habilidadesDePrueba,
  oaPorEstandarSheets,
  orderCaminoSubjects,
  proximoCursoConSimce,
  significanciaTexto,
  skillBarState,
} from '../../apps/web/src/lib/caminoEstandar';
import type { Catalog, CatOa } from '../../apps/web/src/lib/catalog';
import type { SimceReport } from '../../apps/web/src/lib/informesMaterial';
import { pruebas } from '../../apps/web/src/lib/trayectorias';
import { buildXlsx } from '../../apps/web/src/lib/xlsx';

const cat = JSON.parse(readFileSync(new URL('../../apps/web/public/catalogo/oa-catalog.json', import.meta.url), 'utf8')) as Catalog;
const byStd = new Map<string, CatOa[]>();
for (const o of cat.oas) for (const e of o.estandares_simce) byStd.set(e.id, [...(byStd.get(e.id) ?? []), o]);
const oasOf = (id: string) => byStd.get(id) ?? [];

const cursos = new Map(cat.cursos.map((c) => [c.id, c.nombre]));
const asigs = new Map(cat.asignaturas.map((a) => [a.id, a.nombre]));
const lookup = {
  cat,
  cursoName: (id: string) => cursos.get(id) ?? id,
  asigName: (id: string) => asigs.get(id) ?? id,
  oasDeEstandar: oasOf,
};

function makeSimce(overrides: Partial<SimceReport> = {}): SimceReport {
  return {
    id: 'rpt_test',
    anio: 2025,
    curso: '4b',
    asignatura: 'Matemática',
    puntaje: 260,
    nacional: 250,
    gse: 245,
    dependencia: 240,
    niveles: { insuficiente: 40, elemental: 25, adecuado: 35 },
    historia: [],
    ejes: [],
    vs_nacional: 'más alto',
    vs_gse: 'similar',
    vs_anterior: 'similar',
    nota: '',
    fuente: 'Prueba',
    ...overrides,
  };
}

describe('camino al estándar (lógica pura)', () => {
  const all = pruebas(cat);

  it('ordena las asignaturas en Matemática, Lectura, Historia', () => {
    expect(orderCaminoSubjects(['Historia, Geografía y Ciencias Sociales', 'Lectura', 'Matemática'])).toEqual([
      'Matemática',
      'Lectura',
      'Historia, Geografía y Ciencias Sociales',
    ]);
  });

  it('relaciona habilidad → eje del informe SIMCE (Medición propio en 4°B, dentro de Geometría en 8°B/2°M)', () => {
    const r4 = makeSimce({
      curso: '4b',
      ejes: [
        { eje: 'Números y operaciones', valor: 4, historia: [] },
        { eje: 'Patrones y álgebra', valor: 6, historia: [] },
        { eje: 'Geometría', valor: 7, historia: [] },
        { eje: 'Medición', valor: 5, historia: [] },
        { eje: 'Datos y probabilidades', valor: 7, historia: [] },
      ],
    });
    expect(ejeDeHabilidad('MAT-NUM-OPER', r4)).toBe('Números y operaciones');
    expect(ejeDeHabilidad('MAT-NUM-FRAC', r4)).toBe('Números y operaciones');
    expect(ejeDeHabilidad('MAT-ALG-FUNC', r4)).toBe('Patrones y álgebra');
    expect(ejeDeHabilidad('MAT-GEO-FIG', r4)).toBe('Geometría');
    expect(ejeDeHabilidad('MAT-MED', r4)).toBe('Medición');
    expect(ejeDeHabilidad('MAT-DAT-EST', r4)).toBe('Datos y probabilidades');

    const r8 = makeSimce({
      curso: '8b',
      ejes: [
        { eje: 'Números', valor: 5, historia: [] },
        { eje: 'Álgebra y funciones', valor: 6, historia: [] },
        { eje: 'Geometría', valor: 7, historia: [] },
        { eje: 'Probabilidad y estadística', valor: 6, historia: [] },
      ],
    });
    expect(ejeDeHabilidad('MAT-MED', r8)).toBe('Geometría');
    expect(ejeDeHabilidad('MAT-ALG-ECU', r8)).toBe('Álgebra y funciones');
    expect(ejeDeHabilidad('MAT-DAT-PROB', r8)).toBe('Probabilidad y estadística');

    const rLec = makeSimce({
      asignatura: 'Lectura',
      ejes: [
        { eje: 'Localizar', valor: 7, historia: [] },
        { eje: 'Interpretar y relacionar', valor: 5, historia: [] },
        { eje: 'Reflexionar', valor: 6, historia: [] },
      ],
    });
    expect(ejeDeHabilidad('LEC-LOC', rLec)).toBe('Localizar');
    expect(ejeDeHabilidad('LEC-INT-TEMA', rLec)).toBe('Interpretar y relacionar');
    expect(ejeDeHabilidad('LEC-INT-CAUSA', rLec)).toBe('Interpretar y relacionar');
    expect(ejeDeHabilidad('LEC-REF', rLec)).toBe('Reflexionar');

    const rHis = makeSimce({
      curso: '8b',
      asignatura: 'Historia, Geografía y Ciencias Sociales',
      ejes: [
        { eje: 'Historia', valor: 5, historia: [] },
        { eje: 'Geografía', valor: 6, historia: [] },
        { eje: 'Formación Ciudadana', valor: 6, historia: [] },
      ],
    });
    expect(ejeDeHabilidad('HIS-HCH', rHis)).toBe('Historia');
    expect(ejeDeHabilidad('HIS-HUN', rHis)).toBe('Historia');
    expect(ejeDeHabilidad('HIS-UTE', rHis)).toBe('Historia');
    expect(ejeDeHabilidad('HIS-GEO', rHis)).toBe('Geografía');
    expect(ejeDeHabilidad('HIS-FCI', rHis)).toBe('Formación Ciudadana');
    expect(ejeDeHabilidad('HIS-FUE', rHis)).toBeNull();
    expect(ejeDeHabilidad('MAT-MED', null)).toBeNull();
  });

  it('detecta eje o ejes con menor resultado y cuándo todos son parejos', () => {
    expect(enfoqueSimce(null)).toEqual({ lowest: null, weak: [], parejos: false });
    expect(enfoqueSimce({ ejes: [{ eje: 'A', valor: null, historia: [] }] })).toEqual({ lowest: null, weak: [], parejos: false });

    const single = enfoqueSimce({
      ejes: [
        { eje: 'Números', valor: 4, historia: [] },
        { eje: 'Geometría', valor: 7, historia: [] },
      ],
    });
    expect(single).toEqual({ lowest: 4, weak: [{ eje: 'Números', valor: 4 }], parejos: false });

    const tied = enfoqueSimce({
      ejes: [
        { eje: 'Números', valor: 5, historia: [] },
        { eje: 'Geometría', valor: 5, historia: [] },
        { eje: 'Datos', valor: 7, historia: [] },
      ],
    });
    expect(tied.parejos).toBe(false);
    expect(tied.weak.map((e) => e.eje)).toEqual(['Números', 'Geometría']);

    const flat = enfoqueSimce({
      ejes: [
        { eje: 'Localizar', valor: 6, historia: [] },
        { eje: 'Interpretar', valor: 6, historia: [] },
      ],
    });
    expect(flat).toEqual({ lowest: 6, weak: [], parejos: true });
  });

  it('encuentra el siguiente curso con resultado SIMCE en la misma asignatura', () => {
    const lecTests = all.filter((p) => p.asignatura === 'Lectura');
    const lec2b = lecTests.find((p) => p.curso === '2b')!;
    const lec6b = lecTests.find((p) => p.curso === '6b')!;
    const reports = [makeSimce({ curso: '4b', asignatura: 'Lectura' })];

    expect(proximoCursoConSimce(cat, lecTests, lec2b, reports)?.curso).toBe('4b');
    expect(proximoCursoConSimce(cat, lecTests, lec6b, reports)).toBeNull();
  });

  it('redacta textos de significancia estadística en español de Chile', () => {
    expect(significanciaTexto('similar', 'anterior')).toBe('Similar a la medición anterior');
    expect(significanciaTexto('más alto', 'anterior')).toBe('Significativamente más alto que la medición anterior');
    expect(significanciaTexto('similar', 'comparacion')).toBe('En un nivel similar');
    expect(significanciaTexto('más bajo', 'comparacion')).toBe('Significativamente más bajo');
    expect(significanciaTexto('', 'comparacion')).toBe('');
  });

  it('agrupa estándares, cursos y OA directos por habilidad del estándar', () => {
    const mat4 = all.find((p) => p.id === 'matematica-4b')!;
    const data = habilidadesDePrueba(cat, mat4, oasOf);

    expect(data.courses).toEqual(['1b', '2b', '3b', '4b']);
    expect(data.habilidades.length).toBeGreaterThan(0);

    const numOper = data.habilidades.find((h) => h.id === 'MAT-NUM-OPER')!;
    expect(numOper).toBeDefined();
    expect(numOper.standards.some((s) => s.codigo === 'M4-NUM-01')).toBe(true);
    expect(numOper.oaByCourse.get('1b')!.some((o) => o.id === 'oa_1b_matematica_5')).toBe(true);
    // OA 1 de 4° básico es directo al estándar M4-NUM-01; OA 5 de 1° básico es indirecto.
    expect(numOper.directOaByStd.get('sim_m4-num-01')!.has('oa_4b_matematica_1')).toBe(true);
    expect(numOper.directOaByStd.get('sim_m4-num-01')!.has('oa_1b_matematica_5')).toBe(false);
  });

  it('calcula estado accesible de barra de material por curso', () => {
    const fakeOa = (id: string) => ({ id }) as CatOa;
    expect(skillBarState([], new Map(), '1° Básico')).toEqual({
      state: 'none',
      covered: 0,
      total: 0,
      label: '1° Básico: sin OA de esta habilidad',
    });
    expect(skillBarState([fakeOa('a'), fakeOa('b')], new Map(), '2° Básico')).toEqual({
      state: 'gap',
      covered: 0,
      total: 2,
      label: '2° Básico: 0 de 2 OA con material',
    });
    expect(skillBarState([fakeOa('a'), fakeOa('b')], new Map([['a', 3]]), '3° Básico')).toEqual({
      state: 'part',
      covered: 1,
      total: 2,
      label: '3° Básico: 1 de 2 OA con material',
    });
    expect(skillBarState([fakeOa('a')], new Map([['a', 1]]), '4° Básico')).toEqual({
      state: 'full',
      covered: 1,
      total: 1,
      label: '4° Básico: 1 de 1 OA con material',
    });
  });

  it('recorta descripciones con viñetas largas', () => {
    expect(descripcionCorta('Demostrar que comprende: • Parte A • Parte B')).toBe('Demostrar que comprende');
    expect(descripcionCorta('Contar números hasta 100.')).toBe('Contar números hasta 100.');
  });

  it('genera el Excel OA por estándar con 4 hojas, valores calculados y sin fórmulas', () => {
    const perOa = new Map<string, number>([
      ['oa_1b_matematica_5', 2],
      ['oa_4b_matematica_1', 1],
    ]);
    const sheets = oaPorEstandarSheets(lookup, all, perOa);

    expect(sheets.map((s) => s.name)).toEqual(['Resumen', 'Relaciones', 'Estándares', 'OA']);

    // Ninguna celda debe contener fórmulas (solo valores calculados).
    for (const sheet of sheets) {
      for (const row of sheet.rows) {
        for (const cell of row) {
          expect(typeof cell).not.toBe('object');
          if (typeof cell === 'string') {
            expect(cell.startsWith('=')).toBe(false);
          }
        }
      }
    }

    const resumen = sheets[0]!;
    expect(resumen.rows.length).toBe(all.length + 1);
    const mat4Row = resumen.rows.find((r) => r[1] === 'Matemática 4° Básico')!;
    expect(mat4Row).toBeDefined();
    expect(Number(mat4Row[3])).toBeGreaterThan(0); // Estándares
    expect(Number(mat4Row[6])).toBe(2); // 2 OA con material

    const relaciones = sheets[1]!;
    expect(relaciones.rows[0]).toEqual([
      'Prueba',
      'Estándar',
      'Tema',
      'Eje',
      'Exigido desde',
      'Habilidad',
      'Curso',
      'OA',
      'Descripción',
      'Vínculo',
      'Recursos',
    ]);
    const relOa5 = relaciones.rows.find((r) => r[1] === 'M4-NUM-01' && r[6] === '1° Básico' && r[7] === 'OA 5')!;
    expect(relOa5).toBeDefined();
    expect(relOa5[9]).toBe('Base previa');
    expect(relOa5[10]).toBe(2);

    const estandares = sheets[2]!;
    expect(estandares.rows.length).toBe(cat.estandares_simce.length + 1);

    const oaSheet = sheets[3]!;
    const oaRowWithMat = oaSheet.rows.find((r) => r[0] === 'oa_1b_matematica_5')!;
    expect(oaRowWithMat[12]).toBe(2);
    expect(oaRowWithMat[13]).toBe('Sí');
    const oaRowWithoutMat = oaSheet.rows.find((r) => r[0] === 'oa_1b_matematica_1')!;
    expect(oaRowWithoutMat[12]).toBe(0);
    expect(oaRowWithoutMat[13]).toBe('No');

    // Produce un archivo .xlsx válido.
    const bytes = buildXlsx(sheets);
    expect(bytes.byteLength).toBeGreaterThan(1000);
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'
  });
});
