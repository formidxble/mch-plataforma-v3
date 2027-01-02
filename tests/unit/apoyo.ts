/** Sesiones y solicitudes para probar las reglas de API_LIBRO y API_CORE con la configuración real de cada servicio. */
import { randomUUID } from 'node:crypto';
import { coreService } from '../../backends/api-core/src/service';
import { lectorCursos } from '../../backends/api-libro/src/nomina';
import { libroService } from '../../backends/api-libro/src/service';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import type { HeadlessRecord } from '../../backends/shared/sheets_engine';
import { TEST_SECRET, type SimEnv } from './simulator';

export const sesion = (sub: string, role: Role, courses: string[] = [], extra: string[] = []): SessionInput => ({
  sub,
  email: `${sub}@example.cl`,
  role,
  perms: effectivePerms(role, extra, []),
  courses: courseScope(role, courses),
  replacesUserId: null,
  sessionVer: 0,
});

const noUsado = () => {
  throw new Error('No se usa en esta prueba');
};

/** `nomina`: API_LIBRO contrasta el curso vigente en DB_CORE, como en producción (exige sembrar `students`). */
export function cliente(env: SimEnv, service: 'API_CORE' | 'API_LIBRO', { nomina = false } = {}) {
  const cfg = service === 'API_CORE' ? coreService({ tokenInfo: noUsado, drive: () => env.drive, mail: noUsado, azar: () => randomUUID() + randomUUID() }) : libroService({ drive: () => env.drive, http: noUsado, mail: noUsado, ...(nomina ? { cursos: lectorCursos(() => env, env.schema) } : {}) });
  const router = () => createRouter({ service, version: 'prueba', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...cfg });
  const post = (u: SessionInput, action: string, payload: Record<string, unknown> = {}) =>
    router().handlePost(JSON.stringify({ action, token: signJwt(u, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload }));
  const sync = (u: SessionInput, table: string, sinceRev = 0) => {
    const r = post(u, 'sync', { tables: [table], sinceRev });
    if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
    const d = r.data as { rev: number; full: boolean; changes: Record<string, { upserts: HeadlessRecord[]; deletes: string[] }> };
    return { rev: d.rev, full: d.full, filas: d.changes[table]?.upserts ?? [], eliminados: d.changes[table]?.deletes ?? [] };
  };
  const guardar = (u: SessionInput, table: string, id: string, expectedRev: number, data: Record<string, unknown>) => post(u, 'mutate', { ops: [{ table, op: 'upsert', id, expectedRev, data }] });
  const eliminar = (u: SessionInput, table: string, id: string, expectedRev: number) => post(u, 'mutate', { ops: [{ table, op: 'delete', id, expectedRev }] });
  return { post, sync, guardar, eliminar };
}

export const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
export const rev = (r: unknown) => (r as ApiSuccess).rev as number;
