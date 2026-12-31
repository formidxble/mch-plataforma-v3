import { describe, expect, it } from 'vitest';
import { alternativasDe, blockConflicts, ownFields, swapPlan } from '../../apps/web/src/lib/horarios';
import type { Rec } from '../../apps/web/src/lib/sync';

const blk = (id: string, day: number, start: string, end: string): Rec => ({ id, rev: 3, day, start, end, type: 'clase', course_id: 'crs_a', subject: id });

describe('swapPlan (arrastrar en Horarios)', () => {
  it('mueve a una celda vacía conservando la duración', () => {
    const plan = swapPlan([blk('a', 1, '08:00', '08:45')], 'M1|1', 'M3|2');
    expect(plan.error).toBeUndefined();
    expect(plan.swapped).toBe(false);
    expect(plan.moves.map((m) => [m.block.id, m.day, m.start, m.end])).toEqual([['a', 2, '09:45', '10:30']]);
  });

  it('intercambia con lo que hay en el destino', () => {
    const plan = swapPlan([blk('a', 1, '08:00', '08:45'), blk('b', 3, '10:30', '11:15')], 'M1|1', 'M4|3');
    expect(plan.swapped).toBe(true);
    expect(plan.moves.map((m) => [m.block.id, m.day, m.start, m.end])).toEqual([
      ['a', 3, '10:30', '11:15'],
      ['b', 1, '08:00', '08:45'],
    ]);
  });

  it('un bloque largo se corre entero (no se recorta a la franja)', () => {
    const plan = swapPlan([blk('a', 1, '08:00', '09:30')], 'M1|1', 'T1|1');
    expect(plan.moves.map((m) => [m.start, m.end])).toEqual([['14:00', '15:30']]);
  });

  it('no hace nada en la misma celda, una celda vacía o una celda inválida', () => {
    const base = [blk('a', 1, '08:00', '08:45')];
    expect(swapPlan(base, 'M1|1', 'M1|1').moves).toEqual([]);
    expect(swapPlan(base, 'M2|1', 'M3|1').moves).toEqual([]);
    expect(swapPlan(base, 'M1|1', 'X9|8').error).toBeTruthy();
  });

  it('rechaza soltar un bloque sobre otra franja que él mismo ocupa', () => {
    expect(swapPlan([blk('a', 1, '08:00', '09:30')], 'M1|1', 'M2|1').error).toMatch(/ya ocupa/);
  });
});

describe('ownFields', () => {
  it('quita los metadatos del motor y deja los campos propios', () => {
    expect(ownFields({ id: 'blk_1', rev: 4, updated_at: 'x', updated_by: 'y', deleted_at: '', schema_v: 1, day: 2, start: '08:00' })).toEqual({ day: 2, start: '08:00' });
  });
});

describe('blockConflicts', () => {
  const users = [
    { id: 'usr_a', rev: 1, nombres: 'Ana', apellidos: 'Prueba' },
    { id: 'usr_pie', rev: 1, nombres: 'Pía', apellidos: 'Pie' },
  ];
  const courses = [
    { id: 'crs_1', rev: 1, name: '1° Básico A', sala_id: 'spc_1' },
    { id: 'crs_2', rev: 1, name: '2° Básico A', sala_id: 'spc_2' },
  ];
  const spaces = [
    { id: 'spc_1', rev: 1, name: 'Sala 1' },
    { id: 'spc_2', rev: 1, name: 'Sala 2' },
  ];
  const baseBlocks: Rec[] = [
    { id: 'blk_1', rev: 1, user_id: 'usr_a', day: 1, start: '08:00', end: '09:30', type: 'clase', course_id: 'crs_1', space_id: '', subject: 'Lenguaje' },
    { id: 'blk_free', rev: 1, user_id: 'usr_a', day: 1, start: '10:00', end: '10:45', type: 'no_lectivo', course_id: '', space_id: '' },
  ];
  const matrix: Rec[] = [{ id: 'mtx_1', rev: 1, day: 1, start: '08:30', end: '09:15', title: 'Reunión Depto', space_id: 'spc_2', participant_ids: ['usr_a'] }];

  it('detecta choque de docente, actividad fija, espacio y curso; ignora el mismo bloque y co-docencia del curso', () => {
    const conflicts = blockConflicts(
      { user_id: 'usr_a', type: 'clase', day: 1, start: '08:00', end: '09:00', course_id: 'crs_1', space_id: 'spc_1' },
      { blocks: baseBlocks, matrix, users, courses, spaces },
    );
    expect(conflicts.some((c) => c.includes('Docente ocupado/a'))).toBe(true);
    expect(conflicts.some((c) => c.includes('Reunión Depto'))).toBe(true);
    expect(conflicts.some((c) => c.includes('Espacio ocupado (Sala 1)'))).toBe(true);
    expect(conflicts.some((c) => c.includes('Curso ocupado (1° Básico A)'))).toBe(true);

    // Editando el mismo bloque no choca consigo mismo (solo la matriz fija).
    const selfEdit = blockConflicts(
      { id: 'blk_1', user_id: 'usr_a', type: 'clase', day: 1, start: '08:00', end: '09:00', course_id: 'crs_1', space_id: 'spc_1' },
      { blocks: baseBlocks, matrix, users, courses, spaces },
    );
    expect(selfEdit.some((c) => c.includes('Docente ocupado/a'))).toBe(false);
    expect(selfEdit.some((c) => c.includes('Espacio ocupado'))).toBe(false);

    // Co-docencia en la misma sala del mismo curso está permitida.
    const codoc = blockConflicts(
      { user_id: 'usr_pie', type: 'codocencia', day: 1, start: '08:00', end: '09:30', course_id: 'crs_1', space_id: 'spc_1' },
      { blocks: baseBlocks, matrix: [], users, courses, spaces },
    );
    expect(codoc).toEqual([]);

    // En horario de bloque no_lectivo no hay choque docente.
    expect(
      blockConflicts(
        { user_id: 'usr_a', type: 'clase', day: 1, start: '10:00', end: '10:45', course_id: 'crs_2', space_id: 'spc_2' },
        { blocks: baseBlocks, matrix: [], users, courses, spaces },
      ),
    ).toEqual([]);
  });

  it('detecta ausencia del docente cuando se entrega fecha de referencia', () => {
    const conflicts = blockConflicts(
      { user_id: 'usr_a', type: 'clase', day: 1, start: '11:00', end: '11:45', course_id: 'crs_2', space_id: 'spc_2' },
      { blocks: [], matrix: [], users, courses, spaces, absences: [{ id: 'abs_1', rev: 1, user_id: 'usr_a', date_from: '2026-10-12', date_to: '2026-10-12', kind: 'licencia', jornada: 'completa' }], date: '2026-10-12' },
    );
    expect(conflicts).toEqual(['Docente ausente: Ana Prueba (Licencia médica)']);
  });
});

describe('alternativasDe (espacio ocupado)', () => {
  const sala = (id: string, edificio: string, extra: Record<string, unknown> = {}): Rec => ({ id, rev: 1, name: id, edificio, reservable: true, ...extra });
  const spaces = [sala('spc_lab', 'ED_MATRIZ'), sala('spc_bib', 'ED_MATRIZ'), sala('spc_otro', 'ED_CICLO_MENOR'), sala('spc_ofi', 'ED_MATRIZ', { reservable: false })];
  const reserva = (space_id: string, start: string, end: string): Rec => ({ id: `res_${space_id}${start}`, rev: 1, space_id, date: '2026-10-14', start, end, user_id: 'usr_x' });
  const data = (bookings: Rec[]) => ({ blocks: [], courses: [], matrix: [], bookings, events: [], suspensions: [], users: [] }) as unknown as Parameters<typeof alternativasDe>[4];

  it('ofrece salas libres a la misma hora (mismo edificio primero) y horas cercanas en la misma sala', () => {
    const alt = alternativasDe('spc_lab', '2026-10-14', '09:45', '10:30', data([reserva('spc_lab', '09:45', '10:30')]), spaces);
    expect(alt.espacios.map((x) => x.id)).toEqual(['spc_bib', 'spc_otro']);
    expect(alt.horas.map((h) => h.start)).not.toContain('09:45');
    expect(['08:45', '10:30']).toContain(alt.horas[0]!.start);
  });

  it('no ofrece salas ocupadas ni no reservables', () => {
    const alt = alternativasDe('spc_lab', '2026-10-14', '09:45', '10:30', data([reserva('spc_lab', '09:45', '10:30'), reserva('spc_bib', '10:00', '11:00')]), spaces);
    expect(alt.espacios.map((x) => x.id)).toEqual(['spc_otro']);
  });
});
