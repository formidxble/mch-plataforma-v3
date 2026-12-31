/**
 * Acciones de Gestión de API_CORE (docs/03 §2.6, docs/01 §5):
 * - `coverage.candidates`: candidatos para cubrir los bloques de un funcionario ausente (`core.gestion_edit`).
 * - `leave.resolve`: aprueba o rechaza una solicitud y, si se aprueba, crea la ausencia con el material
 *   de cada bloque en el mismo lote atómico (`core.gestion_edit`).
 * - `public.webFeed` (GET público): eventos `web` del calendario, solo campos públicos, en caché 20 min.
 * - `public.cursos` (GET público): id y nombre de los cursos activos, para elegir el curso en la vista de las familias.
 */
import { assertDriveId, readFile, uploadFile } from '../../shared/drive_v3';
import { ApiError, validation } from '../../shared/errors';
import { hasPerm, isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { ActionContext, ActionDef, ApiSuccess } from '../../shared/router';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import type { DriveApi } from '../../shared/types';
import { coversFor, sameBlock } from './gestion_rules';
import { inJornada } from '../../shared/jornada';
import { absenceCovers, coverageCandidates, DEFAULT_COVERAGE_PRIORITY } from './coverage';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const WEBFEED_TTL_SECONDS = 20 * 60;
const WEBFEED_PAST_DAYS = 7;
export const LEAVE_ATTACHMENTS_FOLDER_PROP = 'LEAVE_ATTACHMENTS_FOLDER_ID';

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function requireGestion(u: SessionClaims | null): SessionClaims {
  if (!u || !(isAdmin(u) || hasPerm(u, 'core.gestion_edit'))) throw new ApiError('FORBIDDEN', 'No tiene permiso para esta acción.');
  return u;
}

export function readVariables(ctx: ActionContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of ctx.openBook('DB_CORE').sync({ sinceRev: 0, tables: ['variables'] }).changes.variables?.upserts ?? []) {
    out[r.id.replace(/^var_/, '')] = r.value;
  }
  return out;
}

function tableIfBook(ctx: ActionContext, name: string, year: number): HeadlessRecord[] {
  return tablesIfBook(ctx, [name], year)[name] ?? [];
}

function tablesIfBook(ctx: ActionContext, names: string[], year: number): Record<string, HeadlessRecord[]> {
  try {
    const ch = ctx.openBook('DB_GESTION', year).sync({ sinceRev: 0, tables: names }).changes;
    return Object.fromEntries(names.map((n) => [n, ch[n]?.upserts ?? []]));
  } catch (err) {
    if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') return Object.fromEntries(names.map((n) => [n, []]));
    throw err;
  }
}

/**
 * Registros con fecha que pueden tocar `year`: quedan en el libro que estaba activo al registrarlos, así que se suman
 * el libro de ese año, el anterior y el activo. Con el mismo id manda el activo (la copia que continúa algo de un
 * libro cerrado) y luego el más reciente; `anulada` es lo que se eliminó después del cierre.
 */
function datedRows(ctx: ActionContext, name: string, year: number): HeadlessRecord[] {
  const active = ctx.activeYear();
  const byId = new Map<string, HeadlessRecord>();
  for (const y of new Set([active, year, year - 1])) for (const r of tableIfBook(ctx, name, y)) if (!byId.has(r.id)) byId.set(r.id, r);
  return [...byId.values()].filter((r) => r.anulada !== true);
}

/** Versión agrupada de `datedRows`: lee varias tablas en 1 sola llamada `batchGet` por año. */
function datedTables(ctx: ActionContext, names: string[], year: number): Record<string, HeadlessRecord[]> {
  const active = ctx.activeYear();
  const byTable = new Map(names.map((n) => [n, new Map<string, HeadlessRecord>()]));
  for (const y of new Set([active, year, year - 1])) {
    const res = tablesIfBook(ctx, names, y);
    for (const n of names) {
      const m = byTable.get(n)!;
      for (const r of res[n] ?? []) if (!m.has(r.id)) m.set(r.id, r);
    }
  }
  return Object.fromEntries(names.map((n) => [n, [...byTable.get(n)!.values()].filter((r) => r.anulada !== true)]));
}

/** Fecha de hoy en America/Santiago como `YYYY-MM-DD` (desfase −3 h; suficiente para filtrar por día). */
export function santiagoDate(nowMs: number): string {
  return new Date(nowMs - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isWeb(v: unknown): boolean {
  return v === true || v === 'true' || v === 'TRUE' || v === 'SI' || v === 'Sí' || v === 'SÍ' || v === 1;
}

function materialHasFile(material: unknown, fileId: string): boolean {
  if (!material || typeof material !== 'object') return false;
  const atts = (material as Record<string, unknown>).attachments;
  return Array.isArray(atts) && atts.some((a) => !!a && typeof a === 'object' && (a as Record<string, unknown>).fileId === fileId);
}

function canReadLeaveAttachment(u: SessionClaims, row: HeadlessRecord, table: 'leave_requests' | 'absences', fileId: string): boolean {
  const isStaffManager = isAdmin(u) || hasPerm(u, 'core.gestion_edit');
  const isOwner = row.user_id === u.sub;
  if (table === 'leave_requests') {
    const mats = Array.isArray(row.block_materials) ? row.block_materials : [];
    if (!mats.some((m) => materialHasFile(m, fileId))) return false;
    return isStaffManager || isOwner;
  }
  const covers = Array.isArray(row.block_coverages) ? (row.block_coverages as Record<string, unknown>[]) : [];
  const mats = Array.isArray(row.block_materials) ? (row.block_materials as Record<string, unknown>[]) : [];
  const matchingCovers = covers.filter((c) => materialHasFile(c.material, fileId));
  const matchingMats = mats.filter((m) => materialHasFile(m, fileId));
  if (matchingCovers.length === 0 && matchingMats.length === 0) return false;
  if (isStaffManager || isOwner) return true;
  if (coversFor(u, row.replacement_user_id)) return true;
  if (matchingCovers.some((c) => coversFor(u, c.user_id))) return true;
  return matchingMats.some((m) => covers.some((c) => coversFor(u, c.user_id) && sameBlock(m, c)));
}

export function coreGestionActions(drive?: () => DriveApi): Record<string, ActionDef> {
  return {
    'leave.uploadAttachment': {
      handler(ctx) {
        const u = ctx.user;
        if (!u) throw new ApiError('AUTH_REQUIRED', 'Debe iniciar sesión.');
        if (!drive) throw new ApiError('INTERNAL_ERROR', 'Servicio Drive no disponible.');
        const folderId = ctx.deps.props.get(LEAVE_ATTACHMENTS_FOLDER_PROP);
        if (!folderId) throw new ApiError('INTERNAL_ERROR', `${LEAVE_ATTACHMENTS_FOLDER_PROP} no configurado.`);
        const p = ctx.payload;
        const file = uploadFile(drive(), { name: p.name, mimeType: p.mimeType, dataBase64: p.dataBase64, folderId });
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'leave.uploadAttachment', table: 'leave_requests', record_id: file.id, summary: `bytes=${file.size}` }]);
        return { ok: true, data: { fileId: file.id, name: file.name, mimeType: file.mimeType, size: file.size } };
      },
    },

    'leave.getAttachment': {
      handler(ctx) {
        const u = ctx.user;
        if (!u) throw new ApiError('AUTH_REQUIRED', 'Debe iniciar sesión.');
        if (!drive) throw new ApiError('INTERNAL_ERROR', 'Servicio Drive no disponible.');
        const folderId = ctx.deps.props.get(LEAVE_ATTACHMENTS_FOLDER_PROP);
        if (!folderId) throw new ApiError('INTERNAL_ERROR', `${LEAVE_ATTACHMENTS_FOLDER_PROP} no configurado.`);
        const fileId = assertDriveId(ctx.payload.fileId, 'fileId');
        const year = Number.isInteger(ctx.payload.year) ? (ctx.payload.year as number) : ctx.activeYear();
        const { leave_requests: requests = [], absences = [] } = datedTables(ctx, ['leave_requests', 'absences'], year);
        const allowed =
          requests.some((r) => canReadLeaveAttachment(u, r, 'leave_requests', fileId)) ||
          absences.some((a) => canReadLeaveAttachment(u, a, 'absences', fileId));
        if (!allowed) throw new ApiError('FORBIDDEN', 'Archivo no encontrado o sin acceso.');
        const res = readFile(drive(), fileId, { allowedFolderIds: [folderId] });
        ctx.audit([{ user_id: u.sub, email: u.email, role: u.role, action: 'leave.getAttachment', table: 'leave_requests', record_id: fileId, summary: `bytes=${res.meta.size}` }]);
        return { ok: true, data: { name: res.meta.name, mimeType: res.meta.mimeType, dataBase64: res.dataBase64 } };
      },
    },

    'coverage.candidates': {
      handler(ctx) {
        requireGestion(ctx.user);
        const date = str(ctx.payload.date);
        const userId = str(ctx.payload.userId);
        if (!DATE_RE.test(date)) throw validation('date debe tener formato AAAA-MM-DD', { field: 'date' });
        if (!/^usr_[A-Za-z0-9_-]+$/.test(userId)) throw validation('userId inválido', { field: 'userId' });
        const year = Number(date.slice(0, 4));
        const core = ctx.openBook('DB_CORE').sync({ sinceRev: 0, tables: ['variables', 'users'] }).changes;
        const vars: Record<string, unknown> = {};
        for (const r of core.variables?.upserts ?? []) vars[r.id.replace(/^var_/, '')] = r.value;
        const priority = Array.isArray(vars.coverage_priority) ? (vars.coverage_priority as unknown[]).filter((x): x is string => typeof x === 'string') : DEFAULT_COVERAGE_PRIORITY;
        const gestionYear = tablesIfBook(ctx, ['schedule_blocks', 'absences', 'class_suspensions'], year);
        const active = ctx.activeYear();
        const absById = new Map<string, HeadlessRecord>();
        for (const y of new Set([active, year, year - 1])) {
          const rows = y === year ? (gestionYear.absences ?? []) : tableIfBook(ctx, 'absences', y);
          for (const r of rows) if (!absById.has(r.id)) absById.set(r.id, r);
        }
        const absences = [...absById.values()].filter((r) => r.anulada !== true);
        const blocks = coverageCandidates({
          date,
          absentUserId: userId,
          jornada: ctx.payload.jornada,
          suspensions: gestionYear.class_suspensions ?? [],
          users: core.users?.upserts ?? [],
          blocks: gestionYear.schedule_blocks ?? [],
          absences,
          priority,
        });
        return { ok: true, data: { date, userId, blocks } };
      },
    },

    'leave.resolve': {
      handler(ctx) {
        const u = requireGestion(ctx.user);
        const id = str(ctx.payload.id);
        const expectedRev = ctx.payload.expectedRev;
        const decision = ctx.payload.decision;
        if (!/^req_[A-Za-z0-9_-]+$/.test(id)) throw validation('id de solicitud inválido', { field: 'id' });
        if (!Number.isInteger(expectedRev) || (expectedRev as number) < 1) throw validation('expectedRev es obligatorio', { field: 'expectedRev' });
        if (decision !== 'aprobada' && decision !== 'rechazada') throw validation('decision debe ser aprobada o rechazada', { field: 'decision' });
        const resolution = str(ctx.payload.resolution).slice(0, 2000);
        const book = ctx.openBook('DB_GESTION', ctx.payload.year);
        const req = book.readByIds('leave_requests', [id]).get(id);
        if (!req) throw validation('La solicitud no existe', { id });
        if (req.rev !== expectedRev) {
          throw new ApiError('CONFLICT', 'El registro fue modificado por otro usuario. Actualice antes de guardar.', { id, serverRev: req.rev });
        }
        if (req.status !== 'pendiente') throw validation('La solicitud ya fue resuelta', { id, status: req.status });

        const absenceId = `abs_${id.slice(4)}`;
        const ops: MutateOp[] = [];
        const reqData: Record<string, unknown> = { ...req, status: decision, resolution, resolved_by: u.sub };
        if (decision === 'aprobada') {
          const mode = ctx.payload.replacementMode ?? 'blocks';
          if (mode !== 'blocks' && mode !== 'full_period' && mode !== 'none') throw validation('replacementMode inválido', { field: 'replacementMode' });
          const coverages = Array.isArray(ctx.payload.blockCoverages) ? (ctx.payload.blockCoverages as Record<string, unknown>[]) : [];
          for (const c of coverages) {
            const day = str(c.date);
            if (!DATE_RE.test(day) || day < str(req.date_from) || day > (str(req.date_to) || str(req.date_from)) || !inJornada(req.jornada, c.start, c.end)) {
              throw validation('La cobertura está fuera de la fecha o jornada solicitada.', { field: 'blockCoverages' });
            }
          }
          // El horario manda: solo clases de ese día y de cursos que no estén suspendidos en ese tramo.
          if (coverages.length) {
            const blocks = book.readByIds('schedule_blocks', [...new Set(coverages.map((c) => str(c.block_id)))]);
            const suspensions = tableIfBook(ctx, 'class_suspensions', Number(str(req.date_from).slice(0, 4)));
            for (const c of coverages) {
              const b = blocks.get(str(c.block_id));
              if (!b) throw validation('Uno de los bloques ya no está en el horario. Actualice antes de aprobar.', { field: 'blockCoverages', id: str(c.block_id) });
              if ((b.type && b.type !== 'clase') || !inJornada(req.jornada, b.start, b.end)) throw validation('La cobertura no corresponde a una clase de la jornada solicitada.', { field: 'blockCoverages', id: b.id });
              if (suspensions.some((x) => absenceCovers(x, str(c.date)) && Array.isArray(x.courses) && x.courses.includes(b.course_id) && inJornada(x.jornada, b.start, b.end))) {
                throw validation('Ese curso no tiene clases ese día: no necesita reemplazo.', { field: 'blockCoverages', id: b.id });
              }
            }
          }
          const materials = Array.isArray(req.block_materials) ? (req.block_materials as Record<string, unknown>[]) : [];
          ops.push({
            table: 'absences',
            op: 'upsert',
            id: absenceId,
            expectedRev: 0,
            data: {
              user_id: req.user_id,
              date_from: req.date_from,
              date_to: str(req.date_to) || req.date_from,
              kind: str(req.kind) || 'permiso',
              jornada: req.jornada ?? '',
              note: '',
              leave_request_id: id,
              replacement_mode: mode,
              replacement_user_id: mode === 'full_period' ? str(ctx.payload.replacementUserId) : '',
              block_materials: Array.isArray(req.block_materials) ? req.block_materials : [],
              block_coverages: coverages.map((c) => ({
                date: str(c.date),
                block_id: str(c.block_id),
                start: str(c.start),
                end: str(c.end),
                user_id: str(c.user_id),
                material: materials.find((m) => sameBlock(m, c)) ?? null,
              })),
            },
          });
          reqData.absence_id = absenceId;
        }
        ops.unshift({ table: 'leave_requests', op: 'upsert', id, expectedRev: req.rev, data: reqData });
        const res = book.mutate(ops, { userId: u.sub });
        ctx.audit(
          res.results.map((r) => ({ user_id: u.sub, email: u.email, role: u.role, action: 'leave.resolve', table: r.table, record_id: r.id, summary: `${decision} rev=${r.rev}` })),
        );
        return { ok: true, rev: res.rev, data: { results: res.results } };
      },
    },
  };
}

export function coreGetActions(): Record<string, (ctx: ActionContext) => ApiSuccess> {
  return {
    'public.cursos': (ctx) => {
      const key = 'mch:cursospub';
      const cached = ctx.deps.cache.get(key);
      if (cached) return { ok: true, data: JSON.parse(cached) as unknown };
      const cursos = (ctx.openBook('DB_CORE').sync({ sinceRev: 0, tables: ['courses'] }).changes.courses?.upserts ?? [])
        .filter((c) => c.status !== 'inactivo')
        .sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name)))
        .map((c) => ({ id: c.id, nombre: str(c.name) }));
      const data = { cursos };
      ctx.deps.cache.put(key, JSON.stringify(data), WEBFEED_TTL_SECONDS);
      return { ok: true, data };
    },
    'public.webFeed': (ctx) => {
      const year = ctx.activeYear();
      const key = `mch:webfeed:${year}`;
      const cached = ctx.deps.cache.get(key);
      if (cached) {
        try {
          return { ok: true, data: JSON.parse(cached) as unknown };
        } catch {
          /* caché corrupta: se recalcula */
        }
      }
      const from = santiagoDate(ctx.deps.clock.now() - WEBFEED_PAST_DAYS * 86_400_000);
      // Tras el cierre siguen a la vista los últimos días de diciembre y lo que ya estaba agendado para el año nuevo.
      const events = datedRows(ctx, 'calendar_events', year)
        .filter((e) => isWeb(e.web) && str(e.date) >= from)
        .map((e) => ({
          id: e.id,
          date: str(e.date),
          time: str(e.time),
          title: str(e.title),
          section: str(e.section),
          public_detail: str(e.public_detail),
        }))
        .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
      const data = { year, generatedAt: ctx.deps.clock.now(), events };
      ctx.deps.cache.put(key, JSON.stringify(data), WEBFEED_TTL_SECONDS);
      return { ok: true, data };
    },
  };
}
