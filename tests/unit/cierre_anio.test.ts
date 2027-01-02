/**
 * Cierre de año (docs/03 §2.7) en los 3 servicios reales, cada uno con sus propias propiedades: cortes en cada punto,
 * reanudación, año calendario, bitácora del año siguiente, consulta del año cerrado, reapertura del mismo día y
 * comparación y restauración de respaldos. Todos los datos son ficticios.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { hasClosedYear, reopenPlan, type Diag } from '../../apps/web/src/lib/cierre';
import { coreService } from '../../backends/api-core/src/service';
import { libroService } from '../../backends/api-libro/src/service';
import { materialService } from '../../backends/api-material/src/service';
import { checkReopenYear, compareBackupSnapshot, reopenYear, restoreBackupIsolated, santiagoDay, verifyReopenServices, type BackupSnapshot, type ReopenCheck } from '../../backends/shared/admin';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { resolveActiveYear } from '../../backends/shared/school_year';
import { loadSchema, type ServiceName } from '../../backends/shared/schema';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import rawSchema from '../../schemas/headless-tables.json' with { type: 'json' };
import { bootstrapService, copyAudit, createServiceEnvs, createSimEnv, FakeMail, SERVICES, TEST_SECRET, type SimEnv } from './simulator';

const DOMINGO = Date.UTC(2026, 11, 27, 14, 0, 0); // 27-12-2026, 11:00 en Chile
const ENERO = Date.UTC(2027, 0, 1, 12, 0, 0);
const BACKUPS = 'carpeta_respaldos_001';
let envs: Record<ServiceName, SimEnv>;

const session = (sub: string, role: Role, courses: string[] = [], extra: Partial<SessionInput> = {}): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, [], []), courses: courseScope(role, courses), replacesUserId: null, sessionVer: 0, ...extra });
const ADMIN = session('usr_admin', 'admin');

function router(s: ServiceName) {
  const env = envs[s];
  const mail = () => new FakeMail();
  const drive = () => env.drive;
  const http = () => ({ request: () => ({ status: 200, body: '{}' }) });
  const cfg = s === 'API_CORE' ? coreService({ tokenInfo: () => ({ fetch: () => ({}) as never }), drive, mail }) : s === 'API_LIBRO' ? libroService({ drive, http, mail }) : materialService({ drive, http });
  return createRouter({ service: s, version: 'prueba', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...cfg });
}
function post(s: ServiceName, action: string, payload: Record<string, unknown> = {}, user: SessionInput = ADMIN) {
  const env = envs[s];
  const token = signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return router(s).handlePost(JSON.stringify({ action, token, payload }));
}
const data = <T = Record<string, unknown>>(r: unknown) => (r as ApiSuccess).data as T;
const error = (r: unknown) => (r as { error?: { code: string; message: string } }).error;
const code = (r: unknown) => error(r)?.code ?? 'OK';
const cerrar = (s: ServiceName, year = 2026) => post(s, 'admin.closeYear', { year, confirm: `CERRAR ${year}` });
const diag = (s: ServiceName) => data<{ activeYear: number; activeYearSet: boolean; yearly: Record<string, Record<string, string>>; audits: Record<string, boolean>; closing: unknown }>(post(s, 'admin.diagnostico'));
const props = (s: ServiceName) => Object.fromEntries(envs[s].props.map);

function book(s: ServiceName, key: string, year?: number): HeadlessBook {
  const def = envs[s].schema.books[key]!;
  return new HeadlessBook(def, envs[s].props.get(year ? `${key}_${year}_ID` : `${key}_ID`)!, envs[s], envs[s].schema.engine);
}
function seed(s: ServiceName, key: string, table: string, records: Record<string, unknown>[], year?: number) {
  book(s, key, year).mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
}
const respaldos = (s: ServiceName) => envs[s].drive.listChildren(BACKUPS).map((f) => f.name).filter((n) => n.startsWith(`respaldo_${s}_`));
const libros = (title: string) => [...envs.API_CORE.sheets.books.values()].filter((b) => b.title === title).length;
const EVENTO = { student_id: 'stu_1', course_id: 'crs_1a', date: '2026-05-04', area: 'docente', kind: 'anotacion', author_id: 'usr_doc', confidentiality: 'normal' };

beforeEach(() => {
  envs = createServiceEnvs(2026, DOMINGO);
  for (const s of SERVICES) {
    envs[s].props.set('ACTIVE_YEAR', '2026');
    envs[s].props.set('BACKUP_FOLDER_ID', BACKUPS);
  }
  seed('API_LIBRO', 'DB_LIBRO', 'student_events', [{ id: 'sev_1', ...EVENTO }], 2026);
});

describe('admin.closeYear: reglas', () => {
  it('cierra los 3 servicios en cualquier orden y repetirlo no cambia nada', () => {
    for (const s of ['API_LIBRO', 'API_MATERIAL', 'API_CORE'] as const) expect(data(cerrar(s))).toMatchObject({ closedYear: 2026, activeYear: 2027, alreadyClosed: false });
    expect(diag('API_LIBRO')).toMatchObject({ activeYear: 2027, activeYearSet: true, yearly: { DB_LIBRO: { 2026: 'congelado', 2027: 'abierto', 2028: 'falta' } }, closing: null });
    const antes = SERVICES.map(props);
    const archivos = envs.API_CORE.drive.files.size;
    for (const s of SERVICES) expect(data(cerrar(s))).toMatchObject({ alreadyClosed: true, activeYear: 2027 });
    expect(SERVICES.map(props)).toEqual(antes);
    expect(envs.API_CORE.drive.files.size).toBe(archivos);
    const op = (date: string) => ({ ops: [{ table: 'student_events', op: 'upsert', id: `sev_${date.slice(0, 4)}`, expectedRev: 0, data: { ...EVENTO, date } }] });
    expect(code(post('API_LIBRO', 'mutate', { year: 2026, ...op('2026-12-28') }))).toBe('READONLY_ARCHIVE');
    expect(code(post('API_LIBRO', 'mutate', op('2027-03-04')))).toBe('OK');
  });

  it('no deja cerrar 2027 el 27-12-2026, ni un año que no sea el activo', () => {
    for (const s of SERVICES) cerrar(s);
    const antes = SERVICES.map(props);
    for (const s of SERVICES) {
      const r = cerrar(s, 2027);
      expect(code(r)).toBe('VALIDATION_ERROR');
      expect(error(r)!.message).toContain('todavía no comienza');
      expect(code(cerrar(s, 2025))).toBe('VALIDATION_ERROR');
    }
    expect(SERVICES.map(props)).toEqual(antes);
    expect(code(post('API_CORE', 'admin.closeYear', { year: 2026, confirm: 'CERRAR 2026' }, session('usr_utp', 'directivo_utp')))).toBe('FORBIDDEN');
    // El 31-12 a las 23:30 en Chile sigue siendo 2026.
    for (const s of SERVICES) envs[s].clock.t = Date.UTC(2027, 0, 1, 2, 30);
    expect(code(cerrar('API_CORE', 2027))).toBe('VALIDATION_ERROR');
  });

  it('si falta algo, falla con un mensaje claro y sin cambiar nada', () => {
    const intacto = (s: ServiceName, falla: string) => {
      const antes = props(s);
      const libros = envs[s].sheets.books.size;
      const archivos = envs[s].drive.files.size;
      const r = cerrar(s);
      expect(error(r)!.message).toContain(falla);
      expect(error(r)!.message).toContain('No se cambió nada');
      expect([props(s), envs[s].sheets.books.size, envs[s].drive.files.size]).toEqual([antes, libros, archivos]);
      expect(code(post('API_LIBRO', 'mutate', { year: 2026, ops: [{ table: 'student_events', op: 'upsert', id: `sev_${falla.length}`, expectedRev: 0, data: EVENTO }] }))).toBe('OK');
    };
    envs.API_LIBRO.props.map.delete('BACKUP_FOLDER_ID');
    intacto('API_LIBRO', 'BACKUP_FOLDER_ID');
    envs.API_LIBRO.props.set('BACKUP_FOLDER_ID', BACKUPS);
    const list = envs.API_LIBRO.drive.listChildren;
    envs.API_LIBRO.drive.listChildren = () => {
      throw new Error('404');
    };
    intacto('API_LIBRO', 'carpeta de respaldos');
    envs.API_LIBRO.drive.listChildren = list;
    const id = envs.API_CORE.props.get('DB_GESTION_2026_ID')!;
    envs.API_CORE.props.map.delete('DB_GESTION_2026_ID');
    intacto('API_CORE', 'DB_GESTION_2026_ID');
    envs.API_CORE.props.set('DB_GESTION_2026_ID', id);
    expect(code(cerrar('API_CORE'))).toBe('OK');
  });

  it('el respaldo de cierre trae los datos completos y la retención diaria nunca lo borra', () => {
    const { backupFileId } = data<{ backupFileId: string }>(cerrar('API_LIBRO'));
    const snap = JSON.parse(envs.API_LIBRO.drive.text(backupFileId)) as { year: number; books: Record<string, Record<string, unknown[][]>> };
    expect(snap.year).toBe(2026);
    expect(snap.books.DB_LIBRO!.student_events![1]![0]).toBe('sev_1');
    envs.API_LIBRO.clock.t += 60 * 86_400_000;
    expect(code(post('API_LIBRO', 'admin.backup'))).toBe('OK');
    expect(envs.API_LIBRO.drive.files.get(backupFileId)!.trashed).toBe(false);
  });
});

describe('admin.closeYear: cortes y reanudación', () => {
  /** Lanza `boom` en la escritura número `n` contando propiedades, Sheets y Drive: recorre todos los puntos de corte. */
  function cortarEn(s: ServiceName, n: number): { hecho: () => boolean; restaurar: () => void } {
    const env = envs[s];
    let left = n;
    let cortado = false;
    const orig: [Record<string, unknown>, string, unknown][] = [];
    const wrap = (obj: object, name: string, before: boolean) => {
      const o = obj as Record<string, unknown>;
      const fn = o[name] as (...a: unknown[]) => unknown;
      orig.push([o, name, Object.prototype.hasOwnProperty.call(o, name) ? fn : undefined]);
      o[name] = function (this: unknown, ...a: unknown[]) {
        // Terminada la ejecución por el límite de tiempo, ni siquiera el `finally` alcanza a escribir.
        if (cortado) throw new Error('ejecución terminada');
        if (before && --left === 0) {
          cortado = true;
          throw new Error('Exceeded maximum execution time');
        }
        const out = fn.apply(obj, a);
        if (!before && --left === 0) {
          cortado = true;
          throw new Error('Exceeded maximum execution time');
        }
        return out;
      };
    };
    // Mitad de los cortes ocurre antes de escribir y mitad justo después (respuesta perdida).
    const before = n % 2 === 0;
    wrap(env.props, 'set', before);
    for (const m of ['createSpreadsheet', 'batchUpdate', 'append']) wrap(env.sheets, m, before);
    for (const m of ['createTextFile', 'setParents']) wrap(env.drive, m, before);
    return {
      hecho: () => cortado,
      restaurar: () => {
        for (const [o, name, fn] of orig) {
          if (fn === undefined) delete o[name];
          else o[name] = fn;
        }
      },
    };
  }

  for (const s of ['API_CORE', 'API_LIBRO', 'API_MATERIAL'] as const) {
    it(`${s}: tras un corte en cualquier escritura, repetir termina bien, con un solo libro y sin perder datos`, () => {
      const anual = s === 'API_CORE' ? 'DB_GESTION' : s === 'API_LIBRO' ? 'DB_LIBRO' : '';
      let cortes = 0;
      for (let n = 1; n < 80; n++) {
        envs = createServiceEnvs(2026, DOMINGO);
        for (const x of SERVICES) {
          envs[x].props.set('ACTIVE_YEAR', '2026');
          envs[x].props.set('BACKUP_FOLDER_ID', BACKUPS);
        }
        seed('API_LIBRO', 'DB_LIBRO', 'student_events', [{ id: 'sev_1', ...EVENTO }], 2026);
        seed('API_CORE', 'DB_CORE', 'users', [{ id: 'usr_doc', email: 'd@example.cl', role: 'docente', status: 'active', assigned_courses: ['crs_1a'] }]);
        const corte = cortarEn(s, n);
        cerrar(s);
        corte.restaurar();
        if (!corte.hecho()) break;
        cortes++;
        // La marca de un cierre cortado dura 7 minutos: antes avisa que está en curso; después se puede reanudar.
        if (diag(s).closing && diag(s).activeYear === 2026) {
          expect(code(cerrar(s))).toBe('RATE_LIMIT');
          envs[s].clock.advance(7 * 60_000);
        }
        const r = cerrar(s);
        expect([n, code(r)]).toEqual([n, 'OK']);
        expect(diag(s)).toMatchObject({ activeYear: 2027, activeYearSet: true });
        if (anual) {
          expect(diag(s).yearly[anual]).toMatchObject({ 2026: 'congelado', 2027: 'abierto' });
          expect(libros(`${anual}_2027`)).toBeLessThanOrEqual(2);
          // El libro nuevo quedó completo: acepta escrituras.
          expect(book(s, anual, 2027).getMeta().globalRev).toBe(0);
          expect(respaldos(s).length).toBeGreaterThanOrEqual(1);
        }
        if (s === 'API_LIBRO') expect(book(s, 'DB_LIBRO', 2026).sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events!.upserts).toHaveLength(1);
        if (s === 'API_CORE') expect((book(s, 'DB_CORE').sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts[0]!.cursos_por_anio as Record<string, string[]>)['2026']).toEqual(['crs_1a']);
      }
      expect(cortes).toBeGreaterThan(anual ? 6 : 3);
    });
  }

  it('una falla al crear el año siguiente deja el año abierto: se puede seguir trabajando', () => {
    envs.API_LIBRO.sheets.failNext('createSpreadsheet');
    expect(code(cerrar('API_LIBRO'))).toBe('INTERNAL_ERROR');
    expect(diag('API_LIBRO')).toMatchObject({ activeYear: 2026, yearly: { DB_LIBRO: { 2026: 'abierto', 2027: 'falta' } } });
    expect(code(post('API_LIBRO', 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id: 'sev_2', expectedRev: 0, data: EVENTO }] }))).toBe('OK');
    // Como hubo un cambio, el respaldo de cierre se rehace con todo.
    const { backupFileId } = data<{ backupFileId: string }>(cerrar('API_LIBRO'));
    expect(envs.API_LIBRO.drive.text(backupFileId)).toContain('sev_2');
    expect(respaldos('API_LIBRO')).toHaveLength(2);
  });

  it('al reanudar sin cambios reutiliza el respaldo; si alguien guardó entre el respaldo y el congelamiento, lo rehace', () => {
    envs.API_LIBRO.sheets.failNext('createSpreadsheet');
    cerrar('API_LIBRO');
    expect(code(cerrar('API_LIBRO'))).toBe('OK');
    expect(respaldos('API_LIBRO')).toHaveLength(1);

    const create = envs.API_CORE.sheets.createSpreadsheet.bind(envs.API_CORE.sheets);
    envs.API_CORE.sheets.createSpreadsheet = (...a) => {
      envs.API_CORE.sheets.createSpreadsheet = create;
      seed('API_CORE', 'DB_GESTION', 'calendar_events', [{ id: 'cal_tarde', date: '2026-12-27' }], 2026);
      return create(...a);
    };
    const { backupFileId } = data<{ backupFileId: string }>(cerrar('API_CORE'));
    expect(envs.API_CORE.drive.text(backupFileId)).toContain('cal_tarde');
  });

  it('un servicio atrasado se cierra después aunque ya sea 2027 y aunque alguien haya fijado ACTIVE_YEAR a mano', () => {
    cerrar('API_CORE');
    for (const s of SERVICES) envs[s].clock.t = ENERO;
    expect(diag('API_LIBRO').activeYear).toBe(2026);
    expect(data(cerrar('API_LIBRO'))).toMatchObject({ activeYear: 2027 });
    envs.API_MATERIAL.props.set('ACTIVE_YEAR', '2027');
    expect(data(cerrar('API_MATERIAL'))).toMatchObject({ alreadyClosed: true });

    envs = createServiceEnvs(2026, DOMINGO);
    envs.API_LIBRO.props.set('BACKUP_FOLDER_ID', BACKUPS);
    envs.API_LIBRO.props.set('ACTIVE_YEAR', '2027');
    expect(data(cerrar('API_LIBRO'))).toMatchObject({ alreadyClosed: false, created: ['DB_LIBRO_2027'] });
    expect(diag('API_LIBRO').yearly.DB_LIBRO).toMatchObject({ 2026: 'congelado', 2027: 'abierto' });
  });

  it('sin ACTIVE_YEAR, el cierre la fija', () => {
    envs.API_LIBRO.props.map.delete('ACTIVE_YEAR');
    expect(diag('API_LIBRO')).toMatchObject({ activeYear: 2026, activeYearSet: false });
    envs.API_LIBRO.sheets.failNext('createSpreadsheet');
    cerrar('API_LIBRO');
    expect(envs.API_LIBRO.props.get('ACTIVE_YEAR')).toBe('2026');
    expect(data(cerrar('API_LIBRO'))).toMatchObject({ activeYear: 2027 });
  });
});

const SERVED = { API_CORE: ['DB_CORE', 'DB_GESTION'], API_LIBRO: ['DB_LIBRO'], API_MATERIAL: ['DB_MATERIAL'] } as Record<ServiceName, string[]>;

describe('reabrirAnio (último recurso, desde el editor)', () => {
  const reabrir = (s: ServiceName) => reopenYear(envs[s], envs[s].schema, SERVED[s]);
  const guardar = (date: string) => post('API_LIBRO', 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id: `sev_r${date.slice(0, 4)}`, expectedRev: 0, data: { ...EVENTO, date } }] });

  it('deja todo en 2026, con efecto inmediato, y después se puede volver a cerrar', () => {
    for (const s of SERVICES) cerrar(s);
    // La lectura deja `_meta` congelado en caché: reabrir debe invalidarla.
    expect(code(post('API_LIBRO', 'sync', { year: 2026, tables: ['student_events'] }))).toBe('OK');
    for (const s of SERVICES) expect(reabrir(s).reopened).toBe(2026);
    for (const s of SERVICES) expect(diag(s).activeYear).toBe(2026);
    expect(code(guardar('2026-12-28'))).toBe('OK');
    // Repetirlo no retrocede otro año.
    for (const s of SERVICES) expect(() => reabrir(s)).toThrow('no consta un cierre de 2025');
    for (const s of SERVICES) expect(data(cerrar(s))).toMatchObject({ activeYear: 2027, alreadyClosed: false, created: [] });
    expect(libros('DB_LIBRO_2027')).toBe(1);
  });

  it('se niega si ya se trabajó en 2027', () => {
    for (const s of SERVICES) cerrar(s);
    expect(code(guardar('2027-03-04'))).toBe('OK');
    seed('API_CORE', 'DB_CORE', 'students', [{ id: 'stu_1', course_id: 'crs_2a', status: 'activo', promoted_year: 2027 }]);
    for (const s of ['API_LIBRO', 'API_CORE'] as const) {
      const antes = props(s);
      expect(() => reabrir(s)).toThrow('No se cambió nada');
      expect(props(s)).toEqual(antes);
    }
    expect(diag('API_LIBRO').yearly.DB_LIBRO).toMatchObject({ 2026: 'congelado' });
  });
});

describe('año activo y bitácora en el cambio de año', () => {
  it('sin ACTIVE_YEAR usa el último año con libros, nunca uno futuro; una instalación nueva usa el calendario', () => {
    const env = createSimEnv();
    const year = (served: string[], now: number) => resolveActiveYear(env.props, env.schema, served, now);
    expect(year(['DB_LIBRO'], ENERO)).toEqual({ year: 2027, fixed: false });
    bootstrapService(env, 'API_LIBRO', 2026);
    expect(year(['DB_LIBRO'], ENERO)).toEqual({ year: 2026, fixed: false });
    bootstrapService(env, 'API_LIBRO', 2027);
    expect(year(['DB_LIBRO'], DOMINGO)).toEqual({ year: 2026, fixed: false });
    expect(year(['DB_LIBRO'], ENERO)).toEqual({ year: 2027, fixed: false });
    expect(year(['DB_MATERIAL'], ENERO)).toEqual({ year: 2027, fixed: false });
    env.props.set('ACTIVE_YEAR', '2026');
    expect(year(['DB_LIBRO'], ENERO)).toEqual({ year: 2026, fixed: true });
  });

  it('el 1 de enero sin cierre ni ACTIVE_YEAR la plataforma sigue en 2026 en vez de fallar', () => {
    for (const s of SERVICES) {
      envs[s].props.map.delete('ACTIVE_YEAR');
      envs[s].clock.t = ENERO;
    }
    expect(code(post('API_LIBRO', 'sync', { tables: ['student_events'] }))).toBe('OK');
    expect(data<{ activeYear: number }>(post('API_CORE', 'auth.bootstrap')).activeYear).toBe(2026);
  });

  it('avisa si falta la bitácora del año y, mientras tanto, anota en la última que exista', () => {
    for (const s of SERVICES) cerrar(s);
    expect(diag('API_CORE').audits).toMatchObject({ 2026: true, 2027: true });
    expect(diag('API_LIBRO').audits).toMatchObject({ 2026: true, 2027: false });
    for (const s of SERVICES) envs[s].clock.t = ENERO;
    const filas = (y: number) => envs.API_CORE.sheets.dump(envs.API_CORE.props.get(`DB_AUDIT_${y}_ID`)!, 'audit_log').slice(1);
    const antes = filas(2026).length;
    const escribir = (id: string) => post('API_LIBRO', 'mutate', { ops: [{ table: 'student_events', op: 'upsert', id, expectedRev: 0, data: { ...EVENTO, date: '2027-01-04' } }] });
    expect(code(escribir('sev_10'))).toBe('OK');
    expect(filas(2026)).toHaveLength(antes + 1);
    copyAudit(envs, 'API_LIBRO', 2027);
    expect(diag('API_LIBRO').audits).toMatchObject({ 2027: true });
    escribir('sev_11');
    expect(filas(2027).map((r) => r[7])).toEqual(['sev_11']);
    expect(JSON.stringify(diag('API_LIBRO'))).not.toContain('sim-');
  });
});

describe('el Libro después del cierre', () => {
  const login = (id: string) => {
    // Sesión como la emite API_CORE: se renueva desde el registro vigente del usuario.
    const u = book('API_CORE', 'DB_CORE').sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts.find((x) => x.id === id)!;
    const token = data<{ token: string }>(post('API_CORE', 'auth.refresh', {}, session(id, u.role as Role, [], { email: String(u.email) }))).token;
    return (s: ServiceName, action: string, payload: Record<string, unknown>) => router(s).handlePost(JSON.stringify({ action, token, payload }));
  };

  beforeEach(() => {
    seed('API_CORE', 'DB_CORE', 'users', [
      { id: 'usr_doc', email: 'usr_doc@example.cl', role: 'docente', status: 'active', assigned_courses: ['crs_1a'] },
      { id: 'usr_otro', email: 'usr_otro@example.cl', role: 'docente', status: 'active', assigned_courses: ['crs_2a'] },
      { id: 'usr_reemp', email: 'usr_reemp@example.cl', role: 'docente', status: 'active', assigned_courses: [], replaces_user_id: 'usr_doc' },
      { id: 'usr_utp', email: 'usr_utp@example.cl', role: 'directivo_utp', status: 'active', assigned_courses: [] },
    ]);
    envs.API_LIBRO.props.set('LIBRO_EVIDENCIAS_FOLDER_ID', 'carpeta_evidencias_01');
    const f = envs.API_LIBRO.drive.seed({ name: 'certificado.pdf', parents: ['carpeta_evidencias_01'] });
    seed('API_LIBRO', 'DB_LIBRO', 'evidences', [{ id: 'ev_1', scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', confidentiality: 'normal', drive_id: f.id }], 2026);
    for (const s of SERVICES) cerrar(s);
    // 2027: quien tenía 1°A pasa a tener 2°A, y al revés.
    const users = book('API_CORE', 'DB_CORE').sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts;
    const cambia = (id: string, courses: string[]) => {
      const u = users.find((x) => x.id === id) as HeadlessRecord;
      return { table: 'users', op: 'upsert' as const, id, expectedRev: u.rev, data: { ...u, assigned_courses: courses } };
    };
    expect(code(post('API_CORE', 'mutate', { ops: [cambia('usr_doc', ['crs_2a']), cambia('usr_otro', ['crs_1a'])] }))).toBe('OK');
  });

  const leer = (id: string, scope: Record<string, unknown>) => data<{ tables: { student_events: HeadlessRecord[] } }>(login(id)('API_LIBRO', 'archive.read', { year: 2026, tables: ['student_events'], scope })).tables.student_events.map((r) => r.id);

  it('cada docente consulta 2026 con los cursos que tenía en 2026, no con los de 2027', () => {
    expect(leer('usr_doc', { studentId: 'stu_1' })).toEqual(['sev_1']);
    expect(leer('usr_reemp', { studentId: 'stu_1' })).toEqual(['sev_1']);
    expect(leer('usr_utp', { studentId: 'stu_1' })).toEqual(['sev_1']);
    // `crs_1a` en 2027 es otro grupo: no abre los registros de quienes estaban ahí en 2026.
    expect(leer('usr_otro', { studentId: 'stu_1' })).toEqual([]);
    expect(leer('usr_otro', { courseId: 'crs_1a' })).toEqual([]);
  });

  it('los documentos del año cerrado se descargan indicando el año, con el mismo alcance', () => {
    expect(code(login('usr_doc')('API_LIBRO', 'files.get', { id: 'ev_1', year: 2026 }))).toBe('OK');
    expect(code(login('usr_doc')('API_LIBRO', 'files.get', { id: 'ev_1' }))).toBe('FORBIDDEN');
    expect(code(login('usr_otro')('API_LIBRO', 'files.get', { id: 'ev_1', year: 2026 }))).toBe('FORBIDDEN');
  });

  it('el 2027 vacío responde sin errores y no recibe asistencia de 2026', () => {
    const r = data<{ changes: Record<string, { upserts: unknown[] }> }>(post('API_LIBRO', 'sync', { tables: ['student_events', 'attendance', 'grades', 'evaluations', 'agreements', 'plans', 'evidences', 'course_events'] }));
    expect(Object.values(r.changes).every((c) => c.upserts.length === 0)).toBe(true);
    const asistencia = (month: string) => post('API_LIBRO', 'mutate', { ops: [{ table: 'attendance', op: 'upsert', id: `att_stu_1_${month.replace('-', '')}`, expectedRev: 0, data: { student_id: 'stu_1', course_id: 'crs_1a', month, days: { '04': { st: 'A' } } } }] });
    expect(code(asistencia('2026-12'))).toBe('VALIDATION_ERROR');
    expect(code(asistencia('2027-03'))).toBe('OK');
    expect(code(post('API_LIBRO', 'mutate', { ops: [{ table: 'evaluations', op: 'upsert', id: 'evl_1', expectedRev: 0, data: { date: '2027-03-20', course_id: 'crs_1a', asignatura: 'matematica', titulo: 'Diagnóstico' } }] }))).toBe('OK');
  });

  it('los cursos guardados de 2026 no salen en el directorio ni los borra una importación de usuarios', () => {
    const dir = data<{ changes: { users: { upserts: HeadlessRecord[] } } }>(login('usr_otro')('API_CORE', 'sync', { tables: ['users'] })).changes.users.upserts;
    expect(dir.find((x) => x.id === 'usr_doc')).not.toHaveProperty('cursos_por_anio');
    post('API_CORE', 'admin.importBatch', { table: 'users', records: [{ id: 'usr_doc', email: 'usr_doc@example.cl', role: 'docente', status: 'active', assigned_courses: ['crs_3a'] }] });
    expect(leer('usr_doc', { studentId: 'stu_1' })).toEqual(['sev_1']);
  });
});

const MATERIAL = { name: 'Guía ficticia', drive_id: 'archivo_ficticio_0001', status: 'activo' };
const cerrarTodo = () => {
  for (const s of ['API_LIBRO', 'API_MATERIAL', 'API_CORE'] as const) expect(code(cerrar(s))).toBe('OK');
};
const comprobar = (s: ServiceName) => checkReopenYear(envs[s], envs[s].schema, SERVED[s]);
const comprobarTodo = () => Object.fromEntries(SERVICES.map((s) => [s, comprobar(s)])) as Record<ServiceName, ReopenCheck>;
/** Propiedades y contenido de todas las planillas (los 3 servicios comparten Sheets). */
const foto = () => JSON.stringify([SERVICES.map(props), [...envs.API_CORE.sheets.books.entries()]]);
const registro = (s: ServiceName) => JSON.parse(envs[s].props.get('CIERRE_RESPALDO')!) as Record<string, unknown> & { postCloseRevs: Record<string, number> };
const reloj = (ms: number) => {
  for (const s of SERVICES) envs[s].clock.t = ms;
};

describe('reapertura limitada al día del cierre', () => {
  it('el día es el de America/Santiago, no el de UTC', () => {
    expect(santiagoDay(Date.UTC(2027, 0, 1, 2, 30))).toBe('2026-12-31');
    expect(santiagoDay(Date.UTC(2027, 0, 1, 3, 5))).toBe('2027-01-01');
    // En invierno Chile está en UTC-4.
    expect(santiagoDay(Date.UTC(2026, 5, 15, 3, 30))).toBe('2026-06-14');
  });

  it('el cierre anota instante, día en Chile y la revisión de cada libro atendido', () => {
    seed('API_MATERIAL', 'DB_MATERIAL', 'materials', [{ id: 'mat_1', ...MATERIAL }]);
    cerrarTodo();
    for (const s of SERVICES) {
      expect(registro(s)).toMatchObject({ year: 2026, closedAt: new Date(DOMINGO).toISOString(), closedDaySantiago: '2026-12-27' });
      expect(registro(s).fileId).toBeTruthy();
      expect(Object.keys(registro(s).postCloseRevs)).toEqual(SERVED[s]);
    }
    expect(registro('API_MATERIAL').postCloseRevs).toEqual({ DB_MATERIAL: 1 });
    // Los anuales anotados son los del año nuevo.
    expect(registro('API_LIBRO').postCloseRevs).toEqual({ DB_LIBRO: 0 });
    // `DB_CORE` incluye lo que el propio cierre escribió (los cursos de cada usuario).
    expect(registro('API_CORE').postCloseRevs.DB_CORE).toBe(book('API_CORE', 'DB_CORE').getMeta(true).globalRev);
  });

  it('el mismo día funciona, incluso a las 23:30 de Chile cuando en UTC ya es el día siguiente', () => {
    cerrarTodo();
    reloj(Date.UTC(2026, 11, 28, 2, 30));
    expect(verifyReopenServices(comprobarTodo())).toEqual({ ok: true, reopenYear: 2026, blockers: [] });
    for (const s of SERVICES) expect(reopenYear(envs[s], envs[s].schema, SERVED[s]).reopened).toBe(2026);
    for (const s of SERVICES) expect(diag(s).activeYear).toBe(2026);
  });

  it('a las 00:05 de Chile del día siguiente se niega sin cambiar nada', () => {
    cerrarTodo();
    reloj(Date.UTC(2026, 11, 28, 3, 5));
    const antes = foto();
    for (const s of SERVICES) expect(() => reopenYear(envs[s], envs[s].schema, SERVED[s])).toThrow('solo se puede reabrir el mismo día. No se cambió nada.');
    expect(foto()).toBe(antes);
    expect(verifyReopenServices(comprobarTodo()).ok).toBe(false);
  });

  it('un cierre sin fecha anotada (versión anterior) no se reabre', () => {
    cerrarTodo();
    const { year, fileId, revs } = registro('API_LIBRO');
    envs.API_LIBRO.props.set('CIERRE_RESPALDO', JSON.stringify({ year, fileId, revs }));
    const antes = foto();
    expect(() => reopenYear(envs.API_LIBRO, envs.API_LIBRO.schema, SERVED.API_LIBRO)).toThrow('no registra la fecha');
    expect(foto()).toBe(antes);
  });

  it('repetir un cierre ya hecho conserva la fecha; al reanudar uno cortado vale el día en que se completó', () => {
    envs.API_LIBRO.sheets.failNext('createSpreadsheet');
    cerrar('API_LIBRO');
    reloj(Date.UTC(2026, 11, 29, 14));
    expect(code(cerrar('API_LIBRO'))).toBe('OK');
    expect(respaldos('API_LIBRO')).toHaveLength(1);
    expect(registro('API_LIBRO')).toMatchObject({ closedDaySantiago: '2026-12-29', postCloseRevs: { DB_LIBRO: 0 } });
    const anotado = registro('API_LIBRO');
    reloj(Date.UTC(2026, 11, 30, 14));
    expect(data(cerrar('API_LIBRO'))).toMatchObject({ alreadyClosed: true });
    expect(registro('API_LIBRO')).toEqual(anotado);
  });

  it('se niega tras escribir en un libro no anual (DB_MATERIAL o DB_CORE) o en el anual nuevo', () => {
    cerrarTodo();
    seed('API_MATERIAL', 'DB_MATERIAL', 'materials', [{ id: 'mat_2', ...MATERIAL }]);
    seed('API_CORE', 'DB_CORE', 'variables', [{ id: 'var_tagline', value: 'Texto ficticio' }]);
    seed('API_LIBRO', 'DB_LIBRO', 'student_events', [{ id: 'sev_2027', ...EVENTO, date: '2027-03-04' }], 2027);
    const antes = foto();
    expect(comprobar('API_MATERIAL').reasons).toEqual(['Hubo cambios en DB_MATERIAL después del cierre: si se reabre 2026, hay que revisarlos antes.']);
    expect(comprobar('API_CORE').reasons).toEqual([expect.stringContaining('Hubo cambios en DB_CORE')]);
    expect(comprobar('API_LIBRO').reasons).toEqual([expect.stringContaining('Ya hay registros en DB_LIBRO_2027')]);
    for (const s of SERVICES) expect(() => reopenYear(envs[s], envs[s].schema, SERVED[s])).toThrow('No se cambió nada');
    expect(foto()).toBe(antes);
  });

  it('se niega si ya se promovió a un estudiante', () => {
    seed('API_CORE', 'DB_CORE', 'students', [{ id: 'stu_1', course_id: 'crs_1a', status: 'activo' }]);
    cerrarTodo();
    const s = book('API_CORE', 'DB_CORE').readByIds('students', ['stu_1']).get('stu_1')!;
    book('API_CORE', 'DB_CORE').mutate([{ table: 'students', op: 'upsert', id: 'stu_1', expectedRev: s.rev, data: { ...s, course_id: 'crs_2a', promoted_year: 2027 } }], { userId: 'usr_admin' });
    expect(comprobar('API_CORE').reasons).toContainEqual(expect.stringContaining('paso de curso a 2027'));
    expect(() => reopenYear(envs.API_CORE, envs.API_CORE.schema, SERVED.API_CORE)).toThrow('paso de curso');
  });

  it('las matrículas preparadas antes del cierre no impiden reabrir; las posteriores sí', () => {
    seed('API_CORE', 'DB_CORE', 'enrollments', [{ id: 'enr_1', anio: 2027, student_id: 'stu_1', status: 'matriculada' }]);
    cerrarTodo();
    expect(comprobar('API_CORE').reasons).toEqual([]);

    seed('API_CORE', 'DB_CORE', 'enrollments', [{ id: 'enr_2', anio: 2027, student_id: 'stu_2', status: 'matriculada' }]);
    expect(comprobar('API_CORE').reasons).toEqual([expect.stringContaining('matrículas de 2027 registradas o cambiadas después del cierre'), expect.stringContaining('Hubo cambios en DB_CORE')]);
  });

  it('un guardado que tenía el bloqueo cuando se pidió reabrir se detecta: la comprobación se hace con el bloqueo tomado', () => {
    cerrarTodo();
    const env = envs.API_LIBRO;
    let antes = true;
    const lock = {
      withLock: <T>(ms: number, fn: () => T): T => {
        if (antes) {
          antes = false;
          seed('API_LIBRO', 'DB_LIBRO', 'student_events', [{ id: 'sev_2027', ...EVENTO, date: '2027-03-04' }], 2027);
        }
        return env.lock.withLock(ms, fn);
      },
    };
    expect(() => reopenYear({ ...env, lock }, env.schema, SERVED.API_LIBRO)).toThrow('Ya hay registros en DB_LIBRO_2027');
    expect(diag('API_LIBRO').activeYear).toBe(2027);
  });

  it('se niega mientras hay un cierre en curso', () => {
    cerrarTodo();
    envs.API_LIBRO.props.set('CIERRE_EN_CURSO', `2026|${DOMINGO}`);
    expect(comprobar('API_LIBRO').reasons).toEqual(['Hay un cierre en curso. Espere 7 minutos y repita.']);
  });
});

describe('comprobación conjunta de reapertura', () => {
  it('admin.checkReopen responde con el mismo permiso del cierre y no escribe nada', () => {
    cerrarTodo();
    const antes = foto();
    for (const s of SERVICES) {
      expect(data(post(s, 'admin.checkReopen'))).toMatchObject({ ok: true, service: s, activeYear: 2027, reopenYear: 2026, closedDaySantiago: '2026-12-27', reasons: [] });
      expect(code(post(s, 'admin.checkReopen', {}, session('usr_utp', 'directivo_utp')))).toBe('FORBIDDEN');
      expect(code(post(s, 'admin.checkReopen', {}, session('usr_cierre', 'directivo_utp', [], { perms: ['core.year_close'] })))).toBe('OK');
    }
    expect(comprobar('API_CORE').revs).toEqual({ DB_GESTION: 0, DB_CORE: registro('API_CORE').postCloseRevs.DB_CORE });
    expect(foto()).toBe(antes);
  });

  it('si uno de los 3 no puede, no se reabre ninguno ni se cambia nada', () => {
    cerrarTodo();
    seed('API_MATERIAL', 'DB_MATERIAL', 'materials', [{ id: 'mat_3', ...MATERIAL }]);
    const antes = foto();
    const checks = comprobarTodo();
    expect([checks.API_LIBRO.ok, checks.API_MATERIAL.ok, checks.API_CORE.ok]).toEqual([true, false, true]);
    const verdict = verifyReopenServices(checks);
    expect(verdict).toMatchObject({ ok: false, reopenYear: 2026, blockers: [expect.stringMatching(/^API_MATERIAL: Hubo cambios en DB_MATERIAL/)] });
    expect(foto()).toBe(antes);
    for (const s of SERVICES) expect(diag(s).activeYear).toBe(2027);
  });

  it('bloquea si falta una respuesta, los años no coinciden o un servicio no se cerró', () => {
    cerrar('API_LIBRO');
    cerrar('API_MATERIAL');
    const parcial = verifyReopenServices(comprobarTodo());
    expect(parcial).toMatchObject({ ok: false, reopenYear: null });
    expect(parcial.blockers.join(' ')).toContain('API_CORE: El año activo es 2026 y aquí no consta un cierre de 2025.');
    expect(parcial.blockers.join(' ')).toContain('no coinciden en el año activo');

    cerrar('API_CORE');
    const { API_CORE, ...resto } = comprobarTodo();
    expect(verifyReopenServices(resto).blockers).toEqual(['Falta comprobar API_CORE.']);
    expect(verifyReopenServices({ ...resto, API_CORE: 'Sin conexión' }).blockers).toEqual(['API_CORE no respondió: Sin conexión']);
    expect(verifyReopenServices({ ...resto, API_CORE: { ...API_CORE, closedDaySantiago: '2026-12-26' } }).blockers).toEqual([expect.stringContaining('no coinciden en el día del cierre')]);
  });
});

describe('reapertura vista desde la plataforma', () => {
  const diagnosticos = () => Object.fromEntries(SERVICES.map((s) => [s, data<Diag>(post(s, 'admin.diagnostico'))]));

  it('se ofrece comprobarla solo cuando hay un año cerrado, y espera la respuesta de los 3', () => {
    expect(hasClosedYear(diagnosticos())).toBe(false);
    cerrarTodo();
    expect(hasClosedYear(diagnosticos())).toBe(true);
    const checks = Object.fromEntries(SERVICES.map((s) => [s, data<ReopenCheck>(post(s, 'admin.checkReopen'))]));
    expect(reopenPlan({})).toBeNull();
    expect(reopenPlan({ API_LIBRO: checks.API_LIBRO! })).toBeNull();
    expect(reopenPlan(checks)).toEqual({ ok: true, reopenYear: 2026, blockers: [] });
  });
});

describe('comparar y restaurar un respaldo en un libro aislado', () => {
  const EVIDENCIA = { scope_type: 'student', scope_id: 'stu_1', student_id: 'stu_1', course_id: 'crs_1a', confidentiality: 'normal' };

  /** Libro 2026 con una ficha eliminada y 3 adjuntos (accesible, en papelera e inexistente), y su respaldo. */
  function respaldoLibro() {
    const drive = envs.API_LIBRO.drive;
    const vivo = drive.seed({ parents: ['carpeta_ficticia_01'] });
    const papelera = drive.seed({ parents: ['carpeta_ficticia_01'], trashed: true });
    seed('API_LIBRO', 'DB_LIBRO', 'student_events', [{ id: 'sev_2', ...EVENTO, summary: 'Texto ficticio "con comillas"' }, { id: 'sev_3', ...EVENTO }], 2026);
    seed('API_LIBRO', 'DB_LIBRO', 'evidences', [
      { id: 'ev_1', ...EVIDENCIA, drive_id: vivo.id },
      { id: 'ev_2', ...EVIDENCIA, drive_id: papelera.id },
      { id: 'ev_3', ...EVIDENCIA, drive_id: 'archivo_que_no_existe' },
    ], 2026);
    const origen = book('API_LIBRO', 'DB_LIBRO', 2026);
    origen.mutate([{ table: 'student_events', op: 'delete', id: 'sev_3', expectedRev: origen.readByIds('student_events', ['sev_3']).get('sev_3')!.rev }], { userId: 'usr_semilla' });
    const { fileId } = data<{ fileId: string }>(post('API_LIBRO', 'admin.backup'));
    const snapshot = JSON.parse(drive.text(fileId)) as BackupSnapshot;
    const aislado = createSimEnv();
    bootstrapService(aislado, 'API_LIBRO', 2026);
    const destino = new HeadlessBook(aislado.schema.books.DB_LIBRO!, aislado.props.get('DB_LIBRO_2026_ID')!, aislado, aislado.schema.engine);
    return { drive, origen, snapshot, destino, vivo, papelera };
  }
  const tabla = (r: ReturnType<typeof compareBackupSnapshot>, name: string) => r.tables.find((t) => t.table === name)!;

  it('compara conteos, faltantes, sobrantes, modificados por rev y referencias huérfanas, sin escribir', () => {
    const { origen, snapshot } = respaldoLibro();
    const igual = compareBackupSnapshot(origen, snapshot.books.DB_LIBRO!);
    expect(tabla(igual, 'student_events')).toEqual({ table: 'student_events', snapshot: 2, current: 2, snapshotDeleted: 1, missing: [], extra: [], modified: [] });
    expect(igual.notChecked).toEqual(['student_id', 'course_id']);

    const actual = origen.readByIds('student_events', ['sev_1', 'sev_2']);
    origen.mutate(
      [
        { table: 'student_events', op: 'upsert', id: 'sev_1', expectedRev: actual.get('sev_1')!.rev, data: { ...actual.get('sev_1')!, summary: 'Cambiado' } },
        { table: 'student_events', op: 'delete', id: 'sev_2', expectedRev: actual.get('sev_2')!.rev },
        { table: 'student_events', op: 'upsert', id: 'sev_9', expectedRev: 0, data: EVENTO },
      ],
      { userId: 'usr_semilla' },
    );
    seed('API_CORE', 'DB_CORE', 'students', [{ id: 'stu_otro', course_id: 'crs_1a', status: 'activo' }]);
    seed('API_CORE', 'DB_CORE', 'courses', [{ id: 'crs_1a', anio: 2026, name: '1° A' }]);
    const core = JSON.parse(envs.API_CORE.drive.text(data<{ fileId: string }>(post('API_CORE', 'admin.backup')).fileId)) as BackupSnapshot;
    const { students, courses } = core.books.DB_CORE!;
    const antes = foto();
    const r = compareBackupSnapshot(origen, { ...snapshot.books.DB_LIBRO!, students: students!, courses: courses! });
    expect(tabla(r, 'student_events')).toMatchObject({ snapshot: 2, current: 2, missing: ['sev_2'], extra: ['sev_9'], modified: [{ id: 'sev_1', sameContent: false }] });
    expect(r.orphans).toContainEqual({ table: 'student_events', id: 'sev_1', field: 'student_id', ref: 'stu_1' });
    expect(r.orphans.filter((o) => o.field === 'course_id')).toEqual([]);
    expect(r).toMatchObject({ notChecked: [], unknownTables: [] });
    expect(foto()).toBe(antes);
  });

  it('restaura en un libro vacío con las bajas, informa los adjuntos perdidos y no toca el original', () => {
    const { drive, snapshot, destino, papelera } = respaldoLibro();
    const antes = foto();
    const r = restoreBackupIsolated(destino, snapshot, { userId: 'usr_admin', drive });
    expect(r.restored.map((x) => x.id)).toEqual(['sev_1', 'sev_2', 'sev_3', 'ev_1', 'ev_2', 'ev_3']);
    expect(r).toMatchObject({ skipped: [], conflicts: [], checkedFiles: 3 });
    expect(r.missingFiles).toEqual([
      { table: 'evidences', id: 'ev_2', fileId: papelera.id, reason: 'papelera' },
      { table: 'evidences', id: 'ev_3', fileId: 'archivo_que_no_existe', reason: 'inaccesible' },
    ]);
    const comparacion = compareBackupSnapshot(destino, snapshot.books.DB_LIBRO!);
    for (const t of comparacion.tables) {
      expect([t.table, t.missing, t.extra, t.current]).toEqual([t.table, [], [], t.snapshot]);
      expect(t.modified.filter((m) => !m.sameContent)).toEqual([]);
    }
    expect([...destino.tombstoneRevs('student_events', ['sev_3']).keys()]).toEqual(['sev_3']);
    expect(destino.readByIds('student_events', ['sev_2']).get('sev_2')).toMatchObject({ summary: 'Texto ficticio "con comillas"', student_id: 'stu_1' });
    expect(foto()).toBe(antes);
  });

  it('un destino con datos se rechaza; con onlyMissing agrega lo que falta sin pisar lo existente', () => {
    const { snapshot, destino } = respaldoLibro();
    destino.mutate(
      [
        { table: 'student_events', op: 'upsert', id: 'sev_1', expectedRev: 0, data: { ...EVENTO, summary: 'Versión más reciente' } },
        { table: 'student_events', op: 'upsert', id: 'sev_2', expectedRev: 0, data: EVENTO },
      ],
      { userId: 'usr_admin' },
    );
    destino.mutate([{ table: 'student_events', op: 'delete', id: 'sev_2', expectedRev: 1 }], { userId: 'usr_admin' });
    const rev = destino.getMeta(true).globalRev;
    expect(() => restoreBackupIsolated(destino, snapshot, { userId: 'usr_admin' })).toThrow('no está vacío');
    expect(destino.getMeta(true).globalRev).toBe(rev);

    const r = restoreBackupIsolated(destino, snapshot, { userId: 'usr_admin', onlyMissing: true });
    expect(r.restored.map((x) => x.id)).toEqual(['ev_1', 'ev_2', 'ev_3']);
    expect(r.skipped.map((x) => x.id)).toEqual(['sev_1', 'sev_2', 'sev_3']);
    expect(r.conflicts.map((x) => [x.id, x.reason])).toEqual([
      ['sev_1', 'El destino tiene otro contenido.'],
      ['sev_2', 'En el destino está eliminado y en el respaldo sigue vigente.'],
    ]);
    expect(r).toMatchObject({ checkedFiles: 0, missingFiles: [] });
    expect(destino.readByIds('student_events', ['sev_1']).get('sev_1')!.summary).toBe('Versión más reciente');
    expect(destino.readByIds('student_events', ['sev_2']).size).toBe(0);

    const otra = restoreBackupIsolated(destino, snapshot, { userId: 'usr_admin', onlyMissing: true });
    expect(otra.restored).toEqual([]);
  });

  it('restaura más de 500 registros en varios lotes y exige que el respaldo traiga el libro', () => {
    const muchos = Array.from({ length: 501 }, (_, i) => ({ id: `sev_m${i}`, ...EVENTO }));
    seed('API_LIBRO', 'DB_LIBRO', 'student_events', muchos.slice(0, 500), 2026);
    seed('API_LIBRO', 'DB_LIBRO', 'student_events', muchos.slice(500), 2026);
    const { snapshot, destino } = respaldoLibro();
    expect(restoreBackupIsolated(destino, snapshot, { userId: 'usr_admin' }).restored.filter((x) => x.table === 'student_events')).toHaveLength(504);
    expect(() => restoreBackupIsolated(destino, { ...snapshot, books: {} }, { userId: 'usr_admin', onlyMissing: true })).toThrow('no trae el libro DB_LIBRO');
  });
});
