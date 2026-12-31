import { describe, expect, it } from 'vitest';
import {
  absenceAlerts,
  dayStatus,
  dueSoon,
  findAttendance,
  interviewAgenda,
  interviewAgreement,
  monthAbsences,
  negativeStreaks,
  nursingStats,
  overdueAgreements,
} from '../../apps/web/src/lib/libroDiario';
import type { Rec } from '../../apps/web/src/lib/sync';

const rec = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 3, ...extra });
const hex = 'a'.repeat(32);

describe('asistencia del día', () => {
  const migrated = rec(`att_${hex}_202603`, { student_id: 'stu_1', course_id: 'crs_1a', month: '2026-03', days: {}, totals: { ausentes: 5 } });
  const daily = rec('att_stu_2_202603', { student_id: 'stu_2', course_id: 'crs_1a', month: '2026-03', days: { '09': { st: 'P' } } });

  it('encuentra el registro migrado por estudiante y mes, aunque el id y el formato del mes difieran', () => {
    expect(findAttendance([migrated, daily], 'stu_1', '202603')?.id).toBe(migrated.id);
    expect(findAttendance([migrated, daily], 'stu_1', '2026-04')).toBeUndefined();
    expect(dayStatus(daily, '2026-03-09')).toBe('P');
    expect(dayStatus(daily, '2026-03-10')).toBe('');
  });

  it('muestra las inasistencias guardadas más los cambios sin guardar', () => {
    expect(monthAbsences(migrated)).toBe(5);
    expect(monthAbsences(migrated, { '12': 'A', '13': 'T' })).toBe(6);
    expect(monthAbsences(rec('x', { days: { '02': { st: 'A' } }, totals: { ausentes: 1 } }), { '02': '' })).toBe(0);
  });

  it('alerta de inasistencias usa los totales del servidor (incluidos los migrados)', () => {
    const alerts = absenceAlerts([migrated, daily, rec('att_x', { student_id: 'stu_9', month: '2026-02', totals: { ausentes: 9 } })], '2026-03');
    expect(alerts).toEqual([{ studentId: 'stu_1', ausentes: 5, justificados: 0 }]);
  });
});

describe('agenda de entrevistas y alertas de acuerdos', () => {
  const today = '2026-03-10';
  const ent = (id: string, due: string, time: string, status = 'pendiente') => rec(id, { ...interviewAgreement({ studentId: 'stu_1', courseId: 'crs_1a', date: due, time, motivo: ' Rendimiento ', with: 'Apoderada', userId: 'usr_docente', userName: 'Docente' }), due_date: due, status });

  it('la entrevista es un acuerdo con fecha, hora y responsable', () => {
    const a = interviewAgreement({ studentId: 'stu_1', courseId: 'crs_1a', date: '2026-03-12', time: '15:30', motivo: ' Rendimiento ', with: 'Apoderada', userId: 'usr_docente', userName: 'Docente' });
    expect(a).toMatchObject({ scope_type: 'student', scope_id: 'stu_1', kind: 'entrevista', text: 'Entrevista: Rendimiento', due_date: '2026-03-12', time: '15:30', status: 'pendiente', responsible_id: 'usr_docente' });
  });

  it('separa próximas y pasadas sin cerrar, ordenadas por fecha y hora; las cerradas no aparecen', () => {
    const list = [ent('a', '2026-03-12', '16:00'), ent('b', '2026-03-12', '09:00'), ent('c', '2026-03-05', '10:00'), ent('d', '2026-03-11', '10:00', 'cumplido'), ent('e', '2026-05-01', '10:00')];
    const ag = interviewAgenda(list, today);
    expect(ag.upcoming.map((a) => a.id)).toEqual(['b', 'a']);
    expect(ag.unclosed.map((a) => a.id)).toEqual(['c']);
  });

  it('acuerdos vencidos y por vencer no cuentan las entrevistas', () => {
    const list = [rec('v', { status: 'pendiente', due_date: '2026-03-01' }), rec('p', { status: 'en_proceso', due_date: '2026-03-15' }), rec('ok', { status: 'cumplido', due_date: '2026-03-01' }), ent('c', '2026-03-05', '10:00')];
    expect(overdueAgreements(list, today).map((a) => a.id)).toEqual(['v']);
    expect(dueSoon(list, today).map((a) => a.id)).toEqual(['p']);
  });

  it('alerta por 3 o más anotaciones negativas en 30 días', () => {
    const neg = (id: string, stu: string, date: string) => rec(id, { student_id: stu, kind: 'anotacion', date, details: { polaridad: 'negativa' } });
    const events = [neg('1', 'stu_1', '2026-03-01'), neg('2', 'stu_1', '2026-02-20'), neg('3', 'stu_1', '2026-03-09'), neg('4', 'stu_2', '2026-03-09'), neg('5', 'stu_2', '2026-01-01'), neg('6', 'stu_2', '2026-03-08')];
    expect(negativeStreaks(events, today)).toEqual([{ studentId: 'stu_1', count: 3 }]);
  });

  it('estadísticas de enfermería del día y del mes', () => {
    const at = (id: string, stu: string, date: string, seguro = false) => rec(id, { student_id: stu, area: 'enfermeria', kind: 'atencion', date, flags: seguro ? { seguro_escolar: true } : {} });
    const events = [at('1', 'stu_1', today, true), at('2', 'stu_2', today), at('3', 'stu_1', '2026-03-02'), at('4', 'stu_3', '2026-02-27', true), rec('5', { area: 'docente', kind: 'anotacion', date: today })];
    expect(nursingStats(events, today)).toEqual({ hoy: 2, mes: 3, seguro: 1, estudiantes: 2 });
  });
});
