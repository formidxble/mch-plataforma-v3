/**
 * Cronograma anual (sin interfaz, para poder probarlo): unidades de un curso y asignatura en los meses del año, con
 * las clases previstas. Se guarda en `unit_plannings` (`meses` y `sesiones`), el mismo registro del planificador.
 */
import type { Catalog } from './catalog';
import { newId, type MutateOp, type Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');

export const MESES_CLASES = [
  { n: 3, corto: 'Mar', largo: 'marzo' },
  { n: 4, corto: 'Abr', largo: 'abril' },
  { n: 5, corto: 'May', largo: 'mayo' },
  { n: 6, corto: 'Jun', largo: 'junio' },
  { n: 7, corto: 'Jul', largo: 'julio' },
  { n: 8, corto: 'Ago', largo: 'agosto' },
  { n: 9, corto: 'Sep', largo: 'septiembre' },
  { n: 10, corto: 'Oct', largo: 'octubre' },
  { n: 11, corto: 'Nov', largo: 'noviembre' },
  { n: 12, corto: 'Dic', largo: 'diciembre' },
] as const;
export const MAX_SESIONES = 200;

export interface Alcance {
  curso: string;
  asignatura: string;
  anio: number;
  author_id: string;
}

export interface Fila {
  /** Id del registro, o `nueva:<unidad>` si la unidad todavía no existe. */
  key: string;
  rec: Rec | null;
  unidad: string;
  titulo: string;
  meses: number[];
  sesiones: number;
  /** Clases ya escritas en el planificador. */
  planificadas: number;
}

export const mesesDe = (r: Rec | null): number[] => [...new Set((Array.isArray(r?.meses) ? r.meses : []).filter((m): m is number => MESES_CLASES.some((x) => x.n === m)))].sort((a, b) => a - b);
export const sesionesDe = (r: Rec | null): number => (typeof r?.sesiones === 'number' && Number.isInteger(r.sesiones) && r.sesiones > 0 && r.sesiones <= MAX_SESIONES ? r.sesiones : 0);
const planificadasDe = (r: Rec | null): number => (Array.isArray(r?.lessons) ? r.lessons.length : 0);

/** Año por defecto: el activo; en diciembre, el siguiente (es cuando se prepara). */
export function anioPorDefecto(activo: number, hoy: string): number {
  return hoy.startsWith(`${activo}-12`) ? activo + 1 : activo;
}

const delAlcance = (r: Rec, a: Alcance) => r.curso === a.curso && r.asignatura === a.asignatura && Number(r.anio) === a.anio && r.author_id === a.author_id;

/**
 * Filas del cronograma: las unidades del programa en su orden (con sus registros, si ya existen) y al final las que el
 * docente agregó. «Transversal» y «General» no son unidades que se calendaricen: aparecen solo si tienen registro.
 */
export function filas(cat: Catalog, planes: Rec[], a: Alcance): Fila[] {
  const mios = planes.filter((r) => delAlcance(r, a));
  const fila = (rec: Rec | null, unidad: string, titulo: string): Fila => ({ key: rec?.id ?? `nueva:${unidad}`, rec, unidad, titulo: s(rec?.title) || titulo, meses: mesesDe(rec), sesiones: sesionesDe(rec), planificadas: planificadasDe(rec) });
  const usados = new Set<string>();
  const out: Fila[] = [];
  for (const u of cat.unidades) {
    if (u.curso !== a.curso || u.asignatura !== a.asignatura) continue;
    const titulo = u.nombre ? `${u.etiqueta}: ${u.nombre}` : u.etiqueta;
    const recs = mios.filter((r) => r.unidad === u.unidad);
    for (const r of recs) {
      usados.add(r.id);
      out.push(fila(r, u.unidad, titulo));
    }
    if (!recs.length && u.unidad !== 'transversal' && u.unidad !== 'general') out.push(fila(null, u.unidad, titulo));
  }
  const propias = mios.filter((r) => !usados.has(r.id)).sort((x, y) => (mesesDe(x)[0] ?? 13) - (mesesDe(y)[0] ?? 13) || s(x.title).localeCompare(s(y.title), 'es', { numeric: true }));
  return [...out, ...propias.map((r) => fila(r, s(r.unidad), 'Sin título'))];
}

export interface Cambio {
  titulo?: string;
  meses?: number[];
  sesiones?: number;
}

export const conCambio = (f: Fila, c: Cambio | undefined): Fila => (c ? { ...f, ...c } : f);
const igual = (a: Fila, b: Fila) => a.titulo === b.titulo && a.sesiones === b.sesiones && a.meses.join() === b.meses.join();

/** Filas que de verdad cambiaron (marcar y desmarcar un mes no cuenta). */
export function cambiadas(fs: Fila[], cambios: Record<string, Cambio>): Fila[] {
  return fs.filter((f) => !igual(f, conCambio(f, cambios[f.key]))).map((f) => conCambio(f, cambios[f.key]));
}

/** Operaciones para guardar: la unidad que no existía se crea como borrador del planificador. */
export function opsCronograma(fs: Fila[], a: Alcance): MutateOp[] {
  return fs.map((f) => {
    const base: Record<string, unknown> = f.rec ?? { curso: a.curso, asignatura: a.asignatura, unidad: f.unidad, anio: a.anio, oas: [], observations: '', status: 'borrador', lessons: [], school_week_ids: [], standards_simce: [] };
    return { table: 'unit_plannings', op: 'upsert', id: f.rec?.id ?? newId('upl_'), expectedRev: f.rec?.rev ?? 0, data: { ...base, title: f.titulo.trim(), meses: f.meses, sesiones: f.sesiones } };
  });
}

export function totales(fs: Fila[]): { previstas: number; planificadas: number } {
  return { previstas: fs.reduce((n, f) => n + f.sesiones, 0), planificadas: fs.reduce((n, f) => n + f.planificadas, 0) };
}

export interface Resumen extends Alcance {
  key: string;
  unidades: number;
  previstas: number;
  planificadas: number;
}

/** Cronogramas con algo anotado ese año, por docente, curso y asignatura (vista de UTP). */
export function resumenes(planes: Rec[], anio: number): Resumen[] {
  const out = new Map<string, Resumen>();
  for (const r of planes) {
    if (Number(r.anio) !== anio || (!mesesDe(r).length && !sesionesDe(r))) continue;
    const a = { curso: s(r.curso), asignatura: s(r.asignatura), anio, author_id: s(r.author_id) };
    const key = `${a.author_id}|${a.curso}|${a.asignatura}`;
    const x = out.get(key) ?? { ...a, key, unidades: 0, previstas: 0, planificadas: 0 };
    out.set(key, { ...x, unidades: x.unidades + 1, previstas: x.previstas + sesionesDe(r), planificadas: x.planificadas + planificadasDe(r) });
  }
  return [...out.values()];
}
