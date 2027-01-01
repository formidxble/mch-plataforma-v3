import { describe, expect, it } from 'vitest';
import { assignCover, blockCode, candidates, cicloSharedBlocks, type CoverageData, coverOf, daySummary, inJornada, jornadaText, monthlyCounts, noClassesReason, personConflicts, replacementConflicts, setNote, tramosOf, sugerir } from '../../apps/web/src/lib/cobertura';
import { parseDetail, startMinutes } from '../../apps/web/src/lib/detalle';
import { dayLine, schoolWeek } from '../../apps/web/src/lib/semanas';
import type { Rec } from '../../apps/web/src/lib/sync';

const r = (o: Record<string, unknown>): Rec => ({ rev: 1, ...o }) as Rec;
// Miércoles 14 de octubre de 2026 (día 3).
const DATE = '2026-10-14';

function school(extra: Partial<CoverageData> = {}): CoverageData {
  return {
    users: [
      r({ id: 'usr_aus', nombres: 'Ana', apellidos: 'Ausente', status: 'active', estamento: 'Docente' }),
      r({ id: 'usr_pie', nombres: 'Pía', apellidos: 'Curso', status: 'active', estamento: 'Asistente', departamento: 'Pie', cargo: 'Educadora diferencial' }),
      r({ id: 'usr_pie2', nombres: 'Pedro', apellidos: 'Recursos', status: 'active', departamento: 'Pie' }),
      r({ id: 'usr_pie3', nombres: 'Paz', apellidos: 'Otra', status: 'active', departamento: 'Pie' }),
      r({ id: 'usr_doc', nombres: 'Diego', apellidos: 'Libre', status: 'active', estamento: 'Docente' }),
      r({ id: 'usr_conv', nombres: 'Carla', apellidos: 'Convivencia', status: 'active', cubre_ciclos: ['Enseñanza media'] }),
      r({ id: 'usr_nolect', nombres: 'Nora', apellidos: 'Nolectiva', status: 'active', estamento: 'Docente' }),
    ],
    courses: [
      r({ id: 'crs_4ma', name: '4° Medio A', ciclo: 'Enseñanza media', profesor_pie_id: 'usr_pie', equipo_pie_ids: ['usr_pie2'] }),
      r({ id: 'crs_3ma', name: '3° Medio A', ciclo: 'Enseñanza media' }),
    ],
    blocks: [
      r({ id: 'blk_a1', user_id: 'usr_aus', day: 3, course_id: 'crs_4ma', start: '08:00', end: '08:45', type: 'clase', subject: 'Inglés' }),
      r({ id: 'blk_a2', user_id: 'usr_aus', day: 3, course_id: 'crs_4ma', start: '08:45', end: '09:30', type: 'clase', subject: 'Inglés' }),
      r({ id: 'blk_a3', user_id: 'usr_aus', day: 3, course_id: 'crs_3ma', start: '15:45', end: '16:30', type: 'clase', subject: 'Inglés' }),
      r({ id: 'blk_p1', user_id: 'usr_pie', day: 3, course_id: 'crs_4ma', start: '08:00', end: '09:30', type: 'codocencia', subject: '' }),
      r({ id: 'blk_p2', user_id: 'usr_pie2', day: 3, course_id: '', start: '08:00', end: '09:30', type: 'recurso', subject: '' }),
      r({ id: 'blk_p3', user_id: 'usr_pie3', day: 3, course_id: 'crs_3ma', start: '08:00', end: '09:30', type: 'recurso', subject: '' }),
      r({ id: 'blk_d1', user_id: 'usr_doc', day: 3, course_id: 'crs_3ma', start: '08:00', end: '09:30', type: 'clase', subject: 'Historia' }),
      r({ id: 'blk_d2', user_id: 'usr_doc', day: 1, course_id: 'crs_4ma', start: '08:00', end: '09:30', type: 'clase', subject: 'Historia' }),
      r({ id: 'blk_n1', user_id: 'usr_nolect', day: 3, course_id: '', start: '08:00', end: '09:30', type: 'no_lectivo', subject: '' }),
    ],
    absences: [r({ id: 'abs_1', user_id: 'usr_aus', date_from: DATE, date_to: DATE, kind: 'administrativo', jornada: 'completa', replacement_mode: 'none', block_coverages: [] })],
    suspensions: [r({ id: 'sus_1', date_from: DATE, date_to: DATE, courses: ['crs_3ma'], jornada: 'mañana' })],
    matrix: [],
    bookings: [],
    ...extra,
  };
}

describe('bloques y tramos', () => {
  it('código del bloque, tramo de la jornada y texto', () => {
    expect(blockCode('08:00', '08:45')).toBe('M1');
    expect(blockCode('15:45', '16:30')).toBe('T3');
    expect(inJornada('tarde', '08:00', '08:45')).toBe(false);
    expect(inJornada('mañana', '08:00', '08:45')).toBe(true);
    expect(inJornada('11:00-14:00', '10:30', '11:15')).toBe(true);
    expect(inJornada('11:00-14:00', '08:00', '08:45')).toBe(false);
    expect(jornadaText('tarde')).toBe('solo tarde (desde 14:00)');
    expect(jornadaText('completa')).toBe('');
  });

  it('agrupa horas seguidas del mismo curso y asignatura; el curso sin clases no se cubre', () => {
    const d = school();
    const t = tramosOf(d, d.absences[0]!, DATE);
    expect(t.map((x) => [x.code, x.start, x.end])).toEqual([
      ['M1–M2', '08:00', '09:30'],
      ['T3', '15:45', '16:30'],
    ]);
    // El 3° Medio A solo está sin clases en la mañana: el bloque de la tarde sí se cubre.
    const s = daySummary(d, DATE);
    expect(s.needing.map((a) => a.id)).toEqual(['abs_1']);
    expect([s.affected, s.covered]).toEqual([2, 0]);
  });

  it('una hora ya cubierta no deja pendiente a la siguiente ni se pierde al asignarla', () => {
    const d = school();
    const [m] = tramosOf(d, d.absences[0]!, DATE);
    const con = (...ids: string[]) => ({ ...d.absences[0]!, block_coverages: ids.map((user_id, i) => ({ date: DATE, block_id: m!.blocks[i]!.id, start: m!.blocks[i]!.start, end: m!.blocks[i]!.end, user_id })) }) as unknown as Rec;
    // Dos personas, una por hora: todo cubierto.
    const dos = con('usr_x', 'usr_y');
    expect(tramosOf({ ...d, absences: [dos] }, dos, DATE).slice(0, 2).map((t) => t.cover?.user_id)).toEqual(['usr_x', 'usr_y']);
    expect(daySummary({ ...d, absences: [dos] }, DATE)).toMatchObject({ affected: 3, covered: 2 });
    // Solo la primera hora: queda pendiente la segunda, y asignarla conserva la primera.
    const una = con('usr_x');
    const libre = tramosOf({ ...d, absences: [una] }, una, DATE)[1]!;
    expect([libre.cover, libre.start, libre.end]).toEqual([null, '08:45', '09:30']);
    expect(assignCover(una, DATE, libre.blocks, { user_id: 'usr_y' }).map((c) => c.user_id)).toEqual(['usr_x', 'usr_y']);
  });
});

describe('propuestas de reemplazo', () => {
  it('ordena por prioridad: PIE en el curso, PIE en aula de recursos, convivencia y docente con curso sin clases', () => {
    const d = school();
    const c = candidates(d, DATE, '08:00', '09:30', 'crs_4ma', 'abs_1');
    expect(c.map((x) => [x.id, x.group])).toEqual([
      ['usr_pie', 'PIE_CURSO'],
      ['usr_pie2', 'PIE_AR'],
      ['usr_conv', 'CONV'],
      ['usr_doc', 'DOC'],
      ['usr_pie3', 'OTRO'],
    ]);
    const pie = c.find((x) => x.id === 'usr_pie')!;
    expect(pie.profPie).toBe(true);
    const doc = c.find((x) => x.id === 'usr_doc')!;
    expect([doc.freed, doc.teaches]).toEqual([true, true]);
    // Quien solo tiene horas no lectivas no se propone.
    expect(c.some((x) => x.id === 'usr_nolect')).toBe(false);
    // Dos clases a la misma hora no reciben la misma sugerencia; a otra hora la persona vuelve a estar disponible.
    const s = sugerir([
      { key: 'a', start: '08:00', end: '09:30', candidatos: c },
      { key: 'b', start: '08:45', end: '09:30', candidatos: c.slice(0, 1) },
      { key: 'c', start: '09:30', end: '10:15', candidatos: c },
    ]);
    expect([...s]).toEqual([['a', 'usr_pie'], ['c', 'usr_pie']]);
  });

  it('no propone a quien está ausente, ya cubre otro curso o participa en una actividad fija a esa hora', () => {
    const base = school();
    const other = r({ id: 'abs_2', user_id: 'usr_pie2', date_from: DATE, kind: 'licencia', jornada: 'completa' });
    const busy = r({ id: 'abs_3', user_id: 'usr_x', date_from: DATE, kind: 'permiso', jornada: 'completa', block_coverages: [] });
    const d = school({
      users: [...base.users, r({ id: 'usr_x', nombres: 'Xi', apellidos: 'Equis', status: 'active' })],
      blocks: [...base.blocks, r({ id: 'blk_x1', user_id: 'usr_x', day: 3, course_id: 'crs_3ma', start: '15:45', end: '16:30', type: 'clase', subject: 'Arte' })],
      absences: [...base.absences, other, { ...busy, block_coverages: [{ date: DATE, block_id: 'blk_x1', user_id: 'usr_conv' }] } as Rec],
      matrix: [r({ id: 'mtx_1', day: 3, start: '08:00', end: '09:00', participant_ids: ['usr_doc'] })],
    });
    const c = candidates(d, DATE, '08:00', '09:30', 'crs_4ma', 'abs_1').map((x) => x.id);
    expect(c).not.toContain('usr_pie2');
    expect(c).not.toContain('usr_doc');
    // Convivencia cubre en la tarde (15:45), no en la mañana: sigue disponible a las 08:00.
    expect(c).toContain('usr_conv');
    expect(candidates(d, DATE, '15:45', '16:30', 'crs_3ma', 'abs_1').map((x) => x.id)).not.toContain('usr_conv');
  });
});

describe('asignar, quitar y notas', () => {
  it('asigna todo el tramo, cuenta el reemplazo del mes y lo quita sin perder la nota', () => {
    const d = school();
    const a = d.absences[0]!;
    const [m] = tramosOf(d, a, DATE);
    const withCover = { ...a, block_coverages: assignCover(a, DATE, m!.blocks, { user_id: 'usr_pie' }) } as Rec;
    expect(coverOf(withCover, DATE, d.blocks[0]!)).toMatchObject({ user_id: 'usr_pie' });
    expect(monthlyCounts([withCover], DATE).get('usr_pie')).toBe(2);
    const d2 = { ...d, absences: [withCover] };
    expect(daySummary(d2, DATE)).toMatchObject({ affected: 2, covered: 1 });
    expect(tramosOf(d2, withCover, DATE)[0]!.cover).toMatchObject({ user_id: 'usr_pie' });

    const withNote = { ...withCover, block_coverages: setNote(withCover, DATE, d.blocks[0]!, 'Deja guía en UTP') } as Rec;
    const cleared = { ...withNote, block_coverages: assignCover(withNote, DATE, m!.blocks, null) } as Rec;
    expect(tramosOf({ ...d, absences: [cleared] }, cleared, DATE)[0]).toMatchObject({ cover: null, note: 'Deja guía en UTP' });
  });

  it('«No requiere» e «Inspectoría» cuentan como cubierto pero no suman reemplazos del mes', () => {
    const d = school();
    const a = d.absences[0]!;
    const blocks = d.blocks.filter((b) => b.user_id === 'usr_aus');
    const done = { ...a, block_coverages: [...assignCover(a, DATE, blocks.slice(0, 2), { special: 'inspectoria' }), ...assignCover(a, DATE, blocks.slice(2), { special: 'no_requiere' })] } as Rec;
    expect(daySummary({ ...d, absences: [done] }, DATE)).toMatchObject({ affected: 2, covered: 2 });
    expect(monthlyCounts([done], DATE).size).toBe(0);
  });

  it('reemplazo contratado: queda sin acción y quien reemplaza toma el horario del titular', () => {
    const base = school();
    const hired = r({ id: 'abs_9', user_id: 'usr_doc', date_from: DATE, kind: 'licencia', jornada: 'completa', replacement_mode: 'full_period', replacement_user_id: 'usr_nueva' });
    const d = school({ users: [...base.users, r({ id: 'usr_nueva', nombres: 'Nueva', apellidos: 'Reemplazo', status: 'active' })], absences: [...base.absences, hired] });
    expect(daySummary(d, DATE).noAction.map((a) => a.id)).toEqual(['abs_9']);
    expect(candidates(d, DATE, '08:00', '09:30', 'crs_4ma', 'abs_1').find((c) => c.id === 'usr_nueva')).toMatchObject({ group: 'DOC', replaces: 'usr_doc' });
  });

  it('explica por qué una ausencia de la tarde no deja cursos sin docente', () => {
    const d = school();
    const a = { ...d.absences[0]!, jornada: 'tarde' } as Rec;
    const d2 = { ...d, blocks: d.blocks.filter((b) => b.id !== 'blk_a3'), absences: [a] };
    expect(daySummary(d2, DATE).withoutClasses).toHaveLength(0);
    expect(tramosOf(d2, a, DATE)).toHaveLength(0);
    expect(noClassesReason(d2, a, DATE)).toMatch(/No tiene clases en el tramo registrado: solo tarde/);
  });
});

describe('detalle por hora y semanas lectivas', () => {
  it('lee subsecciones, filas con columnas y hora + actividad', () => {
    const items = parseDetail(['## E. Media', '08:10 | 2° Medios | Acto | Gimnasio', '09.45-11.15 Traje reciclado', 'Enseñanza Media']);
    expect(items).toEqual([
      { sub: 'E. Media' },
      { hora: '08:10', curso: '2° Medios', act: 'Acto', lugar: 'Gimnasio' },
      { hora: '09:45–11:15', curso: '', act: 'Traje reciclado', lugar: '' },
      { sub: 'Enseñanza Media' },
    ]);
    expect(startMinutes({ detail_lines: ['09:30 B', '08:00 A'] })).toBe(480);
    expect(startMinutes({ title: 'Sin hora' })).toBe(-1);
  });

  it('cuenta las semanas de clases sin los recesos', () => {
    const weeks = [
      r({ id: 'w1', inicio: '2026-03-02', fin: '2026-03-06', tipo: 'lectiva', semestre: 1 }),
      r({ id: 'w2', inicio: '2026-03-09', fin: '2026-03-13', tipo: 'receso', semestre: 1, etiqueta: 'Receso' }),
      r({ id: 'w3', inicio: '2026-03-16', fin: '2026-03-20', tipo: 'lectiva', semestre: 1 }),
    ];
    expect(schoolWeek(weeks, '2026-03-18')).toMatchObject({ n: 2, lectiva: true });
    expect(dayLine(weeks, '2026-03-18')).toBe('Miércoles 18 de marzo de 2026 · Semana 2 de clases · Sem. 1');
    expect(dayLine(weeks, '2026-03-11')).toBe('Miércoles 11 de marzo de 2026 · Receso');
    expect(schoolWeek(weeks, '2026-05-01')).toBeNull();
  });
});

describe('conflictos horarios y bloques compartidos', () => {
  it('detecta ausencia, clase activa, otra cobertura, reunión fija y reserva; omite no_lectivo, colación y cursos suspendidos', () => {
    const base = school();
    const otherAbs = r({
      id: 'abs_2',
      user_id: 'usr_pie2',
      date_from: DATE,
      date_to: DATE,
      kind: 'licencia',
      jornada: 'completa',
      replacement_mode: 'blocks',
      block_coverages: [{ date: DATE, block_id: 'blk_cov', user_id: 'usr_doc' }],
    });
    const ownAbs = r({ id: 'abs_doc', user_id: 'usr_doc', date_from: DATE, date_to: DATE, kind: 'permiso', jornada: 'mañana' });
    const d = school({
      blocks: [
        ...base.blocks,
        r({ id: 'blk_cov', user_id: 'usr_pie2', day: 3, course_id: 'crs_4ma', start: '08:00', end: '08:45', type: 'clase', subject: 'Ciencias' }),
        r({ id: 'blk_free', user_id: 'usr_nolect', day: 3, course_id: '', start: '08:00', end: '08:45', type: 'colacion', subject: '' }),
        r({ id: 'blk_doc_pm', user_id: 'usr_doc', day: 3, course_id: 'crs_4ma', start: '15:45', end: '16:30', type: 'clase', subject: 'Historia' }),
      ],
      absences: [...base.absences, otherAbs, ownAbs],
      matrix: [
        r({ id: 'mtx_ok', day: 3, start: '08:00', end: '09:00', title: 'Reunión PIE', participant_ids: ['usr_doc'], valid_from: '2026-03-01', valid_to: '2026-12-20', excluded_dates: [] }),
        r({ id: 'mtx_skip', day: 3, start: '08:00', end: '09:00', title: 'Excluida', participant_ids: ['usr_doc'], excluded_dates: [DATE] }),
      ],
      bookings: [r({ id: 'res_1', date: DATE, start: '08:15', end: '09:00', user_id: 'usr_doc', space_id: 'spc_lab' })],
    });

    // usr_doc en la mañana: 3°MA está suspendido (no genera clase), pero sí tiene ausencia, otra cobertura, matriz vigente y reserva.
    const morning = personConflicts(d, 'usr_doc', DATE, '08:00', '08:45', { exceptAbsenceId: 'abs_1' });
    expect(morning.some((m) => m.includes('Ausente'))).toBe(true);
    expect(morning.some((m) => m.includes('Ya cubre a Pedro Recursos'))).toBe(true);
    expect(morning.some((m) => m.includes('Reunión PIE'))).toBe(true);
    expect(morning.some((m) => m.includes('Excluida'))).toBe(false);
    expect(morning.some((m) => m.includes('Reserva de espacio'))).toBe(true);
    expect(morning.some((m) => m.includes('Clase 3° Medio A'))).toBe(false);

    // En la tarde tiene clase activa de 4°MA y su ausencia es solo mañana.
    const pm = personConflicts(d, 'usr_doc', DATE, '15:45', '16:30', { exceptAbsenceId: 'abs_1' });
    expect(pm).toEqual(['Clase 4° Medio A · Historia (15:45–16:30)']);

    // Quien solo tiene colación y no_lectivo queda libre.
    expect(personConflicts(d, 'usr_nolect', DATE, '08:00', '08:45')).toEqual([]);
  });

  it('deduplica conflictos semanales y registra ausencias propias en replacementConflicts', () => {
    const base = school();
    const multiDay = r({ id: 'abs_lic', user_id: 'usr_aus', date_from: '2026-10-14', date_to: '2026-10-21', kind: 'licencia', jornada: 'completa' });
    const repAway = r({ id: 'abs_rep', user_id: 'usr_doc', date_from: '2026-10-15', date_to: '2026-10-16', kind: 'administrativo', jornada: 'completa' });
    const d = school({
      suspensions: [],
      absences: [multiDay, repAway],
      blocks: base.blocks,
    });
    const list = replacementConflicts(d, multiDay, 'usr_doc');
    // Dos miércoles (14 y 21) con el mismo choque de clase deben aparecer una sola vez.
    expect(list.filter((x) => x.includes('Miércoles: Clase 3° Medio A'))).toHaveLength(1);
    expect(list.some((x) => x.includes('Ausente del 2026-10-15 al 2026-10-16'))).toBe(true);
  });

  it('agrupa electivos y bloques compartidos por varios cursos en cicloSharedBlocks', () => {
    const base = school();
    const spaces = new Map([['spc_fis', r({ id: 'spc_fis', name: 'Laboratorio Física' })]]);
    const d = school({
      blocks: [
        ...base.blocks,
        r({ id: 'blk_el1', user_id: 'usr_doc', day: 3, course_id: '', start: '08:00', end: '09:30', type: 'clase', subject: 'Electivo 1 · Física', space_id: 'spc_fis' }),
        r({ id: 'blk_el_pie', user_id: 'usr_pie', day: 3, course_id: '', start: '08:00', end: '09:30', type: 'codocencia', subject: 'Electivo 1 · Física' }),
        r({ id: 'blk_sh1', user_id: 'usr_conv', day: 3, course_id: 'crs_4ma', start: '08:00', end: '09:30', type: 'clase', subject: 'Orientación común' }),
        r({ id: 'blk_sh2', user_id: 'usr_conv', day: 3, course_id: 'crs_3ma', start: '08:00', end: '09:30', type: 'clase', subject: 'Orientación común' }),
      ],
    });
    const rows = cicloSharedBlocks(d, DATE, '08:00', '09:30', 'media', spaces);
    expect(rows.find((x) => x.label === 'E1·Física')).toMatchObject({
      detail: 'Electivo 1 · Física',
      teacherIds: ['usr_doc'],
      pieIds: ['usr_pie'],
      room: 'Laboratorio Física',
    });
    expect(rows.find((x) => x.label === 'Orientación común')).toMatchObject({
      teacherIds: ['usr_conv'],
    });
  });
});
