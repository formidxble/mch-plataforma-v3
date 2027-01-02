/** Paso de curso: propuesta de mapa por nombre de curso y armado del pedido a `admin.promoteStudents`. Lógica pura. */
import { nivelDeNombre } from '../../../../backends/shared/niveles';
import type { Rec } from './sync';

export type Accion = 'promueve' | 'cambia' | 'repite' | 'egresa' | 'retira' | 'nuevo' | 'pendiente';
export interface Decision {
  accion: Accion;
  destino?: string;
}

export const EGRESADO = 'egresado';
export const POR_ESTUDIANTE = 'por_estudiante';

export const ACCION_LABEL: Record<Accion, string> = {
  promueve: 'Pasa a',
  cambia: 'Pasa a otro curso',
  repite: 'Repite',
  egresa: 'Egresa',
  retira: 'Se retira',
  nuevo: 'Matrícula nueva',
  pendiente: 'Por decidir',
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Nivel (0 Prekínder, 1 Kínder, 2–9 Básica, 10–13 Media) y letra de un curso, según su nombre. */
export const nivelDe = (c: Rec): { nivel: number; letra: string } | null => nivelDeNombre(c.name);

const activo = (c: Rec) => c.status !== 'inactivo';

/**
 * Propone el curso siguiente: mismo paralelo del nivel que sigue o, si ese nivel tiene un solo curso, ese. Si hay que
 * repartir (Kínder → 1° A y B), se decide por estudiante. 4° Medio egresa. `''` = nombre no reconocido.
 */
export function proponerDestino(c: Rec, courses: Rec[]): string {
  const from = nivelDe(c);
  if (!from) return '';
  if (from.nivel === 13) return EGRESADO;
  const next = courses.filter((x) => activo(x) && nivelDe(x)?.nivel === from.nivel + 1);
  const same = next.find((x) => nivelDe(x)!.letra === from.letra);
  if (from.letra && same) return same.id;
  return next.length === 1 ? next[0]!.id : next.length ? POR_ESTUDIANTE : '';
}

/** Cursos del mismo nivel (donde puede repetir) y del nivel siguiente, para ofrecerlos primero. */
export function destinosCercanos(c: Rec, courses: Rec[]): { repite: Rec[]; sigue: Rec[]; otros: Rec[] } {
  const from = nivelDe(c);
  const list = courses.filter(activo);
  const at = (n: number) => list.filter((x) => from && nivelDe(x)?.nivel === n);
  const repite = [c, ...at(from?.nivel ?? -1).filter((x) => x.id !== c.id)];
  const sigue = at((from?.nivel ?? -9) + 1);
  const cerca = new Set([...repite, ...sigue].map((x) => x.id));
  return { repite, sigue, otros: list.filter((x) => !cerca.has(x.id)) };
}

export const estaActivo = (s: Rec) => s.status !== 'retirado' && s.status !== 'egresado' && s.status !== 'prematricula';
export const yaPaso = (s: Rec, toYear: number) => s.promoted_year === toYear;
interface Paso {
  anio?: number;
  desde?: string;
  curso_actual?: string;
  accion?: Accion;
}
const pasoDe = (s: Rec): Paso => (s.paso_curso ?? {}) as Paso;

/** Matrícula nueva de un año posterior a `year`: no cursó `year`, aunque un registro antiguo tenga `paso_curso.desde`. */
export const altaPosterior = (s: Rec, year: number): boolean => pasoDe(s).accion === 'nuevo' && Number(pasoDe(s).anio) > year;

/**
 * Curso bajo el que se lista en el paso de curso: el actual o, si ya pasó, el de origen. Una matrícula nueva no tiene
 * origen y se lista en su curso, para poder corregirla: para saber dónde estaba en un año, ver `altaPosterior`.
 */
export const cursoOrigen = (s: Rec, toYear: number) => {
  if (!yaPaso(s, toYear)) return str(s.course_id);
  const p = pasoDe(s);
  return p.accion === 'nuevo' ? str(p.curso_actual) || str(p.desde) || str(s.course_id) : str(p.desde);
};

/** Decisión inicial de un estudiante: quien ingresó en el año nuevo ya está en su curso. */
export function decisionInicial(s: Rec, toYear: number): Decision | null {
  const m = s.matricula as { fecha_ingreso?: unknown } | undefined;
  return str(m?.fecha_ingreso).startsWith(`${toYear}-`) ? { accion: 'nuevo' } : null;
}

export const encode = (d: Decision | null): string => (d ? `${d.accion}:${d.destino ?? ''}` : '');
export function decode(v: string): Decision | null {
  const i = v.indexOf(':');
  if (i < 0) return null;
  const destino = v.slice(i + 1);
  return { accion: v.slice(0, i) as Accion, ...(destino ? { destino } : {}) };
}

export interface Pedido {
  toYear: number;
  mapping: Record<string, string>;
  exceptions: Record<string, Decision>;
}

/** Pedido al servidor con los cursos incluidos y solo las excepciones de quienes faltan por pasar en ellos. */
export function armarPedido(toYear: number, incluidos: string[], mapa: Record<string, string>, excepciones: Record<string, Decision | null>, students: Rec[]): Pedido {
  const mapping = Object.fromEntries(incluidos.filter((id) => mapa[id]).map((id) => [id, mapa[id]!]));
  const exceptions: Record<string, Decision> = {};
  for (const s of students) {
    if (yaPaso(s, toYear) || !estaActivo(s) || !mapping[str(s.course_id)]) continue;
    const d = excepciones[s.id] === undefined ? decisionInicial(s, toYear) : excepciones[s.id];
    if (d) exceptions[s.id] = d;
  }
  return { toYear, mapping, exceptions };
}

export interface VistaPrevia {
  rev: number;
  total: number;
  pending: number;
  done: number;
  moves: { desde: string; accion: Accion; destino: string; n: number; previo?: boolean }[];
  result: { course: string; llegan: number; quedan: number }[];
}

export interface PasoHistorial {
  anio: number;
  curso: string;
  situacion: string;
}
const SITUACION: Record<string, string> = { promovido: 'promovido', repitente: 'repite', egresado: 'egresó', retirado: 'se retiró' };

/** `historial_cursos` legible, del año más reciente al más antiguo. */
export function historialDe(s: Rec, courses: Map<string, Rec>): PasoHistorial[] {
  return (Array.isArray(s.historial_cursos) ? (s.historial_cursos as Record<string, unknown>[]) : [])
    .filter((h) => h && Number(h.anio))
    .map((h) => ({ anio: Number(h.anio), curso: str(h.curso_nombre) || str(courses.get(str(h.curso))?.name) || str(h.curso), situacion: SITUACION[str(h.situacion)] ?? str(h.situacion) }))
    .sort((a, b) => b.anio - a.anio);
}

/**
 * Curso que tenía el estudiante en `year`: el de su historial; si todavía no pasa de curso, el actual; si no, el de los
 * registros de ese año. Si cambió de curso durante el año, manda el historial (el curso en que terminó).
 */
export function cursoDelAnio(s: Rec, year: number, activeYear: number, courses: Map<string, Rec>, records: Rec[]): string {
  const h = historialDe(s, courses).find((x) => x.anio === year);
  if (h) return h.curso;
  const id = (year === activeYear - 1 && !altaPosterior(s, year) && cursoOrigen(s, activeYear)) || records.map((r) => str(r.course_id)).find(Boolean) || '';
  return str(courses.get(id)?.name) || id;
}
