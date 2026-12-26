/**
 * Cliente de sincronización incremental (docs/01, docs/03 §2.2):
 * - Pinta desde la caché local (`IndexedDB`) y pide solo el delta con `sync({ sinceRev })`.
 * - Suscripción granular por `(libro, año, tabla)` para no recalcular pantallas ajenas.
 * - Coalescing de `sync` en microtask y polling compartido por libro (`watch`).
 * - Cola optimista (`queueMutate`) con overlay provisional (0 ms percibidos), coalescing de clics
 *   repetidos, encadenamiento de `expectedRev` y rollback limpio ante `CONFLICT` (409) o error de red.
 * - `mutate` con `expectedRev`; ante `CONFLICT` se resincroniza para mostrar el dato vigente.
 */
import schemaJson from '../../../../schemas/headless-tables.json' with { type: 'json' };
import { DATED_TABLES, isVoided } from './anios';
import { ApiError, type ApiClient, type Service } from './api';
import type { KvStore } from './store';

export type Rec = Record<string, unknown> & { id: string; rev: number };

interface SchemaBook {
  ownerService: Service;
  sharding: 'singleton' | 'yearly';
  tables: Record<string, unknown>;
}
const BOOKS = (schemaJson as unknown as { books: Record<string, SchemaBook> }).books;

export interface TableLocation {
  service: Service;
  book: string;
  yearly: boolean;
}

export function locateTable(table: string): TableLocation {
  for (const [book, def] of Object.entries(BOOKS)) {
    if (table in def.tables && table !== '_meta') return { service: def.ownerService, book, yearly: def.sharding === 'yearly' };
  }
  throw new Error(`Tabla desconocida: ${table}`);
}

export interface BookState {
  rev: Record<string, number>;
  tables: Record<string, Record<string, Rec>>;
}

export interface SyncResponse {
  unchanged: boolean;
  full: boolean;
  rev: number;
  changes: Record<string, { upserts: Rec[]; deletes: string[] }>;
}

export const emptyState = (): BookState => ({ rev: {}, tables: {} });

/** `sinceRev` para un conjunto de tablas: el menor conocido (0 si alguna nunca se sincronizó). */
export function sinceRevFor(state: BookState, tables: string[]): number {
  let min = Number.POSITIVE_INFINITY;
  for (const t of tables) min = Math.min(min, state.rev[t] ?? 0);
  return Number.isFinite(min) ? min : 0;
}

/** Aplica una respuesta de `sync` (función pura). */
export function applySync(state: BookState, tables: string[], res: SyncResponse): BookState {
  const next: BookState = { rev: { ...state.rev }, tables: { ...state.tables } };
  if (!res.unchanged) {
    for (const t of tables) {
      const ch = res.changes[t];
      if (res.full) {
        const fresh: Record<string, Rec> = {};
        for (const r of ch?.upserts ?? []) fresh[r.id] = r;
        next.tables[t] = fresh;
        continue;
      }
      if (!ch) continue;
      const tbl = { ...(next.tables[t] ?? {}) };
      for (const r of ch.upserts) {
        const cur = tbl[r.id];
        if (!cur || r.rev >= cur.rev) tbl[r.id] = r;
      }
      for (const id of ch.deletes) delete tbl[id];
      next.tables[t] = tbl;
    }
  }
  for (const t of tables) next.rev[t] = res.rev;
  return next;
}

export interface MutateOp {
  table: string;
  op: 'upsert' | 'delete';
  id: string;
  expectedRev: number;
  data?: Record<string, unknown>;
}

export interface MutateResultItem {
  table: string;
  id: string;
  op: 'upsert' | 'delete';
  status: 'applied' | 'noop';
  rev: number;
  record?: Rec;
}

/** Aplica el resultado de `mutate` sin mover el `rev` de sincronización (otros cambios pueden faltar). */
export function applyMutation(state: BookState, results: MutateResultItem[]): BookState {
  const next: BookState = { rev: { ...state.rev }, tables: { ...state.tables } };
  for (const r of results) {
    // Mientras ambas referencias coinciden, la tabla todavía pertenece al estado anterior.
    if (next.tables[r.table] === state.tables[r.table]) next.tables[r.table] = { ...state.tables[r.table] };
    const tbl = next.tables[r.table]!;
    if (r.op === 'delete') delete tbl[r.id];
    else if (r.record) tbl[r.id] = r.record;
  }
  return next;
}

export function newId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}${uuid.replace(/-/g, '')}`;
}

type Listener = () => void;

/** Entrada del historial de guardado (pie del menú y Datos y nóminas → Conexión). */
export interface SyncLogEntry {
  at: number;
  kind: 'sync' | 'mutate';
  tables: string[];
  ok: boolean;
  /** Cambios enviados (solo `mutate`). */
  count?: number;
  error?: string;
}

export interface QueueMutateOptions {
  year?: number;
  delayMs?: number;
  onError?: (err: unknown) => void;
}

export interface WatchOptions {
  year?: number;
  onError?: (err: unknown) => void;
}

const DEFAULT_QUEUE_DELAY_MS = 250;
const REFRESH_MS = 120_000;
const SYSTEM_COPY_FIELDS = ['updated_at', 'updated_by', 'deleted_at', 'schema_v'] as const;

interface PendingSyncWaiter {
  tables: string[];
  resolve: () => void;
  reject: (err: unknown) => void;
}

interface PendingSyncGroup {
  key: string;
  loc: TableLocation;
  year: number | null;
  sinceRev: number;
  tables: Set<string>;
  waiters: PendingSyncWaiter[];
}

interface InFlightSync {
  key: string;
  tables: Set<string>;
  full: boolean;
  promise: Promise<void>;
}

interface QueuedWaiter {
  resolve: (results: MutateResultItem[]) => void;
  reject: (err: unknown) => void;
  onError?: (err: unknown) => void;
  keys: Set<string>;
}

interface QueuedOpEntry {
  op: MutateOp;
  record?: Rec;
  dependsOnInFlight: boolean;
  waiters: QueuedWaiter[];
}

interface WriteBuffer {
  key: string;
  loc: TableLocation;
  year: number | null;
  entries: Map<string, QueuedOpEntry>;
  timer: ReturnType<typeof setTimeout> | null;
  waiters: Set<QueuedWaiter>;
}

interface InFlightWrite {
  key: string;
  loc: TableLocation;
  year: number | null;
  entries: Map<string, QueuedOpEntry>;
  waiters: Set<QueuedWaiter>;
  promise: Promise<void>;
}

interface WatcherEntry {
  tables: string[];
  onError?: (err: unknown) => void;
}

interface BookWatcher {
  loc: TableLocation;
  year: number | null;
  entries: Set<WatcherEntry>;
  timer: ReturnType<typeof setInterval>;
  onVisible: () => void;
}

const opKey = (table: string, id: string) => `${table}\u0000${id}`;

function buildProvisional(op: MutateOp, base: Rec | undefined): Rec | undefined {
  if (op.op === 'delete') return undefined;
  const out: Record<string, unknown> = { ...(op.data ?? {}) };
  if (base) {
    for (const f of SYSTEM_COPY_FIELDS) {
      if (!(f in out) && f in base) out[f] = base[f];
    }
  }
  out.id = op.id;
  out.rev = base?.rev ?? op.expectedRev;
  return out as Rec;
}

export class SyncClient {
  private readonly states = new Map<string, BookState>();
  private readonly loaded = new Map<string, Promise<void>>();
  private readonly inflightSyncs = new Set<InFlightSync>();
  private readonly pendingSyncs = new Map<string, PendingSyncGroup>();
  private microtaskScheduled = false;
  /** Tablas (`<libro>|<tabla>`) que ya respondieron en esta sesión. */
  private readonly fetched = new Set<string>();
  private readonly listeners = new Set<Listener>();
  private readonly tableListeners = new Map<string, Set<Listener>>();
  private readonly tableVersions = new Map<string, number>();
  private version = 0;
  /** Solicitudes en curso (sincronizaciones y cambios) y la última que terminó bien, para el pie del menú. */
  private busy = 0;
  private lastOk = 0;
  private readonly activity = new Set<Listener>();
  private activityVersion = 0;
  /** Últimas solicitudes al servidor (memoria de la pestaña; se pierde al recargar). */
  private readonly log: SyncLogEntry[] = [];
  /** Cola optimista por libro. */
  private readonly writeBuffers = new Map<string, WriteBuffer>();
  private readonly writeInFlight = new Map<string, InFlightWrite>();
  /** Polling compartido por `(libro, año)`. */
  private readonly watchers = new Map<string, BookWatcher>();
  private lifecycleCleanup: (() => void) | null = null;
  private generation = 0;

  constructor(
    private readonly api: ApiClient,
    private readonly store: KvStore,
    private readonly activeYear: () => number,
  ) {}

  private key(book: string, year: number | null): string {
    return year === null ? `sync:${book}` : `sync:${book}:${year}`;
  }

  private tKey(key: string, table: string): string {
    return `${key}|${table}`;
  }

  private resolve(tables: string[], year?: number): { loc: TableLocation; key: string; year: number | null } {
    const locs = tables.map(locateTable);
    const loc = locs[0]!;
    if (locs.some((l) => l.book !== loc.book)) throw new Error('Las tablas de una solicitud deben pertenecer a un mismo libro.');
    const y = loc.yearly ? (year ?? this.activeYear()) : null;
    return { loc, key: this.key(loc.book, y), year: y };
  }

  private async ensureLoaded(key: string): Promise<void> {
    let p = this.loaded.get(key);
    if (!p) {
      p = this.store.get<BookState>(key).then((s) => {
        if (s && !this.states.has(key)) this.states.set(key, s);
      });
      this.loaded.set(key, p);
    }
    await p;
  }

  private bumpActivity(): void {
    this.activityVersion++;
    for (const l of this.activity) l();
  }

  private notifyTables(key: string, touchedTables?: Iterable<string>): void {
    const toCall = new Set<Listener>();
    if (touchedTables) {
      for (const t of touchedTables) {
        const tk = this.tKey(key, t);
        this.tableVersions.set(tk, (this.tableVersions.get(tk) ?? 0) + 1);
        const set = this.tableListeners.get(tk);
        if (set) for (const fn of set) toCall.add(fn);
      }
    } else {
      const prefix = `${key}|`;
      for (const [tk, set] of this.tableListeners) {
        if (!tk.startsWith(prefix)) continue;
        this.tableVersions.set(tk, (this.tableVersions.get(tk) ?? 0) + 1);
        for (const fn of set) toCall.add(fn);
      }
    }
    for (const l of this.listeners) toCall.add(l);
    for (const fn of toCall) fn();
  }

  private commit(key: string, state: BookState, touchedTables?: Iterable<string>, persist = true): void {
    this.states.set(key, state);
    this.version++;
    if (persist) void this.store.set(key, state);
    this.notifyTables(key, touchedTables);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  subscribeTables(tables: string[], fn: Listener, year?: number): () => void {
    if (tables.length === 0) return () => {};
    const { key } = this.resolve(tables, year);
    return this.subscribeBookTables([{ tables, ...(year !== undefined ? { year } : {}), key }], fn);
  }

  subscribeBookTables(entries: { tables: string[]; year?: number; key?: string }[], fn: Listener): () => void {
    const keys: string[] = [];
    for (const e of entries) {
      if (e.tables.length === 0) continue;
      const k = e.key ?? this.resolve(e.tables, e.year).key;
      for (const t of e.tables) {
        const tk = this.tKey(k, t);
        let set = this.tableListeners.get(tk);
        if (!set) {
          set = new Set();
          this.tableListeners.set(tk, set);
        }
        set.add(fn);
        keys.push(tk);
      }
    }
    return () => {
      for (const tk of keys) {
        const set = this.tableListeners.get(tk);
        if (!set) continue;
        set.delete(fn);
        if (set.size === 0) this.tableListeners.delete(tk);
      }
    };
  }

  getTablesVersion(tables: string[], year?: number): string {
    if (tables.length === 0) return '';
    const { key } = this.resolve(tables, year);
    return tables.map((t) => this.tableVersions.get(this.tKey(key, t)) ?? 0).join(',');
  }

  getBookTablesVersion(entries: { tables: string[]; year?: number }[]): string {
    return entries
      .map((e) => {
        if (e.tables.length === 0) return '';
        const { key } = this.resolve(e.tables, e.year);
        return `${key}:${e.tables.map((t) => this.tableVersions.get(this.tKey(key, t)) ?? 0).join(',')}`;
      })
      .join('|');
  }

  /** Polling compartido por `(libro, año)`: varios `useTables` sobre el mismo libro comparten 1 timer y 1 `visibilitychange`. */
  watch(tables: string[], opts: WatchOptions = {}): () => void {
    if (tables.length === 0) return () => {};
    const { loc, key, year } = this.resolve(tables, opts.year);
    const entry: WatcherEntry = { tables: [...new Set(tables)], ...(opts.onError ? { onError: opts.onError } : {}) };
    let watcher = this.watchers.get(key);
    if (!watcher) {
      const fire = () => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        const w = this.watchers.get(key);
        if (!w || w.entries.size === 0) return;
        const union = [...new Set([...w.entries].flatMap((x) => x.tables))];
        void this.sync(union, w.year !== null ? { year: w.year } : {}).catch((err: unknown) => {
          const cur = this.watchers.get(key);
          if (!cur) return;
          for (const item of cur.entries) item.onError?.(err);
        });
      };
      const timer = setInterval(fire, REFRESH_MS);
      const onVisible = () => fire();
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
      watcher = { loc, year, entries: new Set(), timer, onVisible };
      this.watchers.set(key, watcher);
    }
    watcher.entries.add(entry);
    return () => {
      const w = this.watchers.get(key);
      if (!w) return;
      w.entries.delete(entry);
      if (w.entries.size === 0) {
        clearInterval(w.timer);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', w.onVisible);
        this.watchers.delete(key);
      }
    };
  }

  /** Registra handlers de cierre/ocultamiento de pestaña para vaciar la cola optimista y evitar perder cambios. */
  installLifecycle(): () => void {
    if (this.lifecycleCleanup) return this.lifecycleCleanup;
    if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
    const onPageHide = () => {
      void this.flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void this.flush();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (this.pendingWrites() > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    this.lifecycleCleanup = () => {
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
      this.lifecycleCleanup = null;
    };
    return this.lifecycleCleanup;
  }

  /** Descarta buffers y timers pendientes (p. ej. al cerrar sesión en equipos compartidos). */
  cancelPending(): void {
    this.generation++;
    for (const buf of this.writeBuffers.values()) {
      if (buf.timer) clearTimeout(buf.timer);
      const err = new Error('Sesión cerrada.');
      for (const w of buf.waiters) w.reject(err);
    }
    this.writeBuffers.clear();
    this.writeInFlight.clear();
    for (const w of this.watchers.values()) {
      clearInterval(w.timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', w.onVisible);
    }
    this.watchers.clear();
    this.bumpActivity();
  }

  dispose(): void {
    this.lifecycleCleanup?.();
    this.cancelPending();
  }

  private record(entry: Omit<SyncLogEntry, 'at' | 'ok'>, p: Promise<unknown>): void {
    p.then(
      () => this.pushLog({ ...entry, at: Date.now(), ok: true }),
      (err: unknown) => this.pushLog({ ...entry, at: Date.now(), ok: false, error: err instanceof Error ? err.message : String(err) }),
    );
  }

  private pushLog(e: SyncLogEntry): void {
    this.log.unshift(e);
    this.log.length = Math.min(this.log.length, 40);
  }

  /** Historial reciente de sincronizaciones y guardados, del más nuevo al más antiguo. */
  history(): SyncLogEntry[] {
    return [...this.log];
  }

  private track<T>(p: Promise<T>): Promise<T> {
    this.busy++;
    this.bumpActivity();
    return p
      .then((v) => {
        this.lastOk = Date.now();
        return v;
      })
      .finally(() => {
        this.busy--;
        this.bumpActivity();
      });
  }

  /** Avisa cuando empieza o termina una solicitud al servidor o cambia la cola de escritura. */
  subscribeActivity(fn: Listener): () => void {
    this.activity.add(fn);
    return () => this.activity.delete(fn);
  }

  /** Cambia con cada inicio o término de una solicitud o escritura en cola (para `useSyncExternalStore`). */
  getActivityVersion(): number {
    return this.activityVersion;
  }

  /** Solicitudes al servidor en curso. */
  pendingRequests(): number {
    return this.busy;
  }

  /** Operaciones optimistas pendientes de confirmar (en buffer + en vuelo). */
  pendingWrites(): number {
    let n = 0;
    for (const buf of this.writeBuffers.values()) n += buf.entries.size;
    for (const fl of this.writeInFlight.values()) n += fl.entries.size;
    return n;
  }

  /** Hora (ms) de la última solicitud que terminó bien; 0 si aún no hay. */
  lastSyncAt(): number {
    return this.lastOk;
  }

  /** Cambia con cada actualización (para `useSyncExternalStore`). */
  getVersion(): number {
    return this.version;
  }

  private hasOverlayFor(key: string, table: string): boolean {
    const fl = this.writeInFlight.get(key);
    if (fl) for (const e of fl.entries.values()) if (e.op.table === table) return true;
    const buf = this.writeBuffers.get(key);
    if (buf) for (const e of buf.entries.values()) if (e.op.table === table) return true;
    return false;
  }

  /** Registros vigentes de una tabla desde la memoria local (incluye overlay optimista). */
  select(table: string, year?: number): Rec[] {
    return this.selectAll(table, year).filter((r) => !isVoided(r));
  }

  /** Como `select`, con lo anulado después del cierre: lo necesita quien une libros, para ocultar el original. */
  selectAll(table: string, year?: number): Rec[] {
    const { key } = this.resolve([table], year);
    const base = this.states.get(key)?.tables[table] ?? {};
    if (!this.hasOverlayFor(key, table)) return Object.values(base);
    const merged: Record<string, Rec> = { ...base };
    const fl = this.writeInFlight.get(key);
    if (fl) {
      for (const e of fl.entries.values()) {
        if (e.op.table !== table) continue;
        if (e.op.op === 'delete') delete merged[e.op.id];
        else if (e.record) merged[e.op.id] = e.record;
      }
    }
    const buf = this.writeBuffers.get(key);
    if (buf) {
      for (const e of buf.entries.values()) {
        if (e.op.table !== table) continue;
        if (e.op.op === 'delete') delete merged[e.op.id];
        else if (e.record) merged[e.op.id] = e.record;
      }
    }
    return Object.values(merged);
  }

  /** Pedida al servidor en esta sesión: un libro cerrado ya no cambia, así que no hace falta volver a pedirla. */
  wasFetched(table: string, year?: number): boolean {
    return this.fetched.has(`${this.resolve([table], year).key}|${table}`);
  }

  /** Año del libro del que sale un registro: el activo si está ahí; si no, el cerrado más reciente que lo tenga. */
  originOf(table: string, id: string): number {
    const active = this.activeYear();
    return this.get(table, id, active) ? active : (this.closedCopy(table, id)?.year ?? active);
  }

  private closedCopy(table: string, id: string): { year: number; rec: Rec } | null {
    const { loc } = this.resolve([table]);
    const active = this.activeYear();
    const years = [...this.states.keys()]
      .filter((k) => k.startsWith(`sync:${loc.book}:`))
      .map((k) => Number(k.split(':')[2]))
      .filter((y) => y < active)
      .sort((a, b) => b - a);
    for (const year of years) {
      const rec = this.states.get(this.key(loc.book, year))?.tables[table]?.[id];
      if (rec) return { year, rec };
    }
    return null;
  }

  /**
   * Cambios sobre algo registrado en un libro cerrado: ese libro no se toca. El cambio se guarda en el activo con
   * el mismo id (`expectedRev: 0`, así dos personas a la vez dan conflicto) y `libro_origen`. Eliminar deja la copia
   * anulada: si solo se borrara, volvería a verse el original.
   */
  private continueClosed(ops: MutateOp[]): MutateOp[] {
    return ops.map((op) => {
      if (!DATED_TABLES.has(op.table) || op.expectedRev === 0) return op;
      const current = this.get(op.table, op.id);
      const closed = this.closedCopy(op.table, op.id);
      if (current) {
        const from = closed?.year ?? current.libro_origen;
        return op.op === 'delete' && from ? { ...op, op: 'upsert', data: { ...current, libro_origen: from, anulada: true } } : op;
      }
      if (!closed) return op;
      const data = op.op === 'delete' ? { ...closed.rec, anulada: true } : op.data;
      return { ...op, op: 'upsert', expectedRev: 0, data: { ...data, libro_origen: closed.year } };
    });
  }

  /** La tabla de ese año llegó alguna vez del servidor: solo entonces una lista vacía significa «no hay». */
  isSynced(table: string, year?: number): boolean {
    const { key } = this.resolve([table], year);
    return this.states.get(key)?.rev[table] !== undefined;
  }

  get(table: string, id: string, year?: number): Rec | undefined {
    const { key } = this.resolve([table], year);
    const k = opKey(table, id);
    const buf = this.writeBuffers.get(key)?.entries.get(k);
    if (buf) return buf.op.op === 'delete' ? undefined : buf.record;
    const fl = this.writeInFlight.get(key)?.entries.get(k);
    if (fl) return fl.op.op === 'delete' ? undefined : fl.record;
    return this.states.get(key)?.tables[table]?.[id];
  }

  /**
   * Carga la caché local (pinta de inmediato) y luego pide el delta al servidor. Con `full`, pide las tablas
   * completas (sinceRev 0) y reemplaza la copia local: «Recargar todo desde la Hoja».
   * En modo delta, agrupa en microtask las solicitudes simultáneas sobre el mismo `(libro, año)`.
   */
  async sync(tables: string[], opts: { year?: number; full?: boolean } = {}): Promise<void> {
    const uniqueTables = [...new Set(tables)];
    if (uniqueTables.length === 0) return;
    const { loc, key, year } = this.resolve(uniqueTables, opts.year);
    await this.ensureLoaded(key);

    if (opts.full) {
      return this.executeSync(loc, key, year, uniqueTables, 0, true);
    }

    // Reutilizar un sync en curso que ya cubra todas las tablas pedidas.
    for (const inf of this.inflightSyncs) {
      if (inf.key === key && uniqueTables.every((t) => inf.tables.has(t))) return inf.promise;
    }

    const state = this.states.get(key) ?? emptyState();
    const freshTables = uniqueTables.filter((t) => (state.rev[t] ?? 0) === 0);
    const deltaTables = uniqueTables.filter((t) => (state.rev[t] ?? 0) > 0);
    const waiters: Promise<void>[] = [];
    if (freshTables.length > 0) waiters.push(this.enqueueSyncGroup(loc, key, year, freshTables, 0));
    if (deltaTables.length > 0) waiters.push(this.enqueueSyncGroup(loc, key, year, deltaTables, sinceRevFor(state, deltaTables)));
    await Promise.all(waiters);
  }

  private enqueueSyncGroup(loc: TableLocation, key: string, year: number | null, tables: string[], sinceRev: number): Promise<void> {
    const bucket = sinceRev === 0 ? 'full' : 'delta';
    const gk = `${key}|${bucket}`;
    let group = this.pendingSyncs.get(gk);
    if (!group) {
      group = { key, loc, year, sinceRev, tables: new Set(), waiters: [] };
      this.pendingSyncs.set(gk, group);
    } else if (bucket === 'delta') {
      group.sinceRev = Math.min(group.sinceRev, sinceRev);
    }
    for (const t of tables) group.tables.add(t);
    return new Promise<void>((resolve, reject) => {
      group!.waiters.push({ tables, resolve, reject });
      if (!this.microtaskScheduled) {
        this.microtaskScheduled = true;
        queueMicrotask(() => this.drainSyncGroups());
      }
    });
  }

  private drainSyncGroups(): void {
    this.microtaskScheduled = false;
    const groups = [...this.pendingSyncs.values()];
    this.pendingSyncs.clear();
    for (const g of groups) {
      const state = this.states.get(g.key) ?? emptyState();
      const tables = [...g.tables];
      const sinceRev = g.sinceRev === 0 ? 0 : sinceRevFor(state, tables);
      const p = this.executeSync(g.loc, g.key, g.year, tables, sinceRev, false);
      for (const w of g.waiters) p.then(w.resolve, w.reject);
    }
  }

  private async executeSync(loc: TableLocation, key: string, year: number | null, tables: string[], sinceRev: number, full: boolean): Promise<void> {
    const flight: InFlightSync = { key, tables: new Set(tables), full, promise: Promise.resolve() };
    const p = (async () => {
      const prev = this.states.get(key);
      if (prev === undefined) {
        const empty = emptyState();
        this.states.set(key, empty);
        this.version++;
      }
      const gen = this.generation;
      const req = this.track(this.api.call<SyncResponse>(loc.service, 'sync', { tables, sinceRev, ...(year !== null ? { year } : {}) }));
      this.record({ kind: 'sync', tables }, req);
      const { data } = await req;
      if (gen !== this.generation) return;
      for (const t of tables) this.fetched.add(`${key}|${t}`);

      const current = this.states.get(key) ?? emptyState();
      const newlySynced = tables.filter((t) => current.rev[t] === undefined);
      if (data.unchanged) {
        const revChanged = tables.some((t) => current.rev[t] !== data.rev);
        if (!revChanged && newlySynced.length === 0) return;
        const next: BookState = { rev: { ...current.rev }, tables: current.tables };
        for (const t of tables) next.rev[t] = data.rev;
        this.states.set(key, next);
        void this.store.set(key, next);
        if (newlySynced.length > 0) {
          this.version++;
          this.notifyTables(key, newlySynced);
        }
        return;
      }

      const next = applySync(current, tables, data);
      const touched = new Set<string>(newlySynced);
      for (const t of tables) {
        if (data.full) {
          touched.add(t);
          continue;
        }
        const ch = data.changes[t];
        if (ch && (ch.upserts.length > 0 || ch.deletes.length > 0)) touched.add(t);
      }
      if (touched.size > 0) this.commit(key, next, touched, true);
      else {
        this.states.set(key, next);
        void this.store.set(key, next);
      }
    })().finally(() => this.inflightSyncs.delete(flight));
    flight.promise = p;
    this.inflightSyncs.add(flight);
    return p;
  }

  /** Solo la caché local, sin red (para pintar al instante). */
  async warm(tables: string[], opts: { year?: number } = {}): Promise<void> {
    if (tables.length === 0) return;
    const { key } = this.resolve(tables, opts.year);
    const had = this.states.has(key);
    await this.ensureLoaded(key);
    if (!had && this.states.has(key)) {
      this.version++;
      this.notifyTables(key, tables);
    }
  }

  /**
   * Mutación optimista en cola con coalescing (0 ms percibidos):
   * - Actualiza el overlay en memoria al instante y notifica solo las tablas afectadas.
   * - Fusiona clics repetidos sobre el mismo `(table, id)` durante `delayMs` (250 ms por defecto).
   * - Encadena `expectedRev` automáticamente si llega otro clic mientras el lote anterior está en vuelo.
   * - Revierte limpiamente solo el lote fallido (y ops dependientes en buffer) ante error o `CONFLICT` (409).
   */
  queueMutate(input: MutateOp[], opts: QueueMutateOptions = {}): Promise<MutateResultItem[]> {
    if (input.length === 0) return Promise.resolve([]);
    const tables = [...new Set(input.map((o) => o.table))];
    const { loc, key, year } = this.resolve(tables, opts.year);
    const ops = year !== null && year === this.activeYear() ? this.continueClosed(input) : input;
    const delayMs = opts.delayMs ?? DEFAULT_QUEUE_DELAY_MS;

    let buf = this.writeBuffers.get(key);
    if (!buf) {
      buf = { key, loc, year, entries: new Map(), timer: null, waiters: new Set() };
      this.writeBuffers.set(key, buf);
    }

    const fl = this.writeInFlight.get(key);
    const waiterKeys = new Set<string>();
    const noopResults: MutateResultItem[] = [];
    const touched = new Set<string>();

    const waiter: QueuedWaiter = {
      resolve: () => {},
      reject: () => {},
      ...(opts.onError ? { onError: opts.onError } : {}),
      keys: waiterKeys,
    };
    const promise = new Promise<MutateResultItem[]>((resolve, reject) => {
      waiter.resolve = resolve;
      waiter.reject = reject;
    });

    for (const op of ops) {
      const k = opKey(op.table, op.id);
      touched.add(op.table);
      const prev = buf.entries.get(k);
      const inFlightSame = !!fl?.entries.has(k);
      const curVisible = this.get(op.table, op.id, year ?? undefined);

      if (!prev) {
        const provisional = buildProvisional(op, curVisible);
        buf.entries.set(k, {
          op,
          ...(provisional ? { record: provisional } : {}),
          dependsOnInFlight: inFlightSame,
          waiters: [waiter],
        });
        waiterKeys.add(k);
        continue;
      }

      // Coalescing dentro del buffer pendiente.
      if (prev.op.op === 'upsert' && op.op === 'delete' && prev.op.expectedRev === 0 && !prev.dependsOnInFlight) {
        // Alta y baja antes de enviar: se cancelan entre sí (0 POST).
        const prevWaiters = prev.waiters;
        buf.entries.delete(k);
        const noop: MutateResultItem = { table: op.table, id: op.id, op: 'delete', status: 'noop', rev: 0 };
        noopResults.push(noop);
        for (const pw of prevWaiters) {
          pw.keys.delete(k);
          if (pw.keys.size === 0) {
            buf.waiters.delete(pw);
            pw.resolve([noop]);
          }
        }
        continue;
      }

      const mergedOp: MutateOp =
        op.op === 'delete'
          ? { table: op.table, op: 'delete', id: op.id, expectedRev: prev.op.expectedRev }
          : { table: op.table, op: 'upsert', id: op.id, expectedRev: prev.op.expectedRev, ...(op.data ? { data: op.data } : {}) };
      const provisional = buildProvisional(mergedOp, curVisible);
      prev.op = mergedOp;
      if (provisional) prev.record = provisional;
      else delete prev.record;
      prev.waiters.push(waiter);
      waiterKeys.add(k);
    }

    if (waiterKeys.size > 0) {
      buf.waiters.add(waiter);
      if (buf.entries.size > 0 && !buf.timer && !fl) {
        buf.timer = setTimeout(() => {
          void this.dispatchBuffer(key);
        }, delayMs);
      }
    } else {
      waiter.resolve(noopResults);
    }

    this.version++;
    this.notifyTables(key, touched);
    this.bumpActivity();
    if (buf.entries.size === 0 && buf.waiters.size === 0) {
      if (buf.timer) clearTimeout(buf.timer);
      this.writeBuffers.delete(key);
    }
    return promise;
  }

  private async dispatchBuffer(key: string): Promise<void> {
    if (this.writeInFlight.has(key)) return;
    const buf = this.writeBuffers.get(key);
    if (!buf || buf.entries.size === 0) {
      if (buf?.timer) clearTimeout(buf.timer);
      this.writeBuffers.delete(key);
      return;
    }
    if (buf.timer) {
      clearTimeout(buf.timer);
      buf.timer = null;
    }
    this.writeBuffers.delete(key);

    const flight: InFlightWrite = {
      key,
      loc: buf.loc,
      year: buf.year,
      entries: buf.entries,
      waiters: buf.waiters,
      promise: Promise.resolve(),
    };
    this.writeInFlight.set(key, flight);
    this.bumpActivity();

    const ops = [...flight.entries.values()].map((e) => e.op);
    const tables = [...new Set(ops.map((o) => o.table))];

    flight.promise = (async () => {
      const gen = this.generation;
      try {
        await this.ensureLoaded(key);
        if (gen !== this.generation) return;
        const req = this.track(this.api.call<{ results: MutateResultItem[] }>(flight.loc.service, 'mutate', { ops, ...(flight.year !== null ? { year: flight.year } : {}) }));
        this.record({ kind: 'mutate', tables, count: ops.length }, req);
        const { data } = await req;
        if (gen !== this.generation) return;
        const confirmed = applyMutation(this.states.get(key) ?? emptyState(), data.results);
        this.writeInFlight.delete(key);
        this.states.set(key, confirmed);
        this.version++;
        void this.store.set(key, confirmed);

        // Encadenar expectedRev de cualquier op pendiente en el siguiente buffer para los mismos registros.
        const nextBuf = this.writeBuffers.get(key);
        const resultByKey = new Map<string, MutateResultItem>();
        for (const r of data.results) {
          const k = opKey(r.table, r.id);
          resultByKey.set(k, r);
          const pending = nextBuf?.entries.get(k);
          if (pending) {
            pending.op.expectedRev = r.rev;
            pending.dependsOnInFlight = false;
            if (pending.record) pending.record = { ...pending.record, rev: r.rev };
          }
        }

        this.notifyTables(key, tables);
        this.bumpActivity();
        for (const w of flight.waiters) {
          w.resolve([...w.keys].map((k) => resultByKey.get(k)).filter((x): x is MutateResultItem => !!x));
        }

        // Si llegaron clics mientras este lote estaba en vuelo, enviar el siguiente de inmediato.
        if (nextBuf && nextBuf.entries.size > 0 && !nextBuf.timer) {
          void this.dispatchBuffer(key);
        }
      } catch (err) {
        if (gen !== this.generation) return;
        this.writeInFlight.delete(key);
        const affectedTables = new Set<string>(tables);
        const cancelledWaiters = new Set<QueuedWaiter>();
        const nextBuf = this.writeBuffers.get(key);
        if (nextBuf) {
          for (const k of flight.entries.keys()) {
            const dep = nextBuf.entries.get(k);
            if (!dep || !dep.dependsOnInFlight) continue;
            affectedTables.add(dep.op.table);
            nextBuf.entries.delete(k);
            for (const w of dep.waiters) {
              w.keys.delete(k);
              cancelledWaiters.add(w);
            }
          }
          if (nextBuf.entries.size === 0 && nextBuf.waiters.size === 0) {
            if (nextBuf.timer) clearTimeout(nextBuf.timer);
            this.writeBuffers.delete(key);
          }
        }

        // Revertir visualmente el lote fallido (y ops dependientes).
        this.version++;
        this.notifyTables(key, affectedTables);
        this.bumpActivity();

        if (err instanceof ApiError && err.code === 'CONFLICT') {
          await this.sync(tables, flight.year !== null ? { year: flight.year } : {}).catch(() => {});
        }
        for (const w of flight.waiters) {
          w.onError?.(err);
          w.reject(err);
        }
        for (const w of cancelledWaiters) {
          if (flight.waiters.has(w)) continue;
          nextBuf?.waiters.delete(w);
          w.onError?.(err);
          w.reject(err);
        }
        const remaining = this.writeBuffers.get(key);
        if (remaining && remaining.entries.size > 0 && !remaining.timer) {
          void this.dispatchBuffer(key);
        }
      }
    })();

    await flight.promise;
  }

  private async flushKey(key: string): Promise<void> {
    while (this.writeBuffers.has(key) || this.writeInFlight.has(key)) {
      const fl = this.writeInFlight.get(key);
      if (fl) {
        await fl.promise;
        continue;
      }
      await this.dispatchBuffer(key);
    }
  }

  /** Envía inmediatamente todas las escrituras optimistas pendientes en todos los libros. */
  async flush(): Promise<void> {
    const keys = [...new Set([...this.writeBuffers.keys(), ...this.writeInFlight.keys()])];
    await Promise.all(keys.map((k) => this.flushKey(k)));
  }

  async mutate(input: MutateOp[], opts: { year?: number } = {}): Promise<MutateResultItem[]> {
    const tables = [...new Set(input.map((o) => o.table))];
    const { loc, key, year } = this.resolve(tables, opts.year);
    await this.ensureLoaded(key);
    // Respetar el orden si hay cambios optimistas pendientes sobre el mismo libro.
    if (this.writeBuffers.has(key) || this.writeInFlight.has(key)) {
      await this.flushKey(key);
    }
    const ops = year !== null && year === this.activeYear() ? this.continueClosed(input) : input;
    try {
      const gen = this.generation;
      const req = this.track(this.api.call<{ results: MutateResultItem[] }>(loc.service, 'mutate', { ops, ...(year !== null ? { year } : {}) }));
      this.record({ kind: 'mutate', tables, count: ops.length }, req);
      const { data } = await req;
      if (gen !== this.generation) return data.results;
      this.commit(key, applyMutation(this.states.get(key) ?? emptyState(), data.results), tables, true);
      return data.results;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFLICT') await this.sync(tables, opts).catch(() => {});
      throw err;
    }
  }

  /** Incorpora registros devueltos por acciones propias (p. ej. `files.upload`, `leave.resolve`). */
  absorb(table: string, records: Rec[], year?: number): void {
    const { key } = this.resolve([table], year);
    this.commit(key, applyMutation(this.states.get(key) ?? emptyState(), records.map((r) => ({ table, id: r.id, op: 'upsert', status: 'applied', rev: r.rev, record: r }))), [table], true);
  }
}
