import { beforeEach, describe, expect, it } from 'vitest';
import { preparePlanConfig, preparePlanTask } from '../../backends/api-core/src/plan_rules';
import { coreAuthorize, corePrepareOps, coreRecordFilter } from '../../backends/api-core/src/policy';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter } from '../../backends/shared/router';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

const TASK = { anio: 2027, codigo: '24', status: 'pendiente', date_start: '2027-03-01', date_end: '2027-03-12', title: 'Tarea ficticia', project: 'DAT', kind: 'U', owner: 'UTP', source: 'INT', product: 'Informe' };

describe('plan de trabajo UTP · reglas del servidor', () => {
  it('completa la acción, descarta campos desconocidos y recorta espacios', () => {
    const d = preparePlanTask({ ...TASK, title: '  Tarea ficticia ', rut: '1-9' });
    expect(d).toMatchObject({ title: 'Tarea ficticia', action: 'Tarea ficticia', check: 'propuesta', trashed: false, lane: '', total: '', pme: '' });
    expect(preparePlanTask({ ...TASK, pme: 'Liderazgo' }).pme).toBe('Liderazgo');
    expect(d).not.toHaveProperty('rut');
  });

  it.each([
    ['código fuera del catálogo', { codigo: '99' }],
    ['proyecto desconocido', { project: 'ZZZ' }],
    ['dimensión PME desconocida', { pme: 'Otra' }],
    ['fechas invertidas', { date_start: '2027-03-20' }],
    ['fecha de otro año', { date_end: '2028-01-02' }],
    ['fecha inexistente', { date_end: '2027-02-30' }],
    ['delegada sin fecha para preguntar', { status: 'en_curso', lane: 'espera', delegate_to: 'CRA' }],
    ['delegada pero pendiente', { lane: 'espera', delegate_to: 'CRA', ask_date: '2027-03-02' }],
    ['sin responsable', { owner: ' ' }],
    ['título demasiado largo', { title: 'x'.repeat(221) }],
    ['entregas negativas', { total: -1 }],
  ])('rechaza %s', (_n, over) => {
    expect(() => preparePlanTask({ ...TASK, ...over })).toThrow();
  });

  it('equipo: un registro por año, sin repetidos y con equipo principal', () => {
    expect(preparePlanConfig('plc_2027', { anio: 2027, team: [' Jefatura ', 'Jefatura', ''], colab: [], groups: ['Profesores'] })).toEqual({ anio: 2027, team: ['Jefatura'], colab: [], groups: ['Profesores'] });
    expect(() => preparePlanConfig('plc_2026', { anio: 2027, team: ['A'] })).toThrow();
    expect(() => preparePlanConfig('plc_2027', { anio: 2027, team: [' '] })).toThrow();
  });
});

describe('plan de trabajo UTP · permisos y concurrencia', () => {
  let env: SimEnv;
  const session = (sub: string, role: Role, extra: string[] = []): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, extra, []), courses: courseScope(role, []), replacesUserId: null, sessionVer: 0 });
  const UTP = session('usr_utp', 'directivo_utp');
  const post = (user: SessionInput, action: string, payload: Record<string, unknown>) =>
    createRouter({ service: 'API_CORE', version: 't', schema: env.schema, servedBooks: ['DB_CORE', 'DB_GESTION'], deps: { ...env }, authorize: coreAuthorize, recordFilter: coreRecordFilter, prepareOps: corePrepareOps, logger: { error: () => {}, warn: () => {} } }).handlePost(
      JSON.stringify({ action, token: signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload }),
    );
  const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
  const save = (u: SessionInput, rev: number, over = {}) => post(u, 'mutate', { ops: [{ table: 'plan_tasks', op: 'upsert', id: 'plt_1', expectedRev: rev, data: { ...TASK, ...over } }] });

  beforeEach(() => {
    env = createSimEnv();
    env.props.set('JWT_SECRET', TEST_SECRET);
    bootstrapService(env, 'API_CORE');
  });

  it('edita UTP; con core.pme_view solo se mira; los demás no entran', () => {
    const lector = session('usr_v', 'docente', ['core.pme_view']);
    const docente = session('usr_d', 'docente');
    expect(code(save(UTP, 0))).toBe('OK');
    expect(code(save(lector, 0))).toBe('FORBIDDEN');
    expect(code(post(lector, 'sync', { tables: ['plan_tasks', 'plan_config'] }))).toBe('OK');
    expect(code(post(docente, 'sync', { tables: ['plan_tasks'] }))).toBe('FORBIDDEN');
    expect(code(save(docente, 0))).toBe('FORBIDDEN');
  });

  it('Convivencia ve y edita solo los códigos 36 y 50 (Plan de Gestión)', () => {
    const CONV = session('usr_c', 'convivencia');
    const ops = (id: string, rev: number, over = {}) => ({ ops: [{ table: 'plan_tasks', op: 'upsert', id, expectedRev: rev, data: { ...TASK, ...over } }] });
    const ajena = (save(UTP, 0) as { rev: number }).rev;
    const suya = (post(CONV, 'mutate', ops('plt_2', 0, { codigo: '36' })) as { rev: number }).rev;
    expect(code(post(CONV, 'mutate', ops('plt_3', 0, { codigo: '50' })))).toBe('OK');
    expect(code(post(CONV, 'mutate', ops('plt_4', 0)))).toBe('FORBIDDEN');
    expect(code(post(CONV, 'mutate', ops('plt_1', ajena, { codigo: '36' })))).toBe('FORBIDDEN');
    expect(code(post(CONV, 'mutate', ops('plt_2', suya, { codigo: '24' })))).toBe('FORBIDDEN');
    expect(code(post(CONV, 'mutate', { ops: [{ table: 'plan_tasks', op: 'delete', id: 'plt_2', expectedRev: suya }] }))).toBe('FORBIDDEN');
    const visto = post(CONV, 'sync', { tables: ['plan_tasks', 'plan_config'] }) as unknown as { data: { changes: { plan_tasks: { upserts: { id: string }[] } } } };
    expect(visto.data.changes.plan_tasks.upserts.map((t) => t.id)).toEqual(['plt_2', 'plt_3']);
    expect(code(post(CONV, 'mutate', { ops: [{ table: 'plan_config', op: 'upsert', id: 'plc_2027', expectedRev: 0, data: { anio: 2027, team: ['A'] } }] }))).toBe('FORBIDDEN');
    expect(code(post(CONV, 'sync', { tables: ['pme_tasks'] }))).toBe('FORBIDDEN');
  });

  it('evidencias: solo https, y una página anterior que no las envía no las borra', () => {
    const evidencias = [{ titulo: 'Acta', url: 'https://example.cl/acta' }];
    const rev = (save(UTP, 0, { evidencias }) as { rev: number }).rev;
    expect(code(save(UTP, rev, { title: 'Otro título' }))).toBe('OK');
    const leer = () => (post(UTP, 'sync', { tables: ['plan_tasks'] }) as unknown as { data: { changes: { plan_tasks: { upserts: Record<string, unknown>[] } } } }).data.changes.plan_tasks.upserts[0]!;
    expect(leer()).toMatchObject({ title: 'Otro título', evidencias });
    for (const url of ['http://example.cl', 'javascript:alert(1)', '']) expect(code(save(UTP, leer().rev as number, { evidencias: [{ titulo: 'X', url }] }))).toBe('VALIDATION_ERROR');
  });

  it('dos personas sobre la misma tarea: la segunda recibe CONFLICT', () => {
    const rev = (save(UTP, 0) as { rev: number }).rev;
    expect(code(save(UTP, rev, { title: 'Primera' }))).toBe('OK');
    expect(code(save(UTP, rev, { title: 'Segunda' }))).toBe('CONFLICT');
  });

  it('el equipo no se elimina', () => {
    const cfg = { table: 'plan_config', op: 'upsert', id: 'plc_2027', expectedRev: 0, data: { anio: 2027, team: ['Jefatura UTP'], colab: [], groups: [] } };
    const rev = (post(UTP, 'mutate', { ops: [cfg] }) as { rev: number }).rev;
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'plan_config', op: 'delete', id: 'plc_2027', expectedRev: rev }] }))).toBe('VALIDATION_ERROR');
  });
});
