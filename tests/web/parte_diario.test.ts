import { describe, expect, it } from 'vitest';
import { cancelledRoutineReason, courseShort, parteDiario, parteHtml, parteText, type ParteInput } from '../../apps/web/src/lib/parteDiario';
import { daySummary } from '../../apps/web/src/lib/cobertura';
import type { Rec } from '../../apps/web/src/lib/sync';

const DAY = '2026-10-14'; // miércoles
const rec = (r: Record<string, unknown>) => ({ rev: 1, updated_at: '', ...r }) as unknown as Rec;

function data(over: Partial<ParteInput> = {}): ParteInput {
  return {
    users: [rec({ id: 'usr_a', nombres: 'Paula', apellidos: 'Prueba', status: 'active' }), rec({ id: 'usr_b', nombres: 'Mario', apellidos: 'Inventado', status: 'active' })],
    courses: [rec({ id: 'crs_4ma', name: '4° Medio A', status: 'activo' })],
    blocks: [rec({ id: 'blk_1', user_id: 'usr_a', course_id: 'crs_4ma', day: 3, start: '08:00', end: '09:30', type: 'clase', subject: 'Inglés' })],
    absences: [],
    suspensions: [],
    matrix: [],
    events: [],
    ...over,
  } as ParteInput;
}
const absence = (over: Record<string, unknown> = {}) => rec({ id: 'abs_1', user_id: 'usr_a', kind: 'licencia', date_from: DAY, date_to: DAY, jornada: 'completa', replacement_mode: 'blocks', block_coverages: [], ...over });

describe('parte diario', () => {
  it('abrevia los cursos', () => {
    expect(['4° Medio A', '6° Básico B', 'Kínder A', 'Pre Kínder B', 'Taller'].map(courseShort)).toEqual(['4ºMA', '6ºB', 'KA', 'PKB', 'Taller']);
  });

  it('agrupa las ausencias por motivo y marca los bloques sin cubrir', () => {
    const groups = parteDiario(data({ absences: [absence(), absence({ id: 'abs_2', user_id: 'usr_b', kind: 'administrativo' })] }), DAY);
    expect(groups.map((g) => g.title)).toEqual(['Licencias médicas', 'Administrativos']);
    expect(groups[0]!.rows).toEqual([{ who: 'Paula Prueba', lines: [{ text: '08:00–09:30 (4ºMA)', pending: true }] }]);
    expect(groups[1]!.rows[0]).toMatchObject({ who: 'Mario Inventado', lines: [{ text: 'Sin clases que cubrir' }], muted: true });
    expect(parteText('Parte diario', 'Miércoles', groups)).toContain('- Paula Prueba: 08:00–09:30 (4ºMA) POR DEFINIR');
  });

  it('no incluye ausencias ni actividades de otros días', () => {
    const groups = parteDiario(data({ absences: [absence({ date_from: '2026-10-15', date_to: '2026-10-15' })], events: [rec({ id: 'cal_1', date: '2026-10-15', title: 'Otro día' })] }), DAY);
    expect(groups).toEqual([]);
    expect(parteText('Parte diario', 'Miércoles', groups)).toContain('Sin novedades registradas.');
  });

  it('ordena las actividades: todo el día, estudiantes por hora y funcionarios por hora', () => {
    const ev = (id: string, title: string, section: string, time: string) => rec({ id, date: DAY, title, section, time, detail_lines: [] });
    const [g] = parteDiario(data({ events: [ev('c1', 'Reunión', 'UTP', '08:00'), ev('c2', 'Recreo', 'ESTUDIANTES', '09:30-09:50'), ev('c3', 'Aniversario', 'COLEGIO', '')] }), DAY);
    expect(g!.rows.map((r) => [r.who, r.lines[0]!.text])).toEqual([
      ['Todo el día', 'Aniversario'],
      ['09:30–09:50', 'Recreo'],
      ['08:00', 'Reunión'],
    ]);
  });

  it('escapa el HTML del correo', () => {
    const html = parteHtml('Parte', 'Hoy', [{ title: 'Actividades del día', rows: [{ who: '08:00', lines: [{ text: '<img src=x> & "acto"' }] }] }]);
    expect(html).toContain('&lt;img src=x&gt; &amp; &quot;acto&quot;');
    expect(html).not.toContain('<img');
  });

  it('marca talleres y reforzamientos cancelados por feriado, mención explícita o choque de espacio', () => {
    const ajedrez = rec({ id: 'mtx_1', category: 'TALLER_ACLE', day: 3, start: '15:00', end: '16:30', title: 'Taller de Ajedrez', space_id: 'spc_cra' });
    const refMat = rec({ id: 'mtx_2', category: 'REFORZAMIENTO', day: 3, start: '16:00', end: '17:00', title: 'Reforzamiento Matemática', space_id: 'spc_1' });
    expect(cancelledRoutineReason(ajedrez, [rec({ id: 'e1', date: DAY, title: 'Feriado legal' })], DAY)).toBe('Feriado legal');
    expect(cancelledRoutineReason(ajedrez, [rec({ id: 'e2', date: DAY, title: 'Reunión general: sin talleres ACLE' })], DAY)).toBe('Reunión general: sin talleres ACLE');
    expect(cancelledRoutineReason(ajedrez, [rec({ id: 'e3', date: DAY, title: 'Ajedrez suspendido por acto' })], DAY)).toBe('Ajedrez suspendido por acto');
    expect(cancelledRoutineReason(ajedrez, [rec({ id: 'e4', date: DAY, title: 'Charla vocacional', time: '15:30-16:15', space_id: 'spc_cra' })], DAY)).toBe('Charla vocacional');
    expect(cancelledRoutineReason(refMat, [rec({ id: 'e5', date: DAY, title: 'Se suspenden reforzamientos' })], DAY)).toBe('Se suspenden reforzamientos');

    const groups = parteDiario(
      data({
        matrix: [ajedrez, refMat],
        events: [rec({ id: 'e2', date: DAY, title: 'Jornada: sin talleres ACLE', section: 'INFO' })],
      }),
      DAY,
    );
    const talGroup = groups.find((g) => g.title === 'Talleres y reforzamientos')!;
    expect(talGroup.rows[0]).toMatchObject({ muted: true, lines: [{ text: 'Taller de Ajedrez (Jornada: sin talleres ACLE)', cancelled: true }] });
    expect(talGroup.rows[1]).toMatchObject({ lines: [{ text: 'Reforzamiento Matemática' }] });
    expect(parteText('Parte diario', 'Miércoles', groups)).toContain('Taller de Ajedrez (Jornada: sin talleres ACLE) CANCELADO');
    expect(parteHtml('Parte diario', 'Miércoles', groups)).toContain('CANCELADO</b>');
  });

  it('colapsa varios tramos cubiertos por la misma persona e incluye notas de reemplazo y ausencia', () => {
    const blocks = [
      rec({ id: 'blk_1', user_id: 'usr_a', course_id: 'crs_4ma', day: 3, start: '08:00', end: '09:30', type: 'clase', subject: 'Inglés' }),
      rec({ id: 'blk_2', user_id: 'usr_a', course_id: 'crs_3ma', day: 3, start: '10:00', end: '11:30', type: 'clase', subject: 'Historia' }),
      rec({ id: 'blk_3', user_id: 'usr_a', course_id: 'crs_4ma', day: 3, start: '12:00', end: '13:00', type: 'clase', subject: 'Taller' }),
    ];
    const abs = absence({
      note: 'Deja guía en UTP',
      block_coverages: [
        { date: DAY, block_id: 'blk_1', user_id: 'usr_b', note: 'Pág. 12' },
        { date: DAY, block_id: 'blk_2', user_id: 'usr_b' },
      ],
    });
    const groups = parteDiario(
      data({
        courses: [rec({ id: 'crs_4ma', name: '4° Medio A' }), rec({ id: 'crs_3ma', name: '3° Medio A' })],
        blocks,
        absences: [abs],
      }),
      DAY,
    );
    expect(groups[0]!.rows[0]!.lines).toEqual([
      { text: 'Mario Inventado: 08:00–09:30 (4ºMA), 10:00–11:30 (3ºMA) — Pág. 12' },
      { text: '12:00–13:00 (4ºMA)', pending: true },
      { text: 'Nota: Deja guía en UTP' },
    ]);
  });

  it('cuenta los mismos tramos por cubrir que Hoy y Semana', () => {
    const blq = (id: string, start: string, end: string, o: Record<string, unknown> = {}) => rec({ id, user_id: 'usr_a', course_id: 'crs_4ma', day: 3, start, end, type: 'clase', subject: 'Inglés', ...o });
    const d = data({
      courses: [rec({ id: 'crs_4ma', name: '4° Medio A', status: 'activo' }), rec({ id: 'crs_3ma', name: '3° Medio A', status: 'activo' })],
      blocks: [blq('b1', '08:00', '08:45'), blq('b2', '08:45', '09:30'), blq('b3', '09:45', '10:30', { course_id: 'crs_3ma' }), blq('b4', '15:00', '15:45'), blq('b5', '10:30', '11:15', { type: 'reunion' })],
      suspensions: [rec({ id: 'sus_1', date_from: DAY, date_to: DAY, courses: ['crs_3ma'], jornada: 'ambas' })],
      absences: [absence({ block_coverages: [{ date: DAY, block_id: 'b4', start: '15:00', end: '15:45', user_id: 'usr_b' }] })],
    });
    const hoy = daySummary({ ...d, bookings: [] } as unknown as Parameters<typeof daySummary>[0], DAY);
    const pendientes = parteDiario(d, DAY).flatMap((g) => g.rows).flatMap((x) => x.lines).filter((l) => l.pending).length;
    expect([hoy.affected, hoy.covered]).toEqual([2, 1]);
    expect(pendientes).toBe(hoy.affected - hoy.covered);
  });
});
