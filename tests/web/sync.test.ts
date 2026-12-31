import { describe, expect, it } from 'vitest';
import { ApiClient, ApiError, type Service } from '../../apps/web/src/lib/api';
import { MemoryStore } from '../../apps/web/src/lib/store';
import { applyMutation, applySync, emptyState, locateTable, newId, sinceRevFor, SyncClient, type Rec, type SyncResponse } from '../../apps/web/src/lib/sync';
import { buildCatalogIndex } from '../../apps/web/src/lib/useCatalog';

const rec = (id: string, rev: number, extra: Record<string, unknown> = {}): Rec => ({ id, rev, ...extra });
const res = (rev: number, changes: SyncResponse['changes'], extra: Partial<SyncResponse> = {}): SyncResponse => ({ unchanged: false, full: false, rev, changes, ...extra });

describe('sync · aplicación de deltas (pura)', () => {
  it('carga completa reemplaza la tabla; delta agrega, actualiza y elimina', () => {
    let s = applySync(emptyState(), ['a'], res(5, { a: { upserts: [rec('x', 3), rec('y', 5)], deletes: [] } }, { full: true }));
    expect(Object.keys(s.tables.a!)).toEqual(['x', 'y']);
    s = applySync(s, ['a'], res(8, { a: { upserts: [rec('x', 7, { v: 2 }), rec('z', 8)], deletes: ['y'] } }));
    expect(s.tables.a).toEqual({ x: rec('x', 7, { v: 2 }), z: rec('z', 8) });
    expect(s.rev.a).toBe(8);
  });

  it('no retrocede un registro con una versión más antigua', () => {
    const s0 = applySync(emptyState(), ['a'], res(9, { a: { upserts: [rec('x', 9, { v: 'nuevo' })], deletes: [] } }, { full: true }));
    const s1 = applySync(s0, ['a'], res(9, { a: { upserts: [rec('x', 4, { v: 'viejo' })], deletes: [] } }));
    expect(s1.tables.a!.x!.v).toBe('nuevo');
  });

  it('unchanged solo avanza el rev; una tabla nueva fuerza sinceRev 0', () => {
    let s = applySync(emptyState(), ['a'], res(4, { a: { upserts: [rec('x', 4)], deletes: [] } }, { full: true }));
    s = applySync(s, ['a'], res(4, {}, { unchanged: true }));
    expect(s.tables.a!.x).toBeDefined();
    expect(sinceRevFor(s, ['a'])).toBe(4);
    expect(sinceRevFor(s, ['a', 'b'])).toBe(0);
  });

  it('una carga completa de varias tablas vacía la que ya no tiene registros', () => {
    let s = applySync(emptyState(), ['a', 'b'], res(2, { a: { upserts: [rec('x', 1)], deletes: [] }, b: { upserts: [rec('w', 2)], deletes: [] } }, { full: true }));
    s = applySync(s, ['a', 'b'], res(3, { a: { upserts: [], deletes: [] }, b: { upserts: [rec('w', 2)], deletes: [] } }, { full: true }));
    expect(s.tables.a).toEqual({});
  });

  it('el resultado de mutate actualiza registros sin mover el rev de sincronización', () => {
    const s0 = applySync(emptyState(), ['a'], res(3, { a: { upserts: [rec('x', 3)], deletes: [] } }, { full: true }));
    const s1 = applyMutation(s0, [
      { table: 'a', id: 'x', op: 'delete', status: 'applied', rev: 4 },
      { table: 'a', id: 'n', op: 'upsert', status: 'applied', rev: 5, record: rec('n', 5) },
    ]);
    expect(Object.keys(s1.tables.a!)).toEqual(['n']);
    expect(s1.rev.a).toBe(3);
  });

  it('copia una sola vez cada tabla afectada sin alterar el estado anterior ni el orden del lote', () => {
    let lecturas = 0;
    const base = emptyState();
    base.tables.a = { get x() { lecturas++; return rec('x', 1); } };
    base.tables.c = { z: rec('z', 1) };
    const final = applyMutation(base, [
      { table: 'a', id: 'x', op: 'delete', status: 'applied', rev: 2 },
      { table: 'b', id: 'y', op: 'upsert', status: 'applied', rev: 2, record: rec('y', 2) },
      { table: 'a', id: 'x', op: 'upsert', status: 'applied', rev: 3, record: rec('x', 3) },
      { table: 'b', id: 'w', op: 'delete', status: 'noop', rev: 2 },
    ]);
    expect(lecturas).toBe(1);
    expect(final.tables.a).toEqual({ x: rec('x', 3) });
    expect(final.tables.b).toEqual({ y: rec('y', 2) });
    expect(final.tables.c).toBe(base.tables.c);
    expect(base.tables.a.x?.rev).toBe(1);
    expect(base.tables.b).toBeUndefined();
  });

  it('ubica cada tabla en su servicio y libro', () => {
    expect(locateTable('student_events')).toEqual({ service: 'API_LIBRO', book: 'DB_LIBRO', yearly: true });
    expect(locateTable('users')).toMatchObject({ service: 'API_CORE', book: 'DB_CORE', yearly: false });
    expect(locateTable('materials').service).toBe('API_MATERIAL');
    expect(() => locateTable('inexistente')).toThrow();
    expect(newId('sev_')).toMatch(/^sev_[a-z0-9]{16,}$/);
  });
});

/** Servidor falso que responde según la acción y registra las solicitudes. */
function fakeApi(handler: (service: Service, body: Record<string, unknown>) => unknown) {
  const calls: { service: Service; body: Record<string, unknown> }[] = [];
  const api = new ApiClient(
    async (service, raw) => {
      const body = JSON.parse(raw) as Record<string, unknown>;
      calls.push({ service, body });
      return JSON.stringify(handler(service, body));
    },
    () => 'token-de-prueba',
  );
  return { api, calls };
}

describe('SyncClient', () => {
  it('pide primero todo y luego solo el delta; persiste en la caché local', async () => {
    let rev = 3;
    const { api, calls } = fakeApi((_s, b) => {
      const p = b.payload as { sinceRev: number };
      if (p.sinceRev === rev) return { ok: true, rev, data: { unchanged: true, full: false, rev, changes: {} } };
      return { ok: true, rev, data: res(rev, { users: { upserts: [rec('usr_1', 3)], deletes: [] } }, { full: p.sinceRev === 0 }) };
    });
    const store = new MemoryStore();
    const sync = new SyncClient(api, store, () => 2026);
    await sync.sync(['users']);
    await sync.sync(['users']);
    expect(calls.map((c) => (c.body.payload as { sinceRev: number }).sinceRev)).toEqual([0, 3]);
    expect(calls[0]!.body.token).toBe('token-de-prueba');
    expect(sync.select('users').map((r) => r.id)).toEqual(['usr_1']);

    // Otra sesión de la misma pestaña parte desde la caché local, no desde cero.
    rev = 4;
    const sync2 = new SyncClient(api, store, () => 2026);
    await sync2.sync(['users']);
    expect((calls.at(-1)!.body.payload as { sinceRev: number }).sinceRev).toBe(3);
  });

  it('libros anuales envían el año activo; libros únicos no', async () => {
    const { api, calls } = fakeApi(() => ({ ok: true, rev: 1, data: res(1, {}, { full: true }) }));
    const sync = new SyncClient(api, new MemoryStore(), () => 2031);
    await sync.sync(['student_events']);
    await sync.sync(['users']);
    expect(calls[0]).toMatchObject({ service: 'API_LIBRO', body: { payload: { year: 2031 } } });
    expect(calls[1]!.service).toBe('API_CORE');
    expect(calls[1]!.body.payload).not.toHaveProperty('year');
  });

  it('`isSynced` distingue una tabla vacía de un año que nunca se consultó o falló', async () => {
    const { api } = fakeApi((_s, b) =>
      (b.payload as { year: number }).year === 2026 ? { ok: true, rev: 0, data: res(0, { absences: { upserts: [], deletes: [] } }, { full: true }) } : { ok: false, error: { code: 'VALIDATION', message: 'No existe el libro' } },
    );
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    expect(sync.isSynced('absences')).toBe(false);
    await sync.sync(['absences']);
    expect(sync.isSynced('absences')).toBe(true);
    expect(sync.select('absences')).toEqual([]);
    await expect(sync.sync(['absences'], { year: 2027 })).rejects.toThrow();
    expect(sync.isSynced('absences', 2027)).toBe(false);
  });

  it('rechaza mezclar tablas de libros distintos', async () => {
    const sync = new SyncClient(fakeApi(() => ({})).api, new MemoryStore(), () => 2026);
    await expect(sync.sync(['users', 'student_events'])).rejects.toThrow(/mismo libro/);
  });

  it('ante CONFLICT resincroniza y propaga el error', async () => {
    const { api, calls } = fakeApi((_s, b) =>
      b.action === 'mutate' ? { ok: false, error: { code: 'CONFLICT', message: 'cambió', details: { id: 'cal_1' } } } : { ok: true, rev: 7, data: res(7, { calendar_events: { upserts: [rec('cal_1', 7)], deletes: [] } }, { full: true }) },
    );
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    const err = await sync.mutate([{ table: 'calendar_events', op: 'upsert', id: 'cal_1', expectedRev: 2, data: {} }]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('CONFLICT');
    expect(calls.map((c) => c.body.action)).toEqual(['mutate', 'sync']);
    expect(sync.get('calendar_events', 'cal_1')?.rev).toBe(7);
  });

  it('los errores de sesión avisan para cerrar la sesión', async () => {
    const codes: string[] = [];
    const api = new ApiClient(async () => JSON.stringify({ ok: false, error: { code: 'AUTH_EXPIRED', message: 'x' } }), () => null, (c) => codes.push(c));
    await expect(api.call('API_CORE', 'sync', {})).rejects.toBeInstanceOf(ApiError);
    expect(codes).toEqual(['AUTH_EXPIRED']);
  });

  it('«Recargar todo» pide la tabla completa y el historial registra sincronizaciones y guardados', async () => {
    const { api, calls } = fakeApi((_s, b) =>
      b.action === 'mutate'
        ? { ok: false, error: { code: 'VALIDATION', message: 'falta el nombre' } }
        : { ok: true, rev: 5, data: res(5, { users: { upserts: [rec('usr_1', 5)], deletes: [] } }, { full: (b.payload as { sinceRev: number }).sinceRev === 0 }) },
    );
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    await sync.sync(['users']);
    await sync.sync(['users'], { full: true });
    expect(calls.map((c) => (c.body.payload as { sinceRev: number }).sinceRev)).toEqual([0, 0]);
    await sync.mutate([{ table: 'users', op: 'upsert', id: 'usr_2', expectedRev: 0, data: {} }]).catch(() => {});
    await Promise.resolve();
    const h = sync.history();
    expect(h.map((e) => [e.kind, e.ok])).toEqual([
      ['mutate', false],
      ['sync', true],
      ['sync', true],
    ]);
    expect(h[0]).toMatchObject({ tables: ['users'], count: 1, error: 'falta el nombre' });
  });

  it('la caché local se limpia por completo', async () => {
    const store = new MemoryStore();
    const { api } = fakeApi(() => ({ ok: true, rev: 1, data: res(1, { users: { upserts: [rec('usr_1', 1)], deletes: [] } }, { full: true }) }));
    await new SyncClient(api, store, () => 2026).sync(['users']);
    expect(store.size).toBeGreaterThan(0);
    await store.clear();
    expect(store.size).toBe(0);
  });

  it('no reescribe IndexedDB ni notifica tablas cuando `unchanged: true` y el rev coincide', async () => {
    const store = new MemoryStore();
    let txs = 0;
    const origSetMany = store.setMany.bind(store);
    store.setMany = async (entries) => {
      txs++;
      return origSetMany(entries);
    };
    const { api } = fakeApi((_s, b) => {
      const p = b.payload as { sinceRev: number };
      if (p.sinceRev === 4) return { ok: true, rev: 4, data: { unchanged: true, full: false, rev: 4, changes: {} } };
      return { ok: true, rev: 4, data: res(4, { users: { upserts: [rec('usr_1', 4)], deletes: [] } }, { full: true }) };
    });
    const sync = new SyncClient(api, store, () => 2026);
    let hits = 0;
    sync.subscribeTables(['users'], () => hits++);
    await sync.sync(['users']);
    expect(txs).toBe(1);
    expect(hits).toBe(1);
    await sync.sync(['users']);
    expect(txs).toBe(1);
    expect(hits).toBe(1);
  });

  it('suscripción por tabla no notifica tablas ajenas', async () => {
    const { api } = fakeApi((_s, b) => {
      const p = b.payload as { tables: string[] };
      if (p.tables.includes('courses')) return { ok: true, rev: 2, data: res(2, { courses: { upserts: [rec('crs_1', 2)], deletes: [] } }, { full: true }) };
      return { ok: true, rev: 1, data: res(1, { users: { upserts: [rec('usr_1', 1)], deletes: [] } }, { full: true }) };
    });
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    let userHits = 0;
    let courseHits = 0;
    sync.subscribeTables(['users'], () => userHits++);
    sync.subscribeTables(['courses'], () => courseHits++);
    await sync.sync(['courses']);
    expect(courseHits).toBe(1);
    expect(userHits).toBe(0);
  });

  it('queueMutate aplica cambios en 0 ms y agrupa 6 clics rápidos sobre el mismo registro en 1 solo POST', async () => {
    let rev = 1;
    const { api, calls } = fakeApi((_s, b) => {
      if (b.action === 'sync') return { ok: true, rev, data: res(rev, { absences: { upserts: [rec('abs_1', 1, { count: 0 })], deletes: [] } }, { full: true }) };
      const ops = (b.payload as { ops: { table: string; id: string; op: 'upsert'; expectedRev: number; data: Record<string, unknown> }[] }).ops;
      rev++;
      return { ok: true, rev, data: { results: ops.map((o) => ({ table: o.table, id: o.id, op: o.op, status: 'applied', rev, record: { id: o.id, rev, ...o.data } })) } };
    });
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    await sync.sync(['absences']);
    const promises = [];
    for (let i = 1; i <= 6; i++) {
      promises.push(sync.queueMutate([{ table: 'absences', op: 'upsert', id: 'abs_1', expectedRev: 1, data: { count: i } }], { delayMs: 25 }));
      expect(sync.get('absences', 'abs_1')?.count).toBe(i);
    }
    expect(sync.pendingWrites()).toBe(1);
    await Promise.all(promises);
    const mutates = calls.filter((c) => c.body.action === 'mutate');
    expect(mutates).toHaveLength(1);
    expect(sync.get('absences', 'abs_1')).toMatchObject({ count: 6, rev: 2 });
    expect(sync.pendingWrites()).toBe(0);
  });

  it('queueMutate cancela alta + baja antes de enviar (0 POST)', async () => {
    const { api, calls } = fakeApi(() => ({ ok: true, rev: 1, data: res(1, { absences: { upserts: [], deletes: [] } }, { full: true }) }));
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    await sync.sync(['absences']);
    const p1 = sync.queueMutate([{ table: 'absences', op: 'upsert', id: 'abs_new', expectedRev: 0, data: { note: 'tmp' } }], { delayMs: 20 });
    expect(sync.get('absences', 'abs_new')?.note).toBe('tmp');
    const p2 = sync.queueMutate([{ table: 'absences', op: 'delete', id: 'abs_new', expectedRev: 0 }], { delayMs: 20 });
    expect(sync.get('absences', 'abs_new')).toBeUndefined();
    await Promise.all([p1, p2]);
    expect(calls.filter((c) => c.body.action === 'mutate')).toHaveLength(0);
  });

  it('queueMutate encadena expectedRev cuando llega un clic con el lote anterior en vuelo', async () => {
    const seenExpected: number[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      releaseFirst = r;
    });
    let rev = 1;
    const api = new ApiClient(
      async (_s, raw) => {
        const b = JSON.parse(raw) as { action: string; payload: { ops?: { table: string; id: string; op: 'upsert'; expectedRev: number; data: Record<string, unknown> }[] } };
        if (b.action === 'sync') return JSON.stringify({ ok: true, rev, data: res(rev, { absences: { upserts: [rec('abs_1', 1, { step: 0 })], deletes: [] } }, { full: true }) });
        const op = b.payload.ops![0]!;
        seenExpected.push(op.expectedRev);
        if (seenExpected.length === 1) await firstGate;
        rev++;
        return JSON.stringify({ ok: true, rev, data: { results: [{ table: op.table, id: op.id, op: op.op, status: 'applied', rev, record: { id: op.id, rev, ...op.data } }] } });
      },
      () => 'tok',
    );
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    await sync.sync(['absences']);
    const p1 = sync.queueMutate([{ table: 'absences', op: 'upsert', id: 'abs_1', expectedRev: 1, data: { step: 1 } }], { delayMs: 0 });
    const flushP = sync.flush();
    // Mientras p1 está en vuelo, llega un segundo clic con expectedRev antiguo (1).
    const p2 = sync.queueMutate([{ table: 'absences', op: 'upsert', id: 'abs_1', expectedRev: 1, data: { step: 2 } }], { delayMs: 0 });
    expect(sync.get('absences', 'abs_1')?.step).toBe(2);
    releaseFirst();
    await Promise.all([p1, p2, flushP]);
    expect(seenExpected).toEqual([1, 2]);
    expect(sync.get('absences', 'abs_1')).toMatchObject({ step: 2, rev: 3 });
  });

  it('queueMutate revierte solo el lote fallido y resincroniza ante CONFLICT (409)', async () => {
    const { api, calls } = fakeApi((_s, b) => {
      if (b.action === 'mutate') return { ok: false, error: { code: 'CONFLICT', message: 'cambió', details: { id: 'abs_1' } } };
      return { ok: true, rev: 9, data: res(9, { absences: { upserts: [rec('abs_1', 9, { note: 'servidor' })], deletes: [] } }, { full: true }) };
    });
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    await sync.sync(['absences']);
    const errors: string[] = [];
    const p = sync.queueMutate([{ table: 'absences', op: 'upsert', id: 'abs_1', expectedRev: 1, data: { note: 'local' } }], { delayMs: 0, onError: (e) => errors.push((e as ApiError).code) });
    expect(sync.get('absences', 'abs_1')?.note).toBe('local');
    await expect(p).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(errors).toEqual(['CONFLICT']);
    expect(sync.get('absences', 'abs_1')).toMatchObject({ rev: 9, note: 'servidor' });
    expect(calls.filter((c) => c.body.action === 'sync').length).toBeGreaterThanOrEqual(2);
  });

  it('agrupa en microtask dos sync delta sobre el mismo libro', async () => {
    const { api, calls } = fakeApi((_s, b) => {
      const p = b.payload as { sinceRev: number; tables: string[] };
      return { ok: true, rev: p.sinceRev === 0 ? 3 : 3, data: p.sinceRev === 0 ? res(3, Object.fromEntries(p.tables.map((t) => [t, { upserts: [], deletes: [] }])), { full: true }) : { unchanged: true, full: false, rev: 3, changes: {} } };
    });
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    await Promise.all([sync.sync(['users']), sync.sync(['courses'])]);
    const firstBatch = calls.filter((c) => c.body.action === 'sync');
    expect(firstBatch).toHaveLength(1);
    expect((firstBatch[0]!.body.payload as { tables: string[] }).tables.sort()).toEqual(['courses', 'users']);
  });

  it('persiste por tabla en IndexedDB: mutar una tabla no reescribe otras y si no cambian las filas solo anota la revisión', async () => {
    const store = new MemoryStore();
    const written: string[][] = [];
    const origSetMany = store.setMany.bind(store);
    store.setMany = async (entries) => {
      written.push(Object.keys(entries).sort());
      return origSetMany(entries);
    };
    const readKeys: string[][] = [];
    const origGetMany = store.getMany.bind(store);
    store.getMany = async (keys) => {
      readKeys.push([...keys].sort());
      return origGetMany(keys);
    };
    let rev = 2;
    const { api } = fakeApi((_s, b) => {
      if (b.action === 'mutate') {
        rev++;
        return { ok: true, rev, data: { results: [{ table: 'courses', id: 'crs_1', op: 'upsert', status: 'applied', rev, record: rec('crs_1', rev, { name: '1A*' }) }] } };
      }
      const p = b.payload as { sinceRev: number; tables: string[] };
      if (p.sinceRev === 2) return { ok: true, rev: 5, data: { unchanged: true, full: false, rev: 5, changes: {} } };
      return { ok: true, rev, data: res(rev, { users: { upserts: [rec('usr_1', 1)], deletes: [] }, courses: { upserts: [rec('crs_1', 2, { name: '1A' })], deletes: [] } }, { full: true }) };
    });
    const sync = new SyncClient(api, store, () => 2026);
    await sync.sync(['users', 'courses']);
    expect(written.at(-1)).toEqual(['sync:DB_CORE:t:courses', 'sync:DB_CORE:t:users']);

    // Mutar solo `courses` no toca `users` y mantiene `===` en `select('users')`.
    const usersRefBefore = sync.select('users');
    written.length = 0;
    await sync.mutate([{ table: 'courses', op: 'upsert', id: 'crs_1', expectedRev: 2, data: { name: '1A*' } }]);
    expect(written).toEqual([['sync:DB_CORE:t:courses']]);
    expect(sync.select('users')).toBe(usersRefBefore);

    // Respuesta `unchanged: true` con rev nuevo no reescribe las filas.
    const sync2 = new SyncClient(api, store, () => 2026);
    readKeys.length = 0;
    written.length = 0;
    await sync2.warm(['users']);
    expect(readKeys).toEqual([['sync:DB_CORE:r:users', 'sync:DB_CORE:t:users']]);
    await sync2.sync(['users']);
    expect(written).toEqual([['sync:DB_CORE:r:users']]);
    expect(await store.get('sync:DB_CORE:r:users')).toEqual({ base: 2, rev: 5 });
  });

  describe('la copia local por tabla nunca queda con menos filas de las que dice su revisión', () => {
    const server = () => {
      const rows: Record<string, Rec[]> = { users: [rec('usr_1', 1), rec('usr_2', 2)], courses: [rec('crs_1', 1), rec('crs_2', 2)] };
      const state = { rev: 2, asked: [] as { tables: string[]; sinceRev: number }[] };
      const { api } = fakeApi((_s, b) => {
        if (b.action === 'mutate') {
          const op = (b.payload as { ops: { table: string; id: string }[] }).ops[0]!;
          state.rev++;
          const record = rec(op.id, state.rev, { propio: true });
          rows[op.table] = [...rows[op.table]!.filter((r) => r.id !== op.id), record];
          return { ok: true, rev: state.rev, data: { results: [{ table: op.table, id: op.id, op: 'upsert', status: 'applied', rev: state.rev, record }] } };
        }
        const p = b.payload as { tables: string[]; sinceRev: number };
        state.asked.push(p);
        const changes = Object.fromEntries(p.tables.map((t) => [t, { upserts: rows[t]!.filter((r) => r.rev > p.sinceRev), deletes: [] }]).filter(([, c]) => p.sinceRev === 0 || (c as { upserts: Rec[] }).upserts.length > 0));
        const unchanged = p.sinceRev > 0 && Object.keys(changes).length === 0;
        return { ok: true, rev: state.rev, data: { unchanged, full: p.sinceRev === 0, rev: state.rev, changes } };
      });
      return { api, rows, state };
    };
    const ids = (s: SyncClient, t: string) => s.select(t).map((r) => r.id).sort();

    it('`absorb` sobre una tabla que aún no se cargó conserva las filas guardadas', async () => {
      const { api } = server();
      const store = new MemoryStore();
      await new SyncClient(api, store, () => 2026).sync(['users', 'courses']);
      const s = new SyncClient(api, store, () => 2026);
      await s.sync(['users']);
      s.absorb('courses', [rec('crs_9', 3)]);
      await s.sync(['courses']);
      expect(ids(s, 'courses')).toEqual(['crs_1', 'crs_2', 'crs_9']);
      const again = new SyncClient(api, store, () => 2026);
      await again.sync(['courses']);
      expect(ids(again, 'courses')).toEqual(['crs_1', 'crs_2', 'crs_9']);
    });

    it('dos pestañas: un guardado desde la más atrasada no oculta lo que trajo la otra', async () => {
      const { api, rows, state } = server();
      const store = new MemoryStore();
      const a = new SyncClient(api, store, () => 2026);
      const b = new SyncClient(api, store, () => 2026);
      await a.sync(['courses']);
      await b.sync(['courses']);
      state.rev = 3;
      rows.courses!.push(rec('crs_3', 3));
      await a.sync(['courses']); // la pestaña A queda al día; B sigue en la revisión 2
      await b.mutate([{ table: 'courses', op: 'upsert', id: 'crs_1', expectedRev: 1, data: {} }]);
      const reload = new SyncClient(api, store, () => 2026);
      await reload.sync(['courses']);
      expect(ids(reload, 'courses')).toEqual(['crs_1', 'crs_2', 'crs_3']);
    });

    it('cargas simultáneas desde la caché antigua (una clave por libro) no se pisan', async () => {
      const { api, state } = server();
      const store = new MemoryStore();
      await store.set('sync:DB_CORE', { rev: { users: 2, courses: 2 }, tables: { users: { usr_1: rec('usr_1', 1), usr_2: rec('usr_2', 2) }, courses: { crs_1: rec('crs_1', 1), crs_2: rec('crs_2', 2) } } });
      const s = new SyncClient(api, store, () => 2026);
      await Promise.all([s.warm(['users']), s.warm(['courses'])]);
      expect([ids(s, 'users'), ids(s, 'courses')]).toEqual([['usr_1', 'usr_2'], ['crs_1', 'crs_2']]);
      await s.sync(['users', 'courses']);
      expect(state.asked.map((r) => r.sinceRev)).toEqual([2]);
    });

    it('una tabla guardada pero todavía sin leer no se da por sincronizada', async () => {
      const { api } = server();
      const store = new MemoryStore();
      await new SyncClient(api, store, () => 2026).sync(['users', 'courses']);
      const s = new SyncClient(api, store, () => 2026);
      await s.warm(['users']);
      expect([s.isSynced('users'), s.isSynced('courses')]).toEqual([true, false]);
    });

    it('si no se puede leer la caché, pide la tabla completa', async () => {
      const { api, state } = server();
      const store = new MemoryStore();
      await new SyncClient(api, store, () => 2026).sync(['users', 'courses']);
      const s = new SyncClient(api, store, () => 2026);
      await s.sync(['users']);
      store.getMany = async () => { throw new Error('bloqueada'); };
      store.get = async () => { throw new Error('bloqueada'); };
      await s.sync(['courses']);
      expect(ids(s, 'courses')).toEqual(['crs_1', 'crs_2']);
      expect(state.asked.at(-1)!.sinceRev).toBe(0);
    });

    it('una pantalla que se abre mientras otra carga la tabla recibe el aviso y no la pide completa', async () => {
      const { api, state } = server();
      const store = new MemoryStore();
      await new SyncClient(api, store, () => 2026).sync(['courses']);
      const s = new SyncClient(api, store, () => 2026);
      state.asked.length = 0;
      let hits = 0;
      const first = s.sync(['courses']);
      s.subscribeTables(['courses'], () => hits++);
      await Promise.all([first, s.warm(['courses']), s.sync(['courses'])]);
      expect(hits).toBeGreaterThan(0);
      expect(state.asked.every((r) => r.sinceRev > 0)).toBe(true);
    });
  });

  it('`maxAgeMs` pide solo las tablas que no se recibieron hace poco; sin él, siempre consulta', async () => {
    const asked: string[][] = [];
    const { api } = fakeApi((_s, b) => {
      const p = b.payload as { tables: string[] };
      asked.push(p.tables);
      return { ok: true, rev: 1, data: res(1, Object.fromEntries(p.tables.map((t) => [t, { upserts: [], deletes: [] }])), { full: true }) };
    });
    const sync = new SyncClient(api, new MemoryStore(), () => 2026);
    await sync.sync(['users'], { maxAgeMs: 30_000 });
    await sync.sync(['users'], { maxAgeMs: 30_000 });
    await sync.sync(['users', 'courses'], { maxAgeMs: 30_000 });
    expect(asked).toEqual([['users'], ['courses']]);
    await sync.sync(['users']);
    expect(asked).toHaveLength(3);
  });

  it('buildCatalogIndex reutiliza el mismo singleton para el mismo catálogo', () => {
    const cat = {
      catalog_version: 'test',
      fuente: 'test',
      actualizado: '2026',
      cursos: [{ id: '1b', nombre: '1° Básico', niveles: ['1b'] }],
      asignaturas: [{ id: 'mat', nombre: 'Matemática' }],
      unidades: [{ curso: '1b', asignatura: 'mat', unidad: '1', etiqueta: 'Unidad 1' }],
      oas: [{ id: 'oa_1', codigo: 'OA 1', numero: 1, curso: '1b', asignatura: 'mat', eje: 'Números', descripcion: 'Contar', unidades: ['1'], estandares_simce: [{ id: 'std_1', vinculo: 'directo' as const }] }],
      estandares_simce: [{ id: 'std_1', codigo: 'E1', documento: 'D1', asignatura: 'mat', curso: '1b', tramo: '1b', eje: 'Números', tema: 'Contar', nivel_minimo: '', puntaje_elemental: '', puntaje_adecuado: '', descriptor_elemental: '', descriptor_adecuado: '', descriptor_sobre_adecuado: '' }],
    };
    const idx1 = buildCatalogIndex(cat);
    const idx2 = buildCatalogIndex(cat);
    expect(idx1).toBe(idx2);
    expect(idx1.oasDeEstandar('std_1').map((o) => o.id)).toEqual(['oa_1']);
  });
});
