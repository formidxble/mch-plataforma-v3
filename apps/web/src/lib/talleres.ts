/** Talleres (`workshops`, sin interfaz): inscripción, asistencia por sesión y resumen. El taller sale de la matriz semanal. */
import { addDays, sameWeekday } from './dates';
import { ownFields } from './horarios';
import { nombreLista } from './libroRegistro';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');

export interface Inscrito {
  student_id: string;
  nombre: string;
  curso: string;
  desde: string;
  hasta: string;
}
export interface Sesion {
  fecha: string;
  ausentes: string[];
  justificados: string[];
  nota: string;
}
export const inscritosDe = (w: Rec | undefined): Inscrito[] => (Array.isArray(w?.estudiantes) ? (w.estudiantes as Inscrito[]) : []);
export const sesionesDe = (w: Rec | undefined): Sesion[] => (Array.isArray(w?.sesiones) ? (w.sesiones as Sesion[]) : []);
export const idTaller = (mtx: string) => `wsh_${mtx.replace(/^mtx_/, '')}`;
export const talleresDe = (matrix: Rec[]) => matrix.filter((m) => m.category === 'TALLER_ACLE' && /^mtx_/.test(m.id)).sort((a, b) => s(a.title).localeCompare(s(b.title), 'es') || s(a.start).localeCompare(s(b.start)));

/** Inscritos en una fecha: quien se retiró antes ya no aparece en la lista, pero conserva su historial. */
export const vigentesEn = (w: Rec | undefined, fecha: string) =>
  inscritosDe(w)
    .filter((e) => e.desde <= fecha && (!e.hasta || e.hasta >= fecha))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
export const activosDe = (w: Rec | undefined) => inscritosDe(w).filter((e) => !e.hasta);

export type Marca = 'presente' | 'ausente' | 'justificado';
export const marcaDe = (x: Sesion | undefined, id: string): Marca => (x?.ausentes.includes(id) ? 'ausente' : x?.justificados.includes(id) ? 'justificado' : 'presente');

export function crearTaller(m: Rec, responsable: string): MutateOp {
  return { table: 'workshops', op: 'upsert', id: idTaller(m.id), expectedRev: 0, data: { taller_id: m.id, titulo: s(m.title) || 'Taller', responsible_ids: responsable ? [responsable] : [], cupos: '', estudiantes: [], sesiones: [], status: 'abierto' } };
}
const op = (w: Rec, patch: Record<string, unknown>): MutateOp => ({ table: 'workshops', op: 'upsert', id: w.id, expectedRev: w.rev, data: { ...ownFields(w), ...patch } });
export const opTaller = op;

export function inscribir(w: Rec, students: { student: Rec; curso: string }[], hoy: string): MutateOp {
  const nuevos = new Map(students.map((x) => [x.student.id, x]));
  const previos = inscritosDe(w).map((e) => {
    // Vuelve al taller: se reabre su inscripción, con las sesiones que ya tenía.
    if (!nuevos.has(e.student_id)) return e;
    nuevos.delete(e.student_id);
    return { ...e, hasta: '' };
  });
  return op(w, { estudiantes: [...previos, ...[...nuevos.values()].map((x) => ({ student_id: x.student.id, nombre: nombreLista(x.student), curso: x.curso, desde: hoy, hasta: '' }))] });
}

/** Sin asistencia registrada se quita del todo; con historial, queda retirado desde hoy. */
export function retirar(w: Rec, id: string, hoy: string): MutateOp {
  const e = inscritosDe(w).find((x) => x.student_id === id);
  const conHistorial = sesionesDe(w).some((x) => e && x.fecha >= e.desde);
  return op(w, { estudiantes: conHistorial ? inscritosDe(w).map((x) => (x.student_id === id ? { ...x, hasta: hoy < x.desde ? x.desde : hoy } : x)) : inscritosDe(w).filter((x) => x.student_id !== id), ...(conHistorial ? {} : { sesiones: sesionesDe(w).map((x) => ({ ...x, ausentes: x.ausentes.filter((y) => y !== id), justificados: x.justificados.filter((y) => y !== id) })) }) });
}

export function guardarSesion(w: Rec, x: Sesion): MutateOp {
  return op(w, { sesiones: [...sesionesDe(w).filter((y) => y.fecha !== x.fecha), x].sort((a, b) => a.fecha.localeCompare(b.fecha)) });
}
export const quitarSesion = (w: Rec, fecha: string) => op(w, { sesiones: sesionesDe(w).filter((x) => x.fecha !== fecha) });

/** Última fecha del taller hasta hoy, según su día en la matriz. */
export function ultimaFecha(m: Rec | undefined, hoy: string): string {
  for (let i = 0; m && i < 7; i++) if (sameWeekday(m.day, addDays(hoy, -i))) return addDays(hoy, -i);
  return hoy;
}

export interface ResumenInscrito extends Inscrito {
  sesiones: number;
  ausencias: number;
  /** Porcentaje de asistencia; `null` sin sesiones. */
  pct: number | null;
}
export function resumenTaller(w: Rec): ResumenInscrito[] {
  return inscritosDe(w)
    .map((e) => {
      const l = sesionesDe(w).filter((x) => x.fecha >= e.desde && (!e.hasta || x.fecha <= e.hasta));
      const ausencias = l.filter((x) => marcaDe(x, e.student_id) !== 'presente').length;
      return { ...e, sesiones: l.length, ausencias, pct: l.length ? Math.round(((l.length - ausencias) / l.length) * 100) : null };
    })
    .sort((a, b) => Number(!!a.hasta) - Number(!!b.hasta) || a.nombre.localeCompare(b.nombre, 'es'));
}
