/** Panel directivo (sin interfaz): cada tarjeta calcula sus cifras con sus propias tablas. Solo números, sin nombres. */
import { absenceOn, daySummary, type CoverageData } from './cobertura';
import { addDays } from './dates';
import { abierto, plazosDe, type Caso, type Reglas } from './libroCasos';
import { situaciones, type Dias } from './libroConsejo';
import { interviewAgenda, overdueAgreements } from './libroDiario';
import { filasPie } from './libroPlanes';
import { anulado, esTramite } from './libroRegistro';
import { retirosDe, sinRegreso } from './libroRetiros';
import { toTask } from './planUtp';
import { esSalida, estadoSalida } from './salidasPedagogicas';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : '');

export interface Cifra {
  label: string;
  valor: number;
  href: string;
  /** Pide atención si es mayor que cero. */
  alerta?: boolean;
}

export function operacion(d: CoverageData & { requests: Rec[] }, hoy: string): Cifra[] {
  const r = daySummary(d, hoy);
  const sinClases = new Set(d.suspensions.filter((x) => absenceOn(x, hoy)).flatMap((x) => (Array.isArray(x.courses) ? (x.courses as string[]) : [])));
  return [
    { label: 'Funcionarios ausentes hoy', valor: r.needing.length + r.withoutClasses.length + r.noAction.length, href: '#/hoy' },
    { label: 'Clases de hoy sin reemplazo', valor: r.affected - r.covered, href: '#/hoy', alerta: true },
    { label: 'Cursos sin clases hoy', valor: sinClases.size, href: '#/hoy' },
    { label: 'Permisos por responder', valor: d.requests.filter((x) => x.status === 'pendiente').length, href: '#/permisos-adm', alerta: true },
  ];
}

/** Situación según el Decreto 67, con las notas y la asistencia que estén cargadas. */
export function rendimiento(f: { students: Rec[]; grades: Rec[]; attendance: Rec[] }, dias: Dias): { cifras: Cifra[]; sinDatos: number } {
  const l = [...situaciones(f.students, f.grades, f.attendance, dias).values()];
  return {
    cifras: [
      { label: 'Requieren análisis por notas', valor: l.filter((x) => x.porNotas).length, href: '#/libro/consejo', alerta: true },
      { label: 'Con asistencia bajo 85 %', valor: l.filter((x) => x.porAsistencia).length, href: '#/libro/asistencia', alerta: true },
      { label: 'Con alguna asignatura reprobada', valor: l.filter((x) => x.reprobadas.length > 0).length, href: '#/libro/consejo' },
    ],
    sinDatos: l.filter((x) => x.estado === 'sin_datos').length,
  };
}

export function seguimiento(f: { students: Rec[]; events: Rec[]; agreements: Rec[] }, hoy: string): Cifra[] {
  const desde = addDays(hoy, -30);
  const recientes = f.events.filter((e) => !anulado(e) && !esTramite(e) && s(e.date) >= desde && s(e.date) <= hoy);
  const con = new Set(f.events.filter((e) => !anulado(e) && !esTramite(e)).map((e) => s(e.student_id)));
  const agenda = interviewAgenda(f.agreements, hoy);
  return [
    { label: 'Acuerdos vencidos', valor: overdueAgreements(f.agreements, hoy).length, href: '#/acuerdos?de=cursos&estado=vencidos', alerta: true },
    { label: 'Entrevistas agendadas sin cerrar', valor: agenda.unclosed.length, href: '#/libro/entrevistas', alerta: true },
    { label: 'Registros en los últimos 30 días', valor: recientes.length, href: '#/libro/panel' },
    { label: 'Estudiantes sin registros este año', valor: f.students.filter((x) => !con.has(x.id)).length, href: '#/libro/sin-reportes' },
  ];
}

export function apoyos(f: { students: Rec[]; plans: Rec[]; evidences: Rec[]; events: Rec[] }, hoy: string, diasAviso: number): Cifra[] {
  const l = filasPie(f.students, f, hoy, diasAviso);
  return [
    { label: 'Estudiantes PIE', valor: l.filter((x) => x.pie).length, href: '#/libro/pie' },
    { label: 'Con planes o documentos por completar', valor: l.filter((x) => x.falta.length).length, href: '#/libro/planes', alerta: true },
    { label: 'Con vencimientos próximos', valor: l.filter((x) => x.vence.length).length, href: '#/libro/planes', alerta: true },
  ];
}

export function convivencia(casos: Caso[], reglas: Reglas, hoy: string): Cifra[] {
  const l = casos.filter(abierto);
  const con = (e: string) => l.filter((c) => plazosDe(c, reglas, hoy).some((p) => p.estado === e)).length;
  return [
    { label: 'Casos abiertos', valor: l.length, href: '#/libro/casos' },
    { label: 'Con un plazo vencido', valor: con('vencido'), href: '#/libro/casos', alerta: true },
    { label: 'Con un plazo en los próximos 7 días', valor: con('pronto'), href: '#/libro/casos', alerta: true },
  ];
}

export function salidas(f: { events: Rec[]; courseEvents: Rec[] }, hoy: string): Cifra[] {
  const l = f.courseEvents.filter(esSalida);
  const retiros = retirosDe(f.events, hoy).filter((e) => e.status !== 'anulado');
  return [
    { label: 'Retiros de hoy', valor: retiros.length, href: '#/libro/retiros' },
    { label: 'Sin regreso anotado', valor: retiros.filter(sinRegreso).length, href: '#/libro/retiros' },
    { label: 'Salidas pedagógicas por aprobar', valor: l.filter((e) => estadoSalida(e) === 'solicitada').length, href: '#/libro/salidas', alerta: true },
    { label: 'Salidas en los próximos 30 días', valor: l.filter((e) => estadoSalida(e) === 'aprobada' && s(e.date) >= hoy && s(e.date) <= addDays(hoy, 30)).length, href: '#/libro/salidas' },
  ];
}

export function evaluaciones(list: Rec[], hoy: string): Cifra[] {
  const semana = list.filter((e) => s(e.date) >= hoy && s(e.date) <= addDays(hoy, 7));
  const porDia = new Map<string, number>();
  for (const e of semana) porDia.set(`${s(e.course_id)}|${s(e.date)}`, (porDia.get(`${s(e.course_id)}|${s(e.date)}`) ?? 0) + 1);
  return [
    { label: 'Evaluaciones en los próximos 7 días', valor: semana.length, href: '#/evaluaciones' },
    { label: 'Días en que un curso tiene más de una', valor: [...porDia.values()].filter((n) => n > 1).length, href: '#/evaluaciones', alerta: true },
  ];
}

export function planUtp(tasks: Rec[], hoy: string): Cifra[] {
  const year = Number(hoy.slice(0, 4));
  const l = tasks.map(toTask).filter((t) => !t.trashed && t.anio === year);
  const pendientes = l.filter((t) => t.status !== 'hecha');
  return [
    { label: 'Tareas atrasadas', valor: pendientes.filter((t) => t.date_end && t.date_end < hoy).length, href: '#/plan-utp', alerta: true },
    { label: 'En curso', valor: pendientes.filter((t) => t.status === 'en_curso').length, href: '#/plan-utp' },
    { label: 'Vencen en los próximos 7 días', valor: pendientes.filter((t) => t.date_end >= hoy && t.date_end <= addDays(hoy, 7)).length, href: '#/plan-utp' },
  ];
}
