/**
 * «Ver como» del Libro: quién es la persona que se mira y qué podría leer. Aplica a la copia local de UTP las mismas
 * políticas de lectura que usa el servidor (`coreRecordFilter`, `libroRecordFilter`), así la vista previa no se
 * desajusta cuando cambia una regla. Solo quita datos: nunca muestra algo que UTP no haya recibido ya (apuntes privados
 * del docente y contenido reservado no llegan a UTP, así que tampoco aparecen aquí).
 */
import { coreAuthorize, coreRecordFilter } from '../../../../backends/api-core/src/policy';
import { libroAuthorize, libroRecordFilter } from '../../../../backends/api-libro/src/policy';
import type { SessionClaims } from '../../../../backends/shared/jwt_auth';
import type { AccessContext } from '../../../../backends/shared/router';
import type { RecordFilter } from '../../../../backends/shared/sheets_engine';
import { ApiError } from './api';
import type { SessionUser } from './session';
import { locateTable, type Rec, type SyncClient } from './sync';

export const AVISO_VISTA = 'Está en la vista previa del docente: aquí no se guarda nada.';
const soloMirar = () => new ApiError('VISTA_PREVIA', AVISO_VISTA);

/** Tablas que hacen falta para decidir si otra se puede leer. */
const DEPENDE: Record<string, string[]> = { agreements: ['student_events'], student_health: ['students'] };
const conDependencias = (tables: string[]) => [...new Set(tables.flatMap((t) => [t, ...(DEPENDE[t] ?? [])]))];

function claimsDe(u: SessionUser, cursosPorAnio: unknown, year: number | undefined, activeYear: number): SessionClaims {
  const antes = year !== undefined && year < activeYear ? (cursosPorAnio as Record<string, string[]> | undefined)?.[String(year)] : undefined;
  // Los cursos de un año cerrado son un dato interno: si no se recibieron, se usan los actuales.
  return { sub: u.id, email: u.email, role: u.role, perms: u.perms, courses: antes ?? u.courses, ...(u.readCourses && !antes ? { readCourses: u.readCourses } : {}), replacesUserId: u.replacesUserId, sessionVer: 0, iss: '', iat: 0, exp: 0 };
}

/** Lo que `u` recibiría de una tabla. `lee` entrega las otras tablas que la regla necesite consultar. */
export function filtrarPara(claims: SessionClaims, table: string, rows: Rec[], lee: (table: string) => Rec[]): Rec[] {
  const core = locateTable(table).service === 'API_CORE';
  const pedido = { action: 'sync', tables: [table] } as unknown as AccessContext;
  if (!(core ? coreAuthorize : libroAuthorize)(claims, pedido)) return [];
  const mapas = new Map<string, Map<string, Rec>>();
  const current = ((t: string) => {
    if (!mapas.has(t)) mapas.set(t, new Map(lee(t).map((r) => [r.id, r])));
    return mapas.get(t)!;
  }) as unknown as AccessContext['current'];
  const filtro: RecordFilter = core ? coreRecordFilter(claims, current) : libroRecordFilter(claims, current);
  return rows.flatMap((r) => (filtro(table, r as never) as Rec | null | undefined) ?? []);
}

/** El mismo cliente de datos, leído con los ojos de `u` y sin poder escribir. */
export function syncPara(sync: SyncClient, u: SessionUser, cursosPorAnio: unknown, activeYear: number): SyncClient {
  const cache = new Map<string, { bases: Rec[][]; out: Rec[] }>();
  const claims = (year?: number) => claimsDe(u, cursosPorAnio, year, activeYear);
  const propio = (table: string) => ['API_CORE', 'API_LIBRO'].includes(locateTable(table).service);
  const ver = (modo: 'select' | 'selectAll') => (table: string, year?: number): Rec[] => {
    const base = sync[modo](table, year);
    if (!propio(table)) return base;
    const k = `${modo}|${table}|${year ?? ''}`;
    // `select` entrega la misma referencia mientras la tabla no cambie: el resultado filtrado también.
    const bases = [base, ...(DEPENDE[table] ?? []).map((t) => sync.select(t, year))];
    const hit = cache.get(k);
    if (hit && hit.bases.every((b, i) => b === bases[i])) return hit.out;
    const out = filtrarPara(claims(year), table, base, (t) => sync.select(t, year));
    cache.set(k, { bases, out });
    return out;
  };
  const cambios: Partial<SyncClient> = {
    select: ver('select'),
    selectAll: ver('selectAll'),
    get: (table, id, year) => {
      const r = sync.get(table, id, year);
      return r && propio(table) ? filtrarPara(claims(year), table, [r], (t) => sync.select(t, year))[0] : r;
    },
    sync: (tables, opts) => sync.sync(conDependencias(tables), opts),
    warm: (tables, opts) => sync.warm(conDependencias(tables), opts),
    watch: (tables, opts) => sync.watch(conDependencias(tables), opts),
    subscribeTables: (tables, fn, year) => sync.subscribeTables(conDependencias(tables), fn, year),
    getTablesVersion: (tables, year) => sync.getTablesVersion(conDependencias(tables), year),
    mutate: () => Promise.reject(soloMirar()),
    queueMutate: (_ops, opts) => {
      const err = soloMirar();
      opts?.onError?.(err);
      return Promise.reject(err);
    },
    absorb: () => {},
  };
  return new Proxy(sync, {
    get(target, prop) {
      const propia = cambios[prop as keyof SyncClient];
      if (propia) return propia;
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

/** Del servidor solo se piden lecturas; un año cerrado llega con los permisos de UTP y se filtra igual que lo demás. */
export async function llamarPara(call: () => Promise<unknown>, action: string, u: SessionUser, cursosPorAnio: unknown, activeYear: number): Promise<unknown> {
  if (action === 'files.get') return call();
  if (action !== 'archive.read') throw soloMirar();
  const res = (await call()) as { year: number; tables: Record<string, Rec[]> };
  const c = claimsDe(u, cursosPorAnio, res.year, activeYear);
  return { ...res, tables: Object.fromEntries(Object.entries(res.tables).map(([t, rows]) => [t, filtrarPara(c, t, rows, (x) => res.tables[x] ?? [])])) };
}
