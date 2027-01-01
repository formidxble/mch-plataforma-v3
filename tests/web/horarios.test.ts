import { describe, expect, it } from 'vitest';
import { alternativasDe, blockConflicts, cellsOf, claseBloque, filasDePersona, firmaBloque, gimnasiosDe, ownFields, personalDe, rowsFor, swapPlan, tramosDelDia, unido, usoGimnasios } from '../../apps/web/src/lib/horarios';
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

describe('tramosDelDia (horas seguidas en una sola tarjeta)', () => {
  const rows = rowsFor([], 'manana');
  const tramos = (bloques: Rec[], o: Parameters<typeof tramosDelDia>[4] = {}) => tramosDelDia(rows, cellsOf(bloques), 1, firmaBloque, o).filter((t) => t.grupos.length);
  const clase = (id: string, start: string, end: string, subject = 'Lenguaje', extra: Partial<Rec> = {}): Rec => ({ ...blk(id, 1, start, end), subject, ...extra });
  const forma = (l: ReturnType<typeof tramos>) => l.map((t) => [rows[t.fila]!.code, t.alto]);

  it('une dos horas seguidas de la misma clase', () => {
    const l = tramos([clase('a', '08:00', '08:45'), clase('b', '08:45', '09:30')]);
    expect(forma(l)).toEqual([['M1', 2]]);
    expect(unido(l[0]!.grupos[0]!)).toMatchObject({ id: 'a', start: '08:00', end: '09:30' });
  });

  it('no une con un recreo entremedio ni con otra asignatura, curso o docente', () => {
    expect(forma(tramos([clase('a', '08:45', '09:30'), clase('b', '09:45', '10:30')]))).toEqual([['M2', 1], ['M3', 1]]);
    for (const otra of [{ subject: 'Historia' }, { course_id: 'crs_b' }, { user_id: 'usr_z' }]) expect(tramos([clase('a', '08:00', '08:45'), clase('b', '08:45', '09:30', 'Lenguaje', otra)])).toHaveLength(2);
  });

  it('une horas seguidas fuera de la pauta y el bloque que ya es largo', () => {
    expect(forma(tramos([clase('a', '10:00', '10:45'), clase('b', '10:45', '11:30')]))).toEqual([['M3', 2]]);
    expect(forma(tramos([clase('a', '09:45', '11:15')]))).toEqual([['M3', 2]]);
  });

  it('al editar quedan separadas', () => {
    expect(tramos([clase('a', '08:00', '08:45'), clase('b', '08:45', '09:30')], { unir: false })).toHaveLength(2);
  });

  it('varios electivos se unen solo si siguen todos', () => {
    const e = (id: string, h: 1 | 2, user_id: string) => clase(id, h === 1 ? '08:00' : '08:45', h === 1 ? '08:45' : '09:30', 'Electivo · A', { user_id });
    expect(forma(tramos([e('a', 1, 'u1'), e('b', 1, 'u2'), e('c', 2, 'u1'), e('d', 2, 'u2')]))).toEqual([['M1', 2]]);
    expect(tramos([e('a', 1, 'u1'), e('b', 1, 'u2'), e('c', 2, 'u1')])).toHaveLength(2);
  });

  it('el apoyo PIE acompaña a la clase unida aunque esté en una sola hora', () => {
    const pie = { ...clase('p', '08:45', '09:30', ''), type: 'codocencia', user_id: 'usr_pie' } as Rec;
    const [t] = tramos([clase('a', '08:00', '08:45'), clase('b', '08:45', '09:30'), pie], { esExtra: (b) => b.type !== 'clase' });
    expect(t).toMatchObject({ alto: 2, extras: [{ id: 'p' }] });
  });
});

describe('horario de una persona', () => {
  it('va desde su primer hasta su último bloque', () => {
    expect(filasDePersona([blk('a', 1, '09:45', '10:30'), blk('b', 2, '12:15', '13:00')]).map((r) => r.code)).toEqual(['M3', 'M4', 'M5', 'M6']);
  });

  it('usa los colores del calendario: ciclo del curso, PIE, no lectivo y reuniones', () => {
    const cursos = new Map<string, Rec>([['c1', { id: 'c1', rev: 1, name: '1° Básico A', ciclo: 'Primer ciclo' }], ['cm', { id: 'cm', rev: 1, name: '3° Medio A', ciclo: 'Enseñanza media' }]]);
    const color = (type: string, course_id = '', subject = '') => claseBloque({ id: 'x', rev: 1, type, course_id, subject }, cursos);
    expect([color('clase', 'c1'), color('codocencia', 'cm'), color('clase', '', '7° básico Historia'), color('clase')]).toEqual(['k-c1', 'k-em', 'k-c2', 'k-est']);
    expect([color('recurso', 'c1'), color('no_lectivo'), color('consejo'), color('acle')]).toEqual(['k-pie', 'k-ext', 'k-col', 'k-tal']);
  });

  it('cada persona está en una sola pestaña', () => {
    const u = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, nombres: id, apellidos: 'Prueba', status: 'active', ...extra });
    const users = [u('doc', { estamento: 'Docente' }), u('ges', { estamento: 'Gestión' }), u('sin', {}), u('pie', { estamento: 'Asistente', departamento: 'PIE' }), u('dif', { estamento: 'Docente', cargo: 'Educadora PIE' }), u('asi', { estamento: 'Asistente' })];
    const ids = (v: 'docente' | 'pie' | 'asistente') => personalDe(users, v).flatMap((g) => g.users.map((x) => x.id)).sort();
    expect([ids('docente'), ids('pie'), ids('asistente')]).toEqual([['doc', 'ges', 'sin'], ['dif', 'pie'], ['asi']]);
  });
});

describe('uso de los gimnasios', () => {
  const sp = (id: string, name: string, tipo = 'Espacio Común'): Rec => ({ id, rev: 1, name, tipo });
  const spaces = [sp('cm', 'Gimnasio Ciclo Menor'), sp('mz', 'Gimnasio Matriz'), sp('of', 'Gimnasio / Sala', 'Oficina'), sp('s1', 'Sala 1')];

  it('numera por el nombre y no cuenta las oficinas', () => {
    expect([...gimnasiosDe(spaces)].sort()).toEqual([['cm', 2], ['mz', 1]]);
    expect(gimnasiosDe([...spaces, sp('tres', 'Gim. 3')]).get('tres')).toBe(3);
    expect(gimnasiosDe([sp('x', 'Gimnasio techado')]).get('x')).toBe(1);
  });

  it('suma las clases de Ed. Física por ciclo, une las seguidas y no repite el uso fijo del mismo curso', () => {
    const courses: Rec[] = [{ id: 'c3', rev: 1, name: '3° Básico B', ciclo: 'Primer ciclo' }, { id: 'c7', rev: 1, name: '7° Básico A', ciclo: 'Segundo ciclo' }, { id: 'm1', rev: 1, name: '1° Medio A', ciclo: 'Enseñanza media' }];
    const b = (id: string, course_id: string, day: number, start: string, end: string, subject = 'Ed.Física', space_id = 's1'): Rec => ({ id, rev: 1, type: 'clase', user_id: 'u', course_id, day, start, end, subject, space_id });
    const matrix: Rec[] = [
      { id: 'f', rev: 1, category: 'USO_ESPACIO', title: 'Ed. Física 3° Básico B', group: '3° BÁSICO B', day: 1, start: '08:00', end: '09:30', space_id: 'cm' },
      { id: 't', rev: 1, category: 'TALLER_ACLE', title: 'Danza', day: 1, start: '15:00', end: '16:30', space_id: 'cm' },
      { id: 'otra', rev: 1, category: 'USO_ESPACIO', title: 'Aula de recursos PIE', day: 1, start: '15:00', end: '16:30', space_id: 's1' },
    ];
    const blocks = [b('1', 'c3', 1, '08:00', '08:45'), b('2', 'c7', 2, '14:00', '14:45'), b('3', 'c7', 2, '14:45', '15:30'), b('4', 'm1', 3, '08:00', '08:45', 'Educación Física'), b('5', 'm1', 4, '08:00', '08:45', 'Física'), b('6', 'c7', 5, '14:00', '14:45', 'Ed. Física', 'mz')];
    const uso = usoGimnasios({ matrix, blocks, courses, spaces, users: [] });
    expect(uso.map((x) => [x.title, x.day, x.start, x.end, x.gim])).toEqual([
      ['Ed. Física 3° Básico B', 1, '08:00', '09:30', 2],
      ['Danza', 1, '15:00', '16:30', 2],
      ['Ed. Física 7° Básico A', 2, '14:00', '15:30', 3],
      ['Ed. Física 1° Medio A', 3, '08:00', '08:45', 1],
      ['Ed. Física 7° Básico A', 5, '14:00', '14:45', 1],
    ]);
  });
});
