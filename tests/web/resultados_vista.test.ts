import { describe, it, expect } from 'vitest';
import { leerInformes } from '../../apps/web/src/lib/informesMaterial';
import { correspondeDia, mediana, metaValida, ordenarDia, resumenOa, serieSimce } from '../../apps/web/src/lib/resultadosVista';

const { dia, simce } = leerInformes([
  {
    id: 's',
    rev: 1,
    kind: 'simce',
    curso: '4b',
    asignatura: 'Matemática',
    anio: 2026,
    puntaje: 261,
    historia: [
      { anio: 2023, puntaje: 222 },
      { anio: 2025, puntaje: null },
      { anio: 2026, no_representativo: true },
    ],
  },
  { id: 'd', rev: 2, kind: 'dia', curso: '4b', asignatura: 'matematica', letra: 'A' },
]);
const s = simce[0]!,
  d = dia[0]!;
describe('Resultados por nivel', () => {
  it('ordena básica antes de media y respeta letra y asignatura', () => {
    const filas = [{ ...d, curso: '1m' }, { ...d, letra: 'B' }, d, { ...d, asignatura: 'ciencias-naturales' }];
    expect(filas.sort(ordenarDia).map((x) => x.curso + x.letra + x.asignatura)).toEqual([
      '4bAciencias-naturales',
      '4bAmatematica',
      '4bBmatematica',
      '1mAmatematica',
    ]);
  });
  it('vincula el mismo nivel según la asignatura SIMCE', () => {
    expect(correspondeDia(s, d)).toBe(true);
    expect(correspondeDia(s, { ...d, curso: '8b' })).toBe(false);
    for (const asignatura of ['lenguaje-y-comunicacion', 'lengua-y-literatura'])
      expect(correspondeDia({ ...s, asignatura: 'Lectura' }, { ...d, asignatura })).toBe(true);
    expect(correspondeDia({ ...s, asignatura: 'Historia' }, { ...d, asignatura: 'historia-geografia-y-ciencias-sociales' })).toBe(true);
    expect(correspondeDia({ ...s, asignatura: 'Lectura' }, d)).toBe(false);
  });
  it('combina informes y conserva vacíos y advertencias', () => {
    const serie = serieSimce(s, [s, { ...s, anio: 2022, puntaje: 211, historia: [] }]);
    expect(serie.map((x) => [x.anio, x.puntaje])).toEqual([
      [2022, 211],
      [2023, 222],
      [2025, null],
      [2026, 261],
    ]);
    expect(serie.at(-1)?.no_representativo).toBe(true);
  });
  it('calcula la mediana sin imputar valores ausentes', () => {
    expect(mediana([null])).toBeNull();
    expect(mediana([0, null, 10])).toBe(5);
    expect(mediana([30, 0, 20])).toBe(20);
  });
  it('cuenta críticos bajo 50 y evita promedios sin datos', () => {
    expect(resumenOa([]).promedio).toBeNull();
    expect(
      resumenOa([
        { logro: 50, materiales: 0 },
        { logro: 40, materiales: 1 },
        { logro: 30, materiales: 0 },
      ]),
    ).toEqual({ promedio: 40, criticos: 2, sinMaterial: 1 });
  });
  it('valida los límites de la meta', () => expect([0, 5, 90, 91, NaN].map(metaValida)).toEqual([30, 5, 90, 30, 30]));
});
