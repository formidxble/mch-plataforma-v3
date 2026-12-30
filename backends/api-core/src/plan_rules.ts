/**
 * Plan de trabajo UTP (docs/02 «plan_*»): validación y normalización en el servidor.
 *
 * - `plan_config`: un registro por año (`plc_<AAAA>`) con los nombres o cargos del equipo principal, los
 *   colaboradores y los grupos.
 * - `plan_tasks`: reuniones, actividades y entregas del año. `codigo`, `project`, `source` y `pme` (dimensión
 *   del PME; vacía: la de su proyecto) salen de `schemas/plan-catalog.json`. Una tarea quitada queda con `trashed: true` (papelera) y se puede restaurar.
 *
 * Se arma un objeto nuevo con los campos conocidos: lo demás se descarta.
 */
import catalog from '../../../schemas/plan-catalog.json' with { type: 'json' };
import { validation } from '../../shared/errors';

const CODES = new Set(catalog.codigos.map((c) => c.id));
const PROJECTS = new Set(catalog.proyectos.map((p) => p.id));
const DIMENSIONS = new Set(['', ...catalog.dimensiones.map((x) => x.id)]);
const SOURCES = new Set(catalog.fuentes.map((f) => f.id));
const KINDS = new Set(['U', 'T', 'C', 'E']);
const STATUSES = new Set(['pendiente', 'en_curso', 'hecha']);
const CHECKS = new Set(['propuesta', 'normativo', 'validada']);
const LANES = new Set(['', 'espera', 'revisar']);

export const TEAM_KEYS = ['team', 'colab', 'groups'] as const;

function text(d: Record<string, unknown>, field: string, max: number, required = false): string {
  const v = d[field] ?? '';
  if (typeof v !== 'string') throw validation(`${field} inválido`, { field });
  const t = v.trim();
  if (t.length > max) throw validation(`${field} supera ${max} caracteres`, { field });
  if (required && !t) throw validation(`Falta ${field}`, { field });
  return t;
}

function oneOf(d: Record<string, unknown>, field: string, allowed: Set<string>, fallback?: string): string {
  const v = text(d, field, 40) || (fallback ?? '');
  if (!allowed.has(v)) throw validation(`${field} inválido`, { field });
  return v;
}

function date(d: Record<string, unknown>, field: string, required = false): string {
  const v = text(d, field, 10, required);
  if (!v) return '';
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== v) throw validation(`${field} debe ser una fecha AAAA-MM-DD`, { field });
  return v;
}

function count(d: Record<string, unknown>, field: string): number | '' {
  const v = d[field];
  if (v === undefined || v === null || v === '') return '';
  if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 999) throw validation(`${field} debe ser un entero entre 0 y 999`, { field });
  return v as number;
}

function year(v: unknown): number {
  if (!Number.isInteger(v) || (v as number) < 2020 || (v as number) > 2100) throw validation('anio inválido', { field: 'anio' });
  return v as number;
}

/** Enlaces que respaldan la tarea (acta, lista, fotos en Drive): `[{ titulo, url }]`, solo https. */
function evidencias(v: unknown): { titulo: string; url: string }[] {
  const field = 'evidencias';
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 20) throw validation('evidencias inválido (máximo 20)', { field });
  return v.map((x) => {
    const e = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const url = text(e, 'url', 1000, true);
    if (!/^https:\/\/[^\s"'<>]+$/.test(url)) throw validation('El enlace de la evidencia debe empezar con https://', { field });
    return { titulo: text(e, 'titulo', 200, true), url };
  });
}

/** `vigente`: la tarea guardada. Una página anterior a API_CORE 0.16.0 no envía `evidencias`; no debe borrarlas. */
export function preparePlanTask(d: Record<string, unknown>, vigente?: () => Record<string, unknown> | undefined): Record<string, unknown> {
  const anio = year(d.anio);
  const title = text(d, 'title', 220, true);
  const out = {
    anio,
    codigo: oneOf(d, 'codigo', CODES),
    status: oneOf(d, 'status', STATUSES, 'pendiente'),
    date_start: date(d, 'date_start', true),
    date_end: date(d, 'date_end', true),
    title,
    action: text(d, 'action', 300) || title,
    project: oneOf(d, 'project', PROJECTS),
    pme: oneOf(d, 'pme', DIMENSIONS),
    kind: oneOf(d, 'kind', KINDS),
    owner: text(d, 'owner', 200, true),
    source: oneOf(d, 'source', SOURCES),
    check: oneOf(d, 'check', CHECKS, 'propuesta'),
    product: text(d, 'product', 4000),
    note: text(d, 'note', 4000),
    drive_ref: text(d, 'drive_ref', 200),
    trashed: d.trashed === true,
    lane: oneOf(d, 'lane', LANES),
    delegate_to: text(d, 'delegate_to', 200),
    ask_date: date(d, 'ask_date'),
    sleep_until: date(d, 'sleep_until'),
    sleep_why: text(d, 'sleep_why', 1000),
    expected: text(d, 'expected', 4000),
    total: count(d, 'total'),
    count: count(d, 'count'),
    evidencias: evidencias(d.evidencias === undefined ? vigente?.()?.evidencias : d.evidencias),
  };
  if (out.date_start > out.date_end) throw validation('La fecha final debe ser igual o posterior al inicio', { field: 'date_end' });
  if (!out.date_start.startsWith(String(anio)) || !out.date_end.startsWith(String(anio))) throw validation(`Las fechas deben ser de ${anio}`, { field: 'date_start' });
  if (out.lane && (out.status !== 'en_curso' || !out.delegate_to || !out.ask_date)) throw validation('Una tarea delegada requiere a quién y cuándo preguntar', { field: 'lane' });
  return out;
}

export function preparePlanConfig(id: string, d: Record<string, unknown>): Record<string, unknown> {
  const anio = year(d.anio);
  if (id !== `plc_${anio}`) throw validation('El id del equipo debe ser plc_<año>', { id });
  const out: Record<string, unknown> = { anio };
  for (const k of TEAM_KEYS) {
    const list = d[k] ?? [];
    if (!Array.isArray(list) || list.length > 100 || !list.every((n) => typeof n === 'string' && n.trim().length <= 200)) throw validation(`${k} inválido`, { field: k });
    out[k] = [...new Set((list as string[]).map((n) => n.trim()).filter(Boolean))];
  }
  if ((out.team as string[]).length === 0) throw validation('El equipo principal no puede quedar vacío', { field: 'team' });
  return out;
}
