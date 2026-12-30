/** Retiros durante la jornada (`student_events` tipo `salida`, sin interfaz): quién puede retirar, registro del día y regreso. */
import { areasFor } from './eventForm';
import { ownFields } from './horarios';
import { can } from './nav';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
type User = Pick<SessionUser, 'role' | 'perms'>;

export interface Persona {
  nombre: string;
  relacion: string;
  telefono: string;
}
export interface Autorizado extends Persona {
  origen: 'apoderado' | 'suplente' | 'ficha';
}

const norm = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export const autorizadosEnFicha = (student: Rec | undefined): Persona[] => {
  const l = obj(student?.retiro).autorizados;
  return (Array.isArray(l) ? l : []).map((x) => ({ nombre: s(obj(x).nombre), relacion: s(obj(x).relacion), telefono: s(obj(x).telefono) }));
};

/** Apoderado titular y suplente de la matrícula, más las personas que UTP agregó. Sin repetir. */
export function autorizadosDe(student: Rec | undefined): Autorizado[] {
  const c = obj(student?.contacto);
  const de = (k: string, relacion: string, origen: Autorizado['origen']): Autorizado => {
    const p = obj(c[k]);
    return { nombre: s(p.nombre).trim(), relacion: s(p.parentesco) || relacion, telefono: s(p.telefono), origen };
  };
  const todos = [de('titular', 'Apoderado(a)', 'apoderado'), de('suplente', 'Apoderado(a) suplente', 'suplente'), ...autorizadosEnFicha(student).map((p) => ({ ...p, origen: 'ficha' as const }))];
  const vistos = new Set<string>();
  return todos.filter((p) => {
    const k = norm(p.nombre);
    return k !== '' && !vistos.has(k) && (vistos.add(k), true);
  });
}

/** El texto solo llega a inspectoría, UTP y administración; los demás saben que hay una restricción. */
export function restriccionDe(student: Rec | undefined): { hay: boolean; texto: string } {
  const r = obj(student?.retiro);
  const texto = s(r.restriccion).trim();
  return { hay: texto !== '' || r.hay_restriccion === true, texto };
}

export const puedeRetirar = (u: User) => can(u, 'libro.attendance_edit') || (can(u, 'libro.edit_fichas') && can(u, 'libro.create_events'));

/** Área con que se firma el registro: inspectoría si el perfil la tiene; si no, la propia. */
export const areaRetiro = (u: User): string => {
  const mias = areasFor(u, 'student').filter((a) => ['inspectoria', 'utp', 'direccion'].includes(a));
  return mias.includes('inspectoria') ? 'inspectoria' : (mias[0] ?? 'inspectoria');
};

export const detalleRetiro = (e: Rec) => obj(e.details) as Record<string, string | boolean>;
export const esRetiro = (e: Rec) => e.kind === 'salida';

/** Retiros de un día, del más reciente al más antiguo. Los anulados quedan al final. */
export const retirosDe = (events: Rec[], date: string): Rec[] =>
  events
    .filter((e) => esRetiro(e) && e.date === date)
    .sort((a, b) => Number(a.status === 'anulado') - Number(b.status === 'anulado') || s(detalleRetiro(b).hora_salida).localeCompare(s(detalleRetiro(a).hora_salida)));

export const sinRegreso = (e: Rec) => e.status !== 'anulado' && !detalleRetiro(e).hora_regreso;

export interface FormRetiro {
  student_id: string;
  date: string;
  hora_salida: string;
  motivo: string;
  retira_nombre: string;
  retira_relacion: string;
  documento: boolean;
  observacion: string;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Quien retira está entre las personas autorizadas de la ficha. */
export const estaAutorizado = (student: Rec | undefined, nombre: string) => autorizadosDe(student).some((a) => norm(a.nombre) === norm(nombre));

export function faltaRetiro(f: FormRetiro, student: Rec | undefined): string[] {
  const out: string[] = [];
  if (!f.student_id) out.push('Elija al estudiante.');
  if (!HORA.test(f.hora_salida)) out.push('Indique la hora de salida.');
  if (!f.retira_nombre.trim()) out.push('Indique quién lo retira.');
  if (!f.motivo.trim()) out.push('Indique el motivo.');
  // Si no está en la ficha o hay una restricción, debe quedar escrito quién autorizó.
  if (f.retira_nombre.trim() && (!estaAutorizado(student, f.retira_nombre) || restriccionDe(student).hay) && !f.observacion.trim()) out.push('Anote quién autorizó el retiro.');
  return out;
}

export function opNuevoRetiro(id: string, f: FormRetiro, student: Rec, u: User & { id: string }): MutateOp {
  return {
    table: 'student_events',
    op: 'upsert',
    id,
    expectedRev: 0,
    data: {
      student_id: student.id,
      course_id: s(student.course_id),
      date: f.date,
      area: areaRetiro(u),
      kind: 'salida',
      status: 'abierto',
      author_id: u.id,
      summary: f.motivo.trim(),
      details: { hora_salida: f.hora_salida, hora_regreso: '', motivo: f.motivo.trim(), retira_nombre: f.retira_nombre.trim(), retira_relacion: f.retira_relacion.trim(), autorizado: estaAutorizado(student, f.retira_nombre), documento: f.documento, observacion: f.observacion.trim() },
    },
  };
}

export const opRegreso = (e: Rec, hora: string): MutateOp => ({ table: 'student_events', op: 'upsert', id: e.id, expectedRev: e.rev, data: { ...ownFields(e), details: { ...detalleRetiro(e), hora_regreso: hora } } });
export const opAnularRetiro = (e: Rec): MutateOp => ({ table: 'student_events', op: 'upsert', id: e.id, expectedRev: e.rev, data: { ...ownFields(e), status: 'anulado' } });

export function opAutorizados(student: Rec, autorizados: Persona[], restriccion: string): MutateOp {
  const limpios = autorizados.map((p) => ({ nombre: p.nombre.trim(), relacion: p.relacion.trim(), telefono: p.telefono.trim() })).filter((p) => p.nombre);
  return { table: 'students', op: 'upsert', id: student.id, expectedRev: student.rev, data: { ...ownFields(student), retiro: { autorizados: limpios, restriccion: restriccion.trim() } } };
}
