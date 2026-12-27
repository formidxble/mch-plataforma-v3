/**
 * Validación en el servidor de la gestión diaria (docs/02): cursos sin clases y datos del personal.
 * Se aplica en `mutate` (prepareOps); las importaciones masivas no pasan por aquí.
 */
import { ApiError, validation } from '../../shared/errors';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const SUSPENSION_JORNADAS = ['ambas', 'manana', 'tarde'] as const;
const MAX_REASON = 200;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function validDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const COURSE_ID = /^crs_[A-Za-z0-9_-]{1,40}$/;

/**
 * Curso sin clases: rango de fechas válido, al menos un curso, jornada conocida y motivo breve.
 * Los cursos están en otro libro (DB_CORE): aquí se valida el formato del id, no su existencia.
 */
export function prepareSuspension(data: Record<string, unknown>): Record<string, unknown> {
  const from = str(data.date_from);
  const to = str(data.date_to) || from;
  if (!validDate(from) || !validDate(to)) throw validation('Fechas inválidas (AAAA-MM-DD)');
  if (to < from) throw validation('La fecha de término es anterior a la de inicio');
  const courses = Array.isArray(data.courses) ? [...new Set(data.courses.filter((c): c is string => typeof c === 'string'))] : [];
  if (courses.length === 0) throw validation('Indique al menos un curso');
  if (courses.some((c) => !COURSE_ID.test(c))) throw validation('Curso inválido');
  const jornada = str(data.jornada) || 'ambas';
  if (!(SUSPENSION_JORNADAS as readonly string[]).includes(jornada)) throw validation('Jornada inválida');
  const reason = str(data.reason);
  if (!reason) throw validation('Indique el motivo');
  if (reason.length > MAX_REASON) throw validation(`El motivo no puede superar ${MAX_REASON} caracteres`);
  return { ...data, date_from: from, date_to: to, courses, jornada, reason };
}

/** Cumpleaños `MM-DD` (sin año) o vacío. */
export function normBirthday(v: unknown): string {
  const s = str(v);
  if (!s) return '';
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) throw validation('Cumpleaños inválido (use MM-DD)');
  const mm = Number(m[1]);
  const dd = Number(m[2]);
  const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mm - 1];
  if (!max || dd < 1 || dd > max) throw validation('Cumpleaños inválido (use MM-DD)');
  return `${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

const HOURS_KEYS = ['contrato', 'lectivas', 'no_lectivas'] as const;

/** Horas en número decimal: acepta `44`, `37,5` o `28:30` (formato del sistema anterior). */
export function parseHours(v: unknown): number {
  if (v === undefined || v === null || v === '') return 0;
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  const hm = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  if (hm) return Number(hm[1]) + Number(hm[2]) / 60;
  return /^\d{1,2}([.,]\d{1,2})?$/.test(s) ? Number(s.replace(',', '.')) : Number.NaN;
}

/** Horas semanales del contrato (cronológicas, 0 a 44), guardadas como número con 2 decimales. */
export function normHours(v: unknown): Record<string, number> {
  if (v === undefined || v === null || v === '') return { contrato: 0, lectivas: 0, no_lectivas: 0 };
  if (typeof v !== 'object' || Array.isArray(v)) throw validation('Horas inválidas');
  const src = v as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const k of HOURS_KEYS) {
    const n = parseHours(src[k]);
    if (!Number.isFinite(n) || n < 0 || n > 44) throw validation(`Horas ${k.replace('_', ' ')} inválidas (0 a 44)`);
    out[k] = Math.round(n * 100) / 100;
  }
  if (out.contrato! > 0 && out.lectivas! + out.no_lectivas! > out.contrato! + 0.01) throw validation('Las horas lectivas y no lectivas superan las de contrato');
  return out;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function timeMin(v: string): number {
  const m = TIME_RE.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number.NaN;
}

/** La persona cubre directamente o reemplaza a quien fue asignado. */
export function coversFor(u: { sub: string; replacesUserId: string | null }, id: unknown): boolean {
  return typeof id === 'string' && id !== '' && (id === u.sub || (!!u.replacesUserId && id === u.replacesUserId));
}

/**
 * Material y cobertura del mismo bloque el mismo día. El bloque se repite cada semana, así que la fecha manda;
 * un material sin fecha (solicitudes antiguas) vale para todas.
 */
export function sameBlock(material: Record<string, unknown>, cover: Record<string, unknown>): boolean {
  const id = str(material.block_id);
  return id !== '' && id === str(cover.block_id) && (!str(material.date) || str(material.date) === str(cover.date));
}

/**
 * Valida formato y solapamiento horario de `space_bookings` en el servidor (evita doble reserva
 * simultánea del mismo espacio). Respeta registros históricos/mínimos sin `start`/`end`.
 */
export function validateSpaceBookingOverlaps(ops: MutateOp[], existing: Map<string, HeadlessRecord>): void {
  const bookingOps = ops.filter((o) => o.table === 'space_bookings');
  if (bookingOps.length === 0) return;

  const active = new Map<string, Record<string, unknown>>();
  for (const [id, rec] of existing) if (rec.anulada !== true) active.set(id, rec);

  // Primero aplicamos eliminaciones y reemplazos del propio lote para permitir mover una reserva en 1 paso.
  for (const op of bookingOps) {
    if (op.op === 'delete') {
      active.delete(op.id);
      continue;
    }
    if (!op.data) continue;
    const d = op.data;
    if (d.anulada === true) {
      active.delete(op.id);
      continue;
    }
    const date = str(d.date);
    const spaceId = str(d.space_id);
    if (!validDate(date)) throw validation('Fecha de reserva inválida (AAAA-MM-DD)', { field: 'date' });
    if (!spaceId) throw validation('Debe indicar el espacio', { field: 'space_id' });
    const start = str(d.start);
    const end = str(d.end);
    if (start || end) {
      const s = timeMin(start);
      const e = timeMin(end);
      if (!Number.isFinite(s) || !Number.isFinite(e) || s >= e) {
        throw validation('Horario de reserva inválido (inicio debe ser anterior al término)', { field: 'start' });
      }
    }
    active.set(op.id, { ...d, id: op.id, date, space_id: spaceId, start, end });
  }

  for (const op of bookingOps) {
    if (op.op === 'delete' || !op.data) continue;
    const cur = active.get(op.id);
    if (!cur) continue;
    const start = str(cur.start);
    const end = str(cur.end);
    if (!start || !end) continue;
    const s = timeMin(start);
    const e = timeMin(end);
    const spaceId = str(cur.space_id);
    const date = str(cur.date);
    for (const [otherId, other] of active) {
      if (otherId === op.id) continue;
      if (str(other.space_id) !== spaceId || str(other.date) !== date) continue;
      const os = timeMin(str(other.start));
      const oe = timeMin(str(other.end));
      if (!Number.isFinite(os) || !Number.isFinite(oe)) continue;
      if (s < oe && os < e) {
        throw new ApiError('CONFLICT', 'El espacio ya está reservado en ese horario.', { space_id: spaceId, date, clashId: otherId });
      }
    }
  }
}
