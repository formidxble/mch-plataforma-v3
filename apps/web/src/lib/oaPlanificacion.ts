/**
 * Reutilización de los Objetivos de Aprendizaje al planificar (sin interfaz): para un curso y asignatura reúne lo que
 * dicen el catálogo, el historial 2025-2026, el DIA y el banco, y propone meses para el cronograma anual.
 */
import { type Catalog, type CatOa, oasDe } from './catalog';
import type { Cambio, Fila } from './cronograma';
import type { PlanHistory } from './historialPlan';
import { UMBRAL_CRITICO, type LogroOa } from './informesMaterial';

/** Parte de un curso, asignatura y unidad del catálogo que corresponde a un registro del historial. */
export interface Ubicacion {
  curso: string;
  asignatura: string;
  unidad: string;
}

const EJES = ['biologia', 'fisica', 'quimica'];

/**
 * Lleva el historial al catálogo. En 1° y 2° medio Biología, Física y Química se planificaron como asignaturas aparte y
 * en el catálogo son ejes de Ciencias Naturales (`fisica` unidad `2` → `ciencias-naturales` unidad `fisica-2`).
 */
export function ubicacionEnCatalogo(p: Pick<PlanHistory, 'curso' | 'asignatura' | 'unidad'>): Ubicacion {
  if ((p.curso === '1m' || p.curso === '2m') && EJES.includes(p.asignatura)) return { curso: p.curso, asignatura: 'ciencias-naturales', unidad: p.unidad ? `${p.asignatura}-${p.unidad}` : '' };
  return { curso: p.curso, asignatura: p.asignatura, unidad: p.unidad };
}

export interface UsoPrevio {
  anio: number;
  unidad: string;
  planId: string;
}

const deAsignatura = (history: PlanHistory[], curso: string, asignatura: string) =>
  history.filter((p) => p.estado !== 'vacia').flatMap((p) => {
    const u = ubicacionEnCatalogo(p);
    return u.curso === curso && u.asignatura === asignatura ? [{ p, unidad: u.unidad }] : [];
  });

/** En qué unidad se planificó antes cada OA (una entrada por año y unidad; lo más reciente primero). */
export function usosPrevios(history: PlanHistory[], curso: string, asignatura: string): Map<string, UsoPrevio[]> {
  const out = new Map<string, UsoPrevio[]>();
  for (const { p, unidad } of deAsignatura(history, curso, asignatura)) {
    if (p.tipo !== 'unidad') continue;
    for (const oa of new Set(p.oas)) {
      const list = out.get(oa) ?? [];
      if (!list.some((x) => x.anio === p.anio && x.unidad === unidad)) list.push({ anio: p.anio, unidad, planId: p.id });
      out.set(oa, list);
    }
  }
  for (const list of out.values()) list.sort((a, b) => b.anio - a.anio || a.unidad.localeCompare(b.unidad, 'es', { numeric: true }));
  return out;
}

export interface OrigenOas {
  /** `programa` o el año del historial. */
  origen: 'programa' | number;
  oas: string[];
}

/** Conjuntos de OA que se pueden reutilizar en una unidad: los del programa y los planificados cada año anterior. */
export function oasReutilizables(cat: Catalog, history: PlanHistory[], curso: string, asignatura: string, unidad: string): OrigenOas[] {
  if (!curso || !asignatura || !unidad) return [];
  const orden = new Map(cat.oas.map((o, i) => [o.id, i]));
  const out: OrigenOas[] = [];
  const programa = oasDe(cat, curso, asignatura, unidad).map((o) => o.id);
  if (programa.length) out.push({ origen: 'programa', oas: programa });
  const porAnio = new Map<number, Set<string>>();
  for (const { p, unidad: u } of deAsignatura(history, curso, asignatura)) {
    if (p.tipo !== 'unidad' || u !== unidad) continue;
    const set = porAnio.get(p.anio) ?? new Set<string>();
    for (const oa of p.oas) if (orden.has(oa)) set.add(oa);
    porAnio.set(p.anio, set);
  }
  for (const [anio, set] of [...porAnio].sort((a, b) => b[0] - a[0])) if (set.size) out.push({ origen: anio, oas: [...set].sort((a, b) => orden.get(a)! - orden.get(b)!) });
  return out;
}

/* ---------- Curso anterior ---------- */

const NIVELES = ['1b', '2b', '3b', '4b', '5b', '6b', '7b', '8b', '1m', '2m', '3m', '4m'];
const LENGUAJE = 'lenguaje-y-comunicacion';
const LENGUA = 'lengua-y-literatura';

/** Mismo ramo un curso antes (en 7° básico, Lengua y Literatura sigue a Lenguaje y Comunicación de 6°). */
export function cursoAnterior(cat: Catalog, curso: string, asignatura: string): { curso: string; asignatura: string } | null {
  const i = NIVELES.indexOf(curso);
  if (i < 1) return null;
  const previo = NIVELES[i - 1]!;
  const hay = (a: string) => cat.oas.some((o) => o.curso === previo && o.asignatura === a);
  if (hay(asignatura)) return { curso: previo, asignatura };
  if (asignatura === LENGUA && hay(LENGUAJE)) return { curso: previo, asignatura: LENGUAJE };
  return null;
}

/** OA del curso anterior con logro crítico en el DIA: base que conviene reforzar antes de avanzar. */
export function basePorReforzar(cat: Catalog, logros: Map<string, LogroOa>, curso: string, asignatura: string): { oa: CatOa; logro: LogroOa }[] {
  const prev = cursoAnterior(cat, curso, asignatura);
  if (!prev) return [];
  return oasDe(cat, prev.curso, prev.asignatura)
    .flatMap((oa) => {
      const logro = logros.get(oa.id);
      return logro && logro.logro < UMBRAL_CRITICO ? [{ oa, logro }] : [];
    })
    .sort((a, b) => a.logro.logro - b.logro.logro);
}

/* ---------- Texto de un OA como objetivo de clase ---------- */

/** «OA 5 · Demostrar que comprenden…»: la descripción oficial sin las viñetas. */
export function objetivoDesdeOa(oa: CatOa): string {
  const base = oa.descripcion.split('•')[0]!.replace(/\s+/g, ' ').trim().replace(/[:;,]$/, '');
  return `${oa.codigo} · ${base}`;
}

/* ---------- Cronograma del año anterior ---------- */

export interface Propuesta {
  anio: number;
  /** Clave de la fila → meses y clases propuestas (solo filas sin meses marcados). */
  cambios: Record<string, Cambio>;
}

const CASI_TODO_EL_ANIO = 8;
const mesDe = (iso: string): number => Number(/^\d{4}-(\d{2})-\d{2}/.exec(iso)?.[1] ?? 0);

/**
 * Meses y clases de cada unidad según el último año con cronograma. Mandan las fechas de la planificación; después, el
 * cronograma por unidad; y si iba por OA, los meses de los OA propios de la unidad (los que no comparte con otra) o, si
 * no tiene, los de todos sus OA. No toca lo que el docente ya marcó.
 */
export function propuestaCronograma(cat: Catalog, history: PlanHistory[], filas: Fila[], a: { curso: string; asignatura: string; anio: number }): Propuesta | null {
  const suyas = deAsignatura(history, a.curso, a.asignatura).filter(({ p }) => p.anio < a.anio);
  // El cronograma antiguo guarda el código («OA 5»), no el id del catálogo.
  const idDe = new Map(oasDe(cat, a.curso, a.asignatura).map((o) => [o.codigo.toUpperCase(), o.id]));
  for (const anio of [...new Set(suyas.map(({ p }) => p.anio))].sort((x, y) => y - x)) {
    const delAnio = suyas.filter(({ p }) => p.anio === anio);
    const cron = delAnio.filter(({ p }) => p.tipo === 'cronograma').flatMap(({ p }) => p.cronograma.flatMap((c) => c.oa.split('/').map((x) => ({ oa: idDe.get(x.replace(/\s+/g, ' ').trim().toUpperCase()) ?? x.trim(), meses: c.meses, unidad: /^unidad\s+(\d+)/i.exec(x.trim())?.[1] ?? '' }))));
    const oasDeUnidad = (u: string): string[] => {
      const planificados = delAnio.filter(({ p, unidad }) => p.tipo === 'unidad' && unidad === u).flatMap(({ p }) => p.oas);
      return [...new Set(planificados.length ? planificados : oasDe(cat, a.curso, a.asignatura, u).map((o) => o.id))];
    };
    const unidades = [...new Set(filas.map((f) => f.unidad).filter(Boolean))];
    const porUnidad = new Map(unidades.map((u) => [u, oasDeUnidad(u)]));
    const veces = new Map<string, number>();
    for (const list of porUnidad.values()) for (const oa of list) veces.set(oa, (veces.get(oa) ?? 0) + 1);
    const cambios: Record<string, Cambio> = {};
    for (const f of filas) {
      if (!f.unidad || f.meses.length) continue;
      const planes = delAnio.filter(({ p, unidad }) => p.tipo === 'unidad' && unidad === f.unidad).map(({ p }) => p);
      const meses = new Set<number>();
      for (const p of planes) {
        const desde = mesDe(p.inicio);
        const hasta = mesDe(p.termino) || desde;
        if (desde && hasta >= desde) for (let m = Math.max(3, desde); m <= Math.min(12, hasta); m++) meses.add(m);
      }
      // Algunos cronogramas iban por unidad («Unidad 2») y no por OA.
      if (!meses.size) for (const c of cron) if (c.unidad && c.unidad === f.unidad) for (const m of c.meses) if (m >= 3 && m <= 12) meses.add(m);
      if (!meses.size) {
        const oas = porUnidad.get(f.unidad) ?? [];
        const propios = oas.filter((oa) => veces.get(oa) === 1);
        const suficientes = cron.some((c) => propios.includes(c.oa));
        const usar = new Set(suficientes ? propios : oas);
        for (const c of cron) if (usar.has(c.oa)) for (const m of c.meses) if (m >= 3 && m <= 12) meses.add(m);
        // Solo OA compartidos y casi todo el año: no dice cuándo va esta unidad.
        if (!suficientes && meses.size >= CASI_TODO_EL_ANIO) continue;
      }
      if (!meses.size) continue;
      const sesiones = Math.max(0, ...planes.map((p) => p.sesiones_previstas ?? p.sesiones_escritas ?? 0));
      cambios[f.key] = { meses: [...meses].sort((x, y) => x - y), ...(f.sesiones || !sesiones ? {} : { sesiones: Math.min(200, sesiones) }) };
    }
    if (Object.keys(cambios).length) return { anio, cambios };
  }
  return null;
}
