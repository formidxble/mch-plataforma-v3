/**
 * Reglas del calendario de evaluaciones (sin interfaz, para poder probarlas): máximo diario por curso, días de
 * anticipación y días bloqueados (`libro_config` `lcf_evaluaciones`, la edita `libro.edit_fichas`).
 *
 * Las aplica la página: viven en DB_CORE y API_LIBRO solo atiende DB_LIBRO. Si dos personas guardan a la vez, el
 * máximo puede superarse; queda el aviso del día. La excepción no se registra aparte: la agenda UTP.
 */
import { addDays, isoWeekday } from './dates';
import { MAX_SUMMATIVE_PER_DAY, summativeCount } from './evaluaciones';
import { anioEscolar, motivoSinClases } from './libroAsistencia';
import { configDe } from './libroConfig';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface Bloqueo {
  id: string;
  desde: string;
  hasta: string;
  /** Vacío: todo el colegio. */
  cursos: string[];
  motivo: string;
}

export interface ReglasEvaluaciones {
  /** Evaluaciones sumativas por curso y día. */
  max_diario: number;
  /** Días corridos entre hoy y la evaluación. */
  anticipacion: number;
  bloqueos: Bloqueo[];
}

export const REGLAS_BASE: ReglasEvaluaciones = { max_diario: MAX_SUMMATIVE_PER_DAY, anticipacion: 5, bloqueos: [] };
export const LIMITES = { max_diario: { min: 1, max: 8 }, anticipacion: { min: 0, max: 60 } } as const;

/** Reglas guardadas; lo que falte o no sea válido usa el valor de base. */
export function reglasDe(config: Rec[] | undefined): ReglasEvaluaciones {
  const c = configDe(config, 'evaluaciones');
  const num = (k: keyof typeof LIMITES) => {
    const v = c?.[k];
    return typeof v === 'number' && Number.isInteger(v) && v >= LIMITES[k].min && v <= LIMITES[k].max ? v : REGLAS_BASE[k];
  };
  const bloqueos = (Array.isArray(c?.bloqueos) ? (c.bloqueos as Record<string, unknown>[]) : [])
    .filter((b) => b && typeof b === 'object')
    .map((b, i) => ({ id: s(b.id) || `blq_${i}`, desde: s(b.desde), hasta: s(b.hasta) || s(b.desde), cursos: Array.isArray(b.cursos) ? b.cursos.filter((x): x is string => typeof x === 'string') : [], motivo: s(b.motivo) }))
    .filter((b) => ISO.test(b.desde) && ISO.test(b.hasta) && b.hasta >= b.desde)
    .sort((a, b) => a.desde.localeCompare(b.desde));
  return { max_diario: num('max_diario'), anticipacion: num('anticipacion'), bloqueos };
}

/** Lo que hace falta para revisar una fecha. */
export interface ContextoReglas {
  reglas: ReglasEvaluaciones;
  config: Rec[];
  variables: Rec[];
  suspensiones: Rec[];
  evaluaciones: Rec[];
  hoy: string;
}

/** Por qué ese día no admite evaluaciones de ese curso (vacío: sí admite). */
export function motivoBloqueo(ctx: Omit<ContextoReglas, 'evaluaciones' | 'hoy'>, courseId: string, date: string): string {
  if (!ISO.test(date)) return '';
  if (isoWeekday(date) > 5) return 'fin de semana';
  const b = ctx.reglas.bloqueos.find((x) => date >= x.desde && date <= x.hasta && (!x.cursos.length || x.cursos.includes(courseId)));
  if (b) return b.motivo || 'día bloqueado por UTP';
  return motivoSinClases(anioEscolar(ctx.variables, Number(date.slice(0, 4)), configDe(ctx.config, 'calendario')), ctx.suspensiones, courseId, date);
}

export interface Propuesta {
  date: string;
  course_id: string;
  tipo: string;
}

const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/**
 * Reglas que no cumple una evaluación nueva o movida (vacío: se puede agendar). La anticipación y el máximo no valen
 * para las formativas. `exceptId`: la que se está editando, para no contarla dos veces.
 */
export function faltasDe(ctx: ContextoReglas, p: Propuesta, exceptId = ''): string[] {
  if (!ISO.test(p.date) || !p.course_id) return [];
  const out: string[] = [];
  const motivo = motivoBloqueo(ctx, p.course_id, p.date);
  if (motivo) out.push(`Ese día no se agendan evaluaciones: ${motivo}.`);
  if (p.tipo === 'formativa') return out;
  const desde = addDays(ctx.hoy, ctx.reglas.anticipacion);
  if (p.date < desde) out.push(p.date < ctx.hoy ? 'Esa fecha ya pasó.' : `Se agenda con al menos ${ctx.reglas.anticipacion} ${ctx.reglas.anticipacion === 1 ? 'día' : 'días'} de anticipación: desde el ${ddmm(desde)}.`);
  const n = summativeCount(ctx.evaluaciones, p.course_id, p.date, exceptId);
  if (n >= ctx.reglas.max_diario) out.push(`Ese día el curso ya tiene ${n === 1 ? '1 evaluación sumativa' : `${n} evaluaciones sumativas`} (máximo ${ctx.reglas.max_diario}).`);
  return out;
}

/** Al editar, las reglas se revisan solo si cambia el día, el curso o pasa de formativa a sumativa. */
export function cambioPorRevisar(antes: Propuesta, despues: Propuesta): boolean {
  return antes.date !== despues.date || antes.course_id !== despues.course_id || (antes.tipo === 'formativa' && despues.tipo !== 'formativa');
}

/** Primera fecha que cumple las reglas para ese curso (o la de la anticipación, si no hay ninguna en 120 días). */
export function primeraFecha(ctx: ContextoReglas, courseId: string, tipo = 'prueba'): string {
  const desde = addDays(ctx.hoy, tipo === 'formativa' ? 0 : ctx.reglas.anticipacion);
  for (let i = 0; i < 120; i++) {
    const date = addDays(desde, i);
    if (!faltasDe(ctx, { date, course_id: courseId, tipo }).length) return date;
  }
  return desde;
}
