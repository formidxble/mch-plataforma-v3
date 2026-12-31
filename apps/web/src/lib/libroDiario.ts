/**
 * Lógica del Libro de Clases de uso diario (sin interfaz, para poder probarla):
 * asistencia del mes, agenda de entrevistas y alertas del panel.
 * El servidor vuelve a validar todo (permisos, alcance de cursos, días y totales de asistencia).
 */
import { normMonth, storedTotals, type AttStatus } from '../../../../backends/shared/attendance';
import { addDays } from './dates';
import type { Rec } from './sync';

export type { AttStatus };

const s = (v: unknown) => (typeof v === 'string' ? v : '');

/** Registro mensual de un estudiante (los migrados tienen otro id y el mes como `AAAA-MM`). */
export function findAttendance(list: Rec[], studentId: string, month: string): Rec | undefined {
  const m = normMonth(month);
  return list.find((a) => a.student_id === studentId && normMonth(a.month) === m);
}

export function dayStatus(rec: Rec | undefined, date: string): AttStatus | '' {
  const days = (rec?.days ?? {}) as Record<string, { st?: string }>;
  return (days[date.slice(8, 10)]?.st as AttStatus | undefined) ?? '';
}

/** Inasistencias del mes a mostrar: las guardadas por el servidor más el efecto de los cambios sin guardar. */
export function monthAbsences(rec: Rec | undefined, changes: Record<string, string> = {}): number {
  const days = (rec?.days ?? {}) as Record<string, { st?: string }>;
  const aus = (v: unknown) => (v === 'A' || v === 'J' ? 1 : 0);
  let n = storedTotals(rec).ausentes;
  for (const [d, v] of Object.entries(changes)) n += aus(v) - aus(days[d]?.st);
  return Math.max(0, n);
}

const OPEN = new Set(['pendiente', 'en_proceso']);
export const isOpen = (a: Rec) => OPEN.has(s(a.status));

/** Acuerdos abiertos con fecha ya cumplida (sin contar las entrevistas agendadas). */
export function overdueAgreements(list: Rec[], today: string): Rec[] {
  return list.filter((a) => isOpen(a) && a.kind !== 'entrevista' && s(a.due_date) !== '' && s(a.due_date) < today).sort((a, b) => s(a.due_date).localeCompare(s(b.due_date)));
}

export function dueSoon(list: Rec[], today: string, days = 7): Rec[] {
  const until = addDays(today, days);
  return list.filter((a) => isOpen(a) && a.kind !== 'entrevista' && s(a.due_date) >= today && s(a.due_date) <= until);
}

/** Entrevista agendada: un acuerdo con `kind: 'entrevista'`, fecha y hora (docs/04 §3: sin agenda aparte). */
export function interviewAgreement(input: { studentId: string; courseId: string; date: string; time: string; motivo: string; with: string; userId: string; userName: string }): Record<string, unknown> {
  return {
    scope_type: 'student',
    scope_id: input.studentId,
    course_id: input.courseId,
    event_id: null,
    kind: 'entrevista',
    text: `Entrevista: ${input.motivo.trim()}`,
    motivo: input.motivo.trim(),
    with: input.with.trim(),
    due_date: input.date,
    time: input.time,
    responsible_id: input.userId,
    responsible_name: input.userName,
    status: 'pendiente',
    history: [],
  };
}

/** Entrevistas pendientes: las próximas (hasta `days` días) y las de fechas pasadas sin cerrar. */
export function interviewAgenda(list: Rec[], today: string, days = 30): { upcoming: Rec[]; unclosed: Rec[] } {
  const until = addDays(today, days);
  const mine = list.filter((a) => a.kind === 'entrevista' && isOpen(a));
  const byWhen = (a: Rec, b: Rec) => `${s(a.due_date)} ${s(a.time)}`.localeCompare(`${s(b.due_date)} ${s(b.time)}`);
  return {
    upcoming: mine.filter((a) => s(a.due_date) >= today && s(a.due_date) <= until).sort(byWhen),
    unclosed: mine.filter((a) => s(a.due_date) < today).sort(byWhen),
  };
}

/** Estudiantes con `min` o más anotaciones negativas en los últimos `days` días. */
export function negativeStreaks(events: Rec[], today: string, days = 30, min = 3): { studentId: string; count: number }[] {
  const from = addDays(today, -days);
  const counts = new Map<string, number>();
  for (const e of events) {
    const pol = (e.details as Record<string, unknown> | undefined)?.polaridad;
    if (e.kind === 'anotacion' && pol === 'negativa' && s(e.date) >= from && s(e.date) <= today) counts.set(s(e.student_id), (counts.get(s(e.student_id)) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, n]) => n >= min).map(([studentId, count]) => ({ studentId, count })).sort((a, b) => b.count - a.count);
}

/** Estudiantes con `min` o más inasistencias en el mes (incluye los totales migrados). */
export function absenceAlerts(attendance: Rec[], month: string, min = 4): { studentId: string; ausentes: number; justificados: number }[] {
  const m = normMonth(month);
  return attendance
    .filter((a) => normMonth(a.month) === m)
    .map((a) => ({ studentId: s(a.student_id), ...storedTotals(a) }))
    .filter((t) => t.ausentes >= min)
    .map(({ studentId, ausentes, justificados }) => ({ studentId, ausentes, justificados }))
    .sort((a, b) => b.ausentes - a.ausentes);
}

/** Resumen de atenciones de enfermería en un periodo. */
export function nursingStats(events: Rec[], today: string): { hoy: number; mes: number; seguro: number; estudiantes: number } {
  const month = today.slice(0, 7);
  const nurse = events.filter((e) => e.area === 'enfermeria' && e.kind === 'atencion' && !e.restricted);
  const inMonth = nurse.filter((e) => s(e.date).startsWith(month));
  return {
    hoy: nurse.filter((e) => e.date === today).length,
    mes: inMonth.length,
    seguro: inMonth.filter((e) => (e.flags as Record<string, unknown> | undefined)?.seguro_escolar === true).length,
    estudiantes: new Set(inMonth.map((e) => s(e.student_id))).size,
  };
}
