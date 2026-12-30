/** Leccionario del docente (sin interfaz): una anotación opcional por clase, guardada por curso, asignatura y mes. */
import type { Datos } from './apuntes';
import { addDays, sameWeekday } from './dates';
import { mergeBlocks } from './horarios';
import type { Rec } from './sync';

export interface Clase {
  fecha: string;
  /** Hora de inicio del bloque; vacío si no viene del horario. */
  bloque: string;
  objetivo: string;
  hecho: string;
  pendiente: string;
  oas: string[];
}

const s = (v: unknown) => (typeof v === 'string' ? v : '');
export const clasesDe = (r: Datos | undefined): Clase[] => (Array.isArray(r?.clases) ? (r.clases as Clase[]) : []);
export const claseVacia = (fecha: string, bloque: string): Clase => ({ fecha, bloque, objetivo: '', hecho: '', pendiente: '', oas: [] });
export const buscarClase = (r: Datos | undefined, fecha: string, bloque: string) => clasesDe(r).find((c) => c.fecha === fecha && c.bloque === bloque);
const sinTexto = (c: Clase) => !c.objetivo.trim() && !c.hecho.trim() && !c.pendiente.trim() && !c.oas.length;

/** Guarda la anotación de esa clase; si queda vacía, la quita. */
export function ponerClase(d: Datos, c: Clase): Datos {
  const resto = clasesDe(d).filter((x) => x.fecha !== c.fecha || x.bloque !== c.bloque);
  const clases = sinTexto(c) ? resto : [...resto, c];
  return { ...d, clases: clases.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.bloque.localeCompare(b.bloque)) };
}

/** Clase planificada para ese día en las unidades propias (`unit_plannings.lessons[]`). */
export function clasePlanificada(planes: Rec[], k: { author_id: string; asignatura: string; cursos: string[]; fecha: string }): { objetivo: string; hecho: string } | null {
  for (const p of planes) {
    if (p.author_id !== k.author_id || p.asignatura !== k.asignatura || !k.cursos.includes(s(p.curso)) || !Array.isArray(p.lessons)) continue;
    const l = (p.lessons as Record<string, unknown>[]).find((x) => s(x?.fecha_estimada) === k.fecha);
    if (l && (s(l.objetivo).trim() || s(l.actividades).trim())) return { objetivo: s(l.objetivo).trim().slice(0, 500), hecho: s(l.actividades).trim().slice(0, 2000) };
  }
  return null;
}

/** «Traer de mi planificación» llena solo lo que está vacío: nunca pisa lo escrito. */
export const completar = (c: Clase, p: { objetivo: string; hecho: string }): Clase => ({ ...c, objetivo: c.objetivo.trim() ? c.objetivo : p.objetivo, hecho: c.hecho.trim() ? c.hecho : p.hecho });

export interface FilaClase {
  fecha: string;
  bloque: string;
  hora: string;
  clase: Clase | undefined;
}

/**
 * Clases del mes hasta `hasta`: las del horario, con su anotación si existe, y las anotaciones que ya no calzan con el
 * horario (cambió o se anotó a mano). La más reciente va primero.
 */
export function filasDelMes(o: { mes: string; hasta: string; bloques: Rec[]; clases: Clase[]; sinClases: (fecha: string, b: Rec) => boolean }): FilaClase[] {
  const out: FilaClase[] = [];
  const usadas = new Set<Clase>();
  for (let d = `${o.mes}-01`; d.startsWith(o.mes) && d <= o.hasta; d = addDays(d, 1)) {
    for (const b of mergeBlocks(o.bloques.filter((x) => sameWeekday(x.day, d)))) {
      const clase = o.clases.find((c) => c.fecha === d && c.bloque === s(b.start));
      if (clase) usadas.add(clase);
      else if (o.sinClases(d, b)) continue;
      out.push({ fecha: d, bloque: s(b.start), hora: `${s(b.start)}–${s(b.end)}`, clase });
    }
  }
  for (const c of o.clases) if (!usadas.has(c)) out.push({ fecha: c.fecha, bloque: c.bloque, hora: c.bloque, clase: c });
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.bloque.localeCompare(a.bloque));
}
