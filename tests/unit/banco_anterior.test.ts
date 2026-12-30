import { describe, expect, it } from 'vitest';
import type { Catalog } from '../../apps/web/src/lib/catalog';
import { informes, materiales } from '../../scripts/material/banco_anterior';

const cat = {
  cursos: [{ id: '1m', nombre: '1° Medio', niveles: ['1m'] }, { id: '4b', nombre: '4° Básico', niveles: ['4b'] }],
  asignaturas: [{ id: 'ciencias-naturales', nombre: 'Ciencias Naturales' }, { id: 'matematica', nombre: 'Matemática' }],
  unidades: [{ curso: '1m', asignatura: 'ciencias-naturales', unidad: 'quimica-3', etiqueta: 'Química · Unidad 3' }, { curso: '4b', asignatura: 'matematica', unidad: '1', etiqueta: 'Unidad 1' }],
  oas: [{ id: 'oa_4b_matematica_1', codigo: 'OA 1', curso: '4b', asignatura: 'matematica', eje: 'Números' }],
} as unknown as Catalog;
const banco = {
  dict: { ciclos: ['1° Ciclo'], cursos: ['4° Básico', '1° Medio', 'Kínder'], asigs: ['Matemática', 'Química'], unidades: ['Unidad 1', 'Unidad 3', 'Química · Unidad 3'], tipos: ['Guía'], fuentes: ['Docentes Colegio', 'MINEDUC / Agencia'] },
  materials: [
    ['MAT-1', 'drive_a', 'a.pdf', 'pdf', 'f', 2025, 0, 0, 0, 0, 0, 0, ['OA 1', 'OA 99'], 'texto', 1, ''],
    ['N-1', 'drive_b', 'b.pdf', 'pdf', 'f', 2026, 0, 1, 1, 0, 1, 0, [], '', 0, ''],
    ['N-2', 'drive_c', 'c.pdf', 'pdf', 'f', 2026, 0, 1, 1, 0, 2, 0, [], '', 0, ''],
    ['N-3', 'drive_d', 'd.pdf', 'pdf', 'f', 2026, 0, 2, 0, 0, 0, 0, ['OA 1'], '', 0, ''],
  ],
};

describe('datos del banco anterior', () => {
  it('cruza con el catálogo y conserva lo que no calza', () => {
    const { registros, conteos } = materiales(banco, cat, new Set());
    expect(registros[0]).toMatchObject({ curso: '4b', asignatura: 'matematica', unidad: '1', oas: ['oa_4b_matematica_1'], oas_legacy: ['OA 99'], origen: 'MINEDUC / Agencia', status: 'activo' });
    expect(registros.slice(1, 3).map((r) => [r.asignatura, r.unidad])).toEqual([['ciencias-naturales', 'quimica-3'], ['ciencias-naturales', 'quimica-3']]);
    expect(registros[3]).toMatchObject({ curso: '', asignatura: '', curso_label: 'Kínder', oas: [], oas_legacy: ['OA 1'] });
    expect(conteos).toMatchObject({ total: 4, nuevos: 4, ya_cargados: 0, sin_curso: 1 });
  });

  it('no vuelve a traer lo ya cargado', () => {
    const ya = new Set(materiales(banco, cat, new Set()).registros.slice(0, 3).map((r) => r.id));
    expect(materiales(banco, cat, ya)).toMatchObject({ conteos: { ya_cargados: 3, nuevos: 1 }, registros: [{ legacy_id: 'N-3' }] });
  });

  it('arma informes agregados, con ids estables y sin claves ni enlaces', () => {
    const panel = {
      meta: { simce_fuente: 'Prueba' },
      simce: [{ curso: '4° Básico', asignatura: 'Historia', anio: 2025, puntaje: 250 }],
      dia: [{ curso: '4° Básico', letra: 'A', asignatura: 'Matemática', anio: 2026, periodo: 'cierre', estudiantes: 9, oa: [{ oa: 'OA 1', logro: 40, preguntas: 2, materiales: [{ url: 'x' }] }], preguntas: [{ n: 1, oa: ['OA 1'], indicador: 'i', logro: 40, clave: 'B' }] }],
    };
    const a = informes(panel, { generado: '2026-12-26T00:00:00', pasos: [], detenidos: [], por_aprobar: 0, grupos: [], panel_url: 'x' }, cat);
    expect(a.registros.map((r) => r.id)).toEqual(informes(panel, null, cat).registros.map((r) => r.id).concat(a.registros[2]!.id));
    expect(a.registros[0]).toMatchObject({ kind: 'simce', asignatura: 'Historia, Geografía y Ciencias Sociales', niveles: null });
    expect(a.registros[1]).toMatchObject({ kind: 'dia', curso: '4b', letra: 'A', oas: [{ oa: 'oa_4b_matematica_1', codigo: 'OA 1', eje: 'Números', logro: 40, preguntas: 2 }] });
    expect(JSON.stringify(a.registros)).not.toMatch(/clave|url/);
    expect(() => informes({ dia: [{ curso: '9° Básico', asignatura: 'Matemática' }] }, null, cat)).toThrow();
  });
});
