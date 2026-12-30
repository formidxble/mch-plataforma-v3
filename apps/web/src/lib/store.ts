/**
 * Caché efímera de sesión (docs/05 §1): `IndexedDB` en el navegador, memoria en pruebas.
 * Se borra completa en `logout` y al expirar la sesión.
 */
export interface KvStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  getMany?(keys: string[]): Promise<Record<string, unknown>>;
  setMany?(entries: Record<string, unknown>): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryStore implements KvStore {
  private readonly m = new Map<string, unknown>();
  async get<T>(key: string): Promise<T | undefined> {
    return structuredClone(this.m.get(key)) as T | undefined;
  }
  async set(key: string, value: unknown): Promise<void> {
    this.m.set(key, structuredClone(value));
  }
  async getMany(keys: string[]): Promise<Record<string, unknown>> {
    const out: Record<string, unknown> = {};
    for (const k of keys) {
      if (this.m.has(k)) out[k] = structuredClone(this.m.get(k));
    }
    return out;
  }
  async setMany(entries: Record<string, unknown>): Promise<void> {
    for (const [k, v] of Object.entries(entries)) await this.set(k, v);
  }
  async clear(): Promise<void> {
    this.m.clear();
  }
  get size(): number {
    return this.m.size;
  }
}

const DB_NAME = 'mch-plataforma';
const STORE = 'kv';

export class IdbStore implements KvStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.db;
  }

  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  }

  get<T>(key: string): Promise<T | undefined> {
    return this.tx<T | undefined>('readonly', (s) => s.get(key));
  }
  async set(key: string, value: unknown): Promise<void> {
    await this.tx('readwrite', (s) => s.put(value, key));
  }
  async getMany(keys: string[]): Promise<Record<string, unknown>> {
    if (keys.length === 0) return {};
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const s = tx.objectStore(STORE);
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        const req = s.get(k);
        req.onsuccess = () => {
          if (req.result !== undefined) out[k] = req.result;
        };
      }
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transacción IndexedDB abortada.'));
    });
  }
  async setMany(entries: Record<string, unknown>): Promise<void> {
    const list = Object.entries(entries);
    if (list.length === 0) return;
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const s = tx.objectStore(STORE);
      for (const [k, v] of list) s.put(v, k);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transacción IndexedDB abortada.'));
    });
  }
  async clear(): Promise<void> {
    await this.tx('readwrite', (s) => s.clear());
  }
}

/** IndexedDB si existe (puede faltar en navegación privada antigua); si no, memoria. */
export function browserStore(): KvStore {
  return typeof indexedDB !== 'undefined' ? new IdbStore() : new MemoryStore();
}
