/**
 * Revocación de JWT mediante `session_ver` (docs/05 §1).
 *
 * Lee un mapa compacto `{ [userId]: minSessionVer }` desde `CacheService` (TTL 120 s).
 * - Si un usuario está inactivo o eliminado, su versión mínima es `Number.MAX_SAFE_INTEGER`.
 * - En `API_CORE` es inmediata: el motor invalida el mapa en cada escritura de `users`.
 * - `API_LIBRO` y `API_MATERIAL` tienen su propia caché y leen `DB_CORE` si tienen `DB_CORE_ID`: allí tarda como
 *   máximo 120 s. Sin esa propiedad no se comprueba (lo informa `admin.diagnostico` en `sessionCheck`).
 * - Si `DB_CORE` no responde se usa el último mapa conocido; si no hay ninguno, la solicitud se rechaza.
 */
import { bookPropertyKey, type HeadlessSchema } from './schema';
import type { CacheStore, CellValue, PropertyStore, SheetsApi } from './types';
import { columnRange } from './a1';
import { ApiError } from './errors';

export const SESSION_VER_CACHE_KEY = 'mch:sver_map';
export const SESSION_VER_TTL_SECONDS = 120;
/** Último mapa leído, para seguir comprobando si `DB_CORE` falla un momento. */
const LAST_KNOWN_KEY = 'mch:sver_last';
const LAST_KNOWN_TTL_SECONDS = 6 * 60 * 60;
/** Cambia con cada escritura de `users`: una lectura que empezó antes no se guarda en caché. */
const GENERATION_KEY = 'mch:sver_gen';
const REVOKED_VER = Number.MAX_SAFE_INTEGER;

function cell(row: CellValue[] | undefined, idx = 0): CellValue {
  return row?.[idx] ?? '';
}

export function invalidateSessionVerCache(cache: CacheStore): void {
  cache.put(GENERATION_KEY, `${Date.now()}-${Math.random()}`, LAST_KNOWN_TTL_SECONDS);
  cache.remove(SESSION_VER_CACHE_KEY);
  cache.remove(LAST_KNOWN_KEY);
}

export function makeMinSessionVer(
  deps: { sheets: SheetsApi; cache: CacheStore; props: PropertyStore },
  schema: HeadlessSchema,
): (sub: string) => number | null {
  const coreBook = schema.books.DB_CORE;
  const usersTable = coreBook?.tables.users;
  const loadMap = (): Record<string, number> | null => {
    const cached = deps.cache.get(SESSION_VER_CACHE_KEY);
    if (cached) {
      try {
        return JSON.parse(cached) as Record<string, number>;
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

    const generation = deps.cache.get(GENERATION_KEY);
    let parts;
    try {
      parts = deps.sheets.batchGet(coreId, ranges);
    } catch {
      const last = deps.cache.get(LAST_KNOWN_KEY);
      if (last) return JSON.parse(last) as Record<string, number>;
      throw new ApiError('UPSTREAM_ERROR', 'No se pudo comprobar su sesión. Intente de nuevo en unos segundos.');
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
      // Evita `JSON.parse()` cuando el usuario ni siquiera tiene `session_ver` en su payload.
      if (json && json.includes('session_ver')) {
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

    if (deps.cache.get(GENERATION_KEY) !== generation) return map;
    try {
      deps.cache.put(SESSION_VER_CACHE_KEY, JSON.stringify(map), SESSION_VER_TTL_SECONDS);
      deps.cache.put(LAST_KNOWN_KEY, JSON.stringify(map), LAST_KNOWN_TTL_SECONDS);
    } catch {
      /* si excede límite de caché, igual se devuelve el mapa recién leído */
    }
    return map;
  };

  return (sub: string) => {
    const map = loadMap();
    if (!map) return null;
    return Object.prototype.hasOwnProperty.call(map, sub) ? (map[sub] ?? null) : null;
  };
}
