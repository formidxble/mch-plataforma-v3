import { describe, expect, it } from 'vitest';
import { esAsistente, teacherLoad } from '../../apps/web/src/lib/dotacion';
import { funcionEntrega, grupoEntrega, gruposEntrega, imprimible, planillaConsolidada } from '../../apps/web/src/lib/horarioDocente';
import { pieLoads, pieTotals, planConfig } from '../../apps/web/src/lib/mantenimiento';
import { HOJA_PROFESIONALES, HOJA_PROFESORAS, hojasFormatoPie, leerFormatoPie, opsFormatoPie, type PieCtx } from '../../apps/web/src/lib/pieFormato';
import type { Rec } from '../../apps/web/src/lib/sync';
import { buildXlsx } from '../../apps/web/src/lib/xlsx';
import { leerXlsx, type HojaLeida } from '../../apps/web/src/lib/xlsxLeer';

/** Nombres ficticios. */
const rec = (id: string, data: Record<string, unknown>): Rec => ({ id, rev: 3, anio: 2027, ...data });
const curso = (id: string, nombre: string, ciclo: string, orden: number) => ({ id, nombre, ciclo, orden, jornada: 'jec' });
const plan = planConfig(
  rec('stc_2027', {
    cursos: [curso('1BA', '1° Básico A', 'Primer ciclo', 1), curso('5BA', '5° Básico A', 'Segundo ciclo', 2), curso('1MA', '1° Medio A', 'Media', 3)],
    pie: { cursos: { '1BA': { neet: 5, neep: 1 }, '5BA': { neet: 5, neep: 2 }, '1MA': { activo: false } }, coord: { docente: 'stt_coord', horas: 44 } },
  }),
  2027,
);
const pia = rec('stt_pia', { nombre: 'Pía Andrea Ficticia Soto', depto: 'PIE', horas: { pie_tit: 20 } });
const fono = rec('stt_fono', { nombre: 'Flora Inventada Rojas', depto: 'PIE', cargo: 'Fonoaudiólogo/a', pie_prof: true, pie_cursos: { '1BA': 1.5 }, horas: { pie_cta: 10 } });
const mate = rec('stt_mate', { nombre: 'Mateo Prueba', depto: 'Matemática', ciclo: '1Ciclo', horas: { sr_tit: 30 } });
const a = (id: string, docente_id: string, horas: number, cursos: string[], asignatura = 'pie'): Rec => rec(id, { docente_id, horas, cursos, asignatura, tipo: asignatura === 'pie' ? 'PIE' : 'SR' });
const ctx: PieCtx = { plan, teachers: [pia, fono, mate], assignments: [a('sta_1', 'stt_pia', 6, ['1BA']), a('sta_2', '', 5, ['1BA']), a('sta_3', 'stt_mate', 6, ['5BA'], 'mat')] };

const bajar = (c: PieCtx) => leerXlsx(buildXlsx(hojasFormatoPie(c)));
const filaDe = (hojas: HojaLeida[], hoja: string, nombre: string) => hojas.find((h) => h.name === hoja)!.rows.find((r) => r.includes(nombre))!;
const col = (hojas: HojaLeida[], hoja: string, titulo: string) => hojas.find((h) => h.name === hoja)!.rows[5]!.indexOf(titulo);
let n = 0;
const makeId = (p: string) => `${p}n${++n}`;

describe('formato PIE', () => {
  it('baja las personas y horas actuales; volver a subirlo sin tocarlo no cambia nada', async () => {
    const hojas = await bajar(ctx);
    expect(hojas.map((h) => h.name)).toEqual([HOJA_PROFESORAS, HOJA_PROFESIONALES, 'Instrucciones']);
    expect(hojas[0]!.rows[5]).toEqual(['ID', 'Nombre', 'Contrato PIE titular', 'Contrato PIE contrata', 'Total horas', '1° Básico A', '5° Básico A']);
    expect(filaDe(hojas, HOJA_PROFESORAS, 'Pía Andrea Ficticia Soto')).toEqual(['stt_pia', 'Pía Andrea Ficticia Soto', 20, '', 6, 6, '']);
    // 11 h requeridas en 1° Básico A (8 + 1 × 3), 6 puestas, faltan 5.
    expect(hojas[0]!.rows.slice(2, 5).map((r) => r[5])).toEqual([11, 6, 5]);
    expect(filaDe(hojas, HOJA_PROFESIONALES, 'Flora Inventada Rojas').slice(2, 7)).toEqual(['Fonoaudiólogo/a', '', 10, 1.5, 1.5]);
    const leido = leerFormatoPie(hojas, ctx);
    expect(leido.avisos).toEqual([]);
    expect(leido.personas.map((p) => p.cambia)).toEqual([false, false]);
    expect(opsFormatoPie(leido, ctx, makeId)).toEqual([]);
  });

  it('guarda horas de profesoras como asignaciones y ajusta lo que estaba sin docente', async () => {
    const hojas = await bajar(ctx);
    const f = filaDe(hojas, HOJA_PROFESORAS, 'Pía Andrea Ficticia Soto');
    f[col(hojas, HOJA_PROFESORAS, '1° Básico A')] = '8';
    f[col(hojas, HOJA_PROFESORAS, '5° Básico A')] = '4,5';
    f[2] = 0;
    const leido = leerFormatoPie(hojas, ctx);
    expect(leido.personas[0]!.cambios).toEqual(['1° Básico A: 6 → 8 h', '5° Básico A: 4,5 h', 'Contrato titular: 20 → 0 h']);
    const ops = opsFormatoPie(leido, ctx, makeId);
    expect(ops.find((o) => o.id === 'stt_pia')).toMatchObject({ op: 'upsert', expectedRev: 3, data: { pie_prof: false, horas: { pie_tit: 0 } } });
    expect(ops.find((o) => o.id === 'sta_1')).toMatchObject({ expectedRev: 3, data: { horas: 8, docente_id: 'stt_pia' } });
    expect(ops.find((o) => o.expectedRev === 0)).toMatchObject({ table: 'staffing_assignments', data: { cursos: ['5BA'], horas: 4.5, tipo: 'PIE', asignatura: 'pie', anio: 2027 } });
    // De las 11 h del curso ya hay 8 con docente: las 5 «sin docente» bajan a 3.
    expect(ops.find((o) => o.id === 'sta_2')).toMatchObject({ op: 'upsert', data: { horas: 3 } });
  });

  it('agrega un profesional nuevo y pasa a una persona de una hoja a la otra', async () => {
    const hojas = await bajar(ctx);
    const prof = hojas.find((h) => h.name === HOJA_PROFESIONALES)!;
    hojas[0]!.rows = hojas[0]!.rows.filter((r) => !r.includes('Pía Andrea Ficticia Soto'));
    prof.rows[8] = ['', 'Karina Kines Ficticia', 'Kinesiólogo/a', '', 12, '', 2, 1.75];
    prof.rows[9] = ['', 'Ficticia Soto Pía Andrea', 'Psicólogo/a', '', '', '', 1, ''];
    const ops = opsFormatoPie(leerFormatoPie(hojas, ctx), ctx, makeId);
    expect(ops.find((o) => o.table === 'staffing_teachers' && o.expectedRev === 0)).toMatchObject({ data: { nombre: 'Karina Kines Ficticia', depto: 'PIE', pie_prof: true, cargo: 'Kinesiólogo/a', pie_cursos: { '1BA': 2, '5BA': 1.75 }, horas: { pie_cta: 12 } } });
    expect(ops.find((o) => o.id === 'stt_pia')).toMatchObject({ data: { pie_prof: true, cargo: 'Psicólogo/a', pie_cursos: { '1BA': 1 } } });
    expect(ops.find((o) => o.id === 'sta_1')).toMatchObject({ op: 'delete' });
  });

  it('avisa lo dudoso y no pierde datos: abreviados, parecidos, valores malos, ausentes y archivo ajeno', async () => {
    const hojas = await bajar(ctx);
    const doc = hojas[0]!;
    const f = filaDe(hojas, HOJA_PROFESORAS, 'Pía Andrea Ficticia Soto');
    f[0] = '';
    f[1] = 'Pia Ficticia Soto';
    f[5] = 'seis';
    doc.rows[8] = ['', 'Flora Rojas Distinta', '', '', '', 1];
    doc.rows[9] = ['', '', '', '', '', 2];
    doc.rows[5]!.push('9° Inventado');
    hojas[1]!.rows = hojas[1]!.rows.filter((r) => !r.includes('Flora Inventada Rojas'));
    const { personas, avisos } = leerFormatoPie(hojas, ctx);
    expect(personas.map((p) => p.teacher?.id)).toEqual(['stt_pia', undefined]);
    expect(personas[0]!.horas).toEqual({ '5BA': 0 });
    for (const t of ['se tomó como Pía Andrea', '«seis» no es una cantidad', 'se parece a Flora Inventada', 'no tiene nombre', 'no existe el curso «9° Inventado»', 'conservan sus horas: Flora Inventada Rojas']) expect(avisos.some((x) => x.includes(t)), t).toBe(true);
    expect(() => leerFormatoPie([{ name: 'Otra', rows: [['x']] }], ctx)).toThrow(/no tiene las hojas/);
  });
});

describe('asistentes de la educación en la carga y la entrega', () => {
  const coord = rec('stt_coord', { nombre: 'Coordinadora', depto: 'PIE', horas: { pie_tit: 44 } });
  const insp = rec('stt_insp', { nombre: 'Inés Inspectora', depto: 'Asistentes', otras: 'Patio' });
  const todos = [pia, fono, mate, coord, insp];

  it('se reconocen por la ficha y no usan la tabla 65/35 sin horas de aula', () => {
    expect([pia, fono, insp, { ...insp, asistente: false }].map(esAsistente)).toEqual([false, true, true, false]);
    expect(teacherLoad(fono, [])).toMatchObject({ contrato: 10, max: 0, maxPie: 0, difPie: 0 });
    expect(teacherLoad(pia, [])).toMatchObject({ max: 17, maxPie: 17 });
  });

  it('los profesionales PIE suman aparte y no figuran como docentes PIE', () => {
    expect(pieTotals(plan, ctx.assignments, todos).profAsig).toBe(1.5);
    expect(pieLoads(plan, todos, ctx.assignments).map((l) => l.teacher.id)).toEqual(['stt_coord', 'stt_pia']);
  });

  it('cada persona queda en un solo grupo', () => {
    expect(todos.map((t) => grupoEntrega(t, plan, ctx.assignments))).toEqual(['pie', 'asis', 'c:Primer ciclo', 'pie', 'asis']);
    // Sin ciclo en la ficha: donde tiene más horas; sin nada, «sin».
    expect(grupoEntrega({ ...mate, ciclo: '' }, plan, ctx.assignments)).toBe('c:Segundo ciclo');
    expect(grupoEntrega(rec('stt_x', { nombre: 'X' }), plan, ctx.assignments)).toBe('sin');
    expect(gruposEntrega(todos, plan, ctx.assignments).ciclos.map((g) => g.label)).toEqual(['Primer ciclo', 'Segundo ciclo', 'Media']);
  });

  it('función, planilla consolidada y quiénes se imprimen', () => {
    expect(funcionEntrega(mate, plan)).toBe('');
    expect(funcionEntrega(coord, plan)).toBe('Coordinación PIE (44 h)');
    expect(funcionEntrega(insp, plan)).toBe('Asistente de la educación · Patio');
    const filas = planillaConsolidada([fono, coord], ctx.assignments, plan, {}, () => [], false);
    expect(filas.map((f) => f.asignacion)).toEqual([['1° Básico A · Fonoaudiólogo/a (1:30 h cronológicas)'], ['Coordinación PIE (44 h)']]);
    expect(todos.map((t) => imprimible(t, plan, []))).toEqual([false, true, false, true, true]);
    expect(imprimible({ ...fono, vacante: true }, plan, [])).toBe(false);
  });
});
