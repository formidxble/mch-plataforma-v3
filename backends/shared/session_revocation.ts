/**
 * Revocación inmediata de JWT mediante `session_ver` (docs/05 §1).
 *
 * Lee un mapa compacto `{ [userId]: minSessionVer }` desde `CacheService` (TTL 120 s).
 * - Si un usuario está inactivo o eliminado, su versión mínima es `Number.MAX_SAFE_INTEGER`.
 * - Cuando `API_CORE` modifica `users`, invalida la caché local (`invalidateSessionVerCache`) para
 *   que la revocación sea inmediata en `API_CORE`; en los demás servicios tarda máximo 120 s
 *   si tienen `DB_CORE_ID` configurado.
 */
import { bookPropertyKey, type HeadlessSchema } from './schema';
import type { CacheStore, CellValue, PropertyStore, SheetsApi } from './types';
import { columnRange, quoteSheet } from './a1';

export const SESSION_VER_CACHE_KEY = 'mch:sver_map';
export const SESSION_VER_TTL_SECONDS = 120;
const REVOKED_VER = Number.MAX_SAFE_INTEGER;

function cell(row: CellValue[] | undefined, idx = 0): CellValue {
  return row?.[idx] ?? '';
}

export function invalidateSessionVerCache(cache: CacheStore): void {
  cache.remove(SESSION_VER_CACHE_KEY);
}

export function makeMinSessionVer(
  deps: { sheets: SheetsApi; cache: CacheStore; props: PropertyStore },
  schema: HeadlessSchema,
): (sub: string) => number | null {
  let memo: Record<string, number> | null = null;
  const coreBook = schema.books.DB_CORE;
  const usersTable = coreBook?.tables.users;

  const loadMap = (): Record<string, number> | null => {
    if (memo) return memo;
    const cached = deps.cache.get(SESSION_VER_CACHE_KEY);
    if (cached) {
      try {
        memo = JSON.parse(cached) as Record<string, number>;
        return memo;
      } catch {
        /* caché corrupta: se relee */
      }
    }
    if (!coreBook || !usersTable) return null;
    const coreId = deps.props.get(bookPropertyKey(coreBook, undefined));
    if (!coreId) return null;

    const idCol = usersTable.col.id;
    const statusCol = usersTable.col.status;
    const delCol = usersTable.col.deleted_at;
    if (idCol === undefined || statusCol === undefined || delCol === undefined) return null;

    const ranges = [
      columnRange('users', idCol),
      columnRange('users', statusCol),
      columnRange('users', delCol),
      ...usersTable.payloadColumns.map((c) => columnRange('users', usersTable.col[c]!)),
    ];

    let parts;
    try {
      parts = deps.sheets.batchGet(coreId, ranges);
    } catch {
      return null;
    }

    const ids = parts[0]?.values ?? [];
    const statuses = parts[1]?.values ?? [];
    const dels = parts[2]?.values ?? [];
    const payloadParts = parts.slice(3).map((p) => p.values ?? []);
    const map: Record<string, number> = {};

    for (let r = 1; r < ids.length; r++) {
      const id = String(cell(ids[r]));
      if (!id) continue;
      const status = String(cell(statuses[r]));
      const del = cell(dels[r]);
      if (del !== '' || status !== 'active') {
        map[id] = REVOKED_VER;
        continue;
      }
      const json = payloadParts.map((col) => String(cell(col[r]))).join('');
      let ver = 0;
      if (json) {
        try {
          const parsed = JSON.parse(json) as Record<string, unknown>;
          const n = Number(parsed.session_ver ?? 0);
          if (Number.isFinite(n) && n > 0) ver = Math.trunc(n);
        } catch {
          ver = 0;
        }
      }
      map[id] = ver;
    }

    // No llamar a `quoteSheet` sin necesidad; mantenemos import usado en caso de diagnóstico futuro.
    void quoteSheet;
    try {
      deps.cache.put(SESSION_VER_CACHE_KEY, JSON.stringify(map), SESSION_VER_TTL_SECONDS);
    } catch {
      /* si excede límite de caché, igual sirve el mapa en memoria de esta ejecución */
    }
    memo = map;
    return map;
  };

  return (sub: string) => {
    const map = loadMap();
    if (!map) return null;
    return Object.prototype.hasOwnProperty.call(map, sub) ? (map[sub] ?? null) : null;
  };
}
