/** Notas adhesivas personales (`teacher_records` tipo `adhesiva`, sin interfaz): solo las ve su autor. */
import { ownFields } from './horarios';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
export const COLORES = [
  { id: 'amarillo', label: 'Amarillo' },
  { id: 'celeste', label: 'Celeste' },
  { id: 'verde', label: 'Verde' },
  { id: 'rosado', label: 'Rosado' },
];
export const esAdhesiva = (r: Rec) => r.kind === 'adhesiva';

/** Pendientes primero, por fecha (sin fecha, al final); las hechas quedan abajo. */
export const ordenadas = (records: Rec[], userId: string): Rec[] =>
  records
    .filter((r) => esAdhesiva(r) && r.author_id === userId)
    .sort((a, b) => Number(a.hecha === true) - Number(b.hecha === true) || (s(a.vence) || '9999').localeCompare(s(b.vence) || '9999') || b.rev - a.rev);

export const vencida = (r: Rec, hoy: string) => r.hecha !== true && s(r.vence) !== '' && s(r.vence) < hoy;

export function opAdhesiva(id: string, d: { texto: string; color: string; vence: string; hecha: boolean }, userId: string, cur?: Rec): MutateOp {
  return { table: 'teacher_records', op: 'upsert', id, expectedRev: cur?.rev ?? 0, data: { ...(cur ? ownFields(cur) : { kind: 'adhesiva', author_id: userId }), ...d, texto: d.texto.trim() } };
}
export const opBorrar = (r: Rec): MutateOp => ({ table: 'teacher_records', op: 'delete', id: r.id, expectedRev: r.rev });

/** Pendientes del libro anterior que aún no están en el actual (mismo id: traerlas dos veces no las repite). */
export function porTraer(anteriores: Rec[], actuales: Rec[], userId: string): MutateOp[] {
  const ya = new Set(actuales.map((r) => r.id));
  return anteriores
    .filter((r) => esAdhesiva(r) && r.author_id === userId && r.hecha !== true && !ya.has(r.id))
    .map((r) => opAdhesiva(r.id, { texto: s(r.texto), color: s(r.color), vence: s(r.vence), hecha: false }, userId));
}
