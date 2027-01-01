import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { preparePlanTask } from '../../backends/api-core/src/plan_rules';
import {
  anioDelPlan,
  enLotes,
  porResponsable,
  agrupar,
  alTope,
  barras,
  blankTask,
  columnaDe,
  conDimension,
  anotarEntregas,
  delegar,
  entregasDe,
  esperaA,
  faltanDe,
  devolver,
  divisiones,
  dormir,
  EQUIPO_BASE,
  dimensionDe,
  DIMENSIONES,
  otrasDeLaAccion,
  PROYECTOS,
  errorDeFicha,
  estadoDe,
  fechaPreguntar,
  filtrar,
  hojasExcel,
  opcionesDormir,
  ordenar,
  type PlanTask,
  posicionHoy,
  recibir,
  renombrar,
  semanaDe,
  semanaDesde,
  semanasDe,
  SIN_FILTROS,
  sugerido,
  tablero,
  terminar,
  toData,
  tomar,
} from '../../apps/web/src/lib/planUtp';
import { addDays } from '../../apps/web/src/lib/dates';
import { idDe, leerPlan } from '../../apps/web/src/lib/planUtpCarga';
import { buildXlsx } from '../../apps/web/src/lib/xlsx';

const W = '2027-03-08';
const t = (id: string, date_start: string, date_end: string, over: Partial<PlanTask> = {}) => blankTask(2027, { id: `plt_${id}`, title: `Tarea ${id}`, owner: 'UTP', product: 'Informe', date_start, date_end, ...over });
const ids = (l: PlanTask[]) => l.map((x) => x.id.slice(4));

describe('plan UTP · semanas', () => {
  it('lunes del año y semana de una fecha', () => {
    const w = semanasDe(2027);
    expect([w[0], w.at(-1), w.length]).toEqual(['2027-01-04', '2027-12-27', 52]);
    expect(semanaDe(w, '2027-03-10')).toBe(W);
    expect(semanaDe(w, '2026-12-27')).toBe('2027-01-04');
  });
  it('un mes abre su primera semana hábil; un día, la suya', () => {
    const w = semanasDe(2027);
    expect(semanaDesde(w, '2027-05-01', true)).toBe('2027-05-03');
    expect(semanaDesde(w, '2027-05-01', false)).toBe('2027-04-26');
    expect(semanaDesde(w, '2027-07-01', true)).toBe('2027-06-28');
  });
});

describe('plan UTP · tablero', () => {
  const tasks = [
    t('atrasada', '2027-02-22', '2027-03-05'),
    t('vence', '2027-03-01', '2027-03-12'),
    t('parte', '2027-03-10', '2027-03-26'),
    t('plazo', '2027-03-01', '2027-04-30'),
    t('vuelve', '2027-03-01', '2027-03-31', { sleep_until: W }),
    t('dormida', '2027-03-01', '2027-04-30', { sleep_until: '2027-03-22' }),
    t('curso', '2027-01-04', '2027-01-08', { status: 'en_curso', owner: 'Jefatura UTP' }),
    t('futura', '2027-05-03', '2027-05-07'),
  ];
  it('agrupa lo de la semana actual', () => {
    const b = tablero(tasks, W, true);
    expect(b.tomar.map((g) => [g.titulo, ids(g.tareas)])).toEqual([
      ['Pendiente de semanas anteriores', ['atrasada']],
      ['Volvieron esta semana', ['vuelve']],
      ['Vencen esta semana', ['vence']],
      ['Parten esta semana', ['parte']],
    ]);
    expect([ids(b.conPlazo), ids(b.dormidas), ids(b.curso)]).toEqual([['plazo'], ['dormida'], ['curso']]);
  });
  it('cuenta como hechas de la semana solo las que correspondían a ella; las anteriores se pueden reabrir', () => {
    const b = tablero([t('antes', '2027-02-22', '2027-03-05', { status: 'hecha' }), t('ahora', W, W, { status: 'hecha' })], W, true);
    expect([b.hechas.length, b.hechasSemana.length]).toEqual([2, 1]);
  });
  it('otra semana no arrastra atrasos ni lo que está en curso', () => {
    const b = tablero(tasks, '2027-05-03', false);
    expect(b.tomar.map((g) => g.titulo)).toEqual(['Vencen esta semana']);
    expect(b.curso).toEqual([]);
  });
  it('tope de tres en curso solo para el equipo principal; lo delegado no cuenta', () => {
    const three = [1, 2, 3].map((n) => tomar(t(`x${n}`, W, W), 'Orientadora'));
    expect(alTope(three, EQUIPO_BASE, 'Orientadora')).toBe(true);
    expect(alTope([...three.slice(1), delegar(three[0]!, { owner: 'Orientadora', to: 'CRA', ask: W, expected: '', total: '' })], EQUIPO_BASE, 'Orientadora')).toBe(false);
    expect(alTope(three.map((x) => ({ ...x, owner: 'CRA' })), EQUIPO_BASE, 'CRA')).toBe(false);
  });
});

describe('plan UTP · cambios de estado', () => {
  const base = t('a', '2027-03-01', '2027-03-31');
  it('delegar a tres personas: tres entregas en la misma tarea, y se sabe quién falta', () => {
    const una = delegar(base, { owner: 'Jefatura UTP', to: 'CRA', ask: '2027-03-22', expected: '', total: '' });
    const d = anotarEntregas(una, ['CRA', 'Orientadora', 'Profesores'].map((persona) => ({ persona, lista: false })));
    expect(d).toMatchObject({ total: 3, count: 0, ask_date: '2027-03-22', lane: 'espera' });
    expect(() => preparePlanTask(toData(d))).not.toThrow();
    const parcial = anotarEntregas(d, entregasDe(d).map((x) => ({ ...x, lista: x.persona === 'Orientadora' })));
    expect(parcial).toMatchObject({ total: 3, count: 1 });
    expect(faltanDe(parcial)).toBe('CRA, Profesores');
    expect(esperaA(parcial, 'Orientadora')).toBe(true);
    expect(entregasDe({ delegate_to: 'Coord. 1° ciclo' })).toEqual([{ persona: 'Coord. 1° ciclo', lista: false }]);
  });

  it('delegar, recibir, devolver y terminar', () => {
    const d = delegar(base, { owner: 'Jefatura UTP', to: 'Profesores', ask: '2027-03-15', expected: 'Planificación', total: 24 });
    expect([columnaDe(d), estadoDe(d, W)]).toEqual(['espera', 'Esperando a Profesores']);
    expect(columnaDe(recibir(d))).toBe('revisar');
    expect(columnaDe(devolver(recibir(d)))).toBe('espera');
    expect(terminar(d)).toMatchObject({ status: 'hecha', lane: '', delegate_to: '', ask_date: '', total: '' });
    // Cada paso cumple las reglas del servidor.
    for (const x of [d, recibir(d), terminar(d), dormir(base, '2027-03-15', 'oficio'), tomar(base, 'CRA')]) expect(() => preparePlanTask(toData(x))).not.toThrow();
  });
  it('la ficha limpia lo que ya no corresponde', () => {
    const d = delegar(base, { owner: 'Jefatura UTP', to: 'CRA', ask: '2027-03-15', expected: '', total: '' });
    expect(ordenar({ ...d, status: 'pendiente' })).toMatchObject({ lane: '', delegate_to: '' });
    expect(ordenar({ ...dormir(base, '2027-03-29', 'x'), date_end: '2027-03-12' })).toMatchObject({ sleep_until: '', sleep_why: '' });
  });
  it('validaciones de la ficha', () => {
    expect(errorDeFicha(base, null)).toBe('');
    expect(errorDeFicha({ ...base, date_end: '2027-02-01' }, null)).toContain('posterior');
    expect(errorDeFicha({ ...base, date_end: '2028-02-01' }, null)).toContain('2027');
    expect(errorDeFicha({ ...base, check: 'validada' }, base)).toContain('Observaciones');
    const legal = { ...base, check: 'normativo' };
    expect(errorDeFicha(legal, legal)).toBe('');
    expect(errorDeFicha({ ...legal, date_end: '2027-03-30' }, legal)).toContain('normativo');
  });
  it('fechas propuestas para dormir y preguntar', () => {
    expect(opcionesDormir('2027-03-22', 2027).map((o) => o.date)).toEqual(['2027-03-29', '2027-04-05']);
    expect(opcionesDormir('2027-12-13', 2027).map((o) => o.date)).toEqual(['2027-12-20', '2027-12-27']);
    expect(fechaPreguntar(t('b', W, '2027-03-16'), W)).toBe('2027-03-12');
    expect(fechaPreguntar(t('c', W, '2027-11-30'), W)).toBe('2027-03-22');
    expect(sugerido({ ...base, codigo: '12' }, EQUIPO_BASE)).toBe('Depto. Matemática');
  });
  it('renombrar en el equipo mueve sus tareas; agregar no renombra', () => {
    const next = { ...EQUIPO_BASE, team: ['Ana Ficticia', ...EQUIPO_BASE.team.slice(1)] };
    expect(renombrar(EQUIPO_BASE, next, [{ ...base, owner: 'Jefatura UTP' }, base]).map((x) => x.owner)).toEqual(['Ana Ficticia']);
    expect(renombrar(EQUIPO_BASE, { ...EQUIPO_BASE, team: ['Nueva', ...EQUIPO_BASE.team] }, [{ ...base, owner: 'Jefatura UTP' }])).toEqual([]);
  });
});

describe('plan UTP · Gantt y filtros', () => {
  const tasks = [t('m2', '2027-04-05', '2027-04-05', { codigo: '24', action: 'Ensayo' }), t('m1', '2027-03-01', '2027-03-31', { codigo: '24', action: 'ensayo ' }), t('b', '2027-03-15', '2027-04-10', { codigo: '24', action: 'Otra' }), t('z', '2027-06-01', '2027-06-02', { codigo: '00' })];
  it('agrupa por acción sin distinguir mayúsculas, en el orden del catálogo', () => {
    expect(agrupar(tasks).map((b) => [b.key, b.codigos.map((c) => c.acciones.map((a) => ids(a.tareas)))])).toEqual([
      ['grupo|00', [[['z']]]],
      ['grupo|21–29', [[['m1', 'm2'], ['b']]]],
    ]);
  });
  it('dimensión del PME: la del proyecto, salvo que se elija otra', () => {
    const a = t('a', W, W, { project: 'DAT' });
    expect(dimensionDe(a)).toBe('Gestión Pedagógica');
    const b = conDimension(a, 'Convivencia');
    expect([b.pme, dimensionDe(b), dimensionDe({ ...b, project: 'DIR' })]).toEqual(['Convivencia', 'Convivencia', 'Convivencia']);
    expect(conDimension(b, 'Gestión Pedagógica').pme).toBe('');
    // Todos los proyectos del catálogo caen en una dimensión conocida.
    expect(PROYECTOS.filter((p) => !DIMENSIONES.some((d) => d.id === p.area))).toEqual([]);
    for (const d of DIMENSIONES) expect(() => preparePlanTask(toData(conDimension(a, d.id)))).not.toThrow();
  });
  it('agrupa por dimensión y filtra por ella', () => {
    const list = [t('ped', W, W, { codigo: '24', project: 'DAT' }), t('conv', W, W, { codigo: '24', project: 'CON' }), t('lid', W, W, { codigo: '10', project: 'CON', pme: 'Liderazgo' })];
    expect(agrupar(list, 'pme').map((b) => [b.nombre, b.codigos.map((c) => c.codigo)])).toEqual([
      ['Gestión Pedagógica', ['24']],
      ['Liderazgo', ['10']],
      ['Convivencia Escolar', ['24']],
    ]);
    expect(ids(filtrar(list, { ...SIN_FILTROS, pme: 'Convivencia' }, 2027))).toEqual(['conv']);
    const keys = agrupar(list, 'pme').flatMap((b) => [b.key, ...b.codigos.map((c) => c.key)]);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('la dimensión es de la acción completa: encuentra sus otras fechas', () => {
    const [m2, m1, otra] = tasks;
    expect(ids(otrasDeLaAccion(tasks, conDimension(m1!, 'Liderazgo')))).toEqual([m2!.id.slice(4)]);
    expect(otrasDeLaAccion(tasks, m1!)).toEqual([]);
    expect(otrasDeLaAccion([otra!], conDimension(m1!, 'Liderazgo'))).toEqual([]);
  });
  it('barras: posición, recorte al mes y carriles', () => {
    const [a, b] = barras([tasks[1]!, tasks[2]!], 2027, '');
    expect([a!.carril, b!.carril]).toEqual([0, 1]);
    expect(a!.left).toBeCloseTo((100 * 59) / 365);
    const [mes] = barras([tasks[2]!], 2027, '4');
    expect([mes!.left, mes!.width]).toEqual([0, (100 * 10) / 30]);
    expect(barras([tasks[0]!], 2027, '')[0]!.hito).toBe(true);
  });
  it('divisiones y hoy', () => {
    expect(divisiones(2027, '').map((d) => d.date).slice(0, 3)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
    expect(divisiones(2027, '2')).toHaveLength(28);
    expect(posicionHoy('2026-12-27', 2027, '')).toBeNull();
  });
  it('filtra sin tildes, por grupo, por mes y por persona delegada', () => {
    const f = (over: object) => ids(filtrar([...tasks, t('p', '2027-06-01', '2027-06-02', { title: 'Reunión técnica', delegate_to: 'CRA', codigo: '6' })], { ...SIN_FILTROS, ...over }, 2027));
    expect(f({ q: 'reunion TECNICA' })).toEqual(['p']);
    expect(f({ grupo: '21–29' })).toEqual(['m2', 'm1', 'b']);
    expect(f({ month: '3' })).toEqual(['m1', 'b']);
    expect(f({ owner: 'CRA' })).toEqual(['p']);
  });
  it('Excel: tareas activas, acciones por mes y fuentes', () => {
    const [a, b, c] = hojasExcel([...tasks, t('x', W, W, { trashed: true })], W);
    expect([a!.rows.length, c!.name]).toEqual([5, 'Fuentes']);
    expect(b!.rows[2]!.slice(1, 7)).toEqual(['ensayo ', 'Gestión Pedagógica', '', '', 1, 1]);
  });
});

describe('plan UTP · carga del plan anterior', () => {
  const old = (id: string, over = {}) => ({ id, p: 'DAT', folder: '24', drive: '24', kind: 'U', title: `T ${id}`, action: 'Ensayo', start: '2027-03-01', end: '2027-03-05', owner: 'UTP', src: 'DIA', state: 'PENDIENTE', check: 'Propuesta', product: 'Informe', note: '', removed: false, ...over });
  const gs = (tasks: object[]) => {
    const b64 = gzipSync(JSON.stringify({ tasks, routes: { 24: 'Carpeta ficticia' } })).toString('base64');
    const parts = b64.match(/.{1,60}/g)!.map((x) => `'${x}'`).join(',\n');
    return { name: 'Code.gs', bytes: new TextEncoder().encode(`var OTRA = ['QUJD'];\nvar SEMILLA = [\n${parts}\n];\nvar EXCEL = ['QUJD'];`) };
  };
  const xlsx = (rows: [string, unknown][]) => ({ name: 'BD.xlsx', bytes: buildXlsx([{ name: 'Accesos', rows: [['correo']] }, { name: 'Plan', rows: [['id', 'rev', 'datos'], ...rows.map(([id, d]) => [id, 1, typeof d === 'string' ? d : JSON.stringify(d)])] }]) });

  it('lee las tareas iniciales del .gs y deja datos válidos para el servidor', async () => {
    const p = await leerPlan([gs([old('MCH27-A-1'), old('MCH27-A-2', { check: 'Fin normativo', removed: true })])]);
    expect(p.tareas.map((x) => [x.id, x.anio, x.check, x.trashed, x.drive_ref])).toEqual([
      ['plt_MCH27-A-1', 2027, 'propuesta', false, 'Carpeta ficticia'],
      ['plt_MCH27-A-2', 2027, 'normativo', true, 'Carpeta ficticia'],
    ]);
    for (const x of p.tareas) expect(() => preparePlanTask(toData(x))).not.toThrow();
  });
  it('la planilla manda sobre el .gs y trae el equipo', async () => {
    const avanzada = old('MCH27-A-1', { state: 'EN_CURSO', lane: 'espera', to: 'CRA', ask: '2027-03-03', total: 5, count: 2 });
    const p = await leerPlan([xlsx([['_equipo', { team: ['Jefatura'], colab: [], groups: [] }], ['MCH27-A-1', avanzada], ['roto', '{']]), gs([old('MCH27-A-1'), old('MCH27-A-2')])]);
    expect(p.tareas).toHaveLength(2);
    expect(p.tareas[0]).toMatchObject({ status: 'en_curso', lane: 'espera', delegate_to: 'CRA', total: 5, count: 2, drive_ref: 'Carpeta ficticia' });
    expect([p.equipo?.team, p.omitidas]).toEqual([['Jefatura'], 1]);
  });
  it('rechaza archivos que no son del plan', async () => {
    await expect(leerPlan([{ name: 'x.gs', bytes: new TextEncoder().encode('function a(){}') }])).rejects.toThrow('SEMILLA');
    await expect(leerPlan([{ name: 'x.pdf', bytes: new Uint8Array() }])).rejects.toThrow('.gs');
    expect(idDe('MCH27/á 1')).toBe('plt_MCH27---1');
  });
});

describe('plan de trabajo · hoja de la semana y carga', () => {
  it('agrupa por responsable, con el equipo principal primero, y deja fuera lo de más plazo y lo hecho antes', () => {
    const list = [t('z', W, addDays(W, 4), { owner: 'CRA' }), t('a', W, addDays(W, 2), { owner: 'Orientadora' }), t('b', W, addDays(W, 4), { owner: 'Orientadora', status: 'hecha' }), t('vieja', '2027-02-01', '2027-02-05', { owner: 'Orientadora', status: 'hecha' }), t('larga', addDays(W, -14), '2027-06-30', { owner: 'CRA' })];
    expect(porResponsable(tablero(list, W, true), EQUIPO_BASE.team).map((g) => [g.persona, ids(g.tareas)])).toEqual([
      ['Orientadora', ['a', 'b']],
      ['CRA', ['z']],
    ]);
  });
  it('año que se abre: el de hoy, el último planificado o el que viene', () => {
    expect([anioDelPlan([2026, 2027], '2026-05-04'), anioDelPlan([2025], '2026-05-04'), anioDelPlan([], '2026-05-04'), anioDelPlan([], '2026-12-15')]).toEqual([2026, 2025, 2026, 2027]);
  });
  it('envía por lotes y se detiene en el primer rechazo', async () => {
    const vistos: number[] = [];
    const enviar = async (l: number[]) => (vistos.push(l.length), vistos.length < 2);
    expect([await enLotes([1, 2, 3, 4, 5], enviar, 2), vistos]).toEqual([false, [2, 2]]);
    expect(await enLotes([], enviar)).toBe(true);
  });
});
