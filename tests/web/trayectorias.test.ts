import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Catalog, CatOa } from '../../apps/web/src/lib/catalog';
import { mallaColumns, oaSemanticLine, oaSemanticLines, relations } from '../../apps/web/src/lib/malla';
import { cutScore, ladder, ladderSubjects, levelJump, lineOf, longitudinalLadder, materialsPerOa, pruebas, route, semanticFamiliesOf, semanticLineInfo, semanticLineOf, trajectoryText } from '../../apps/web/src/lib/trayectorias';

const cat = JSON.parse(readFileSync(new URL('../../apps/web/public/catalogo/oa-catalog.json', import.meta.url), 'utf8')) as Catalog;
const byStd = new Map<string, CatOa[]>();
for (const o of cat.oas) for (const e of o.estandares_simce) byStd.set(e.id, [...(byStd.get(e.id) ?? []), o]);
const oasOf = (id: string) => byStd.get(id) ?? [];

describe('trayectorias SIMCE (catálogo oficial)', () => {
  const all = pruebas(cat);

  it('agrupa los estándares en las 10 pruebas, por asignatura y curso evaluado', () => {
    expect(all.map((p) => p.label)).toEqual([
      'Lectura 2° Básico',
      'Lectura 4° Básico',
      'Lectura 6° Básico',
      'Lectura 8° Básico',
      'Lectura 2° Medio',
      'Matemática 4° Básico',
      'Matemática 6° Básico',
      'Matemática 8° Básico',
      'Matemática 2° Medio',
      'Historia 8° Básico',
    ]);
    expect(all.reduce((n, p) => n + p.standards.length, 0)).toBe(cat.estandares_simce.length);
    expect(all[1]).toMatchObject({ id: 'lectura-4b', cutElemental: 241, cutAdecuado: 284 });
    expect(cutScore('265 puntos o más')).toBe(265);
    expect(cutScore('')).toBeNull();
  });

  it('escalera: líneas por eje según el código, de 2° básico a 2° medio', () => {
    expect(ladderSubjects(all)).toEqual(['Lectura', 'Matemática']);
    const lec = ladder(all, 'Lectura');
    expect(lec.columns.map((p) => p.curso)).toEqual(['2b', '4b', '6b', '8b', '2m']);
    expect(lec.rows.map((r) => r.line)).toEqual(['LOC', 'INT', 'REF']);
    // «Localizar y obtener» de 2° medio queda en la misma línea que «Localizar información».
    expect(lec.rows[0]!.cells[4]!.map((s) => s.codigo)).toEqual(['L2M-LOC-01']);
    const mat = ladder(all, 'Matemática');
    expect(mat.rows.map((r) => r.line)).toEqual(['NUM', 'ALG', 'GEO', 'MED', 'DAT']);
    const alg = mat.rows.find((r) => r.line === 'ALG')!;
    expect(alg.cells.map((c) => c.length > 0)).toEqual([true, true, true, true]);
    expect(lineOf({ codigo: 'M2M-PRO-01' } as never)).toBe('DAT');
  });

  it('ruta: el tramo inmediato deja fuera los vínculos indirectos', () => {
    const std = all.find((p) => p.id === 'matematica-4b')!.standards[0]!;
    const full = route(cat, oasOf(std.id), std.id, 'completo');
    const near = route(cat, oasOf(std.id), std.id, 'inmediato');
    expect(near.every((s) => s.vinculo !== 'indirecto')).toBe(true);
    expect(near.at(-1)!.curso).toBe('4b');
    expect(full.length).toBeGreaterThanOrEqual(near.length);
    const cursos = full.map((s) => s.curso);
    expect(cursos).toEqual([...cursos].sort((a, b) => cat.cursos.findIndex((c) => c.id === a) - cat.cursos.findIndex((c) => c.id === b)));
  });

  it('subir de nivel: OA puente y brechas sin material del banco', () => {
    const p = all.find((x) => x.id === 'lectura-2b')!;
    const first = p.standards[0]!;
    const someOa = route(cat, oasOf(first.id), first.id, 'completo')[0]!.oas[0]!;
    const per = materialsPerOa([
      { id: 'm1', rev: 1, status: 'activo', oas: [someOa.id] },
      { id: 'm2', rev: 1, status: 'pendiente', oas: [someOa.id] },
    ]);
    expect(per.get(someOa.id)).toBe(1);
    const res = levelJump(cat, p, oasOf, 'ele-ade', per);
    expect(res.items.length).toBe(p.standards.filter((s) => s.descriptor_adecuado).length);
    expect(res.gapTotal).toBe(res.bridgeTotal - 1);
    expect(res.items[0]!.gaps.some((o) => o.id === someOa.id)).toBe(false);
    // Ningún estándar sin descriptor del nivel de destino.
    expect(levelJump(cat, p, oasOf, 'ade-sob', per).items.every((i) => i.std.descriptor_sobre_adecuado)).toBe(true);
  });

  it('texto para copiar con niveles y OA por curso', () => {
    const p = all.find((x) => x.id === 'lectura-2b')!;
    const std = p.standards[0]!;
    const steps = route(cat, oasOf(std.id), std.id, 'completo');
    const txt = trajectoryText({ prueba: p, std, steps, cursoName: (id) => id, asigName: () => 'Lenguaje', perOa: new Map() });
    expect(txt.split('\n')[0]).toBe(`Trayectoria hacia el estándar SIMCE ${std.codigo} · Lectura 2° Básico`);
    expect(txt).toContain('• Adecuado: ');
    expect(txt).toContain('[sin material en el banco]');
    expect(txt).toMatch(/^1b \(progresión\), \d+ OA:$/m);
  });

  it('líneas longitudinales semánticas cubren todo el catálogo y escalera multi-tramo', () => {
    const stds = new Map(cat.estandares_simce.map((s) => [s.id, s]));
    for (const s of cat.estandares_simce) {
      const id = semanticLineOf(s);
      expect(id).not.toBe('');
      expect(semanticLineInfo(id, s.eje).label).not.toBe('');
    }
    // Respaldo limpio para Ciencias Naturales.
    expect(
      semanticLineOf({
        id: 'sim_cn_1',
        codigo: 'CN8-BIO-01',
        documento: 'Estándares Ciencias',
        asignatura: 'Ciencias Naturales',
        curso: '8b',
        tramo: '7° y 8°',
        eje: 'Biología',
        tema: 'Estructura celular y organismos',
        nivel_minimo: 'Elemental',
        puntaje_elemental: '230 puntos',
        puntaje_adecuado: '275 puntos',
        descriptor_elemental: '',
        descriptor_adecuado: '',
        descriptor_sobre_adecuado: '',
      }),
    ).toBe('CIE-BIO');

    // Lectura: 6 líneas semánticas recorriendo los 5 hitos 2b → 2m.
    const lec = longitudinalLadder(all, 'Lectura');
    expect(lec.columns.map((c) => c.curso)).toEqual(['2b', '4b', '6b', '8b', '2m']);
    expect(lec.rows.length).toBe(6);
    expect(lec.rows.every((r) => r.cells.length === 5)).toBe(true);
    expect(lec.rows.find((r) => r.line === 'LEC-INT-CAUSA')!.cells.every((c) => c.length > 0)).toBe(true);

    // Matemática: Medición continúa en 8b y 2m vía perímetro/área/volumen de Geometría.
    const mat = longitudinalLadder(all, 'Matemática');
    expect(mat.columns.map((c) => c.curso)).toEqual(['4b', '6b', '8b', '2m']);
    const med = mat.rows.find((r) => r.line === 'MAT-MED')!;
    expect(med.cells.map((c) => c.length > 0)).toEqual([true, true, true, true]);
    expect(med.cells[2]!.map((s) => s.codigo)).toContain('M8-GEO-05');
    expect(med.cells[3]!.map((s) => s.codigo)).toContain('M2M-GEO-04');

    // Estándar convergente de 2° Medio enlaza racionales y enteros.
    const m2mNum1 = stds.get('sim_m2m-num-01')!;
    expect(semanticFamiliesOf(m2mNum1)).toEqual(['MAT-NUM-OPER', 'MAT-NUM-FRAC']);

    // Historia: 6 líneas longitudinales en 8° Básico.
    const his = longitudinalLadder(all, 'Historia, Geografía y Ciencias Sociales');
    expect(his.rows.length).toBe(6);

    // relations() conecta cursos de 1°B hasta 2°M respetando el tramo actual por std.id.
    const matCols = mallaColumns(cat, 'Matemática', all);
    const focus4b = matCols.find((c) => c.curso === '4b')!.oas.find((o) => o.codigo === 'OA 1')!;
    expect(oaSemanticLine(focus4b, stds, 'Matemática')).toBe('MAT-NUM-OPER');
    expect(oaSemanticLines(focus4b, stds, 'Matemática')).toContain('MAT-NUM-OPER');
    const relMat = relations(matCols, focus4b, stds, 'Matemática');
    const beforeCursos = new Set([...relMat.before].map((id) => cat.oas.find((o) => o.id === id)!.curso));
    const afterCursos = new Set([...relMat.after].map((id) => cat.oas.find((o) => o.id === id)!.curso));
    expect(beforeCursos.has('1b')).toBe(true);
    expect(afterCursos.has('6b')).toBe(true);
    expect(afterCursos.has('8b')).toBe(true);
    expect(afterCursos.has('2m')).toBe(true);

    // Fracciones (4°B OA 8) también proyecta longitudinalmente hasta 2°M vía MAT-NUM-FRAC.
    const focus4bFrac = matCols.find((c) => c.curso === '4b')!.oas.find((o) => o.codigo === 'OA 8')!;
    expect(oaSemanticLine(focus4bFrac, stds, 'Matemática')).toBe('MAT-NUM-FRAC');
    const relFrac = relations(matCols, focus4bFrac, stds, 'Matemática');
    const fracBefore = new Set([...relFrac.before].map((id) => cat.oas.find((o) => o.id === id)!.curso));
    const fracAfter = new Set([...relFrac.after].map((id) => cat.oas.find((o) => o.id === id)!.curso));
    expect(fracBefore.has('3b')).toBe(true);
    expect(fracAfter.has('6b')).toBe(true);
    expect(fracAfter.has('8b')).toBe(true);
    expect(fracAfter.has('2m')).toBe(true);

    // Precisión dentro del mismo tramo: en 1b–4b solo enlaza OA que compartan std.id con el foco.
    const focusStdIds = new Set(focus4b.estandares_simce.map((e) => e.id));
    for (const id of relMat.before) {
      const o = cat.oas.find((x) => x.id === id)!;
      expect(o.estandares_simce.some((e) => focusStdIds.has(e.id))).toBe(true);
    }

    // Lectura: un OA de 4°B conecta antes (1b–3b) y después hasta 2°M.
    const lecCols = mallaColumns(cat, 'Lectura', all);
    const lecFocus = lecCols.find((c) => c.curso === '4b')!.oas.find((o) => o.estandares_simce.length > 0)!;
    const relLec = relations(lecCols, lecFocus, stds, 'Lectura');
    const lecAfterCursos = new Set([...relLec.after].map((id) => cat.oas.find((o) => o.id === id)!.curso));
    expect(relLec.before.size).toBeGreaterThan(0);
    expect(lecAfterCursos.has('2m')).toBe(true);
  });
});
