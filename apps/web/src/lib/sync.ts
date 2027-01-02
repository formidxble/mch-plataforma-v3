/**
 * Cliente de sincronización incremental (docs/01, docs/03 §2.2):
 * - Pinta desde la caché local (`IndexedDB`) y pide solo el delta con `sync({ sinceRev })`.
 * - Suscripción granular por `(libro, año, tabla)` para no recalcular pantallas ajenas.
 * - Coalescing de `sync` en microtask y polling compartido por libro (`watch`).
 * - Cola optimista (`queueMutate`) con overlay provisional (0 ms percibidos), coalescing de clics
 *   repetidos, encadenamiento de `expectedRev` y rollback limpio ante `CONFLICT` (409).
 * - Un error de red no revierte nada: el cambio queda en cola (también tras recargar) y se reintenta solo.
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
      // Respuesta más antigua que lo ya sincronizado: no aporta nada.
      if (res.rev < (state.rev[t] ?? 0)) continue;
      const ch = res.changes[t];
      if (res.full) {
        const fresh: Record<string, Rec> = {};
        for (const r of ch?.upserts ?? []) fresh[r.id] = r;
        // Lo confirmado por una escritura posterior a esta lectura se conserva.
        for (const r of Object.values(state.tables[t] ?? {})) if (r.rev > res.rev) fresh[r.id] = r;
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
  for (const t of tables) next.rev[t] = Math.max(res.rev, state.rev[t] ?? 0);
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

/**
 * Aplica el resultado de `mutate` sin mover el `rev` de sincronización (otros cambios pueden faltar).
 * Una confirmación atrasada no pisa lo que ya llegó por `sync` con una revisión igual o posterior.
 */
export function applyMutation(state: BookState, results: MutateResultItem[]): BookState {
  const next: BookState = { rev: { ...state.rev }, tables: { ...state.tables } };
  for (const r of results) {
    if (r.rev <= (state.rev[r.table] ?? 0)) continue;
    // Mientras ambas referencias coinciden, la tabla todavía pertenece al estado anterior.
    if (next.tables[r.table] === state.tables[r.table]) next.tables[r.table] = { ...state.tables[r.table] };
    const tbl = next.tables[r.table]!;
    if (r.rev < (tbl[r.id]?.rev ?? 0)) continue;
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
  /** La sincronización periódica volvió a funcionar. */
  onOk?: () => void;
}

const DEFAULT_QUEUE_DELAY_MS = 250;
/** Espera entre reintentos de una escritura sin respuesta (la última se repite). */
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000, 30_000, 60_000];
const REFRESH_MS = 120_000;
/** Cooldown para evitar ráfagas de `sync` al alternar pestañas rápidamente. */
const VISIBILITY_COOLDOWN_MS = 15_000;
/**
 * Al abrir una pantalla no se vuelve a pedir lo que llegó hace menos de esto. Una pantalla abierta ya espera hasta
 * `REFRESH_MS` por los cambios ajenos; «Actualizar» y los guardados no usan este margen.
 */
export const OPEN_FRESH_MS = 30_000;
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

/** Cambios que se guardan o se rechazan juntos: comparten alguna llamada a `queueMutate`. */
interface WriteUnit {
  entries: Map<string, QueuedOpEntry>;
  waiters: Set<QueuedWaiter>;
}

/** Filas de una tabla en la caché local, con la revisión hasta la que están completas. */
interface StoredTable {
  rev: number;
  rows: Record<string, Rec>;
}

/** Las filas guardadas con `base` siguen vigentes hasta `rev`. */
interface StoredRev {
  base: number;
  rev: number;
}

/** Cambio pendiente guardado en la caché local para recuperarlo tras recargar la página. */
interface StoredUnit {
  year: number | null;
  ops: MutateOp[];
}

interface InFlightWrite {
  key: string;
  loc: TableLocation;
  year: number | null;
  entries: Map<string, QueuedOpEntry>;
  waiters: Set<QueuedWaiter>;
  promise: Promise<void>;
  /** Error de red del último intento; `null` mientras no falle. */
  stalled: unknown;
  /** Adelanta el próximo reintento. */
  wake: (() => void) | null;
  onStall: Set<(err: unknown) => void>;
}

interface WatcherEntry {
  onOk?: () => void;
  tables: string[];
  onError?: (err: unknown) => void;
}

interface BookWatcher {
  loc: TableLocation;
  year: number | null;
  entries: Set<WatcherEntry>;
  timer: ReturnType<typeof setInterval>;
  onVisible: () => void;
  lastFire: number;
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

/** Fallas en que el servidor no llegó a procesar el cambio (o no se sabe): se reintenta sin revertir. */
function isRetryable(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'UPSTREAM_ERROR' || err.code === 'RATE_LIMIT');
}

/** Agrupa entradas que comparten alguna llamada: un intercambio A+B nunca se envía a medias. */
function unitsOf(entries: Map<string, QueuedOpEntry>): WriteUnit[] {
  const units: WriteUnit[] = [];
  for (const [k, e] of entries) {
    const linked = units.filter((u) => e.waiters.some((w) => u.waiters.has(w)));
    const unit = linked[0] ?? { entries: new Map<string, QueuedOpEntry>(), waiters: new Set<QueuedWaiter>() };
    if (linked.length === 0) units.push(unit);
    for (const other of linked.slice(1)) {
      for (const [ok, oe] of other.entries) unit.entries.set(ok, oe);
      for (const w of other.waiters) unit.waiters.add(w);
      units.splice(units.indexOf(other), 1);
    }
    unit.entries.set(k, e);
    for (const w of e.waiters) unit.waiters.add(w);
  }
  return units;
}

const NOT_CONTENT = new Set<string>([...SYSTEM_COPY_FIELDS, 'id', 'rev']);

/** Igualdad de contenido sin depender del orden de los campos; vacío, nulo y ausente equivalen. */
function sameValue(a: unknown, b: unknown): boolean {
  const empty = (v: unknown) => v === undefined || v === null || v === '';
  if (empty(a) || empty(b)) return empty(a) && empty(b);
  if (typeof a !== 'object' || typeof b !== 'object') return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return false;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => sameValue(x[k], y[k]));
}

export interface Precarga {
  tables: string[];
  year?: number;
  data: SyncResponse;
}

export class SyncClient {
  private readonly states = new Map<string, BookState>();
  /** Tablas (`<libro>|<tabla>`) leídas de IndexedDB, o leyéndose. */
  private readonly loadedTables = new Map<string, Promise<void>>();
  /** Las que ya terminaron de leerse. */
  private readonly readyTables = new Set<string>();
  /** Revisión con que están guardadas las filas de cada tabla. */
  private readonly storedRevs = new Map<string, number>();
  private readonly legacyLoaded = new Map<string, Promise<BookState | undefined>>();
  private readonly selectCache = new Map<string, Rec[]>();
  private readonly selectAllCache = new Map<string, Rec[]>();
  private readonly inflightSyncs = new Set<InFlightSync>();
  private readonly pendingSyncs = new Map<string, PendingSyncGroup>();
  private microtaskScheduled = false;
  /** Tablas (`<libro>|<tabla>`) que ya respondieron en esta sesión. */
  private readonly fetched = new Set<string>();
  /** Hasta cuándo se da por al día cada tabla que llegó junto con el ingreso. */
  private readonly sembradas = new Map<string, number>();
  /** Cuándo se pidió la última respuesta recibida de cada tabla (`<libro>|<tabla>`). */
  private readonly askedAt = new Map<string, number>();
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
  private closed = false;
  /** Revisiones que avanzaron por cambios propios: un formulario abierto antes sigue siendo válido. */
  private readonly ownRevs = new Map<string, Map<number, number>>();
  /** Revisión en que se confirmó cada eliminación propia, para que una lectura anterior no la reviva. */
  private readonly ownDeletes = new Map<string, number>();
  private queueRestored = false;
  /** Aviso (una vez por corte) de que hay cambios esperando conexión. */
  onStalled: ((err: unknown) => void) | null = null;

  constructor(
    private readonly api: ApiClient,
    private readonly store: KvStore,
    private readonly activeYear: () => number,
    /** Dueño de la cola guardada; sin él, la cola vive solo en memoria. */
    private readonly queueOwner?: string,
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

  private revStoreKey(key: string, table: string): string {
    return `${key}:r:${table}`;
  }

  private tableStoreKey(key: string, table: string): string {
    return `${key}:t:${table}`;
  }

  private async readMany(keys: string[]): Promise<Record<string, unknown>> {
    if (keys.length === 0) return {};
    if (this.store.getMany) return this.store.getMany(keys);
    const out: Record<string, unknown> = {};
    const vals = await Promise.all(keys.map((k) => this.store.get(k)));
    keys.forEach((k, i) => {
      if (vals[i] !== undefined) out[k] = vals[i];
    });
    return out;
  }

  /**
   * Guarda por tabla las filas junto con su revisión (`{ rev, rows }`): si fueran por separado, otra pestaña podría
   * dejar filas antiguas con una revisión nueva y el delta siguiente nunca traería las que faltan.
   * Si solo avanzó la revisión basta la nota `{ base, rev }`, que vale mientras las filas guardadas sean las de `base`.
   */
  private persist(key: string, state: BookState, tables: Iterable<string>, changed: ReadonlySet<string>): void {
    if (this.closed) return;
    const entries: Record<string, unknown> = {};
    for (const t of tables) {
      const rev = state.rev[t];
      if (rev === undefined) continue; // nunca sincronizada: no hay copia completa que guardar
      const base = this.storedRevs.get(this.tKey(key, t));
      if (!changed.has(t) && base === rev) continue;
      if (!changed.has(t) && base !== undefined) entries[this.revStoreKey(key, t)] = { base, rev } satisfies StoredRev;
      else {
        entries[this.tableStoreKey(key, t)] = { rev, rows: state.tables[t] ?? {} } satisfies StoredTable;
        this.storedRevs.set(this.tKey(key, t), rev);
      }
    }
    const keys = Object.keys(entries);
    if (keys.length === 0) return;
    if (this.store.setMany) {
      void this.store.setMany(entries).catch(() => {});
      return;
    }
    for (const k of keys) void this.store.set(k, entries[k]).catch(() => {});
  }

  private invalidateSelect(key: string, touchedTables?: Iterable<string>): void {
    if (touchedTables) {
      for (const t of touchedTables) {
        const tk = this.tKey(key, t);
        this.selectCache.delete(tk);
        this.selectAllCache.delete(tk);
      }
      return;
    }
    const prefix = `${key}|`;
    for (const tk of this.selectCache.keys()) if (tk.startsWith(prefix)) this.selectCache.delete(tk);
    for (const tk of this.selectAllCache.keys()) if (tk.startsWith(prefix)) this.selectAllCache.delete(tk);
  }

  private loadLegacy(key: string): Promise<BookState | undefined> {
    let p = this.legacyLoaded.get(key);
    if (!p) {
      p = this.store.get<BookState>(key).catch(() => undefined);
      this.legacyLoaded.set(key, p);
    }
    return p;
  }

  /**
   * Lee de IndexedDB solo las tablas pedidas (una transacción) y espera las que ya se estén leyendo. Una tabla que no
   * se pudo leer queda sin revisión, así que se pide completa.
   */
  private async ensureTablesLoaded(key: string, tables: string[]): Promise<void> {
    const unique = [...new Set(tables)];
    const missing = unique.filter((t) => !this.loadedTables.has(this.tKey(key, t)));
    if (missing.length > 0) {
      const load = this.loadTables(key, missing);
      for (const t of missing) this.loadedTables.set(this.tKey(key, t), load);
    }
    await Promise.all(unique.map((t) => this.loadedTables.get(this.tKey(key, t))));
  }

  private async loadTables(key: string, tables: string[]): Promise<void> {
    const gen = this.generation;
    const got = await this.readMany(tables.flatMap((t) => [this.tableStoreKey(key, t), this.revStoreKey(key, t)])).catch(() => ({}) as Record<string, unknown>);
    // Compatibilidad con la caché anterior, guardada completa bajo una sola clave `sync:<libro>[:<año>]`.
    const legacy = tables.some((t) => !got[this.tableStoreKey(key, t)]) ? await this.loadLegacy(key) : undefined;
    if (this.closed || gen !== this.generation) {
      for (const t of tables) this.loadedTables.delete(this.tKey(key, t));
      return;
    }
    // Desde aquí, sin esperas: otra carga o una respuesta del servidor puede haber cambiado el estado entretanto.
    const current = this.states.get(key) ?? emptyState();
    const next: BookState = { rev: { ...current.rev }, tables: { ...current.tables } };
    const hydrated: string[] = [];
    for (const t of tables) {
      const tk = this.tKey(key, t);
      this.readyTables.add(tk);
      if (t in current.tables || current.rev[t] !== undefined) continue;
      const stored = got[this.tableStoreKey(key, t)] as StoredTable | undefined;
      if (stored) {
        const note = got[this.revStoreKey(key, t)] as StoredRev | undefined;
        next.tables[t] = stored.rows;
        next.rev[t] = note?.base === stored.rev ? Math.max(note.rev, stored.rev) : stored.rev;
        this.storedRevs.set(tk, stored.rev);
      } else if (legacy?.tables[t] && legacy.rev[t] !== undefined) {
        next.tables[t] = legacy.tables[t];
        next.rev[t] = legacy.rev[t];
      } else continue;
      hydrated.push(t);
    }
    if (hydrated.length === 0) return;
    this.states.set(key, next);
    this.version++;
    this.notifyTables(key, hydrated);
  }

  private bumpActivity(): void {
    this.activityVersion++;
    for (const l of this.activity) l();
  }

  private notifyTables(key: string, touchedTables?: Iterable<string>): void {
    this.invalidateSelect(key, touchedTables);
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
    const entry: WatcherEntry = { tables: [...new Set(tables)], ...(opts.onError ? { onError: opts.onError } : {}), ...(opts.onOk ? { onOk: opts.onOk } : {}) };
    let watcher = this.watchers.get(key);
    if (!watcher) {
      const fire = (fromVisibility = false) => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        const w = this.watchers.get(key);
        if (!w || w.entries.size === 0) return;
        const now = Date.now();
        if (fromVisibility && now - w.lastFire < VISIBILITY_COOLDOWN_MS) return;
        w.lastFire = now;
        const union = [...new Set([...w.entries].flatMap((x) => x.tables))];
        void this.sync(union, w.year !== null ? { year: w.year } : {}).then(
          () => {
            for (const item of this.watchers.get(key)?.entries ?? []) item.onOk?.();
          },
          (err: unknown) => {
            for (const item of this.watchers.get(key)?.entries ?? []) item.onError?.(err);
          },
        );
      };
      const timer = setInterval(() => fire(false), REFRESH_MS);
      const onVisible = () => fire(true);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
      watcher = { loc, year, entries: new Set(), timer, onVisible, lastFire: Date.now() };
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

  /**
   * Vacía la cola al ocultar o cerrar la pestaña y al recuperar la conexión. Al cerrar, el envío es de mejor
   * esfuerzo: el navegador puede cortarlo, por eso además se avisa antes de salir y la cola queda guardada.
   */
  installLifecycle(): () => void {
    this.closed = false;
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
    const onOnline = () => this.retryNow();
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    this.lifecycleCleanup = () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
      this.lifecycleCleanup = null;
    };
    return this.lifecycleCleanup;
  }

  /** Descarta buffers y timers pendientes (p. ej. al cerrar sesión en equipos compartidos). */
  cancelPending(): void {
    this.closed = true;
    const groups = [...this.pendingSyncs.values()];
    this.pendingSyncs.clear();
    for (const g of groups) for (const w of g.waiters) w.resolve();
    this.dropWrites(new Error('Sesión cerrada.'));
    for (const w of this.watchers.values()) {
      clearInterval(w.timer);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', w.onVisible);
    }
    this.watchers.clear();
    this.bumpActivity();
  }

  /** Rechaza todo lo pendiente, incluido lo que está en vuelo: ninguna promesa queda sin respuesta. */
  private dropWrites(err: Error): void {
    this.generation++;
    const lots = [...this.writeBuffers.values(), ...this.writeInFlight.values()];
    for (const buf of this.writeBuffers.values()) if (buf.timer) clearTimeout(buf.timer);
    const flights = [...this.writeInFlight.values()];
    this.writeBuffers.clear();
    this.writeInFlight.clear();
    for (const fl of flights) {
      fl.wake?.();
      for (const fn of fl.onStall) fn(err);
    }
    for (const lot of lots) for (const w of lot.waiters) w.reject(err);
  }

  /** «Descartar» en el pie del menú: olvida los cambios sin guardar y vuelve a mostrar lo que tiene el servidor. */
  discardPending(): void {
    const keys = [...new Set([...this.writeBuffers.keys(), ...this.writeInFlight.keys()])];
    this.dropWrites(new Error('Cambios descartados.'));
    this.saveQueue();
    this.version++;
    for (const k of keys) this.notifyTables(k);
    this.bumpActivity();
  }

  /** Cambios que no se han podido enviar por falta de conexión, con el último error. */
  stalledWrites(): { count: number; error: unknown } | null {
    const fl = [...this.writeInFlight.values()].find((f) => f.stalled !== null);
    return fl ? { count: this.pendingWrites(), error: fl.stalled } : null;
  }

  /** Reintenta de inmediato lo que espera conexión. */
  retryNow(): void {
    for (const fl of this.writeInFlight.values()) fl.wake?.();
  }

  private queueStoreKey(): string {
    return `cola:${this.queueOwner}`;
  }

  /** Guarda la cola en la caché local (se borra completa en `logout`, como el resto). */
  private saveQueue(): void {
    if (this.closed || !this.queueOwner || !this.queueRestored) return;
    const stored: StoredUnit[] = [];
    for (const lot of [...this.writeInFlight.values(), ...this.writeBuffers.values()]) {
      for (const u of unitsOf(lot.entries)) stored.push({ year: lot.year, ops: [...u.entries.values()].map((e) => e.op) });
    }
    void this.store.set(this.queueStoreKey(), stored).catch(() => {});
  }

  /** Vuelve a encolar lo que quedó sin enviar al recargar la página. Devuelve cuántos cambios recuperó. */
  async restoreQueue(onError?: (err: unknown) => void): Promise<number> {
    if (!this.queueOwner || this.queueRestored) return 0;
    const gen = this.generation;
    let count = 0;
    const stored = await this.store.get<StoredUnit[]>(this.queueStoreKey()).catch(() => undefined);
    if (gen !== this.generation) return 0;
    for (const u of stored ?? []) {
      const year = u.year ?? undefined;
      const opTables = [...new Set(u.ops.map((o) => o.table))];
      await this.ensureTablesLoaded(this.resolve(opTables, year).key, opTables);
      if (gen !== this.generation) return 0;
      count += u.ops.length;
      this.queueMutate(u.ops, { ...(year !== undefined ? { year } : {}), ...(onError ? { onError } : {}) }).catch(() => {});
    }
    this.queueRestored = true;
    this.saveQueue();
    return count;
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

  /** Registros vigentes de una tabla desde la memoria local (incluye overlay optimista; referencia estable). */
  select(table: string, year?: number): Rec[] {
    const { key } = this.resolve([table], year);
    const tk = this.tKey(key, table);
    const cached = this.selectCache.get(tk);
    if (cached) return cached;
    const all = this.selectAll(table, year);
    const out = all.filter((r) => !isVoided(r));
    this.selectCache.set(tk, out);
    return out;
  }

  /** Como `select`, con lo anulado después del cierre: lo necesita quien une libros, para ocultar el original. */
  selectAll(table: string, year?: number): Rec[] {
    const { key } = this.resolve([table], year);
    const tk = this.tKey(key, table);
    const cached = this.selectAllCache.get(tk);
    if (cached) return cached;
    const base = this.states.get(key)?.tables[table] ?? {};
    let out: Rec[];
    if (!this.hasOverlayFor(key, table)) {
      out = Object.values(base);
    } else {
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
      out = Object.values(merged);
    }
    this.selectAllCache.set(tk, out);
    return out;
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
   * Con `maxAgeMs`, omite las tablas recibidas hace menos de ese tiempo.
   */
  async sync(tables: string[], opts: { year?: number; full?: boolean; maxAgeMs?: number } = {}): Promise<void> {
    if (tables.length === 0) return;
    const { loc, key, year } = this.resolve(tables, opts.year);
    const now = Date.now();
    const uniqueTables = [...new Set(tables)].filter((t) => {
      if (opts.full) return true;
      const tk = this.tKey(key, t);
      if ((this.sembradas.get(tk) ?? 0) >= now) return false;
      return !opts.maxAgeMs || (this.askedAt.get(tk) ?? -Infinity) <= now - opts.maxAgeMs;
    });
    if (uniqueTables.length === 0) return;
    const gen = this.generation;
    await this.ensureTablesLoaded(key, uniqueTables);
    if (this.closed || gen !== this.generation) return;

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

  /** Datos que el servidor mandó junto con el ingreso: se pintan de inmediato y no se vuelven a pedir por unos segundos. */
  sembrar(precarga: Precarga[], vigencia = 20_000): void {
    for (const p of precarga) {
      const { key } = this.resolve(p.tables, p.year);
      const next = applySync(this.states.get(key) ?? emptyState(), p.tables, p.data);
      this.states.set(key, next);
      this.version++;
      for (const t of p.tables) {
        const tk = this.tKey(key, t);
        // Llegó completa del servidor: la copia guardada en el equipo es anterior y no hace falta leerla.
        this.loadedTables.set(tk, Promise.resolve());
        this.readyTables.add(tk);
        this.fetched.add(tk);
        this.sembradas.set(tk, Date.now() + vigencia);
      }
      this.persist(key, next, p.tables, new Set(p.tables));
      this.notifyTables(key, p.tables);
    }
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
    if (this.closed) {
      const groups = [...this.pendingSyncs.values()];
      this.pendingSyncs.clear();
      for (const g of groups) for (const w of g.waiters) w.resolve();
      return;
    }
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
      const askedAt = Date.now();
      const req = this.track(this.api.call<SyncResponse>(loc.service, 'sync', { tables, sinceRev, ...(year !== null ? { year } : {}) }));
      this.record({ kind: 'sync', tables }, req);
      const { data } = await req;
      if (gen !== this.generation) return;
      for (const t of tables) {
        this.fetched.add(`${key}|${t}`);
        this.askedAt.set(this.tKey(key, t), askedAt);
      }

      const current = this.states.get(key) ?? emptyState();
      const newlySynced = tables.filter((t) => current.rev[t] === undefined);
      if (data.unchanged) {
        const revChanged = tables.some((t) => current.rev[t] !== data.rev);
        if (!revChanged && newlySynced.length === 0) return;
        const next: BookState = { rev: { ...current.rev }, tables: current.tables };
        for (const t of tables) next.rev[t] = data.rev;
        this.states.set(key, next);
        this.persist(key, next, tables, new Set());
        if (newlySynced.length > 0) {
          this.version++;
          this.notifyTables(key, newlySynced);
        }
        return;
      }

      const next = applySync(current, tables, this.withoutOwnDeletes(key, tables, data));
      const revChanged = tables.some((t) => next.rev[t] !== current.rev[t]);
      const dataChanged = new Set<string>();
      for (const t of tables) {
        if (data.full) {
          dataChanged.add(t);
          continue;
        }
        const ch = data.changes[t];
        if (ch && (ch.upserts.length > 0 || ch.deletes.length > 0)) dataChanged.add(t);
      }
      const touched = new Set<string>([...newlySynced, ...dataChanged]);
      if (touched.size > 0) {
        this.states.set(key, next);
        this.version++;
        this.persist(key, next, tables, dataChanged);
        this.notifyTables(key, touched);
      } else if (revChanged) {
        this.states.set(key, next);
        this.persist(key, next, tables, new Set());
      }
    })().finally(() => this.inflightSyncs.delete(flight));
    flight.promise = p;
    this.inflightSyncs.add(flight);
    return p;
  }

  /** Una lectura iniciada antes de una eliminación propia todavía trae el registro: se descarta. */
  private withoutOwnDeletes(key: string, tables: string[], res: SyncResponse): SyncResponse {
    if (this.ownDeletes.size === 0) return res;
    const changes = { ...res.changes };
    for (const t of tables) {
      const ch = changes[t];
      if (ch) changes[t] = { ...ch, upserts: ch.upserts.filter((r) => r.rev >= (this.ownDeletes.get(`${key}|${opKey(t, r.id)}`) ?? 0)) };
    }
    return { ...res, changes };
  }

  /** Lectura posterior a un conflicto: no reutiliza una que ya estuviera en curso, que puede ser anterior. */
  private async resync(loc: TableLocation, key: string, year: number | null, tables: string[]): Promise<boolean> {
    try {
      await this.executeSync(loc, key, year, tables, sinceRevFor(this.states.get(key) ?? emptyState(), tables), false);
      return true;
    } catch {
      return false;
    }
  }

  /** Aplica y recuerda el resultado de una escritura propia. */
  private confirm(key: string, ops: MutateOp[], results: MutateResultItem[]): void {
    const expected = new Map(ops.map((o) => [opKey(o.table, o.id), o.expectedRev]));
    for (const r of results) {
      const k = opKey(r.table, r.id);
      this.advance(key, k, expected.get(k), r.rev);
      if (r.op === 'delete') this.ownDeletes.set(`${key}|${k}`, r.rev);
      else this.ownDeletes.delete(`${key}|${k}`);
    }
    const next = applyMutation(this.states.get(key) ?? emptyState(), results);
    const dirtyTables = new Set(results.filter((r) => r.status === 'applied').map((r) => r.table));
    this.states.set(key, next);
    this.invalidateSelect(key, dirtyTables);
    this.version++;
    this.persist(key, next, dirtyTables, dirtyTables);
  }

  private advance(key: string, k: string, from: number | undefined, to: number): void {
    if (from === undefined || to <= from) return;
    const id = `${key}|${k}`;
    const chain = this.ownRevs.get(id) ?? new Map<number, number>();
    chain.set(from, to);
    this.ownRevs.set(id, chain);
  }

  /** Lleva `expectedRev` hasta la última revisión propia. Un cambio ajeno intermedio sigue dando `409`. */
  private withOwnRev(key: string, op: MutateOp): MutateOp {
    const chain = this.ownRevs.get(`${key}|${opKey(op.table, op.id)}`);
    let rev = op.expectedRev;
    for (let next = chain?.get(rev); next !== undefined; next = chain?.get(rev)) rev = next;
    return rev === op.expectedRev ? op : { ...op, expectedRev: rev };
  }

  /**
   * Tras un conflicto y con los datos al día: si el servidor ya tiene exactamente lo pedido (p. ej. el primer envío
   * se aplicó y se perdió la respuesta), el cambio está hecho y no hay nada que avisar.
   */
  private alreadyDone(key: string, ops: MutateOp[]): MutateResultItem[] | null {
    const out: MutateResultItem[] = [];
    for (const op of ops) {
      const cur = this.states.get(key)?.tables[op.table]?.[op.id];
      if (op.op === 'delete') {
        if (cur) return null;
        out.push({ table: op.table, id: op.id, op: 'delete', status: 'noop', rev: op.expectedRev });
        continue;
      }
      const content = Object.keys(op.data ?? {}).some((f) => !NOT_CONTENT.has(f));
      if (!cur || !content || !Object.entries(op.data ?? {}).every(([f, v]) => NOT_CONTENT.has(f) || sameValue(v, cur[f]))) return null;
      out.push({ table: op.table, id: op.id, op: 'upsert', status: 'applied', rev: cur.rev, record: cur });
    }
    return out;
  }

  /** Solo la caché local, sin red (para pintar al instante). */
  async warm(tables: string[], opts: { year?: number } = {}): Promise<void> {
    if (tables.length === 0) return;
    await this.ensureTablesLoaded(this.resolve(tables, opts.year).key, tables);
  }

  /**
   * Mutación optimista en cola con coalescing (0 ms percibidos):
   * - Actualiza el overlay en memoria al instante y notifica solo las tablas afectadas.
   * - Fusiona clics repetidos sobre el mismo `(table, id)` durante `delayMs` (250 ms por defecto).
   * - Encadena `expectedRev` automáticamente si llega otro clic mientras el lote anterior está en vuelo.
   * - Ante `CONFLICT` (409) u otro rechazo revierte solo la llamada afectada, completa, y lo que dependía de ella.
   * - Ante un corte de red conserva el cambio y lo reintenta.
   */
  queueMutate(input: MutateOp[], opts: QueueMutateOptions = {}): Promise<MutateResultItem[]> {
    if (this.closed) return Promise.reject(new Error('Sesión cerrada.'));
    if (input.length === 0) return Promise.resolve([]);
    const tables = [...new Set(input.map((o) => o.table))];
    const { loc, key, year } = this.resolve(tables, opts.year);
    const ops = (year !== null && year === this.activeYear() ? this.continueClosed(input) : input).map((o) => this.withOwnRev(key, o));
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
    this.saveQueue();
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
      stalled: null,
      wake: null,
      onStall: new Set(),
    };
    this.writeInFlight.set(key, flight);
    this.bumpActivity();
    flight.promise = this.runFlight(flight);
    await flight.promise;
  }

  private send(loc: TableLocation, year: number | null, ops: MutateOp[]): Promise<{ data: { results: MutateResultItem[] } }> {
    const req = this.track(this.api.call<{ results: MutateResultItem[] }>(loc.service, 'mutate', { ops, ...(year !== null ? { year } : {}) }));
    this.record({ kind: 'mutate', tables: [...new Set(ops.map((o) => o.table))], count: ops.length }, req);
    return req;
  }

  private async runFlight(flight: InFlightWrite): Promise<void> {
    const { key, loc, year } = flight;
    const gen = this.generation;
    const lots: WriteUnit[][] = [unitsOf(flight.entries)];
    let attempt = 0;
    const flightTables = [...new Set([...flight.entries.values()].map((e) => e.op.table))];
    await this.ensureTablesLoaded(key, flightTables).catch(() => {});
    while (lots.length > 0) {
      if (gen !== this.generation) return;
      const lot = lots.shift()!;
      const ops = lot.flatMap((u) => [...u.entries.values()].map((e) => e.op));
      try {
        const { data } = await this.send(loc, year, ops);
        if (gen !== this.generation) return;
        attempt = 0;
        flight.stalled = null;
        this.settle(flight, lot, ops, data.results);
      } catch (err) {
        if (gen !== this.generation) return;
        if (isRetryable(err)) {
          lots.unshift(lot);
          await this.stall(flight, err, attempt++);
          continue;
        }
        attempt = 0;
        flight.stalled = null;
        let rest = lot;
        let bad = lot.length === 1 ? lot : [];
        if (err instanceof ApiError && err.code === 'CONFLICT') {
          const fresh = await this.resync(loc, key, year, [...new Set(ops.map((o) => o.table))]);
          if (gen !== this.generation) return;
          const conflicts = Array.isArray(err.details?.conflicts) ? (err.details.conflicts as { table: string; id: string }[]) : [];
          const keys = new Set(conflicts.map((c) => opKey(c.table, c.id)));
          if (keys.size > 0) bad = lot.filter((u) => [...u.entries.keys()].some((k) => keys.has(k)));
          for (const u of fresh ? bad : []) {
            const own = [...u.entries.values()].map((e) => e.op);
            const done = this.alreadyDone(key, own);
            if (!done) continue;
            this.settle(flight, [u], own, done);
            bad = bad.filter((x) => x !== u);
            rest = rest.filter((x) => x !== u);
          }
        }
        this.fail(flight, bad, err);
        rest = rest.filter((u) => !bad.includes(u));
        // Si el servidor no dijo cuál falló, se envía cada cambio por separado: uno malo no arrastra al resto.
        if (rest.length === lot.length) lots.unshift(...rest.map((u) => [u]));
        else if (rest.length > 0) lots.unshift(rest);
      }
    }
    this.writeInFlight.delete(key);
    this.saveQueue();
    this.bumpActivity();
    // Si llegaron clics mientras este lote estaba en vuelo, enviar el siguiente de inmediato.
    const next = this.writeBuffers.get(key);
    if (next && next.entries.size > 0 && !next.timer) void this.dispatchBuffer(key);
  }

  /** Espera antes de reintentar; vuelve antes si regresa la conexión o alguien pide guardar ya. */
  private stall(flight: InFlightWrite, err: unknown, attempt: number): Promise<void> {
    const first = flight.stalled === null;
    flight.stalled = err;
    for (const fn of [...flight.onStall]) fn(err);
    flight.onStall.clear();
    if (first) this.onStalled?.(err);
    this.bumpActivity();
    return new Promise((resolve) => {
      const wake = () => {
        clearTimeout(timer);
        flight.wake = null;
        resolve();
      };
      const timer = setTimeout(wake, RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
      flight.wake = wake;
    });
  }

  private settle(flight: InFlightWrite, units: WriteUnit[], ops: MutateOp[], results: MutateResultItem[]): void {
    this.confirm(flight.key, ops, results);
    // Encadenar expectedRev de cualquier op pendiente en el siguiente buffer para los mismos registros.
    const nextBuf = this.writeBuffers.get(flight.key);
    const byKey = new Map(results.map((r) => [opKey(r.table, r.id), r]));
    for (const [k, r] of byKey) {
      const pending = nextBuf?.entries.get(k);
      if (!pending) continue;
      pending.op = { ...pending.op, expectedRev: r.rev };
      pending.dependsOnInFlight = false;
      if (pending.record) pending.record = { ...pending.record, rev: r.rev };
    }
    this.release(flight, units);
    this.notifyTables(flight.key, new Set(ops.map((o) => o.table)));
    this.bumpActivity();
    for (const u of units) for (const w of u.waiters) w.resolve([...w.keys].map((k) => byKey.get(k)).filter((x): x is MutateResultItem => !!x));
  }

  /** Revierte las unidades rechazadas y, completas, las que esperaban en el buffer y dependían de ellas. */
  private fail(flight: InFlightWrite, units: WriteUnit[], err: unknown): void {
    if (units.length === 0) return;
    const failedKeys = new Set(units.flatMap((u) => [...u.entries.keys()]));
    const touched = new Set(units.flatMap((u) => [...u.entries.values()].map((e) => e.op.table)));
    const rejected = new Set(units.flatMap((u) => [...u.waiters]));
    this.release(flight, units);
    const buf = this.writeBuffers.get(flight.key);
    if (buf) {
      for (const u of unitsOf(buf.entries)) {
        if (![...u.entries].some(([k, e]) => e.dependsOnInFlight && failedKeys.has(k))) continue;
        for (const [k, e] of u.entries) {
          buf.entries.delete(k);
          touched.add(e.op.table);
        }
        for (const w of u.waiters) {
          buf.waiters.delete(w);
          rejected.add(w);
        }
      }
      if (buf.entries.size === 0) {
        if (buf.timer) clearTimeout(buf.timer);
        this.writeBuffers.delete(flight.key);
      }
    }
    this.version++;
    this.notifyTables(flight.key, touched);
    this.bumpActivity();
    for (const w of rejected) {
      w.onError?.(err);
      w.reject(err);
    }
  }

  private release(flight: InFlightWrite, units: WriteUnit[]): void {
    for (const u of units) {
      for (const k of u.entries.keys()) flight.entries.delete(k);
      for (const w of u.waiters) flight.waiters.delete(w);
    }
    this.saveQueue();
  }

  /** Vacía la cola de un libro. Con `failFast`, un corte de red se informa en vez de esperar la reconexión. */
  private async flushKey(key: string, failFast = false): Promise<void> {
    while (this.writeBuffers.has(key) || this.writeInFlight.has(key)) {
      const fl = this.writeInFlight.get(key);
      if (!fl) {
        void this.dispatchBuffer(key);
        continue;
      }
      const stalled = failFast ? new Promise<never>((_, reject) => fl.onStall.add(reject)) : null;
      fl.wake?.();
      await (stalled ? Promise.race([fl.promise, stalled]) : fl.promise);
    }
  }

  /** Envía inmediatamente todas las escrituras optimistas pendientes en todos los libros. */
  async flush(): Promise<void> {
    const keys = [...new Set([...this.writeBuffers.keys(), ...this.writeInFlight.keys()])];
    await Promise.all(keys.map((k) => this.flushKey(k)));
  }

  async mutate(input: MutateOp[], opts: { year?: number } = {}): Promise<MutateResultItem[]> {
    if (this.closed) throw new Error('Sesión cerrada.');
    const tables = [...new Set(input.map((o) => o.table))];
    const { loc, key, year } = this.resolve(tables, opts.year);
    const gen = this.generation;
    await this.ensureTablesLoaded(key, tables);
    // Respetar el orden si hay cambios optimistas pendientes sobre el mismo libro.
    await this.flushKey(key, true);
    if (gen !== this.generation) throw new Error('Sesión cerrada.');
    const ops = (year !== null && year === this.activeYear() ? this.continueClosed(input) : input).map((o) => this.withOwnRev(key, o));
    try {
      const { data } = await this.send(loc, year, ops);
      if (gen !== this.generation) return data.results;
      this.confirm(key, ops, data.results);
      this.notifyTables(key, tables);
      return data.results;
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'CONFLICT' || gen !== this.generation) throw err;
      if (!(await this.resync(loc, key, year, tables)) || gen !== this.generation) throw err;
      const done = this.alreadyDone(key, ops);
      if (done) return done;
      // Ya se avisó: guardar de nuevo desde el mismo formulario parte de la revisión vigente.
      for (const op of ops) {
        const cur = this.states.get(key)?.tables[op.table]?.[op.id];
        if (cur) this.advance(key, opKey(op.table, op.id), op.expectedRev, cur.rev);
      }
      throw err;
    }
  }

  /** Incorpora registros devueltos por acciones propias (p. ej. `files.upload`, `leave.resolve`). */
  absorb(table: string, records: Rec[], year?: number): void {
    if (this.closed) return;
    const { key } = this.resolve([table], year);
    const gen = this.generation;
    const apply = () => {
      if (this.closed || gen !== this.generation) return;
      const next = applyMutation(this.states.get(key) ?? emptyState(), records.map((r) => ({ table, id: r.id, op: 'upsert', status: 'applied', rev: r.rev, record: r })));
      this.states.set(key, next);
      this.version++;
      this.persist(key, next, [table], new Set([table]));
      this.notifyTables(key, [table]);
    };
    // Con la tabla aún sin leer, incorporar el registro antes la dejaría guardada solo con él.
    if (this.readyTables.has(this.tKey(key, table))) apply();
    else void this.ensureTablesLoaded(key, [table]).then(apply);
  }
}
