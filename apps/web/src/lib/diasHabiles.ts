/** Plazos en meses y en días hábiles (lunes a viernes, sin feriados). Funciones puras. */
import { addDays, isoWeekday } from './dates';

/** Suma meses de calendario; si el día no existe en el mes final, usa el último (31-12 + 2 meses = 28 o 29 de febrero). */
export function sumarMeses(iso: string, meses: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const ultimo = new Date(Date.UTC(y, m - 1 + meses + 1, 0));
  return new Date(Date.UTC(ultimo.getUTCFullYear(), ultimo.getUTCMonth(), Math.min(d, ultimo.getUTCDate()))).toISOString().slice(0, 10);
}

/** Días sin clases que sí corren para un plazo: no son feriados. */
const NO_FERIADO = /vacacion|receso|interferiado|consejo|jornada|suspen|aniversario|sin clases/i;

/** Feriados del calendario del colegio (fecha → motivo), sin vacaciones, interferiados ni otras suspensiones de clases. */
export const feriadosDe = (sinClases: Map<string, string>): Set<string> => new Set([...sinClases].filter(([, motivo]) => !NO_FERIADO.test(motivo)).map(([fecha]) => fecha));

export const esHabil = (iso: string, feriados: ReadonlySet<string>): boolean => isoWeekday(iso) <= 5 && !feriados.has(iso);

/** Último día de un período de `dias` hábiles que parte en `desde` (si es hábil, cuenta como el primero). */
export function terminoHabil(desde: string, dias: number, feriados: ReadonlySet<string>): string {
  let d = desde;
  for (let n = 0; ; d = addDays(d, 1)) {
    if (esHabil(d, feriados)) n++;
    if (n >= dias) return d;
  }
}
