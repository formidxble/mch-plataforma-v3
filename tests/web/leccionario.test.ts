import { describe, expect, it } from 'vitest';
import { claseVacia, clasePlanificada, clasesDe, completar, filasDelMes, ponerClase } from '../../apps/web/src/lib/leccionario';
import type { Rec } from '../../apps/web/src/lib/sync';

const clase = (fecha: string, bloque = '08:00', hecho = 'x') => ({ ...claseVacia(fecha, bloque), hecho });

describe('leccionario', () => {
  it('una anotación por clase; vacía se quita', () => {
    let d = ponerClase({}, clase('2027-04-06'));
    d = ponerClase(d, clase('2027-04-05'));
    d = ponerClase(d, clase('2027-04-06', '08:00', 'corregido'));
    expect(clasesDe(d).map((c) => [c.fecha, c.hecho])).toEqual([['2027-04-05', 'x'], ['2027-04-06', 'corregido']]);
    expect(clasesDe(ponerClase(d, clase('2027-04-05', '08:00', '  ')))).toHaveLength(1);
  });
  it('trae la clase planificada del día y no pisa lo escrito', () => {
    const plan = { id: 'upl_1', rev: 1, author_id: 'usr_ana', asignatura: 'matematica', curso: '1b', lessons: [{ fecha_estimada: '2027-04-05', objetivo: 'Sumar', actividades: 'Guía 1' }] } as Rec;
    const k = { author_id: 'usr_ana', asignatura: 'matematica', cursos: ['1b'], fecha: '2027-04-05' };
    expect(clasePlanificada([plan], k)).toEqual({ objetivo: 'Sumar', hecho: 'Guía 1' });
    expect(clasePlanificada([plan], { ...k, author_id: 'usr_otro' })).toBeNull();
    expect(clasePlanificada([plan], { ...k, fecha: '2027-04-06' })).toBeNull();
    expect(completar({ ...claseVacia('2027-04-05', ''), hecho: 'Lo mío' }, { objetivo: 'Sumar', hecho: 'Guía 1' })).toMatchObject({ objetivo: 'Sumar', hecho: 'Lo mío' });
  });
  it('el mes junta el horario con lo anotado, sin días sin clases ni futuros', () => {
    const b = (day: number, start: string, end: string) => ({ id: `${day}${start}`, rev: 1, day, start, end, type: 'clase', course_id: 'crs_1a', subject: 'Matemática' }) as Rec;
    const filas = filasDelMes({
      mes: '2027-04',
      hasta: '2027-04-13',
      bloques: [b(1, '08:00', '08:45'), b(1, '08:45', '09:30')],
      clases: [clase('2027-04-05'), clase('2027-04-07', '')],
      sinClases: (f) => f === '2027-04-12',
    });
    expect(filas.map((f) => [f.fecha, f.hora, !!f.clase])).toEqual([['2027-04-07', '', true], ['2027-04-05', '08:00–09:30', true]]);
  });
});
