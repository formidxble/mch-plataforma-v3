/** Ficha de salud (`student_health`, sin interfaz). Enfermería la edita; los demás reciben solo «qué hacer» (docs/05). */
import { areasFor } from './eventForm';
import { ownFields } from './horarios';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export const TIPOS_CONDICION = [
  { value: 'alergia', label: 'Alergia' },
  { value: 'enfermedad', label: 'Enfermedad' },
  { value: 'medicamento', label: 'Medicamento en el colegio' },
  { value: 'otra', label: 'Otra' },
] as const;
export type TipoCondicion = (typeof TIPOS_CONDICION)[number]['value'];
export interface Condicion {
  tipo: TipoCondicion;
  detalle: string;
}
export interface Salud {
  que_hacer: string;
  condiciones: Condicion[];
  medicamentos: string;
  centro: string;
  observaciones: string;
  confirmada_el: string;
}

export const editaSalud = (u: Pick<SessionUser, 'role' | 'perms'>) => areasFor(u, 'student').includes('enfermeria') && u.perms.includes('libro.create_events');
export const idSalud = (studentId: string) => `shl_${studentId.replace(/^stu_/, '')}`;
/** Lo que trajo la matrícula: sirve de punto de partida, nunca reemplaza lo que escribió enfermería. */
export const saludMatricula = (student: Rec | undefined) => s(obj(student?.salud).resumen).trim();

export function leerSalud(r: Rec | undefined, student?: Rec): Salud {
  const l = Array.isArray(r?.condiciones) ? r.condiciones : [];
  return {
    que_hacer: s(r?.que_hacer),
    condiciones: l.map((x) => ({ tipo: (TIPOS_CONDICION.some((t) => t.value === obj(x).tipo) ? obj(x).tipo : 'otra') as TipoCondicion, detalle: s(obj(x).detalle) })),
    medicamentos: s(r?.medicamentos),
    centro: s(r?.centro),
    observaciones: r ? s(r.observaciones) : saludMatricula(student),
    confirmada_el: s(r?.confirmada_el),
  };
}

export type EstadoSalud = 'sin_ficha' | 'por_confirmar' | 'al_dia';
export const estadoSalud = (r: Rec | undefined, year: number): EstadoSalud => (!r ? 'sin_ficha' : s(r.confirmada_el).startsWith(`${year}-`) ? 'al_dia' : 'por_confirmar');
export const conAviso = (r: Rec | undefined) => s(r?.que_hacer).trim() !== '';

export function opSalud(student: Rec, r: Rec | undefined, f: Salud): MutateOp {
  return { table: 'student_health', op: 'upsert', id: idSalud(student.id), expectedRev: r?.rev ?? 0, data: { ...(r ? ownFields(r) : {}), student_id: student.id, ...f, condiciones: f.condiciones.filter((c) => c.detalle.trim()) } };
}
