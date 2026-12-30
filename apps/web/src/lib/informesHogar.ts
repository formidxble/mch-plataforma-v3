/** Informe al hogar (`student_events` tipo `informe_hogar`, sin interfaz): comentario por estudiante y semestre. */
import { areasFor } from './eventForm';
import { ownFields } from './horarios';
import { can } from './nav';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
type User = Pick<SessionUser, 'id' | 'role' | 'perms'>;

export type Semestre = 's1' | 's2';
export const SEMESTRES: { id: Semestre; label: string }[] = [
  { id: 's1', label: 'Primer semestre' },
  { id: 's2', label: 'Segundo semestre' },
];
export interface Comentario {
  comentario: string;
  fortalezas: string;
  sugerencias: string;
}
export const idInforme = (studentId: string, p: Semestre) => `sev_ih_${studentId.replace(/^stu_/, '')}_${p}`;
export const leerInforme = (e: Rec | undefined): Comentario => ({ comentario: s(e?.summary), fortalezas: s(obj(e?.details).fortalezas), sugerencias: s(obj(e?.details).sugerencias) });
export const vacio = (c: Comentario) => !c.comentario.trim() && !c.fortalezas.trim() && !c.sugerencias.trim();
export const escribeInformes = (u: User) => areaInforme(u) !== '' && can(u, 'libro.create_events') && !(u.role !== 'admin' && u.perms.includes('libro.quick_only'));
export const editaInforme = (u: User, e: Rec | undefined) => escribeInformes(u) && (!e || e.author_id === u.id || can(u, 'libro.edit_fichas'));
const areaInforme = (u: User) => areasFor(u, 'student').find((a) => ['docente', 'utp', 'direccion'].includes(a)) ?? '';

export function opInforme(student: Rec, p: Semestre, c: Comentario, status: 'borrador' | 'listo', u: User, cur: Rec | undefined, hoy: string): MutateOp {
  return {
    table: 'student_events',
    op: 'upsert',
    id: idInforme(student.id, p),
    expectedRev: cur?.rev ?? 0,
    data: {
      ...(cur ? ownFields(cur) : { student_id: student.id, course_id: s(student.course_id), date: hoy, area: areaInforme(u), kind: 'informe_hogar', author_id: u.id }),
      status,
      summary: c.comentario.trim(),
      details: { periodo: p, fortalezas: c.fortalezas.trim(), sugerencias: c.sugerencias.trim() },
    },
  };
}
