/**
 * Cobertura de lo enseñado (sin interfaz): OA que los docentes anotaron en su leccionario. El leccionario es opcional, así
 * que un OA sin anotar es «sin registro», nunca «no enseñado».
 */
import type { Catalog } from './catalog';
import { cursosDeNivel, nivelDeCurso } from './catalog';
import { clasesDe } from './leccionario';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');

export interface OaEnsenado {
  id: string;
  codigo: string;
  descripcion: string;
  /** Fechas en que se anotó, de la más antigua a la más reciente. */
  fechas: string[];
}
export interface FilaEnsenada {
  key: string;
  course: Rec;
  asignatura: string;
  /** Clases anotadas en el período (con o sin OA). */
  clases: number;
  oas: OaEnsenado[];
  conRegistro: number;
}

/** Una fila por curso y asignatura con leccionario visible para quien consulta. */
export function ensenado(cat: Catalog, records: Rec[], courses: Rec[], p: { desde: string; hasta: string }): FilaEnsenada[] {
  const grupos = new Map<string, { course: Rec; asignatura: string; clases: Set<string>; oas: Map<string, Set<string>> }>();
  const porId = new Map(courses.map((c) => [c.id, c]));
  for (const r of records) {
    const course = porId.get(s(r.course_id));
    if (r.kind !== 'clases' || !course) continue;
    const key = `${course.id}|${s(r.asignatura)}`;
    const g = grupos.get(key) ?? { course, asignatura: s(r.asignatura), clases: new Set<string>(), oas: new Map<string, Set<string>>() };
    for (const c of clasesDe(r)) {
      if (c.fecha < p.desde || c.fecha > p.hasta) continue;
      g.clases.add(`${s(r.author_id)}|${c.fecha}|${c.bloque}`);
      for (const oa of c.oas ?? []) g.oas.set(oa, (g.oas.get(oa) ?? new Set<string>()).add(c.fecha));
    }
    grupos.set(key, g);
  }
  return [...grupos.entries()]
    .filter(([, g]) => g.clases.size > 0)
    .map(([key, g]) => {
      const niveles = new Set(cursosDeNivel(cat, nivelDeCurso(g.course.id) || nivelDeCurso(s(g.course.name))).map((c) => c.id));
      const oas = cat.oas
        .filter((o) => o.asignatura === g.asignatura && niveles.has(o.curso))
        .sort((a, b) => a.numero - b.numero)
        .map((o) => ({ id: o.id, codigo: o.codigo, descripcion: o.descripcion, fechas: [...(g.oas.get(o.id) ?? [])].sort() }));
      return { key, course: g.course, asignatura: g.asignatura, clases: g.clases.size, oas, conRegistro: oas.filter((o) => o.fechas.length).length };
    })
    .sort((a, b) => Number(a.course.orden ?? 0) - Number(b.course.orden ?? 0) || s(a.course.name).localeCompare(s(b.course.name), 'es') || a.asignatura.localeCompare(b.asignatura));
}
