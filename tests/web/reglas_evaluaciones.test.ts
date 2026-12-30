import { describe, expect, it } from 'vitest';
import { cambioPorRevisar, faltasDe, motivoBloqueo, primeraFecha, reglasDe, REGLAS_BASE, type ContextoReglas } from '../../apps/web/src/lib/reglasEvaluaciones';
import type { Rec } from '../../apps/web/src/lib/sync';

// 2027-03-08 es lunes.
const conf = (data: Record<string, unknown>): Rec => ({ id: 'lcf_evaluaciones', rev: 1, ...data });
const ev = (id: string, extra: Record<string, unknown> = {}): Rec => ({ id, rev: 1, course_id: 'crs_1ba', date: '2027-03-16', tipo: 'prueba', ...extra });
const ctx = (extra: Partial<ContextoReglas> = {}): ContextoReglas => {
  const config = extra.config ?? [];
  return { reglas: reglasDe(config), config, variables: [], suspensiones: [], evaluaciones: [], hoy: '2027-03-08', ...extra };
};
const p = (date: string, tipo = 'prueba', course_id = 'crs_1ba') => ({ date, tipo, course_id });

describe('reglas del calendario de evaluaciones', () => {
  it('sin configurar: 2 al día y 5 días; los valores imposibles se ignoran', () => {
    expect(reglasDe([])).toEqual(REGLAS_BASE);
    expect(REGLAS_BASE).toMatchObject({ max_diario: 2, anticipacion: 5 });
    expect(reglasDe([conf({ max_diario: 0, anticipacion: 'tres', bloqueos: [null, { desde: 'ayer' }, { desde: '2027-05-03', hasta: '2027-05-01' }] })])).toEqual(REGLAS_BASE);
    expect(reglasDe([conf({ max_diario: 1, anticipacion: 0 })])).toMatchObject({ max_diario: 1, anticipacion: 0 });
    // Sin «hasta», el bloqueo es de un día.
    expect(reglasDe([conf({ bloqueos: [{ id: 'b', desde: '2027-05-03', motivo: 'Aniversario' }] })]).bloqueos).toEqual([{ id: 'b', desde: '2027-05-03', hasta: '2027-05-03', cursos: [], motivo: 'Aniversario' }]);
  });

  it('anticipación en días corridos, solo para sumativas', () => {
    expect(faltasDe(ctx(), p('2027-03-12'))).toEqual(['Se agenda con al menos 5 días de anticipación: desde el 13/03.']);
    expect(faltasDe(ctx({ hoy: '2027-03-10' }), p('2027-03-15'))).toEqual([]);
    expect(faltasDe(ctx(), p('2027-03-09', 'formativa'))).toEqual([]);
    expect(faltasDe(ctx(), p('2027-03-05'))).toEqual(['Esa fecha ya pasó.']);
    expect(faltasDe(ctx({ config: [conf({ anticipacion: 0 })] }), p('2027-03-08'))).toEqual([]);
  });

  it('máximo diario por curso, sin contar formativas, otros cursos ni la que se edita', () => {
    const evaluaciones = [ev('a'), ev('b', { tipo: 'trabajo' }), ev('c', { tipo: 'formativa' }), ev('d', { course_id: 'crs_2ba' })];
    expect(faltasDe(ctx({ evaluaciones }), p('2027-03-16'))).toEqual(['Ese día el curso ya tiene 2 evaluaciones sumativas (máximo 2).']);
    expect(faltasDe(ctx({ evaluaciones }), p('2027-03-16'), 'a')).toEqual([]);
    expect(faltasDe(ctx({ evaluaciones }), p('2027-03-16', 'formativa'))).toEqual([]);
    expect(faltasDe(ctx({ evaluaciones }), p('2027-03-16', 'prueba', 'crs_2ba'))).toEqual([]);
  });

  it('días bloqueados: de todo el colegio, de un curso, feriados, cursos sin clases y fines de semana', () => {
    const config = [
      conf({ bloqueos: [{ id: '1', desde: '2027-03-22', hasta: '2027-03-24', cursos: [], motivo: 'Aniversario' }, { id: '2', desde: '2027-03-30', hasta: '2027-03-30', cursos: ['crs_1ba'], motivo: 'Salida' }] }),
      { id: 'lcf_calendario', rev: 1, dias_sin_clases: [{ fecha: '2027-03-26', motivo: 'Viernes Santo' }] },
    ];
    const c = ctx({ config, suspensiones: [{ id: 's', rev: 1, courses: ['crs_2ba'], date_from: '2027-04-05', date_to: '2027-04-05', jornada: 'ambas', reason: 'Jornada' }] });
    expect(motivoBloqueo(c, 'crs_2ba', '2027-03-23')).toBe('Aniversario');
    expect(motivoBloqueo(c, 'crs_1ba', '2027-03-30')).toBe('Salida');
    expect(motivoBloqueo(c, 'crs_2ba', '2027-03-30')).toBe('');
    // Sin curso elegido (calendario general) solo cuentan los de todo el colegio.
    expect(motivoBloqueo(c, '', '2027-03-30')).toBe('');
    expect(motivoBloqueo(c, '', '2027-03-26')).toBe('Viernes Santo');
    expect(motivoBloqueo(c, 'crs_2ba', '2027-04-05')).toBe('Jornada');
    expect(motivoBloqueo(c, 'crs_1ba', '2027-03-27')).toBe('fin de semana');
    // El bloqueo vale también para las formativas.
    expect(faltasDe(c, p('2027-03-23', 'formativa'))).toEqual(['Ese día no se agendan evaluaciones: Aniversario.']);
  });

  it('propone la primera fecha libre y salta fines de semana, bloqueos y días completos', () => {
    // Lunes 8 + 5 = sábado 13 → lunes 15 bloqueado → martes 16 completo → miércoles 17.
    const c = ctx({ config: [conf({ bloqueos: [{ id: '1', desde: '2027-03-15', motivo: 'Consejo' }] })], evaluaciones: [ev('a'), ev('b')] });
    expect(primeraFecha(c, 'crs_1ba')).toBe('2027-03-17');
    expect(primeraFecha(c, 'crs_1ba', 'formativa')).toBe('2027-03-08');
  });

  it('al editar solo se revisa si cambia el día, el curso o pasa a sumativa', () => {
    const a = p('2027-03-09');
    expect(cambioPorRevisar(a, a)).toBe(false);
    expect(cambioPorRevisar(a, p('2027-03-09', 'trabajo'))).toBe(false);
    expect(cambioPorRevisar(p('2027-03-09', 'formativa'), a)).toBe(true);
    expect(cambioPorRevisar(a, p('2027-03-10'))).toBe(true);
    expect(cambioPorRevisar(a, p('2027-03-09', 'prueba', 'crs_2ba'))).toBe(true);
  });
});
