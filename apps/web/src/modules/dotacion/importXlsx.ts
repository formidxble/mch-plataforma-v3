/**
 * Lectura limpia de archivos `.xlsx` para cargas masivas en Mantenimiento: solo encabezados y valores planos
 * (usa `lib/xlsxLeer.ts`). Prohibido leer colores, negritas, fuentes o estilos (AGENTS.md §2.3).
 */
import { IMPORTS, readImport, type ImportPlan } from '../../lib/cargas';
import { cellValue } from '../../lib/csv';
import { leerXlsx, type HojaLeida } from '../../lib/xlsxLeer';

const SYSTEM = new Set(['rev', 'updated_at', 'updated_by', 'deleted_at', 'schema_v']);
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const SHEET_ALIASES: Record<string, string> = {
  docentes: 'staffing_teachers',
  dotacion: 'staffing_teachers',
  profesores: 'staffing_teachers',
  asignaciones: 'staffing_assignments',
  carga: 'staffing_assignments',
  config: 'staffing_config',
  configuracion: 'staffing_config',
  horarios: 'staffing_sessions',
  sesiones: 'staffing_sessions',
};

function matchTable(name: string, allowed: readonly string[]): string | null {
  const n = norm(name);
  const direct = allowed.find((t) => norm(t) === n);
  if (direct) return direct;
  const alias = SHEET_ALIASES[n];
  if (alias && allowed.includes(alias)) return alias;
  return null;
}

function normalizeCell(table: string, field: string, raw: string | number): unknown {
  if (field === 'id') return String(raw).trim();
  if (typeof raw === 'number') {
    if (table === 'staffing_sessions' && field === 'fijo') return raw !== 0;
    return raw;
  }
  const s = raw.trim();
  if (s === 'VERDADERO' || s === 'TRUE') return true;
  if (s === 'FALSO' || s === 'FALSE') return false;
  const v = cellValue(s);
  if (table === 'staffing_sessions') {
    if (['anio', 'dia', 'p', 'len'].includes(field) && typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
    if (field === 'fijo' && typeof v === 'string') return /^(true|si|sí|1|x)$/i.test(v);
  }
  return v;
}

function parseSheetRecords(hoja: HojaLeida, table: string): { records: Record<string, unknown>[]; errors: string[] } {
  const headIdx = hoja.rows.findIndex((r) => r.some((c) => String(c ?? '').trim() !== ''));
  if (headIdx < 0) return { records: [], errors: [] };
  const head = hoja.rows[headIdx]!.map((c) => String(c ?? '').trim());
  if (!head.includes('id')) {
    return { records: [], errors: [`Hoja «${hoja.name}»: la primera fila debe tener los nombres de campo e incluir «id».`] };
  }
  const prefix = IMPORTS.find((i) => i.table === table)?.prefix ?? '';
  const records: Record<string, unknown>[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  for (let r = headIdx + 1; r < hoja.rows.length; r++) {
    const row = hoja.rows[r]!;
    if (!row.some((c) => String(c ?? '').trim() !== '')) continue;
    const obj: Record<string, unknown> = {};
    head.forEach((h, c) => {
      if (!h || SYSTEM.has(h)) return;
      const val = row[c];
      if (val === undefined || val === '') return;
      obj[h] = normalizeCell(table, h, val);
    });
    const id = obj.id;
    const rowNum = r + 1;
    if (typeof id !== 'string' || !id.startsWith(prefix)) {
      errors.push(`Hoja «${hoja.name}», fila ${rowNum}: id debe comenzar con «${prefix}».`);
    } else if (seen.has(id)) {
      errors.push(`Hoja «${hoja.name}», fila ${rowNum}: id repetido (${id}).`);
    } else {
      seen.add(id);
    }
    records.push(obj);
  }
  return { records, errors: errors.slice(0, 20) };
}

/** Convierte las hojas leídas de un `.xlsx` (solo valores planos) en un plan de importación. */
export function planDeHojas(hojas: HojaLeida[], allowed: readonly string[], fallback: string): ImportPlan {
  const noVacias = hojas.filter((h) => h.rows.some((r) => r.some((c) => String(c ?? '').trim() !== '')));
  if (!noVacias.length) return { parts: [], errors: ['El archivo .xlsx no tiene filas con datos.'] };

  const reconocibles = noVacias.filter((h) => norm(h.name) !== 'leeme' && matchTable(h.name, allowed) !== null);
  const pares: { table: string; hoja: HojaLeida }[] = [];

  if (reconocibles.length > 0) {
    for (const table of allowed) {
      for (const hoja of reconocibles) {
        if (matchTable(hoja.name, allowed) === table) pares.push({ table, hoja });
      }
    }
  } else {
    const primera = noVacias.find((h) => norm(h.name) !== 'leeme') ?? noVacias[0]!;
    pares.push({ table: fallback, hoja: primera });
  }

  const porTabla = new Map<string, Record<string, unknown>[]>();
  const errors: string[] = [];
  for (const { table, hoja } of pares) {
    const parsed = parseSheetRecords(hoja, table);
    errors.push(...parsed.errors);
    if (parsed.records.length) porTabla.set(table, [...(porTabla.get(table) ?? []), ...parsed.records]);
  }
  const parts = allowed.filter((t) => porTabla.has(t)).map((table) => ({ table, records: porTabla.get(table)! }));
  if (!parts.length && !errors.length) errors.push('El archivo .xlsx no contiene registros importables.');
  return { parts, errors: errors.slice(0, 20) };
}

/** Lee un `.xlsx` en bytes (solo valores planos, sin estilos) y arma el plan de importación. */
export async function planDeXlsx(bytes: Uint8Array<ArrayBuffer>, allowed: readonly string[], fallback: string): Promise<ImportPlan> {
  try {
    const hojas = await leerXlsx(bytes);
    return planDeHojas(hojas, allowed, fallback);
  } catch (err) {
    return { parts: [], errors: [err instanceof Error ? err.message : 'No se pudo leer el archivo Excel .xlsx.'] };
  }
}

/** Lee un archivo de carga masiva: `.xlsx` plano, `.json` o `.csv`. Rechaza formatos antiguos `.xls`/`.ods`. */
export async function leerPlanArchivo(file: File, allowed: readonly string[], fallback: string): Promise<ImportPlan> {
  const name = file.name || '';
  if (/\.xlsx$/i.test(name)) {
    const bytes = new Uint8Array(await file.arrayBuffer()) as Uint8Array<ArrayBuffer>;
    return planDeXlsx(bytes, allowed, fallback);
  }
  if (/\.(xls|ods)$/i.test(name)) {
    return {
      parts: [],
      errors: ['Solo se admiten archivos .xlsx (no .xls ni .ods), CSV o JSON. Guarde la planilla como .xlsx o CSV desde Excel o Google Sheets.'],
    };
  }
  return readImport(await file.text(), allowed, fallback);
}
