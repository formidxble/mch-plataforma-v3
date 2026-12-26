/** Cola optimista ante conflictos, cortes de red, respuestas fuera de orden y cierre de sesión. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, friendlyError } from '../../apps/web/src/lib/api';
import { MemoryStore } from '../../apps/web/src/lib/store';
import { SyncClient, type MutateOp, type Rec } from '../../apps/web/src/lib/sync';

const T = 'absences';
type Payload = { ops?: MutateOp[]; tables?: string[]; sinceRev?: number };

/** Servidor en memoria con `rev` global, lotes atómicos y `CONFLICT` con el detalle del motor real. */
class Servidor {
  rev = 0;
  rows = new Map<string, { rec: Rec; deleted: boolean }>();
  lotes: string[][] = [];
  /** Puede demorar la entrega de la respuesta, perderla o impedir que la solicitud llegue. */
  red: (action: string, p: Payload) => { antes?: Promise<unknown>; despues?: Promise<unknown>; cortar?: 'antes' | 'despues' } = () => ({});

  poner(id: string, data: Record<string, unknown>) {
    this.rev++;
    this.rows.set(id, { rec: { ...data, id, rev: this.rev }, deleted: false });
  }

  private responder(action: string, p: Payload): unknown {
    if (action === 'sync') {
      const since = p.sinceRev ?? 0;
      const changed = [...this.rows.values()].filter((r) => r.rec.rev > since);
      return { ok: true, data: { unchanged: false, full: since === 0, rev: this.rev, changes: { [T]: { upserts: changed.filter((r) => !r.deleted).map((r) => r.rec), deletes: changed.filter((r) => r.deleted).map((r) => r.rec.id) } } } };
    }
    const ops = p.ops!;
    this.lotes.push(ops.map((o) => o.id));
    const conflicts = ops
      .filter((o) => (o.expectedRev === 0 ? this.rows.has(o.id) : this.rows.get(o.id)?.rec.rev !== o.expectedRev))
      .map((o) => ({ table: o.table, id: o.id, expectedRev: o.expectedRev, serverRev: this.rows.get(o.id)?.rec.rev ?? 0 }));
    if (conflicts.length) return { ok: false, error: { code: 'CONFLICT', message: 'El registro fue modificado por otro usuario. Actualice antes de guardar.', details: { id: conflicts[0]!.id, serverRev: conflicts[0]!.serverRev, conflicts } } };
    this.rev++;
    return {
      ok: true,
      data: {
        results: ops.map((o) => {
          const rec = { ...(o.op === 'delete' ? this.rows.get(o.id)!.rec : o.data), id: o.id, rev: this.rev } as Rec;
          this.rows.set(o.id, { rec, deleted: o.op === 'delete' });
          return { table: o.table, id: o.id, op: o.op, status: 'applied', rev: this.rev, ...(o.op === 'upsert' ? { record: rec } : {}) };
        }),
      },
    };
  }

  cliente(store = new MemoryStore(), owner?: string) {
    const api = new ApiClient(
      async (_s, raw) => {
        const { action, payload } = JSON.parse(raw) as { action: string; payload: Payload };
        const red = this.red(action, payload);
        await red.antes;
        const corte = () => new ApiError('UPSTREAM_ERROR', 'Sin conexión con el servidor.');
        if (red.cortar === 'antes') throw corte();
        const res = JSON.stringify(this.responder(action, payload));
        await red.despues;
        if (red.cortar === 'despues') throw corte();
        return res;
      },
      () => 'tok',
    );
    return new SyncClient(api, store, () => 2027, owner);
  }
}

const up = (id: string, expectedRev: number, data: Record<string, unknown>): MutateOp => ({ table: T, op: 'upsert', id, expectedRev, data });
const compuerta = () => {
  let abrir!: () => void;
  const p = new Promise<void>((r) => (abrir = r));
  return { p, abrir };
};
const ya = { delayMs: 0 };

let srv: Servidor;
beforeEach(() => {
  srv = new Servidor();
});
afterEach(() => vi.useRealTimers());

describe('conflictos', () => {
  it('un registro en conflicto no arrastra a los demás y avisa una sola vez', async () => {
    for (const id of ['a', 'b', 'c', 'd', 'e']) srv.poner(id, { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    srv.poner('c', { v: 'otra persona' });
    const avisos: string[] = [];
    const res = await Promise.allSettled(['a', 'b', 'c', 'd', 'e'].map((id, i) => sync.queueMutate([up(id, i + 1, { v: 'mío' })], { ...ya, onError: () => avisos.push(id) })));
    expect(res.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled']);
    expect(avisos).toEqual(['c']);
    expect(sync.select(T).map((r) => r.v)).toEqual(['mío', 'mío', 'otra persona', 'mío', 'mío']);
  });

  it('un intercambio que dependía de un cambio rechazado se cancela completo', async () => {
    srv.poner('a', { v: 0 });
    srv.poner('b', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    srv.poner('a', { v: 'otra persona' });
    const g = compuerta();
    srv.red = (action) => (action === 'mutate' ? { antes: g.p } : {});
    const p1 = sync.queueMutate([up('a', 1, { v: 1 })], ya);
    const vaciar = sync.flush();
    const p2 = sync.queueMutate([up('a', 1, { v: 'B' }), up('b', 2, { v: 'A' })], ya);
    g.abrir();
    await expect(p1).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(p2).rejects.toMatchObject({ code: 'CONFLICT' });
    await vaciar;
    expect(srv.lotes).toEqual([['a']]);
    expect(sync.get(T, 'b')?.v).toBe(0);
  });

  it('si el servidor no dice cuál falló, prueba cada cambio por separado', async () => {
    const api = new ApiClient(
      async (_s, raw) => {
        const { action, payload } = JSON.parse(raw) as { action: string; payload: Payload };
        if (action === 'sync') return JSON.stringify({ ok: true, data: { unchanged: false, full: true, rev: 0, changes: {} } });
        if (payload.ops!.some((o) => o.id === 'choca')) return JSON.stringify({ ok: false, error: { code: 'CONFLICT', message: 'El espacio ya está reservado en ese horario.', details: { clashId: 'x' } } });
        return JSON.stringify({ ok: true, data: { results: payload.ops!.map((o) => ({ table: T, id: o.id, op: 'upsert', status: 'applied', rev: 1, record: { ...o.data, id: o.id, rev: 1 } })) } });
      },
      () => 'tok',
    );
    const s2 = new SyncClient(api, new MemoryStore(), () => 2027);
    const [ok, mal] = await Promise.allSettled([s2.queueMutate([up('libre', 0, { v: 1 })], ya), s2.queueMutate([up('choca', 0, { v: 1 })], ya)]);
    expect(ok.status).toBe('fulfilled');
    expect(friendlyError((mal as PromiseRejectedResult).reason)).toBe('El espacio ya está reservado en ese horario.');
  });

  it('tras un 409 lee de nuevo aunque hubiera una sincronización anterior en curso', async () => {
    srv.poner('a', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    const g = compuerta();
    let lenta = true;
    srv.red = (action) => {
      if (action !== 'sync' || !lenta) return {};
      lenta = false;
      return { despues: g.p };
    };
    const vieja = sync.sync([T]);
    await Promise.resolve();
    srv.poner('a', { v: 'nueva' });
    await expect(sync.queueMutate([up('a', 1, { v: 'mío' })], ya)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(sync.get(T, 'a')).toMatchObject({ v: 'nueva', rev: 2 });
    g.abrir();
    await vieja;
    expect(sync.get(T, 'a')).toMatchObject({ v: 'nueva', rev: 2 });
  });
});

describe('cambios propios', () => {
  it('un formulario abierto antes de un cambio propio guarda sin conflicto', async () => {
    srv.poner('a', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    void sync.queueMutate([up('a', 1, { v: 'movida' })]);
    await sync.mutate([up('a', 1, { v: 'formulario' })]);
    expect(srv.rows.get('a')!.rec.v).toBe('formulario');
    await sync.queueMutate([up('a', 1, { v: 'otra vez' })], ya);
    expect(srv.rows.get('a')!.rec.v).toBe('otra vez');
  });

  it('un cambio ajeno intermedio sigue dando conflicto, y guardar de nuevo tras el aviso funciona', async () => {
    srv.poner('a', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    await sync.mutate([up('a', 1, { v: 'mío' })]);
    srv.poner('a', { v: 'ajeno' });
    await expect(sync.mutate([up('a', 1, { v: 'formulario' })])).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(srv.rows.get('a')!.rec.v).toBe('ajeno');
    await sync.mutate([up('a', 1, { v: 'formulario' })]);
    expect(srv.rows.get('a')!.rec.v).toBe('formulario');
  });
});

describe('respuestas fuera de orden', () => {
  it('una confirmación atrasada no pisa lo más nuevo ni revive lo eliminado', async () => {
    srv.poner('a', { v: 0 });
    srv.poner('b', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    const g = compuerta();
    srv.red = (action) => (action === 'mutate' ? { despues: g.p } : {});
    const p = sync.queueMutate([up('a', 1, { v: 'mío' }), up('b', 2, { v: 'mío' })], ya);
    await vi.waitFor(() => expect(srv.lotes).toHaveLength(1));
    srv.poner('a', { v: 'posterior' });
    srv.rev++;
    srv.rows.set('b', { rec: { ...srv.rows.get('b')!.rec, rev: srv.rev }, deleted: true });
    await sync.sync([T]);
    g.abrir();
    await p;
    expect(sync.get(T, 'a')?.v).toBe('posterior');
    expect(sync.get(T, 'b')).toBeUndefined();
  });

  it('una lectura completa anterior a una escritura propia no la borra ni revive lo eliminado', async () => {
    srv.poner('a', { v: 0 });
    srv.poner('b', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    const g = compuerta();
    srv.red = (action) => (action === 'sync' ? { despues: g.p } : {});
    const lectura = sync.sync([T], { full: true });
    await sync.mutate([up('a', 1, { v: 'mío' }), { table: T, op: 'delete', id: 'b', expectedRev: 2 }]);
    g.abrir();
    await lectura;
    expect(sync.get(T, 'a')?.v).toBe('mío');
    expect(sync.get(T, 'b')).toBeUndefined();
  });
});

describe('cortes de red', () => {
  it('conserva el cambio, lo avisa una vez y lo guarda al reconectar', async () => {
    srv.poner('a', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    let sinRed = true;
    srv.red = (action) => (action === 'mutate' && sinRed ? { cortar: 'antes' } : {});
    let avisos = 0;
    sync.onStalled = () => avisos++;
    const p = sync.queueMutate([up('a', 1, { v: 'mío' })], ya);
    await vi.waitFor(() => expect(sync.stalledWrites()).toMatchObject({ count: 1 }));
    expect(sync.get(T, 'a')?.v).toBe('mío');
    sync.retryNow();
    await vi.waitFor(() => expect(sync.stalledWrites()).not.toBeNull());
    sinRed = false;
    await vi.waitFor(() => {
      sync.retryNow();
      expect(sync.pendingWrites()).toBe(0);
    });
    await p;
    expect(avisos).toBe(1);
    expect(sync.stalledWrites()).toBeNull();
    expect(srv.rows.get('a')!.rec.v).toBe('mío');
  });

  it('si el envío se aplicó y solo se perdió la respuesta, no duplica ni da conflicto', async () => {
    const sync = srv.cliente();
    let perdidas = 1;
    srv.red = (action) => (action === 'mutate' && perdidas-- > 0 ? { cortar: 'despues' } : {});
    const p = sync.queueMutate([up('n', 0, { v: 1, lista: ['x'] })], ya);
    await vi.waitFor(() => expect(sync.stalledWrites()).not.toBeNull());
    sync.retryNow();
    await expect(p).resolves.toMatchObject([{ id: 'n', status: 'applied' }]);
    expect(srv.rows.size).toBe(1);
    expect(srv.rev).toBe(1);
  });

  it('un formulario que espera al servidor no se queda colgado detrás de la cola sin conexión', async () => {
    srv.poner('a', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    srv.red = (action) => (action === 'mutate' ? { cortar: 'antes' } : {});
    void sync.queueMutate([up('a', 1, { v: 'mío' })], ya).catch(() => {});
    await expect(sync.mutate([up('z', 0, { v: 1 })])).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
    expect(sync.get(T, 'a')?.v).toBe('mío');
    sync.dispose();
  });

  it('la cola sobrevive a recargar la página y se envía al volver', async () => {
    srv.poner('a', { v: 0 });
    const store = new MemoryStore();
    const antes = srv.cliente(store, 'usr_1');
    await antes.restoreQueue();
    await antes.sync([T]);
    srv.red = (action) => (action === 'mutate' ? { cortar: 'antes' } : {});
    void antes.queueMutate([up('a', 1, { v: 'mío' })], ya).catch(() => {});
    void antes.queueMutate([up('b', 0, { v: 'nuevo' })], ya).catch(() => {});
    await vi.waitFor(() => expect(antes.stalledWrites()).not.toBeNull());
    srv.red = () => ({});
    const despues = srv.cliente(store, 'usr_1');
    expect(await despues.restoreQueue()).toBe(2);
    expect(despues.get(T, 'a')?.v).toBe('mío');
    await despues.flush();
    expect(srv.rows.get('a')!.rec.v).toBe('mío');
    expect(srv.rows.get('b')!.rec.v).toBe('nuevo');
    expect(await srv.cliente(store, 'usr_1').restoreQueue()).toBe(0);
    // Otra persona en el mismo equipo no recibe esa cola.
    expect(await srv.cliente(store, 'usr_2').restoreQueue()).toBe(0);
    antes.dispose();
  });

  it('descartar vuelve a mostrar lo que tiene el servidor', async () => {
    srv.poner('a', { v: 0 });
    const sync = srv.cliente();
    await sync.sync([T]);
    srv.red = (action) => (action === 'mutate' ? { cortar: 'antes' } : {});
    const p = sync.queueMutate([up('a', 1, { v: 'mío' })], ya).catch((e: Error) => e.message);
    await vi.waitFor(() => expect(sync.stalledWrites()).not.toBeNull());
    sync.discardPending();
    expect(await p).toBe('Cambios descartados.');
    expect(sync.get(T, 'a')?.v).toBe(0);
    expect(sync.pendingWrites()).toBe(0);
  });
});

describe('cierre de sesión', () => {
  it('rechaza también lo que estaba en vuelo: ninguna promesa queda pendiente', async () => {
    const sync = srv.cliente();
    const g = compuerta();
    srv.red = () => ({ antes: g.p });
    const enVuelo = sync.queueMutate([up('a', 0, { v: 1 })], ya).catch((e: Error) => e.message);
    void sync.flush();
    await Promise.resolve();
    const enCola = sync.queueMutate([up('b', 0, { v: 1 })]).catch((e: Error) => e.message);
    sync.cancelPending();
    expect(await Promise.all([enVuelo, enCola])).toEqual(['Sesión cerrada.', 'Sesión cerrada.']);
    g.abrir();
  });
});
