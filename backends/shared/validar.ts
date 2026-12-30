/** Validaciones cortas para las reglas de cada tabla: arman el registro campo por campo y nombran el que falla. */
import { validation } from './errors';

export type Data = Record<string, unknown>;

export function texto(v: unknown, field: string, max: number, required = false): string {
  const raw = v ?? '';
  if (typeof raw !== 'string') throw validation(`${field} inválido`, { field });
  const t = raw.trim();
  if (t.length > max) throw validation(`${field} supera ${max} caracteres`, { field });
  if (required && !t) throw validation(`Falta ${field}`, { field });
  return t;
}

/** Texto que debe cumplir un patrón (identificadores, claves). Vacío solo si no es obligatorio. */
export function clave(v: unknown, field: string, re: RegExp, required = true): string {
  const t = texto(v, field, 140, required);
  if (t && !re.test(t)) throw validation(`${field} inválido`, { field });
  return t;
}

export function opcion<T extends string>(v: unknown, field: string, allowed: readonly T[], fallback?: T): T {
  const t = v === undefined || v === null || v === '' ? fallback : v;
  if (!allowed.includes(t as T)) throw validation(`${field} inválido`, { field });
  return t as T;
}

export function fecha(v: unknown, field: string, required = false): string {
  const t = texto(v, field, 10, required);
  if (!t) return '';
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(t) ? Date.parse(`${t}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== t) throw validation(`${field} debe ser una fecha AAAA-MM-DD`, { field });
  return t;
}

export function entero(v: unknown, field: string, min: number, max: number): number {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw validation(`${field} debe ser un entero entre ${min} y ${max}`, { field });
  return v as number;
}

/** Lista de objetos o valores; ausente equivale a vacía. */
export function lista(v: unknown, field: string, max: number): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max) throw validation(`${field} inválido (máximo ${max})`, { field });
  return v;
}

/** Lista de identificadores sin repetir. */
export function ids(v: unknown, field: string, re: RegExp, max: number): string[] {
  return [...new Set(lista(v, field, max).map((x) => clave(x, field, re)))];
}

export function objeto(v: unknown, field: string): Data {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw validation(`${field} inválido`, { field });
  return v as Data;
}

export function sinRepetir(keys: string[], field: string, message: string): void {
  if (new Set(keys).size !== keys.length) throw validation(message, { field });
}

export const RE = {
  course: /^crs_[A-Za-z0-9_-]{1,40}$/,
  student: /^stu_[A-Za-z0-9_-]{1,60}$/,
  user: /^usr_[A-Za-z0-9_-]{1,60}$/,
  subject: /^[a-z0-9-]{2,60}$/,
  oa: /^[A-Za-z0-9_.-]{1,80}$/,
} as const;
