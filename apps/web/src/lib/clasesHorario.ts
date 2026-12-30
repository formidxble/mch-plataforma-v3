/** Fechas en que un docente realmente hace clases en un curso: su horario, sin recesos ni días sin clases. */
import { asignaturaDeTexto, type Asignatura } from './apuntes';
import { suspensionFor } from './cobertura';
import { addDays, sameWeekday } from './dates';
import { mergeBlocks } from './horarios';
import { schoolWeek } from './semanas';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');

export interface FuenteHorario {
  blocks: Rec[];
  weeks: Rec[];
  suspensions: Rec[];
  /** Feriados y días sin clases de todo el colegio (`anioEscolar`). */
  sinClases?: ReadonlyMap<string, string>;
}

/** Bloques de clase de esa persona en ese curso y asignatura (el horario guarda la asignatura como texto libre). */
export const bloquesDe = (blocks: Rec[], o: { userId: string; courseId: string; asignatura: string; catalogo: Asignatura[] }): Rec[] =>
  blocks.filter((b) => b.user_id === o.userId && b.course_id === o.courseId && b.type === 'clase' && asignaturaDeTexto(s(b.subject), o.catalogo)?.id === o.asignatura);

/** Fechas con al menos un bloque que sí se hace, desde `desde`, hasta juntar `cuantas` (tope: un año). */
export function fechasDeClase(bloques: Rec[], f: Omit<FuenteHorario, 'blocks'>, desde: string, cuantas: number): string[] {
  const out: string[] = [];
  if (!bloques.length || !desde) return out;
  const fin = addDays(desde, 366);
  for (let d = desde; out.length < cuantas && d < fin; d = addDays(d, 1)) {
    if (f.sinClases?.has(d)) continue;
    const semana = schoolWeek(f.weeks, d);
    // Sin calendario cargado no se descarta nada; con calendario, el receso no tiene clases.
    if (f.weeks.length && !semana?.lectiva) continue;
    if (mergeBlocks(bloques.filter((b) => sameWeekday(b.day, d))).some((b) => !suspensionFor({ suspensions: f.suspensions }, b.course_id, d, b.start, b.end))) out.push(d);
  }
  return out;
}
