/**
 * Notas de apoyo del docente (sin interfaz). Se guardan como enteros: 45 es 4,5. `NA` (no evaluado) y vacío no entran al
 * promedio. No son las notas oficiales ni se mezclan con `grades`.
 */
import type { Datos } from './apuntes';
import type { Rec } from './sync';

export type Nota = number | 'NA';
export interface Columna {
  id: string;
  titulo: string;
  fecha: string;
  evaluacion_id: string;
  peso: number;
}
export type Filas = Record<string, Record<string, Nota>>;
export const MAX_COLUMNAS = 40;

const s = (v: unknown) => (typeof v === 'string' ? v : '');

export const columnasDe = (r: Datos | undefined): Columna[] => (Array.isArray(r?.columnas) ? (r.columnas as Columna[]) : []);
export const filasDe = (r: Datos | undefined): Filas => (r?.filas && typeof r.filas === 'object' ? (r.filas as Filas) : {});

/** «45», «4,5», «4.5» o «5» → 45, 45, 45, 50. `''` borra la nota; `null` es algo que no es una nota. */
export function leerNota(texto: string): Nota | '' | null {
  const t = texto.trim().toUpperCase();
  if (!t) return '';
  if (t === 'NA' || t === 'N/A') return 'NA';
  const m = /^([1-7])(?:[.,]?(\d))?$/.exec(t);
  if (!m) return null;
  const n = Number(m[1]) * 10 + Number(m[2] ?? 0);
  return n >= 10 && n <= 70 ? n : null;
}

export const textoNota = (n: Nota | '' | null | undefined): string => (n === 'NA' ? 'NA' : typeof n === 'number' ? `${Math.floor(n / 10)},${n % 10}` : '');

/** Promedio ponderado con un decimal (3,95 sube a 4,0). `null` si no hay ninguna nota. */
export function promedio(fila: Record<string, Nota> | undefined, columnas: Columna[]): number | null {
  let suma = 0;
  let pesos = 0;
  for (const c of columnas) {
    const v = fila?.[c.id];
    if (typeof v !== 'number') continue;
    suma += v * c.peso;
    pesos += c.peso;
  }
  return pesos ? Math.round(suma / pesos) : null;
}

/** Promedio simple de una lista de notas ya calculadas (el del curso en una columna o en el final). */
export function promedioDe(notas: (Nota | null | undefined)[]): number | null {
  const n = notas.filter((x): x is number => typeof x === 'number');
  return n.length ? Math.round(n.reduce((a, b) => a + b, 0) / n.length) : null;
}

export interface CambioNota {
  student: string;
  columna: string;
  nota: Nota | '';
}

/** Aplica notas sobre la planilla; ignora las de una columna que ya no existe. */
export function ponerNotas(d: Datos, cambios: CambioNota[]): Datos {
  const existe = new Set(columnasDe(d).map((c) => c.id));
  const filas: Filas = { ...filasDe(d) };
  for (const x of cambios) {
    if (!existe.has(x.columna)) continue;
    const fila = { ...filas[x.student] };
    if (x.nota === '') delete fila[x.columna];
    else fila[x.columna] = x.nota;
    if (Object.keys(fila).length) filas[x.student] = fila;
    else delete filas[x.student];
  }
  return { ...d, columnas: columnasDe(d), filas };
}

const porFecha = (a: Columna, b: Columna) => (a.fecha || '9999').localeCompare(b.fecha || '9999');

/** Agrega columnas nuevas o cambia las que ya están (mismo id), ordenadas por fecha. */
export function ponerColumnas(d: Datos, nuevas: Columna[]): Datos {
  const ids = new Set(nuevas.map((c) => c.id));
  return { ...d, columnas: [...columnasDe(d).filter((c) => !ids.has(c.id)), ...nuevas].sort(porFecha).slice(0, MAX_COLUMNAS), filas: filasDe(d) };
}

export function quitarColumna(d: Datos, id: string): Datos {
  const filas: Filas = {};
  for (const [st, fila] of Object.entries(filasDe(d))) {
    const { [id]: _fuera, ...resto } = fila;
    if (Object.keys(resto).length) filas[st] = resto;
  }
  return { ...d, columnas: columnasDe(d).filter((c) => c.id !== id), filas };
}

/** Evaluaciones sumativas del calendario que todavía no son columna de esta planilla. */
export function evaluacionesPorTraer(evals: Rec[], k: { course_id: string; asignatura: string; periodo: string }, columnas: Columna[], semestreDe: (fecha: string) => string): Columna[] {
  const ya = new Set(columnas.flatMap((c) => [c.id, c.evaluacion_id]));
  return evals
    .filter((e) => e.course_id === k.course_id && e.asignatura === k.asignatura && e.tipo !== 'formativa' && semestreDe(s(e.date)) === k.periodo && !ya.has(e.id))
    .map((e) => ({ id: e.id, titulo: s(e.titulo).slice(0, 120) || 'Evaluación', fecha: s(e.date), evaluacion_id: e.id, peso: 1 }))
    .sort(porFecha);
}

/** Notas pegadas desde una planilla de cálculo, a partir de una celda. `malas` cuenta lo que no es una nota. */
export function leerPegado(texto: string, desde: { fila: number; col: number }, students: string[], columnas: string[]): { cambios: CambioNota[]; malas: number } {
  const cambios: CambioNota[] = [];
  let malas = 0;
  texto
    .replace(/\r/g, '')
    .replace(/\n$/, '')
    .split('\n')
    .forEach((linea, i) =>
      linea.split('\t').forEach((celda, j) => {
        const student = students[desde.fila + i];
        const columna = columnas[desde.col + j];
        const nota = leerNota(celda);
        if (!student || !columna || nota === null) {
          if (celda.trim()) malas++;
        } else cambios.push({ student, columna, nota });
      }),
    );
  return { cambios, malas };
}
