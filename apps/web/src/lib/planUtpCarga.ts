/**
 * Carga del plan de trabajo hecho antes en una aplicación de Apps Script. Acepta dos archivos, juntos o por separado:
 * - el código `.gs`, que trae las tareas iniciales comprimidas (`var SEMILLA = […]`);
 * - la planilla de esa aplicación descargada como `.xlsx`, con lo que el equipo ya avanzó (pestaña «Plan»).
 * Todo se lee en el navegador. El código nunca se ejecuta: solo se descomprime el texto de las tareas.
 */
import type { Equipo, PlanTask } from './planUtp';
import { blankTask, EQUIPO_PARTES, ordenar } from './planUtp';
import { leerXlsx } from './xlsxLeer';

type Fila = Record<string, unknown>;
export interface PlanLeido {
  tareas: PlanTask[];
  equipo: Equipo | null;
  /** Filas que no se pudieron interpretar. */
  omitidas: number;
}

const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const num = (v: unknown): number | '' => (v === '' || v === null || v === undefined || !Number.isInteger(Number(v)) ? '' : Number(v));
const obj = (v: unknown): Fila => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Fila) : {});

const STATUS: Record<string, string> = { PENDIENTE: 'pendiente', EN_CURSO: 'en_curso', HECHA: 'hecha' };
const CHECK: Record<string, string> = { Propuesta: 'propuesta', 'Fin normativo': 'normativo', Validada: 'validada' };

/** El id se deriva del original: volver a cargar el mismo archivo no duplica tareas. */
export const idDe = (original: string) => `plt_${original.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 110)}`;

function tarea(f: Fila, rutas: Fila): PlanTask | null {
  const start = s(f.start);
  const end = s(f.end);
  if (!s(f.id) || !s(f.title) || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || !STATUS[s(f.state)]) return null;
  const lane = s(f.lane);
  return ordenar(
    blankTask(Number(start.slice(0, 4)), {
      id: idDe(s(f.id)),
      codigo: s(f.folder),
      status: STATUS[s(f.state)]!,
      date_start: start,
      date_end: end,
      title: s(f.title),
      action: s(f.action),
      project: s(f.p),
      kind: s(f.kind) as PlanTask['kind'],
      owner: s(f.owner),
      source: s(f.src),
      check: CHECK[s(f.check)] ?? 'propuesta',
      product: s(f.product),
      note: s(f.note),
      drive_ref: s(rutas[s(f.drive)]),
      trashed: f.removed === true,
      lane: lane === 'espera' || lane === 'revisar' ? lane : '',
      delegate_to: s(f.to),
      ask_date: s(f.ask),
      sleep_until: s(f.sleep),
      sleep_why: s(f.why),
      expected: s(f.expect),
      total: num(f.total),
      count: num(f.count),
    }),
  );
}

function equipo(v: unknown): Equipo | null {
  const o = obj(v);
  const out = { team: [], colab: [], groups: [] } as Equipo;
  for (const [k] of EQUIPO_PARTES) out[k] = Array.isArray(o[k]) ? (o[k] as unknown[]).map(s).filter(Boolean) : [];
  return out.team.length ? out : null;
}

async function descomprimir(base64: string): Promise<string> {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
}

/** Tareas iniciales del código `.gs`: el JSON comprimido de `var SEMILLA`. */
export async function leerSemilla(code: string): Promise<Fila> {
  const body = /var\s+SEMILLA\s*=\s*\[([\s\S]*?)\]/.exec(code)?.[1];
  if (!body) throw new Error('El archivo .gs no trae las tareas del plan (falta «SEMILLA»).');
  const base64 = [...body.matchAll(/['"]([A-Za-z0-9+/=]+)['"]/g)].map((m) => m[1]).join('');
  try {
    return obj(JSON.parse(await descomprimir(base64)));
  } catch {
    throw new Error('No se pudieron leer las tareas del archivo .gs: puede estar incompleto.');
  }
}

/** Filas `{ id, datos }` de la pestaña «Plan» de la planilla. */
export async function leerPlanilla(bytes: Uint8Array<ArrayBuffer>): Promise<{ id: string; datos: Fila | null }[]> {
  const hoja = (await leerXlsx(bytes)).find((h) => h.name === 'Plan');
  const head = hoja?.rows[0]?.map(s) ?? [];
  const [id, datos] = [head.indexOf('id'), head.indexOf('datos')];
  if (!hoja || id < 0 || datos < 0) throw new Error('La planilla no tiene la pestaña «Plan» con sus tareas.');
  return hoja.rows
    .slice(1)
    .filter((r) => s(r[id]))
    .map((r) => {
      try {
        return { id: s(r[id]), datos: obj(JSON.parse(s(r[datos]))) };
      } catch {
        return { id: s(r[id]), datos: null };
      }
    });
}

/** Une los archivos elegidos: la planilla manda sobre las tareas iniciales, porque tiene lo avanzado. */
export async function leerPlan(files: { name: string; bytes: Uint8Array<ArrayBuffer> }[]): Promise<PlanLeido> {
  const filas = new Map<string, Fila | null>();
  let rutas: Fila = {};
  let eq: Equipo | null = null;
  const gs = files.filter((f) => /\.(gs|js|txt)$/i.test(f.name));
  const xlsx = files.filter((f) => /\.xlsx$/i.test(f.name));
  if (gs.length + xlsx.length !== files.length || !files.length) throw new Error('Elige el código .gs del plan o su planilla en formato .xlsx.');
  for (const f of gs) {
    const seed = await leerSemilla(new TextDecoder().decode(f.bytes));
    rutas = { ...rutas, ...obj(seed.routes) };
    eq = equipo(seed.actors) ?? eq;
    for (const t of Array.isArray(seed.tasks) ? seed.tasks : []) filas.set(s(obj(t).id), obj(t));
  }
  for (const f of xlsx) {
    for (const r of await leerPlanilla(f.bytes)) {
      if (r.id === '_equipo') eq = equipo(r.datos) ?? eq;
      else filas.set(r.id, r.datos);
    }
  }
  const tareas: PlanTask[] = [];
  let omitidas = 0;
  for (const f of filas.values()) {
    const t = f && tarea(f, rutas);
    if (t) tareas.push(t);
    else omitidas++;
  }
  if (!tareas.length) throw new Error('El archivo no trae tareas.');
  return { tareas, equipo: eq, omitidas };
}
