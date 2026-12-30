/** Copiar una planificación propia a otro año o curso, y correr las clases que siguen (sin interfaz). */
import { addDays } from './dates';
import { ownFields } from './horarios';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
export interface ClasePlan {
  numero: number;
  fecha_estimada: string;
  objetivo: string;
  actividades: string;
  evaluacion: string;
  material_ids: string[];
}
export const clasesPlan = (p: Rec): ClasePlan[] => (Array.isArray(p.lessons) ? (p.lessons as ClasePlan[]) : []);

/**
 * Copia para otro curso o año: conserva objetivos, clases y materiales; nace en borrador, sin semanas ni revisión de UTP.
 * `fechas` son los días de clases del destino: se asignan en orden y las que no alcanzan quedan sin fecha.
 */
export function copiaDePlan(p: Rec, o: { id: string; userId: string; anio: number; curso: string; fechas: string[] }): MutateOp {
  const { status: _s, school_week_ids: _w, meses, sesiones, author_id: _a, created_at: _c, reviewed_by: _r, reviewed_at: _rt, ...resto } = ownFields(p);
  const mismoCurso = o.curso === p.curso;
  return {
    table: 'unit_plannings',
    op: 'upsert',
    id: o.id,
    expectedRev: 0,
    data: {
      ...resto,
      title: s(p.title),
      curso: o.curso,
      anio: o.anio,
      status: 'borrador',
      author_id: o.userId,
      school_week_ids: [],
      ...(meses !== undefined ? { meses } : {}),
      ...(sesiones !== undefined ? { sesiones } : {}),
      // Los OA son de un nivel: en otro nivel hay que elegirlos de nuevo.
      oas: mismoCurso ? (p.oas ?? []) : [],
      standards_simce: mismoCurso ? (p.standards_simce ?? []) : [],
      unidad: mismoCurso ? s(p.unidad) : '',
      lessons: clasesPlan(p).map((l, i) => ({ ...l, numero: i + 1, fecha_estimada: o.fechas[i] ?? '' })),
      copiada_de: p.id,
    },
  };
}

/**
 * Corre las clases desde la posición `desde`: la primera pasa a la siguiente fecha disponible y las demás la siguen en
 * orden. `disponibles` son los días de clases posteriores a la fecha actual de esa clase. Las sin fecha no se tocan.
 */
export function correrClases(lessons: ClasePlan[], desde: number, disponibles: string[]): { lessons: ClasePlan[]; sinFecha: number } {
  let i = 0;
  let sinFecha = 0;
  const out = lessons.map((l, n) => {
    if (n < desde || !l.fecha_estimada) return l;
    const f = disponibles[i++];
    if (!f) sinFecha++;
    return { ...l, fecha_estimada: f ?? '' };
  });
  return { lessons: out, sinFecha };
}

/** Clases con fecha desde esa posición: cuántas se moverían y desde qué día hay que buscar. */
export function porCorrer(lessons: ClasePlan[], desde: number): { cuantas: number; buscarDesde: string } {
  const l = lessons.slice(desde).filter((x) => x.fecha_estimada);
  return { cuantas: l.length, buscarDesde: l[0] ? addDays(l[0].fecha_estimada, 1) : '' };
}
