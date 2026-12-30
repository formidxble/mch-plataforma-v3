/**
 * Calendario escolar oficial de la Región del Biobío, para no escribirlo a mano. Fuente de 2027: Resolución Exenta 1864 de
 * la Seremi de Educación (rectifica la 1846), régimen semestral. No trae los feriados: son los legales del país.
 */
import { addDays, isoWeekday } from './dates';
import type { FechasAnio } from './prepararAnio';

export interface CalendarioOficial {
  fuente: string;
  url: string;
  inicio: string;
  semestre2: string;
  /** Con y sin jornada escolar completa. */
  termino: { jec: string; sinJec: string };
  recesos: FechasAnio['recesos'];
  /** De lunes a viernes, fuera del receso o dentro de él: un feriado sigue sin contar como día hábil. */
  feriados: [fecha: string, motivo: string][];
  /** Días sin estudiantes que no son feriado. */
  sinEstudiantes: [fecha: string, motivo: string][];
}

export const OFICIALES: Record<number, CalendarioOficial> = {
  2027: {
    fuente: 'Resolución Exenta 1864 de la Seremi de Educación del Biobío',
    url: 'https://www.mineduc.cl/resoluciones-de-calendario-escolar-2027/',
    inicio: '2027-03-03',
    semestre2: '2027-07-21',
    termino: { jec: '2027-12-03', sinJec: '2027-12-17' },
    recesos: [{ nombre: 'Receso de invierno', desde: '2027-07-05', hasta: '2027-07-16' }],
    feriados: [
      ['2027-03-26', 'Viernes Santo'],
      ['2027-05-21', 'Glorias Navales'],
      ['2027-06-21', 'Pueblos Indígenas'],
      ['2027-06-28', 'San Pedro y San Pablo'],
      ['2027-07-16', 'Virgen del Carmen'],
      ['2027-09-17', 'Fiestas Patrias'],
      ['2027-10-11', 'Encuentro de Dos Mundos'],
      ['2027-11-01', 'Todos los Santos'],
      ['2027-12-08', 'Inmaculada Concepción'],
    ],
    sinEstudiantes: [
      ['2027-07-19', 'Jornada: consejo de evaluación y planificación'],
      ['2027-07-20', 'Jornada: consejo de evaluación y planificación'],
    ],
  },
};

const habiles = (desde: string, hasta: string): string[] => {
  const out: string[] = [];
  for (let d = desde; d <= hasta; d = addDays(d, 1)) if (isoWeekday(d) <= 5) out.push(d);
  return out;
};

export const fechasOficiales = (c: CalendarioOficial, jec: boolean): FechasAnio => ({ inicio: c.inicio, termino: jec ? c.termino.jec : c.termino.sinJec, semestre2: c.semestre2, recesos: c.recesos.map((r) => ({ ...r })) });

/** Días sin clases de lunes a viernes. En un feriado dentro del receso manda el feriado (cuenta para los días hábiles). */
export function sinClasesOficial(c: CalendarioOficial): Map<string, string> {
  return new Map([...c.recesos.flatMap((r) => habiles(r.desde, r.hasta).map((d) => [d, r.nombre] as [string, string])), ...c.sinEstudiantes, ...c.feriados]);
}

/** Lo que se guarda en `lcf_calendario`. Conserva los días que el colegio ya había agregado. */
export function configOficial(c: CalendarioOficial, jec: boolean, actuales: Map<string, string>) {
  const f = fechasOficiales(c, jec);
  const dias = new Map([...sinClasesOficial(c), ...actuales]);
  return { inicio_clases: f.inicio, termino_clases: f.termino, dias_totales_clases: habiles(f.inicio, f.termino).filter((d) => !dias.has(d)).length, dias };
}
