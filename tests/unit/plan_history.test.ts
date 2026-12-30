import { beforeEach, describe, expect, it } from 'vitest';
import { MATERIAL_VERSION, materialService } from '../../backends/api-material/src/service';
import { signJwt } from '../../backends/shared/jwt_auth';
import { effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import type { HeadlessBook, SyncResult } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, openBook, TEST_SECRET, type SimEnv } from './simulator';

const history = 'plan_history';
const detail = 'plan_history_detail';
const expectations = 'plan_expectations';
const base = { anio: 2026, curso: '1b', asignatura: 'matematica' };
const plan = {
  ...base, id: 'plh_unidad', unidad: '1', tipo: 'unidad', origen: 'drive', estado: 'parcial',
  faltas: ['Falta evaluación'], aprobacion: 'En revisión', detalle_ids: ['phd_a', 'phd_b'],
};
const empty = { ...plan, id: 'plh_vacia', estado: 'vacia', detalle_ids: ['phd_privado'] };
const a = { id: 'phd_a', anio: 2026, transversal: 'Colaborar', filas: [{ objetivo: 'Contar' }], clases: [{ n: 1 }] };
const b = { id: 'phd_b', anio: 2026, medio_ambiente: 'Reciclar', notas: 'Ejemplo', filas: [{ objetivo: 'Ordenar' }], clases: [{ n: 2 }] };
const expected = { ...base, id: 'pxp_mat', cronograma: true, unidades: [] };
const forbidden = { ok: false, error: { code: 'FORBIDDEN' } };
let env: SimEnv;
let book: HeadlessBook;
let router: ReturnType<typeof createRouter>;

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
  book = openBook(env, 'DB_MATERIAL', 'API_MATERIAL');
  router = createRouter({
    service: 'API_MATERIAL', version: MATERIAL_VERSION, schema: env.schema, deps: env,
    ...materialService({ drive: () => env.drive, http: () => { throw new Error('HTTP no previsto'); } }),
  });
});

function post(role: Role, action: string, payload: Record<string, unknown>, revoked: string[] = []) {
  const token = signJwt({
    sub: 'usr_prueba', email: 'prueba@example.cl', role, perms: effectivePerms(role, [], revoked),
    courses: [], replacesUserId: null, sessionVer: 0,
  }, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return router.handlePost(JSON.stringify({ action, payload, token }));
}

function seed(table: string, records: (Record<string, unknown> & { id: string })[]) {
  return book.mutate(records.map((data) => ({ table, op: 'upsert', id: data.id, expectedRev: 0, data })), { userId: 'usr_prueba' }).rev;
}

function changes(role: Role, table: string, sinceRev = 0) {
  const res = post(role, 'sync', { tables: [table], sinceRev });
  expect(res.ok).toBe(true);
  return ((res as ApiSuccess).data as SyncResult).changes[table]!;
}

describe('API_MATERIAL · historial de planificaciones', () => {
  beforeEach(() => {
    seed(detail, [b, { ...a, id: 'phd_privado', notas: 'Solo UTP' }, a]);
    seed(history, [plan, empty]);
    seed(expectations, [expected]);
    env.sheets.resetCounters();
  });

  it('docente recibe solo planes visibles sin faltas ni aprobación y pierde el plan que pasa a vacío', () => {
    const { upserts } = changes('docente', history);
    expect(upserts.map((r) => r.id)).toEqual([plan.id]);
    expect(upserts[0]).not.toHaveProperty('faltas');
    expect(upserts[0]).not.toHaveProperty('aprobacion');
    expect(post('docente', 'sync', { tables: [expectations] })).toMatchObject(forbidden);
    const rev = upserts[0]!.rev;
    book.mutate([{ op: 'upsert', table: history, id: plan.id, expectedRev: rev, data: { ...plan, estado: 'vacia' } }], { userId: 'usr_prueba' });
    expect(changes('docente', history, rev)).toEqual({ upserts: [], deletes: [plan.id] });
  });

  it.each(['directivo_utp', 'admin'] as const)('%s recibe vacías, revisión y expectativas', (role) => {
    expect(changes(role, history).upserts).toMatchObject([plan, empty]);
    expect(changes(role, expectations).upserts).toMatchObject([expected]);
    expect(post(role, 'planHistory.detail', { id: empty.id })).toMatchObject({ ok: true, data: { notas: 'Solo UTP' } });
  });

  it('exige material.view también al consultar el detalle, aunque se conserve material.relocate', () => {
    for (const role of ['paradocente', 'directivo_utp'] as const) {
      expect(post(role, 'sync', { tables: [history] }, ['material.view'])).toMatchObject(forbidden);
      expect(post(role, 'planHistory.detail', { id: plan.id }, ['material.view'])).toMatchObject(forbidden);
    }
    expect(post('paradocente', 'sync', { tables: [expectations] })).toMatchObject(forbidden);
    expect(env.sheets.batchGetLog).toEqual([]);
  });

  it.each(['docente', 'directivo_utp', 'admin', 'paradocente'] as const)('%s no sincroniza detalles ni muta las tres tablas', (role) => {
    expect(post(role, 'sync', { tables: [detail] })).toMatchObject(forbidden);
    expect(post(role, 'sync', { tables: [history, detail] })).toMatchObject(forbidden);
    for (const [table, id] of [[history, plan.id], [detail, a.id], [expectations, expected.id]]) {
      for (const op of ['upsert', 'delete']) {
        expect(post(role, 'mutate', { ops: [{ table, id, op, expectedRev: 1, data: {} }] })).toMatchObject(forbidden);
      }
      expect(post(role, 'admin.completeBatch', { table, items: [{ id, rev: 1, add: { notas: 'Cambio' } }] }).ok).toBe(false);
    }
    expect(env.sheets.batchGetLog).toEqual([]);
  });

  it('las acciones genéricas no exponen el detalle', () => {
    for (const action of ['archive.read', 'admin.restore', 'files.get']) {
      expect(post('admin', action, { table: detail, tables: [detail], id: a.id }).ok).toBe(false);
    }
    expect(env.sheets.batchGetLog.flat().some((range) => range.includes(detail))).toBe(false);
  });

  it('valida el id y responde igual ante un plan oculto o ausente sin leer sus partes', () => {
    for (const id of [a.id, 'plh_', 'plh_../', 1, null]) {
      expect(post('docente', 'planHistory.detail', { id })).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    }
    const hidden = post('docente', 'planHistory.detail', { id: empty.id });
    expect(hidden).toMatchObject(forbidden);
    expect(hidden).toEqual(post('docente', 'planHistory.detail', { id: 'plh_ausente' }));
    expect(env.sheets.batchGetLog.flat().some((r) => r.includes(detail))).toBe(false);
  });

  it('concatena según detalle_ids, sin aceptar ids del solicitante ni entregar otros campos', () => {
    env.cache.clear();
    expect(post('docente', 'planHistory.detail', { id: plan.id, detalle_ids: ['phd_privado'] })).toEqual({
      ok: true, data: { id: plan.id, transversal: a.transversal, medio_ambiente: b.medio_ambiente, notas: b.notas, filas: [...a.filas, ...b.filas], clases: [...a.clases, ...b.clases] },
    });
    expect(env.sheets.batchGetLog.flat()).not.toContain("'plan_history_detail'");
  });

  it('si una parte fue eliminada o no existe conserva las demás y avisa', () => {
    book.mutate([{ table: detail, op: 'delete', id: a.id, expectedRev: 1 }], { userId: 'usr_prueba' });
    seed(history, [{ ...plan, id: 'plh_incompleto', detalle_ids: ['phd_ausente', b.id] }]);
    for (const id of [plan.id, 'plh_incompleto']) {
      expect(post('docente', 'planHistory.detail', { id })).toEqual({
        ok: true, data: { id, transversal: '', medio_ambiente: b.medio_ambiente, notas: b.notas, filas: b.filas, clases: b.clases, incompleto: true },
      });
    }
  });
});

describe('API_MATERIAL · importación del historial', () => {
  it('solo UTP/admin importan y la repetición no devuelve contenido ni cambia rev', () => {
    for (const [table, record] of [[detail, { ...a, notas: 'á'.repeat(90000) }], [history, plan], [expectations, expected]] as const) {
      const payload = { table, records: [record] };
      expect(post('docente', 'admin.importBatch', payload)).toMatchObject(forbidden);
      const rev = book.getMeta().globalRev + 1;
      expect(post('directivo_utp', 'admin.importBatch', payload)).toEqual({ ok: true, rev, data: { applied: 1, unchanged: 0, revived: 0, rev } });
      expect(post('admin', 'admin.importBatch', payload)).toEqual({ ok: true, data: { applied: 0, unchanged: 1, revived: 0, rev: null } });
      expect(book.getMeta().globalRev).toBe(rev);
    }
  });
});

describe('readByIds · detalle de planificación', () => {
  it('en frío solo lee encabezado, ids y filas pedidas, gana la última fila incluso si es tombstone y reutiliza el índice', () => {
    seed(detail, [a, b, { ...b, id: 'phd_otro' }]);
    const rows = env.sheets.dump(book.spreadsheetId, detail);
    const lastA = [...rows[1]!], lastB = [...rows[2]!];
    lastA[rows[0]!.indexOf('payload_0')] = JSON.stringify({ notas: 'Última' });
    lastB[rows[0]!.indexOf('deleted_at')] = env.clock.now();
    env.sheets.append(book.spreadsheetId, "'plan_history_detail'!A1", [lastA, lastB]);
    env.cache.clear();
    env.sheets.resetCounters();
    const found = book.readByIds(detail, [a.id, b.id, a.id, 'phd_ausente']);
    expect([...found.keys()]).toEqual([a.id]);
    expect(found.get(a.id)?.notas).toBe('Última');
    expect(env.sheets.batchGetLog).toEqual([
      ["'_meta'"], ["'plan_history_detail'!A1:K1", "'plan_history_detail'!A:A"], ["'plan_history_detail'!A5:K6"],
    ]);
    env.sheets.resetCounters();
    expect(book.readByIds(detail, [b.id]).size).toBe(0);
    expect(env.sheets.batchGetLog).toEqual([["'plan_history_detail'!A1:K1", "'plan_history_detail'!A6:K6"]]);
  });

  it('reconstruye un índice con revisión anterior y no pisa el de una escritura concurrente', () => {
    seed(detail, [a]);
    const previous = new Map(env.cache.store);
    seed(detail, [b]);
    for (const [key, entry] of previous) if (key.startsWith('mch:idx:')) env.cache.store.set(key, entry);
    env.sheets.resetCounters();
    const read = env.sheets.batchGet.bind(env.sheets);
    env.sheets.batchGet = (id, ranges) => {
      const result = read(id, ranges);
      if (ranges.includes("'plan_history_detail'!A:A")) {
        env.sheets.batchGet = read;
        seed(detail, [{ ...a, id: 'phd_nuevo' }]);
      }
      return result;
    };
    expect(book.readByIds(detail, [b.id]).get(b.id)?.notas).toBe(b.notas);
    expect(env.sheets.batchGetLog.flat()).not.toContain("'plan_history_detail'");
    env.sheets.resetCounters();
    expect(book.readByIds(detail, ['phd_nuevo']).size).toBe(1);
    expect(env.sheets.batchGetLog).toEqual([["'plan_history_detail'!A1:K1", "'plan_history_detail'!A4:K4"]]);
  });

  it('divide más de 32 rangos dispersos sin leer la tabla completa', () => {
    const records = Array.from({ length: 70 }, (_, i) => ({ ...a, id: 'phd_' + i }));
    seed(detail, records);
    env.cache.clear();
    env.sheets.resetCounters();
    expect(book.readByIds(detail, records.filter((_, i) => i % 2 === 0).map((r) => r.id)).size).toBe(35);
    expect(env.sheets.batchGetLog.map((ranges) => ranges.length)).toEqual([1, 2, 32, 3]);
    expect(env.sheets.batchGetLog.flat()).not.toContain("'plan_history_detail'");
  });

  it('si las filas se desplazaron relee la tabla y si el encabezado difiere detiene la lectura', () => {
    seed(detail, [a, b]);
    env.sheets.poke(book.spreadsheetId, detail, 2, 1, 'phd_otro');
    env.sheets.poke(book.spreadsheetId, detail, 3, 1, a.id);
    env.sheets.resetCounters();
    expect(book.readByIds(detail, [a.id]).get(a.id)?.notas).toBe(b.notas);
    expect(env.sheets.batchGetLog.flat()).toContain("'plan_history_detail'");
    env.cache.clear();
    env.sheets.poke(book.spreadsheetId, detail, 1, 3, 'columna_incorrecta');
    expect(() => book.readByIds(detail, ['phd_ausente'])).toThrow(/no coincide con el esquema/);
  });
});

describe('API_MATERIAL · resultados agregados (material_reports)', () => {
  const reports = 'material_reports';
  const informe = { id: 'rpt_1', kind: 'dia', anio: 2026, periodo: 'cierre', curso: '4b', asignatura: 'matematica', letra: 'A', oas: [{ oa: 'oa_4b_matematica_1', logro: 40 }] };

  it('los lee quien ve el banco y nadie los escribe con mutate', () => {
    seed(reports, [informe]);
    expect(changes('docente', reports).upserts).toMatchObject([informe]);
    expect(post('docente', 'sync', { tables: [reports] }, ['material.view'])).toMatchObject(forbidden);
    for (const role of ['docente', 'directivo_utp', 'admin'] as const) {
      expect(post(role, 'mutate', { ops: [{ table: reports, op: 'upsert', id: 'rpt_2', expectedRev: 0, data: { ...informe, id: 'rpt_2' } }] })).toMatchObject(forbidden);
    }
  });

  it('entran por importación de UTP, no de docentes', () => {
    expect(post('docente', 'admin.importBatch', { table: reports, records: [informe] })).toMatchObject(forbidden);
    expect(post('directivo_utp', 'admin.importBatch', { table: reports, records: [informe] }).ok).toBe(true);
    expect(changes('docente', reports).upserts).toHaveLength(1);
  });
});
