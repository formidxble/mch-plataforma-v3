/**
 * Administración y mantenimiento compartidos por los 3 backends (docs/03 §2.7, docs/01 §6).
 *
 * - `admin.importBatch`: importación idempotente por lotes (≤ 500): calcula `expectedRev` desde lo vigente
 *   y omite registros sin cambios. Cada servicio define qué tablas admite y con qué permiso. No recupera
 *   registros eliminados, salvo con `revive: true` en las tablas que el servicio permita (restaurar un respaldo).
 * - `admin.completeBatch`: agrega solo lo que falta a registros existentes, sin devolver su contenido (`complete.ts`).
 * - `admin.backup`: respaldo JSON de los libros atendidos (año activo) en la carpeta `BACKUP_FOLDER_ID`,
 *   con retención rotativa (`BACKUP_RETENTION_DAYS`, por defecto 30). Lo usa también la tarea diaria.
 * - `admin.closeYear`: respaldo + creación de los libros del año siguiente + congelación (`readonly`) de los del año +
 *   `ACTIVE_YEAR` = año siguiente. Cada paso es repetible: si se corta, volver a llamar completa lo que falta.
 * - `admin.checkReopen`: comprueba, sin cambiar nada, si este servicio todavía admite reabrir el año cerrado.
 *   `verifyReopenServices` junta las respuestas de los 3; la reapertura en sí (`reopenYear`) solo corre en el editor.
 * - `compareBackupSnapshot` y `restoreBackupIsolated`: comparar un respaldo y restaurarlo en un libro aislado.
 */
import { bootstrapSpreadsheets } from './bootstrap';
import { completeActions } from './complete';
import { relocateFile } from './drive_v3';
import { ApiError, validation } from './errors';
import { hasPerm, isAdmin, type SessionClaims } from './jwt_auth';
import type { ActionContext, ActionDef, ApiSuccess } from './router';
import { quoteSheet } from './a1';
import { bookPropertyKey, dataTables, type BookDef, type HeadlessSchema, type ServiceName } from './schema';
import { ENGINE_LIMITS, HeadlessBook, type EngineDeps, type HeadlessRecord, type MutateOp } from './sheets_engine';
import { ACTIVE_YEAR_PROP, CLOSE_LOCK_PROP, closingInProgress, resolveActiveYear, santiagoYear } from './school_year';
import type { CellValue, DriveApi, PropertyStore } from './types';

export const BACKUP_PREFIX = 'respaldo_';
export const DEFAULT_RETENTION_DAYS = 30;
/**
 * Registro del último cierre (`CloseRecord`). Al reanudar, el respaldo no se repite si nada cambió desde entonces;
 * la fecha y las revisiones con que terminó el cierre limitan la reapertura.
 */
const CLOSE_BACKUP_PROP = 'CIERRE_RESPALDO';
const SYSTEM = new Set(['id', 'rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);

export interface AdminOptions {
  /** Tabla → permisos que habilitan importarla (además de admin). */
  importTables: Record<string, string[]>;
  /** Lista más acotada si hay tablas que solo se cargan por reemplazo completo. */
  completeTables?: Record<string, string[]>;
  /** Tablas en que `revive: true` puede recuperar registros eliminados. */
  reviveTables?: string[];
  /** Tabla → campos que escribe el servidor: una importación que no los trae (o los trae vacíos) no los borra. */
  preserveFields?: Record<string, string[]>;
  drive: () => DriveApi;
  /** Paso propio del servicio antes de activar el año siguiente. Debe poder repetirse. */
  beforeYearChange?: (ctx: ActionContext, closedYear: number, user: SessionClaims) => void;
}

function requireAny(u: SessionClaims | null, perms: string[]): SessionClaims {
  if (!u || !(isAdmin(u) || perms.some((p) => hasPerm(u, p)))) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
  return u;
}

function sameContent(a: HeadlessRecord, b: Record<string, unknown>): boolean {
  const strip = (r: Record<string, unknown>) =>
    JSON.stringify(
      Object.keys(r)
        .filter((k) => !SYSTEM.has(k) && r[k] !== undefined && r[k] !== '')
        .sort()
        .map((k) => [k, r[k]]),
    );
  return strip(a) === strip(b);
}

function servedBookDefs(ctx: Pick<ActionContext, 'schema'>, served: string[]): BookDef[] {
  return served.map((k) => ctx.schema.books[k]).filter((b): b is BookDef => !!b);
}

const SANTIAGO_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' });

/** Día (`AAAA-MM-DD`) en America/Santiago de un instante en milisegundos. */
export function santiagoDay(nowMs: number): string {
  // Por partes: el orden con que `format` escribe la fecha depende de la versión de ICU.
  const parts = Object.fromEntries(SANTIAGO_DAY.formatToParts(new Date(nowMs)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

interface CloseRecord {
  year?: number;
  fileId?: string;
  /** `[libro, globalRev]` que cubre el respaldo de cierre. */
  revs?: string;
  /** Instante (ISO) en que se completó el cierre en este servicio. */
  closedAt?: string;
  /** Ese mismo instante como día en Chile: solo ese día se puede reabrir. */
  closedDaySantiago?: string;
  /** `libro → globalRev` de los libros atendidos al terminar (los anuales, del año nuevo). */
  postCloseRevs?: Record<string, number>;
}

function readCloseRecord(props: PropertyStore): CloseRecord {
  try {
    const raw = JSON.parse(props.get(CLOSE_BACKUP_PROP) ?? '{}') as CloseRecord | null;
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

export interface BackupReport {
  fileId: string;
  name: string;
  books: string[];
  trashed: number;
}

/**
 * Respaldo crudo (todas las filas, incluidas las eliminadas) de los libros atendidos. Con `closing`, el archivo lleva
 * `_cierre_` en el nombre y la retención nunca lo retira.
 */
export function runBackup(ctx: Pick<ActionContext, 'deps' | 'schema' | 'service'>, served: string[], year: number, drive: DriveApi, closing = false): BackupReport {
  const folder = ctx.deps.props.get('BACKUP_FOLDER_ID');
  if (!folder) throw new ApiError('INTERNAL_ERROR', 'BACKUP_FOLDER_ID no configurado.');
  const now = ctx.deps.clock.now();
  const books: Record<string, unknown> = {};
  for (const key of served) {
    const book = ctx.schema.books[key];
    if (!book) continue;
    const id = ctx.deps.props.get(bookPropertyKey(book, book.sharding === 'yearly' ? year : undefined));
    if (!id) continue;
    // Una tabla nueva sin `bootstrap` todavía no tiene pestaña: no debe impedir el respaldo de las demás.
    const existing = new Set(ctx.deps.sheets.getSheets(id).map((s) => s.title));
    const tables = ['_meta', ...dataTables(book).map((t) => t.name)].filter((t) => book.tables[t] && existing.has(t));
    const res = ctx.deps.sheets.batchGet(id, tables.map(quoteSheet));
    books[key] = Object.fromEntries(tables.map((t, i) => [t, res[i]?.values ?? []]));
  }
  const date = new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);
  const name = closing ? `${BACKUP_PREFIX}${ctx.service}_${year}_cierre_${now}.json` : `${BACKUP_PREFIX}${ctx.service}_${date}_${now}.json`;
  const file = drive.createTextFile(
    { name, mimeType: 'application/json', parents: [folder] },
    JSON.stringify({ service: ctx.service, year, createdAt: now, schemaVersion: 1, books }),
  );

  if (closing) return { fileId: file.id, name, books: Object.keys(books), trashed: 0 };

  // Retención rotativa por fecha en el nombre (no se tocan archivos ajenos a los respaldos de este servicio).
  const days = Number(ctx.deps.props.get('BACKUP_RETENTION_DAYS')) || DEFAULT_RETENTION_DAYS;
  const limit = new Date(now - 3 * 3_600_000 - days * 86_400_000).toISOString().slice(0, 10);
  let trashed = 0;
  for (const f of drive.listChildren(folder)) {
    const m = new RegExp(`^${BACKUP_PREFIX}${ctx.service}_(\\d{4}-\\d{2}-\\d{2})_`).exec(f.name);
    if (m && (m[1] as string) < limit && !f.name.includes('_cierre')) {
      drive.trashFile(f.id);
      trashed++;
    }
  }
  return { fileId: file.id, name, books: Object.keys(books), trashed };
}

export function adminActions(served: string[], opts: AdminOptions): Record<string, ActionDef> {
  return {
    ...completeActions(served, opts.completeTables ?? opts.importTables),
    'admin.importBatch': {
      handler(ctx) {
        const table = ctx.payload.table;
        if (typeof table !== 'string' || !opts.importTables[table]) throw validation('Tabla no importable en este servicio', { table: String(table) });
        const u = requireAny(ctx.user, opts.importTables[table] as string[]);
        const revive = ctx.payload.revive === true;
        if (revive && !opts.reviveTables?.includes(table)) throw validation('Esta tabla no admite recuperar registros eliminados', { table });
        const records = ctx.payload.records;
        if (!Array.isArray(records) || records.length === 0) throw validation('records debe ser una lista no vacía');
        if (records.length > ENGINE_LIMITS.maxOpsPerBatch) throw validation(`Máximo ${ENGINE_LIMITS.maxOpsPerBatch} registros por lote`);
        const bookKey = served.find((k) => ctx.schema.books[k]?.tables[table]);
        if (!bookKey) throw validation('Tabla no atendida por este servicio', { table });
        const book = ctx.openBook(bookKey, ctx.payload.year);
        const current = new Map((book.sync({ sinceRev: 0, tables: [table] }).changes[table]?.upserts ?? []).map((r) => [r.id, r]));
        const missing = revive ? records.map((r) => (r as Record<string, unknown> | null)?.id).filter((id): id is string => typeof id === 'string' && !current.has(id)) : [];
        const tombstones = missing.length ? book.tombstoneRevs(table, missing) : new Map<string, number>();
        const ops: MutateOp[] = [];
        let unchanged = 0;
        let revived = 0;
        for (const [i, raw] of records.entries()) {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation(`Registro ${i} inválido`);
          const rec = { ...(raw as Record<string, unknown>) };
          const id = rec.id;
          if (typeof id !== 'string') throw validation(`Registro ${i} sin id`, { index: i });
          const cur = current.get(id);
          for (const f of cur ? (opts.preserveFields?.[table] ?? []) : []) {
            const v = rec[f];
            const vacio = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
            if (vacio && cur![f] !== undefined) rec[f] = cur![f];
          }
          if (cur && sameContent(cur, rec)) {
            unchanged++;
            continue;
          }
          const data = Object.fromEntries(Object.entries(rec).filter(([k]) => !SYSTEM.has(k)));
          // Sin `revive`, un registro eliminado no se resucita: se informa como conflicto del lote.
          const dead = tombstones.get(id);
          if (dead !== undefined) revived++;
          ops.push({ table, op: 'upsert', id, expectedRev: cur ? cur.rev : (dead ?? 0), data });
        }
        if (ops.length === 0) return { ok: true, data: { applied: 0, unchanged, revived: 0, rev: null } };
        const res = book.mutate(ops, { userId: u.sub });
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.importBatch', table, record_id: '', summary: `aplicados=${ops.length} sin_cambios=${unchanged}${revive ? ` recuperados=${revived}` : ''} rev=${res.rev}` }]);
        return { ok: true, rev: res.rev, data: { applied: ops.length, unchanged, revived, rev: res.rev } };
      },
    },

    'admin.backup': {
      handler(ctx) {
        const u = requireAny(ctx.user, []);
        const report = runBackup(ctx, served, ctx.activeYear(), opts.drive());
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.backup', table: '', record_id: report.fileId, summary: `libros=${report.books.join(',')} retirados=${report.trashed}` }]);
        return { ok: true, data: report };
      },
    },

    'admin.closeYear': {
      handler(ctx) {
        const u = requireAny(ctx.user, ['core.year_close']);
        return closeYear(ctx, u, served, opts);
      },
    },

    // Mismo permiso que el cierre. No escribe propiedades, `_meta` ni bitácora.
    'admin.checkReopen': {
      handler(ctx) {
        requireAny(ctx.user, ['core.year_close']);
        return { ok: true, data: checkReopenYear(ctx.deps, ctx.schema, served) };
      },
    },
  };
}

/** Toma la marca de cierre en curso (bajo lock) y la libera al terminar, aunque falle. */
function withCloseLock<T>(ctx: ActionContext, year: number, fn: () => T): T {
  const { props, lock, clock } = ctx.deps;
  lock.withLock(ENGINE_LIMITS.lockTimeoutMs, () => {
    props.refresh?.();
    const running = closingInProgress(props, clock.now());
    if (running) throw new ApiError('RATE_LIMIT', `El cierre de ${running.year} ya está en curso en ${ctx.service}. Espere unos minutos y revise de nuevo.`, { closing: running });
    props.set(CLOSE_LOCK_PROP, `${year}|${clock.now()}`);
  });
  try {
    return fn();
  } finally {
    props.set(CLOSE_LOCK_PROP, '-');
  }
}

/**
 * Cierre del año escolar en un servicio. Orden y puntos de corte:
 * 1. Revisiones previas (si algo falta, falla sin cambiar nada).
 * 2. Respaldo de cierre. 3. Libros del año siguiente, creados y verificados: hasta aquí el año sigue abierto.
 * 4. Congelar los libros del año. 5. `ACTIVE_YEAR`, siempre al final.
 * Repetir la llamada tras un corte en cualquier punto completa lo que falta; con todo hecho responde `alreadyClosed`.
 */
function closeYear(ctx: ActionContext, u: SessionClaims, served: string[], opts: AdminOptions): ApiSuccess {
  const { props, clock } = ctx.deps;
  const { year: active, fixed } = resolveActiveYear(props, ctx.schema, served, clock.now());
  const y = ctx.payload.year as number;
  if (!Number.isInteger(y) || (y !== active && y !== active - 1)) throw validation('Solo se puede cerrar el año activo', { year: ctx.payload.year, activeYear: active });
  const calendar = santiagoYear(clock.now());
  if (y > calendar) throw validation(`El año ${y} todavía no comienza: no se puede cerrar antes de enero de ${y}.`, { year: y, calendarYear: calendar });
  if (ctx.payload.confirm !== `CERRAR ${y}`) throw validation(`Para confirmar envíe confirm = "CERRAR ${y}"`);

  const yearly = servedBookDefs(ctx, served).filter((b) => b.sharding === 'yearly');
  const ready = (book: BookDef, year: number, readonly: boolean) => {
    if (!props.get(bookPropertyKey(book, year))) return false;
    try {
      return ctx.openBook(book.key, year).getMeta().readonly === readonly;
    } catch {
      return false; // creado a medias
    }
  };
  if (y === active - 1 && fixed && yearly.every((b) => ready(b, y, true) && ready(b, active, false))) {
    return { ok: true, data: { closedYear: y, activeYear: active, alreadyClosed: true, frozen: yearly.map((b) => b.key), backupFileId: null, created: [] } };
  }

  // 1. Revisiones previas.
  const abort = (msg: string): ApiError => validation(`${msg} No se cambió nada en ${ctx.service}.`, { service: ctx.service });
  const folder = props.get('BACKUP_FOLDER_ID');
  if (!folder) throw abort(`Falta la propiedad BACKUP_FOLDER_ID en ${ctx.service} (carpeta de respaldos de Drive).`);
  const drive = opts.drive();
  try {
    drive.listChildren(folder);
  } catch {
    throw abort(`No se puede abrir la carpeta de respaldos (BACKUP_FOLDER_ID) de ${ctx.service}.`);
  }
  for (const b of yearly) {
    if (!props.get(bookPropertyKey(b, y))) throw abort(`Falta la propiedad ${bookPropertyKey(b, y)} en ${ctx.service}.`);
    let meta;
    try {
      meta = ctx.openBook(b.key, y).getMeta();
    } catch {
      throw abort(`No se puede leer el libro ${b.key}_${y}.`);
    }
    if (!meta.entries.readonly) throw abort(`El libro ${b.key}_${y} no tiene la clave readonly en _meta. Ejecute bootstrapSpreadsheets().`);
  }

  return withCloseLock(ctx, y, () => {
    // Sin ACTIVE_YEAR el año se deduce: se fija antes de crear libros nuevos, para que no cambie a mitad del cierre.
    if (!fixed) props.set(ACTIVE_YEAR_PROP, String(active));

    // 2. Respaldo de cierre (se reutiliza el de un intento anterior si nada cambió desde entonces).
    const present = servedBookDefs(ctx, served).filter((b) => props.get(bookPropertyKey(b, b.sharding === 'yearly' ? y : undefined)));
    const revs = (books: BookDef[]) => JSON.stringify(books.map((b) => [b.key, ctx.openBook(b.key, y).getMeta().globalRev]));
    let backup = savedBackup(ctx, y, revs(present), drive);
    let backedUp = '';
    const takeBackup = () => {
      const all = revs(present);
      backedUp = revs(yearly);
      backup = runBackup(ctx, served, y, drive, true).fileId;
      props.set(CLOSE_BACKUP_PROP, JSON.stringify({ year: y, fileId: backup, revs: all } satisfies CloseRecord));
    };
    if (backup) backedUp = revs(yearly);
    else takeBackup();

    // 3. Libros del año siguiente, creados y verificados antes de congelar.
    const created = bootstrapSpreadsheets(
      { schema: ctx.schema, service: ctx.service, year: y + 1, folderId: props.get('HEADLESS_FOLDER_ID'), onlyYearly: true },
      { sheets: ctx.deps.sheets, props, clock, drive: { moveToFolder: (id, f) => void relocateFile(drive, id, f) } },
    );
    for (const b of yearly) {
      if (ctx.openBook(b.key, y + 1).getMeta().readonly) throw new ApiError('INTERNAL_ERROR', `El libro ${b.key}_${y + 1} está congelado: revíselo antes de continuar.`);
    }

    // 4. Congelar. Si alguien alcanzó a guardar después del respaldo, se respalda de nuevo con todo ya congelado.
    for (const b of yearly) if (!ready(b, y, true)) ctx.openBook(b.key, y).setReadonly(true);
    if (revs(yearly) !== backedUp) takeBackup();
    opts.beforeYearChange?.(ctx, y, u);

    // 5. Anotar cuándo y con qué revisiones termina el cierre (ya no queda nada por escribir en los libros) y activar
    // el año siguiente. Va antes de `ACTIVE_YEAR`: no puede quedar un año activado sin estos datos.
    const closedAt = clock.now();
    const opened = servedBookDefs(ctx, served).filter((b) => props.get(bookPropertyKey(b, b.sharding === 'yearly' ? y + 1 : undefined)));
    const postCloseRevs = Object.fromEntries(opened.map((b) => [b.key, ctx.openBook(b.key, y + 1).getMeta(true).globalRev]));
    const record: CloseRecord = { ...readCloseRecord(props), year: y, fileId: backup, closedAt: new Date(closedAt).toISOString(), closedDaySantiago: santiagoDay(closedAt), postCloseRevs };
    props.set(CLOSE_BACKUP_PROP, JSON.stringify(record));
    props.set(ACTIVE_YEAR_PROP, String(y + 1));
    ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'admin.closeYear', table: '', record_id: backup, summary: `cerrado=${y} activo=${y + 1}` }]);
    return {
      ok: true,
      data: {
        closedYear: y,
        activeYear: y + 1,
        alreadyClosed: false,
        frozen: yearly.map((b) => b.key),
        backupFileId: backup,
        created: created.filter((r) => r.created).map((r) => r.title),
      },
    };
  });
}

export interface ReopenCheck {
  ok: boolean;
  service?: ServiceName;
  /** Año activo al comprobar. */
  activeYear: number;
  /** Año que se reabriría (el anterior al activo). */
  reopenYear: number;
  /** Vacíos si no consta un cierre de `reopenYear`, o si se hizo con una versión que no los guardaba. */
  closedAt: string;
  closedDaySantiago: string;
  /** Por qué no se puede reabrir. Vacío si `ok`. */
  reasons: string[];
  /** `globalRev` vigente de cada libro atendido (los anuales, del año activo). */
  revs: Record<string, number>;
}

type ReopenDeps = EngineDeps & { props: PropertyStore };

/**
 * ¿Admite este servicio reabrir el año que cerró? Solo lee: no cambia propiedades ni `_meta`. Exige que el cierre se
 * haya completado hoy (día de Santiago) y que desde entonces no haya trabajo que se perdería de vista.
 */
export function checkReopenYear(deps: ReopenDeps, schema: HeadlessSchema, served: string[]): ReopenCheck {
  const { props, clock } = deps;
  const { year: active } = resolveActiveYear(props, schema, served, clock.now());
  const y = active - 1;
  const closed = readCloseRecord(props);
  const defs = servedBookDefs({ schema }, served);
  const reasons: string[] = [];
  const revs: Record<string, number> = {};
  const service = defs[0]?.ownerService;
  const out = (): ReopenCheck => ({
    ok: reasons.length === 0,
    ...(service ? { service } : {}),
    activeYear: active,
    reopenYear: y,
    closedAt: closed.year === y ? (closed.closedAt ?? '') : '',
    closedDaySantiago: closed.year === y ? (closed.closedDaySantiago ?? '') : '',
    reasons,
    revs,
  });
  if (closed.year !== y) {
    reasons.push(`El año activo es ${active} y aquí no consta un cierre de ${y}.`);
    return out();
  }

  const today = santiagoDay(clock.now());
  if (!closed.closedDaySantiago) reasons.push(`El cierre de ${y} no registra la fecha en que se completó (se hizo con una versión anterior): no se puede comprobar que sea de hoy.`);
  else if (closed.closedDaySantiago !== today) reasons.push(`El cierre de ${y} se completó el ${closed.closedDaySantiago} y hoy es ${today} en Chile: solo se puede reabrir el mismo día.`);
  if (closingInProgress(props, clock.now())) reasons.push('Hay un cierre en curso. Espere 7 minutos y repita.');

  /** Abre un libro para revisarlo; si no se puede, la duda bloquea la reapertura. */
  const review = (def: BookDef, year: number | undefined, fn: (book: HeadlessBook) => void): void => {
    const key = bookPropertyKey(def, year);
    const id = props.get(key);
    if (!id) return void reasons.push(`Falta la propiedad ${key}.`);
    try {
      fn(new HeadlessBook(def, id, deps, schema.engine));
    } catch {
      reasons.push(`No se pudo revisar ${def.key}${year ? `_${year}` : ''}.`);
    }
  };
  /** `_meta` se lee de la hoja, no de la caché: de esta revisión depende no perder de vista una escritura. */
  const globalRev = (book: HeadlessBook) => book.getMeta(true).globalRev;

  for (const b of defs.filter((d) => d.sharding === 'yearly')) {
    review(b, y, globalRev);
    review(b, active, (book) => {
      const rev = (revs[b.key] = globalRev(book));
      if (rev > 0) reasons.push(`Ya hay registros en ${b.key}_${active}: si se reabre ${y}, dejarían de verse.`);
    });
  }

  const shared = defs.filter((d) => d.sharding !== 'yearly');
  const changed: string[] = [];
  for (const b of shared) {
    review(b, undefined, (book) => {
      const rev = (revs[b.key] = globalRev(book));
      const before = closed.postCloseRevs?.[b.key];
      if (before === undefined) changed.push(`No quedó registrada la revisión de ${b.key} al cerrar: no se puede comprobar que no haya cambios posteriores.`);
      else if (rev !== before) changed.push(`Hubo cambios en ${b.key} después del cierre: si se reabre ${y}, hay que revisarlos antes.`);
    });
  }
  for (const b of shared) {
    if (b.tables.students) {
      review(b, undefined, (book) => {
        if ((book.sync({ sinceRev: 0, tables: ['students'] }).changes.students?.upserts ?? []).some((s) => s.promoted_year === active)) {
          reasons.push(`Ya hay estudiantes con el paso de curso a ${active}: con eso ${y} no se reabre (deshacerlo también cambia ${b.key}).`);
        }
      });
    }
    // Las matrículas del año nuevo preparadas antes del cierre no impiden reabrir: siguen siendo futuras para el año reabierto.
    if (b.tables.enrollments) {
      review(b, undefined, (book) => {
        const rows = book.sync({ sinceRev: 0, tables: ['enrollments'] }).changes.enrollments?.upserts ?? [];
        if (rows.some((e) => Number(e.anio) === active && e.rev > (closed.postCloseRevs?.[b.key] ?? 0))) reasons.push(`Hay matrículas de ${active} registradas o cambiadas después del cierre: revíselas antes de reabrir ${y}.`);
      });
    }
  }
  reasons.push(...changed);
  return out();
}

export interface ReopenVerdict {
  ok: boolean;
  /** Año que se reabriría; `null` si los servicios no coinciden o ninguno respondió. */
  reopenYear: number | null;
  blockers: string[];
}

const REOPEN_SERVICES: ServiceName[] = ['API_LIBRO', 'API_MATERIAL', 'API_CORE'];

/**
 * Comprobación conjunta, antes de reabrir cualquiera: los 3 servicios tienen que permitirlo y coincidir en el año y en
 * el día del cierre. Recibe la respuesta de `checkReopenYear` de cada uno, o el mensaje de error si no respondió.
 */
export function verifyReopenServices(checks: Partial<Record<ServiceName, ReopenCheck | string>>): ReopenVerdict {
  const blockers: string[] = [];
  const answered: [ServiceName, ReopenCheck][] = [];
  for (const s of REOPEN_SERVICES) {
    const c = checks[s];
    if (c === undefined) blockers.push(`Falta comprobar ${s}.`);
    else if (typeof c === 'string') blockers.push(`${s} no respondió: ${c}`);
    else {
      answered.push([s, c]);
      if (c.service && c.service !== s) blockers.push(`La respuesta anotada como ${s} es de ${c.service}.`);
      if (!c.ok) blockers.push(...(c.reasons.length ? c.reasons : ['No admite reabrir.']).map((r) => `${s}: ${r}`));
    }
  }
  const differ = (what: string, value: (c: ReopenCheck) => string | number) => {
    if (new Set(answered.map(([, c]) => value(c))).size <= 1) return false;
    blockers.push(`Los servicios no coinciden en ${what}: ${answered.map(([s, c]) => `${s} ${value(c) || 'sin dato'}`).join(', ')}.`);
    return true;
  };
  const otherYear = differ('el año activo', (c) => c.activeYear);
  differ('el día del cierre', (c) => c.closedDaySantiago);
  return { ok: blockers.length === 0, reopenYear: otherYear ? null : (answered[0]?.[1].reopenYear ?? null), blockers };
}

/**
 * Último recurso si hay que volver atrás el mismo día: reabre en este servicio el año que se cerró. Solo se ejecuta desde
 * el editor de Apps Script (`reabrirAnio`), porque editar `_meta` a mano no surte efecto mientras dure su caché (6 h).
 * No borra nada: los libros del año nuevo quedan y se reutilizan al cerrar otra vez. Se niega, sin cambiar nada, si
 * `checkReopenYear` encuentra algún motivo.
 */
export function reopenYear(deps: ReopenDeps, schema: HeadlessSchema, served: string[]): { reopened: number; books: string[] } {
  // Comprobar y cambiar el año bajo el mismo bloqueo que usa cada guardado: nada puede escribirse entre medio. Dentro se
  // usa un bloqueo nulo porque, en Apps Script, soltarlo en `setReadonly` dejaría el resto sin protección.
  return deps.lock.withLock(ENGINE_LIMITS.lockTimeoutMs, () => {
    deps.props.refresh?.();
    const propio: ReopenDeps = { ...deps, lock: { withLock: (_ms, fn) => fn() } };
    const check = checkReopenYear(propio, schema, served);
    if (!check.ok) throw validation(`${check.reasons.join(' ')} No se cambió nada.`, { reasons: check.reasons });
    const y = check.reopenYear;
    const yearly = servedBookDefs({ schema }, served).filter((b) => b.sharding === 'yearly');
    for (const b of yearly) new HeadlessBook(b, deps.props.get(bookPropertyKey(b, y))!, propio, schema.engine).setReadonly(false);
    deps.props.set(ACTIVE_YEAR_PROP, String(y));
    return { reopened: y, books: yearly.map((b) => `${b.key}_${y}`) };
  });
}

function savedBackup(ctx: ActionContext, year: number, revs: string, drive: DriveApi): string {
  const saved = readCloseRecord(ctx.deps.props);
  if (saved.year !== year || saved.revs !== revs || !saved.fileId) return '';
  try {
    return drive.getFile(saved.fileId).trashed ? '' : saved.fileId;
  } catch {
    return '';
  }
}

// ───────────────────────────── Comparar y restaurar un respaldo ─────────────────────────────

/** Pestañas de un libro dentro del respaldo: filas crudas, con el encabezado en la primera. */
export type SnapshotTables = Record<string, unknown[][]>;

/** Archivo que escribe `runBackup`. */
export interface BackupSnapshot {
  service: string;
  year: number;
  createdAt: number;
  schemaVersion: number;
  books: Record<string, SnapshotTables>;
}

interface SnapshotRecord {
  record: Record<string, unknown>;
  rev: number;
  deleted: boolean;
  /** El contenido no se pudo leer. */
  broken: boolean;
}

/** Filas de una pestaña del respaldo por id (ante duplicados gana la última, como en el motor). */
function snapshotRecords(values: unknown[][] | undefined): Map<string, SnapshotRecord> {
  const [header = [], ...rows] = values ?? [];
  const names = header.map(String);
  const payload = names
    .map((name, i) => ({ i, n: Number(/^payload_(\d+)$/.exec(name)?.[1] ?? NaN) }))
    .filter((c) => !Number.isNaN(c.n))
    .sort((a, b) => a.n - b.n);
  const chunked = new Set(payload.map((c) => c.i));
  const out = new Map<string, SnapshotRecord>();
  for (const row of rows) {
    const columns = Object.fromEntries(names.map((name, i) => [name, (row[i] ?? '') as CellValue]).filter((_, i) => !chunked.has(i)));
    const id = columns.id;
    if (typeof id !== 'string' || id === '') continue;
    const json = payload.map((c) => String(row[c.i] ?? '')).join('');
    let data: Record<string, unknown> = {};
    let broken = false;
    if (json !== '') {
      try {
        data = JSON.parse(json) as Record<string, unknown>;
      } catch {
        broken = true;
      }
    }
    out.set(id, { record: { ...data, ...columns }, rev: Number(columns.rev) || 0, deleted: (columns.deleted_at ?? '') !== '', broken });
  }
  return out;
}

/** Registros vigentes del libro (sin eliminados). */
function currentRecords(book: HeadlessBook, table: string): Map<string, HeadlessRecord> {
  return new Map((book.sync({ sinceRev: 0, tables: [table] }).changes[table]?.upserts ?? []).map((r) => [r.id, r]));
}

export interface TableComparison {
  table: string;
  /** Registros vigentes en el respaldo y en el libro. */
  snapshot: number;
  current: number;
  /** Eliminados que trae el respaldo. */
  snapshotDeleted: number;
  /** Vigentes en el respaldo que no están vigentes en el libro. */
  missing: string[];
  /** Vigentes en el libro que no están vigentes en el respaldo. */
  extra: string[];
  /** Vigentes en ambos con distinto `rev`. `sameContent`: solo cambió la revisión (p. ej. tras restaurar). */
  modified: { id: string; snapshotRev: number; currentRev: number; sameContent: boolean }[];
}

export interface BackupComparison {
  book: string;
  tables: TableComparison[];
  /** Referencias a un estudiante o curso que no está en el respaldo. */
  orphans: { table: string; id: string; field: string; ref: string }[];
  /** Campos con referencias que no se pudieron comprobar porque el respaldo no trae la tabla referida. */
  notChecked: string[];
  /** Pestañas del respaldo que este libro no tiene en su esquema. */
  unknownTables: string[];
}

const REFERENCES: Record<string, string> = { student_id: 'students', course_id: 'courses' };

/**
 * Compara un libro con sus pestañas en un respaldo, sin escribir. Para comprobar referencias entre libros (las fichas
 * están en `DB_CORE`), agregue a `snapshotTables` las pestañas `students` y `courses` del respaldo de API_CORE.
 */
export function compareBackupSnapshot(book: HeadlessBook, snapshotTables: SnapshotTables): BackupComparison {
  const own = new Set(dataTables(book.book).map((t) => t.name));
  const parsed = new Map(Object.entries(snapshotTables).filter(([t]) => t !== '_meta').map(([t, values]) => [t, snapshotRecords(values)]));
  const tables: TableComparison[] = [];
  for (const [table, records] of parsed) {
    if (!own.has(table)) continue;
    const current = currentRecords(book, table);
    const live = [...records].filter(([, r]) => !r.deleted);
    const liveIds = new Set(live.map(([id]) => id));
    tables.push({
      table,
      snapshot: live.length,
      current: current.size,
      snapshotDeleted: records.size - live.length,
      missing: live.filter(([id]) => !current.has(id)).map(([id]) => id),
      extra: [...current.keys()].filter((id) => !liveIds.has(id)),
      modified: live.flatMap(([id, r]) => {
        const cur = current.get(id);
        return cur && cur.rev !== r.rev ? [{ id, snapshotRev: r.rev, currentRev: cur.rev, sameContent: !r.broken && sameContent(cur, r.record) }] : [];
      }),
    });
  }

  const orphans: BackupComparison['orphans'] = [];
  const notChecked = new Set<string>();
  for (const [table, records] of parsed) {
    for (const [id, r] of records) {
      if (r.deleted) continue;
      for (const [field, target] of Object.entries(REFERENCES)) {
        const ref = r.record[field];
        if (typeof ref !== 'string' || ref === '') continue;
        const targets = parsed.get(target);
        if (!targets) notChecked.add(field);
        else if (!targets.has(ref)) orphans.push({ table, id, field, ref });
      }
    }
  }
  const unknownTables = [...parsed.keys()].filter((t) => !own.has(t) && !Object.values(REFERENCES).includes(t));
  return { book: book.book.key, tables, orphans, notChecked: [...notChecked], unknownTables };
}

/** Campos que guardan el id de un archivo de Drive, a cualquier profundidad del registro. */
const FILE_ID_FIELDS = ['drive_id', 'foto_drive_id', 'fileId', 'logo_drive_ids', 'documentos'];

function fileIds(value: unknown, fields: Set<string>, out = new Set<string>()): Set<string> {
  if (!value || typeof value !== 'object') return out;
  for (const [key, v] of Object.entries(value)) {
    if (fields.has(key)) for (const id of Array.isArray(v) ? v : [v]) if (typeof id === 'string' && id !== '') out.add(id);
    fileIds(v, fields, out);
  }
  return out;
}

export interface RestoreOptions {
  /** Incorpora en un libro con datos solo los registros que no tiene; nunca reemplaza uno existente. */
  onlyMissing?: boolean;
  userId: string;
  /** Con Drive se comprueba que los archivos referidos sigan accesibles. */
  drive?: DriveApi;
  fileIdFields?: string[];
}

export interface RestoreReport {
  book: string;
  restored: { table: string; id: string }[];
  /** Ya estaban en el destino: no se tocaron. */
  skipped: { table: string; id: string }[];
  /** No quedaron como en el respaldo: requieren una decisión. */
  conflicts: { table: string; id: string; reason: string }[];
  /** Archivos referidos que no se pueden abrir o están en la papelera. */
  missingFiles: { table: string; id: string; fileId: string; reason: 'papelera' | 'inaccesible' | 'sin_respuesta' }[];
  /** Archivos distintos comprobados; 0 si no se entregó `drive`. */
  checkedFiles: number;
}

/**
 * Restaura las pestañas de un libro del respaldo en `targetBook`, que debe ser una planilla aislada (nunca la que está
 * en las propiedades de producción). Escribe por el motor, en lotes: cada registro recibe una revisión nueva y los
 * eliminados quedan eliminados. Sin `onlyMissing`, exige un destino sin uso. Si se corta, repetir con `onlyMissing`.
 */
export function restoreBackupIsolated(targetBook: HeadlessBook, snapshot: BackupSnapshot, opts: RestoreOptions): RestoreReport {
  const key = targetBook.book.key;
  const source = snapshot.books?.[key];
  if (!source) throw validation(`El respaldo no trae el libro ${key}.`, { books: Object.keys(snapshot.books ?? {}) });
  if (!opts.onlyMissing && targetBook.getMeta(true).globalRev > 0) {
    throw validation('El libro de destino no está vacío: use un libro aislado nuevo, o onlyMissing para agregar solo lo que falta. No se cambió nada.');
  }

  const own = new Map(dataTables(targetBook.book).map((t) => [t.name, t]));
  const fields = new Set(opts.fileIdFields ?? FILE_ID_FIELDS);
  const report: RestoreReport = { book: key, restored: [], skipped: [], conflicts: [], missingFiles: [], checkedFiles: 0 };
  const files = new Map<string, RestoreReport['missingFiles'][number]['reason'] | null>();
  const fileState = (drive: DriveApi, fileId: string) => {
    let state = files.get(fileId);
    if (state === undefined) {
      try {
        state = drive.getFile(fileId).trashed ? 'papelera' : null;
      } catch (err) {
        state = err instanceof ApiError && err.code === 'FORBIDDEN' ? 'inaccesible' : 'sin_respuesta';
      }
      files.set(fileId, state);
    }
    return state;
  };
  const inBatches = (ops: MutateOp[], apply: (res: ReturnType<HeadlessBook['mutate']>) => void = () => {}) => {
    for (let i = 0; i < ops.length; i += ENGINE_LIMITS.maxOpsPerBatch) apply(targetBook.mutate(ops.slice(i, i + ENGINE_LIMITS.maxOpsPerBatch), { userId: opts.userId }));
  };

  for (const [table, values] of Object.entries(source)) {
    if (table === '_meta') continue;
    const records = snapshotRecords(values);
    const def = own.get(table);
    if (!def) {
      for (const id of records.keys()) report.conflicts.push({ table, id, reason: 'La tabla no existe en el libro de destino.' });
      continue;
    }
    const current = currentRecords(targetBook, table);
    const absent = [...records.keys()].filter((id) => !current.has(id));
    const dead = absent.length ? targetBook.tombstoneRevs(table, absent) : new Map<string, number>();
    const ops: MutateOp[] = [];
    const toDelete = new Set<string>();
    for (const [id, r] of records) {
      if (opts.drive && !r.deleted) {
        for (const fileId of fileIds(r.record, fields)) {
          const reason = fileState(opts.drive, fileId);
          if (reason) report.missingFiles.push({ table, id, fileId, reason });
        }
      }
      const cur = current.get(id);
      if (cur) {
        report.skipped.push({ table, id });
        if (r.deleted) report.conflicts.push({ table, id, reason: 'En el respaldo está eliminado y en el destino sigue vigente.' });
        else if (r.broken) report.conflicts.push({ table, id, reason: 'El contenido del respaldo no se puede leer.' });
        else if (!sameContent(cur, r.record)) report.conflicts.push({ table, id, reason: 'El destino tiene otro contenido.' });
      } else if (dead.has(id)) {
        report.skipped.push({ table, id });
        if (!r.deleted) report.conflicts.push({ table, id, reason: 'En el destino está eliminado y en el respaldo sigue vigente.' });
      } else if (r.broken) report.conflicts.push({ table, id, reason: 'El contenido del respaldo no se puede leer.' });
      else if (!id.startsWith(def.idPrefix!)) report.conflicts.push({ table, id, reason: 'El id no corresponde a esta tabla.' });
      // En un libro con datos no se reconstruyen bajas: no hay nada que recuperar.
      else if (r.deleted && opts.onlyMissing) report.skipped.push({ table, id });
      else {
        const data = Object.fromEntries(Object.entries(r.record).filter(([k]) => !SYSTEM.has(k) || k === 'schema_v'));
        ops.push({ table, op: 'upsert', id, expectedRev: 0, data: { ...data, schema_v: Number(data.schema_v) || 1 } });
        if (r.deleted) toDelete.add(id);
      }
    }
    // Las bajas se crean y se eliminan: queda la marca `deleted_at`, como en el original.
    const deletes: MutateOp[] = [];
    inBatches(ops, (res) => {
      for (const done of res.results) {
        report.restored.push({ table, id: done.id });
        if (toDelete.has(done.id)) deletes.push({ table, op: 'delete', id: done.id, expectedRev: done.rev });
      }
    });
    inBatches(deletes);
  }
  report.checkedFiles = files.size;
  return report;
}
