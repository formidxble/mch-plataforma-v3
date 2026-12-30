/** Salidas pedagógicas (`course_events` tipo `salida_pedagogica`, sin interfaz): solicitud, nómina con autorizaciones y aviso al horario. */
import { areasFor } from './eventForm';
import { ownFields } from './horarios';
import { can } from './nav';
import type { SessionUser } from './session';
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
type User = Pick<SessionUser, 'id' | 'role' | 'perms'>;

export type EstadoSalida = 'borrador' | 'solicitada' | 'aprobada' | 'rechazada' | 'anulada';
export const ESTADOS_SALIDA: Record<EstadoSalida, { label: string; tone: 'neutral' | 'warn' | 'ok' | 'danger' }> = {
  borrador: { label: 'Borrador', tone: 'neutral' },
  solicitada: { label: 'Por aprobar', tone: 'warn' },
  aprobada: { label: 'Aprobada', tone: 'ok' },
  rechazada: { label: 'Rechazada', tone: 'danger' },
  anulada: { label: 'Anulada', tone: 'neutral' },
};
export const estadoSalida = (e: Rec): EstadoSalida => (s(e.status) in ESTADOS_SALIDA ? (e.status as EstadoSalida) : 'borrador');

export interface Salida {
  title: string;
  summary: string;
  date: string;
  course_id: string;
  destino: string;
  hora_salida: string;
  hora_regreso: string;
  objetivo: string;
  transporte: string;
  acompanantes: string[];
  apoderados: { nombre: string; telefono: string }[];
  autorizados: string[];
  no_asisten: string[];
  adultos: number;
}
export const salidaVacia = (course_id: string, date: string): Salida => ({ title: '', summary: '', date, course_id, destino: '', hora_salida: '', hora_regreso: '', objetivo: '', transporte: '', acompanantes: [], apoderados: [], autorizados: [], no_asisten: [], adultos: 0 });

export const esSalida = (e: Rec) => e.kind === 'salida_pedagogica';
export function leerSalida(e: Rec): Salida {
  const d = obj(e.details);
  return {
    title: s(e.title),
    summary: s(e.summary),
    date: s(e.date),
    course_id: s(e.course_id),
    destino: s(d.destino),
    hora_salida: s(d.hora_salida),
    hora_regreso: s(d.hora_regreso),
    objetivo: s(d.objetivo),
    transporte: s(d.transporte),
    acompanantes: strs(d.acompanantes),
    apoderados: (Array.isArray(d.apoderados) ? d.apoderados : []).map((x) => ({ nombre: s(obj(x).nombre), telefono: s(obj(x).telefono) })),
    autorizados: strs(d.autorizados),
    no_asisten: strs(d.no_asisten),
    adultos: Number(d.adultos) || 0,
  };
}

export const pideSalidas = (u: User) => can(u, 'libro.course_events');
export const apruebaSalidas = (u: User) => can(u, 'libro.edit_fichas');
export const editaSalida = (u: User, e: Rec) => !['anulada', 'rechazada'].includes(estadoSalida(e)) && pideSalidas(u) && (e.author_id === u.id || apruebaSalidas(u));

export function faltaSalida(f: Salida): string[] {
  const out: string[] = [];
  if (!f.course_id) out.push('Elija el curso.');
  if (!f.title.trim()) out.push('Escriba un nombre para la salida.');
  if (!f.date) out.push('Indique la fecha.');
  if (!f.destino.trim()) out.push('Indique el destino.');
  if (!f.hora_salida || !f.hora_regreso) out.push('Indique la hora de salida y de regreso.');
  else if (f.hora_regreso <= f.hora_salida) out.push('La hora de regreso debe ser posterior a la de salida.');
  return out;
}

/** Cambia algo de lo aprobado (fecha, destino u horario): el servidor la devuelve a revisión si no aprueba quien edita. */
export const vuelveARevision = (u: User, e: Rec | undefined, f: Salida) => {
  if (!e || apruebaSalidas(u) || estadoSalida(e) !== 'aprobada') return false;
  const a = leerSalida(e);
  return a.date !== f.date || a.destino !== f.destino.trim() || a.hora_salida !== f.hora_salida || a.hora_regreso !== f.hora_regreso;
};

export function opSalida(id: string, f: Salida, u: User, cur: Rec | undefined, status: EstadoSalida, nota = ''): MutateOp {
  const { title, summary, date, course_id, ...d } = f;
  const area = areasFor(u, 'course').find((a) => ['docente', 'utp', 'direccion', 'pie', 'convivencia', 'orientacion'].includes(a)) ?? 'docente';
  return {
    table: 'course_events',
    op: 'upsert',
    id,
    expectedRev: cur?.rev ?? 0,
    data: {
      ...(cur ? ownFields(cur) : { kind: 'salida_pedagogica', area, author_id: u.id, scope_type: 'course' }),
      scope_id: course_id,
      course_id,
      title: title.trim(),
      summary: summary.trim(),
      date,
      status,
      details: { ...d, destino: d.destino.trim(), apoderados: d.apoderados.filter((a) => a.nombre.trim()).map((a) => ({ nombre: a.nombre.trim(), telefono: a.telefono.trim() })) },
      aprobacion: status === 'aprobada' || status === 'rechazada' ? { ...obj(cur?.aprobacion), nota } : null,
    },
  };
}

export type Autorizacion = 'autorizado' | 'no_asiste' | 'pendiente';
export const autorizacionDe = (f: Salida, id: string): Autorizacion => (f.autorizados.includes(id) ? 'autorizado' : f.no_asisten.includes(id) ? 'no_asiste' : 'pendiente');
export function ponerAutorizacion(f: Salida, id: string, a: Autorizacion): Salida {
  const sin = (l: string[]) => l.filter((x) => x !== id);
  return { ...f, autorizados: a === 'autorizado' ? [...sin(f.autorizados), id] : sin(f.autorizados), no_asisten: a === 'no_asiste' ? [...sin(f.no_asisten), id] : sin(f.no_asisten) };
}

/** Adultos que van: los del colegio y los apoderados anotados. */
export const adultosDe = (f: Salida) => f.acompanantes.length + f.apoderados.filter((a) => a.nombre.trim()).length;

/** Jornada en que el curso no tendrá clases, para proponer la suspensión en el horario. */
export const jornadaDe = (f: Salida): 'manana' | 'tarde' | 'ambas' => (f.hora_regreso <= '13:30' ? 'manana' : f.hora_salida >= '13:00' ? 'tarde' : 'ambas');

export const idSuspension = (salidaId: string) => `sus_salida_${salidaId.replace(/^cev_/, '')}`;
export const opSuspension = (e: Rec, cur: Rec | undefined): MutateOp => {
  const f = leerSalida(e);
  return { table: 'class_suspensions', op: 'upsert', id: idSuspension(e.id), expectedRev: cur?.rev ?? 0, data: { ...(cur ? ownFields(cur) : {}), date_from: f.date, date_to: f.date, jornada: jornadaDe(f), courses: [f.course_id], reason: `Salida pedagógica: ${f.destino}`.slice(0, 200) } };
};
