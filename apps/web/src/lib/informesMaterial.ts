/**
 * Resultados agregados que orientan la planificación (tabla `material_reports`, docs/13): SIMCE por prueba, DIA por
 * curso y asignatura, y avance de la importación de material. Sin interfaz y sin datos de estudiantes.
 */
import { cicloDeNivel, isPublished } from './bancoCiclos';
import type { CatalogIndex } from '../modules/material/useCatalog';
import type { CatOa } from './catalog';
import type { Rec } from './sync';

type Raw = Record<string, unknown>;
const s = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const objs = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x)) : []);
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null);

/* ---------- Formas ---------- */

export interface SimceNiveles {
  insuficiente: number;
  elemental: number;
  adecuado: number;
}
export interface SimceAnio {
  anio: number;
  puntaje: number | null;
  nacional: number | null;
  insuficiente: number | null;
  elemental: number | null;
  adecuado: number | null;
  no_representativo: boolean;
}
export interface SimceReport {
  id: string;
  anio: number;
  /** Curso evaluado (id del catálogo) y asignatura como en `estandares_simce` («Lectura», «Matemática»…). */
  curso: string;
  asignatura: string;
  puntaje: number | null;
  nacional: number | null;
  gse: number | null;
  dependencia: number | null;
  niveles: SimceNiveles | null;
  historia: SimceAnio[];
  ejes: { eje: string; valor: number | null; historia: { anio: number; valor: number }[] }[];
  /** «más alto», «similar» o «más bajo» (significancia del informe oficial). */
  vs_nacional: string;
  vs_gse: string;
  vs_anterior: string;
  nota: string;
  fuente: string;
}

export interface DiaOa {
  /** Id del catálogo; vacío si el código no está en él. */
  oa: string;
  codigo: string;
  eje: string;
  logro: number | null;
  preguntas: number;
}
export interface DiaReport {
  id: string;
  anio: number;
  periodo: string;
  curso: string;
  letra: string;
  /** Id de asignatura del catálogo. */
  asignatura: string;
  estudiantes: number | null;
  niveles: { I: number; II: number; III: number } | null;
  /** Puntos porcentuales de estudiantes que avanzaron de nivel desde el diagnóstico. */
  avanza: number | null;
  logro_promedio: number | null;
  ejes: { eje: string; logro: number | null }[];
  oas: DiaOa[];
  preguntas: { n: string; oa: string; codigo: string; eje: string; indicador: string; logro: number | null; parcial: number | null }[];
}

export interface ImportReport {
  id: string;
  generado: string;
  pasos: { id: string; nombre: string; quien: string; archivos: number }[];
  detenidos: { motivo: string; archivos: number }[];
  por_aprobar: number;
  grupos: { curso: string; asignatura: string; archivos: number; listos: number; actividades: number; por_aprobar: number }[];
}

export interface Informes {
  simce: SimceReport[];
  dia: DiaReport[];
  importacion: ImportReport | null;
}

const PERIODO_ORDEN: Record<string, number> = { diagnostico: 0, intermedio: 1, monitoreo: 1, cierre: 2 };
export const periodoDia = (p: string): string => ({ diagnostico: 'Diagnóstico', intermedio: 'Monitoreo intermedio', monitoreo: 'Monitoreo intermedio', cierre: 'Cierre' })[p] ?? p;
/** Orden cronológico de una medición. */
export const momento = (r: { anio: number; periodo: string }): number => r.anio * 10 + (PERIODO_ORDEN[r.periodo] ?? 0);

/* ---------- Lectura tolerante ---------- */

function simceDe(r: Rec): SimceReport {
  const niv = obj(r.niveles);
  return {
    id: r.id,
    anio: Number(r.anio) || 0,
    curso: s(r.curso),
    asignatura: s(r.asignatura),
    puntaje: n(r.puntaje),
    nacional: n(r.nacional),
    gse: n(r.gse),
    dependencia: n(r.dependencia),
    niveles: niv && n(niv.adecuado) !== null ? { insuficiente: n(niv.insuficiente) ?? 0, elemental: n(niv.elemental) ?? 0, adecuado: n(niv.adecuado) ?? 0 } : null,
    historia: objs(r.historia)
      .map((h) => ({ anio: Number(h.anio) || 0, puntaje: n(h.puntaje), nacional: n(h.nacional), insuficiente: n(h.insuficiente), elemental: n(h.elemental), adecuado: n(h.adecuado), no_representativo: h.no_representativo === true }))
      .sort((a, b) => a.anio - b.anio),
    ejes: objs(r.ejes).map((e) => ({ eje: s(e.eje), valor: n(e.valor), historia: objs(e.historia).flatMap((h) => (n(h.valor) === null ? [] : [{ anio: Number(h.anio) || 0, valor: n(h.valor)! }])) })),
    vs_nacional: s(r.vs_nacional),
    vs_gse: s(r.vs_gse),
    vs_anterior: s(r.vs_anterior),
    nota: s(r.nota),
    fuente: s(r.fuente),
  };
}

function diaDe(r: Rec): DiaReport {
  const niv = obj(r.niveles);
  return {
    id: r.id,
    anio: Number(r.anio) || 0,
    periodo: s(r.periodo),
    curso: s(r.curso),
    letra: s(r.letra),
    asignatura: s(r.asignatura),
    estudiantes: n(r.estudiantes),
    niveles: niv ? { I: n(niv.I) ?? 0, II: n(niv.II) ?? 0, III: n(niv.III) ?? 0 } : null,
    avanza: n(r.avanza),
    logro_promedio: n(r.logro_promedio),
    ejes: objs(r.ejes).map((e) => ({ eje: s(e.eje), logro: n(e.logro) })),
    oas: objs(r.oas).map((o) => ({ oa: s(o.oa), codigo: s(o.codigo), eje: s(o.eje), logro: n(o.logro), preguntas: n(o.preguntas) ?? 0 })),
    preguntas: objs(r.preguntas).map((q) => ({ n: s(q.n), oa: s(q.oa), codigo: s(q.codigo), eje: s(q.eje), indicador: s(q.indicador), logro: n(q.logro), parcial: n(q.parcial) })),
  };
}

function importDe(r: Rec): ImportReport {
  return {
    id: r.id,
    generado: s(r.generado),
    pasos: objs(r.pasos).map((p) => ({ id: s(p.id), nombre: s(p.nombre), quien: s(p.quien), archivos: n(p.archivos) ?? 0 })),
    detenidos: objs(r.detenidos).map((d) => ({ motivo: s(d.motivo), archivos: n(d.archivos) ?? 0 })),
    por_aprobar: n(r.por_aprobar) ?? 0,
    grupos: objs(r.grupos).map((g) => ({ curso: s(g.curso), asignatura: s(g.asignatura), archivos: n(g.archivos) ?? 0, listos: n(g.listos) ?? 0, actividades: n(g.actividades) ?? 0, por_aprobar: n(g.por_aprobar) ?? 0 })),
  };
}

export function leerInformes(rows: Rec[]): Informes {
  const de = (kind: string) => rows.filter((r) => r.kind === kind);
  return {
    simce: de('simce').map(simceDe),
    dia: de('dia').map(diaDe),
    importacion: de('importacion').map(importDe).sort((a, b) => b.generado.localeCompare(a.generado))[0] ?? null,
  };
}

/** Último resultado SIMCE de cada prueba (curso y asignatura). */
export function simceVigente(simce: SimceReport[]): SimceReport[] {
  const out = new Map<string, SimceReport>();
  for (const r of simce) {
    const k = `${r.curso}|${r.asignatura}`;
    if ((out.get(k)?.anio ?? -1) < r.anio) out.set(k, r);
  }
  return [...out.values()];
}
export const simceDeCurso = (simce: SimceReport[], curso: string, asignatura: string): SimceReport | null => simceVigente(simce).find((r) => r.curso === curso && r.asignatura === asignatura) ?? null;

/** Última medición DIA de cada curso con letra y asignatura. */
export function diaVigente(dia: DiaReport[]): DiaReport[] {
  const out = new Map<string, DiaReport>();
  for (const r of dia) {
    const k = `${r.curso}|${r.letra}|${r.asignatura}`;
    const cur = out.get(k);
    if (!cur || momento(cur) < momento(r)) out.set(k, r);
  }
  return [...out.values()];
}

/* ---------- Logro por OA ---------- */

export interface LogroOa {
  oa: string;
  codigo: string;
  curso: string;
  asignatura: string;
  eje: string;
  anio: number;
  periodo: string;
  /** Promedio de las secciones ponderado por estudiantes. */
  logro: number;
  /** Mayor número de preguntas con que se midió (con 1 o 2, la señal es débil). */
  preguntas: number;
  secciones: { letra: string; logro: number; estudiantes: number | null }[];
}

export const UMBRAL_CRITICO = 50;
export const logroTono = (logro: number): 'bad' | 'warn' | 'ok' => (logro < 40 ? 'bad' : logro < 60 ? 'warn' : 'ok');

/**
 * Logro de cada OA en su medición más reciente. Las secciones que no midieron el OA en ese momento no se mezclan con
 * resultados anteriores. La clave es el id del catálogo.
 */
export function logroPorOa(dia: DiaReport[]): Map<string, LogroOa> {
  const reciente = new Map<string, number>();
  for (const r of dia) for (const o of r.oas) if (o.oa && o.logro !== null) reciente.set(o.oa, Math.max(reciente.get(o.oa) ?? 0, momento(r)));
  const out = new Map<string, LogroOa>();
  for (const r of dia) {
    for (const o of r.oas) {
      if (!o.oa || o.logro === null || reciente.get(o.oa) !== momento(r)) continue;
      const cur = out.get(o.oa) ?? { oa: o.oa, codigo: o.codigo, curso: r.curso, asignatura: r.asignatura, eje: o.eje, anio: r.anio, periodo: r.periodo, logro: 0, preguntas: 0, secciones: [] };
      cur.preguntas = Math.max(cur.preguntas, o.preguntas);
      cur.secciones.push({ letra: r.letra, logro: o.logro, estudiantes: r.estudiantes });
      out.set(o.oa, cur);
    }
  }
  for (const x of out.values()) {
    const peso = (e: number | null) => (e && e > 0 ? e : 1);
    const total = x.secciones.reduce((a, c) => a + peso(c.estudiantes), 0);
    x.logro = Math.round((x.secciones.reduce((a, c) => a + c.logro * peso(c.estudiantes), 0) / total) * 10) / 10;
    x.secciones.sort((a, b) => a.letra.localeCompare(b.letra, 'es'));
  }
  return out;
}

export interface PrioridadOa extends LogroOa {
  info: CatOa;
  ciclo: string;
  /** Materiales publicados del banco con ese OA. */
  materiales: number;
}

/** OA medidos por el DIA, de menor a mayor logro, con sus datos del catálogo y el material disponible. */
export function prioridades(dia: DiaReport[], index: CatalogIndex, porOa: Map<string, number>): PrioridadOa[] {
  return [...logroPorOa(dia).values()]
    .flatMap((x) => {
      const info = index.oa.get(x.oa);
      return info ? [{ ...x, info, ciclo: cicloDeNivel(x.curso), materiales: porOa.get(x.oa) ?? 0 }] : [];
    })
    .sort((a, b) => a.logro - b.logro || a.curso.localeCompare(b.curso) || a.info.numero - b.info.numero);
}

/** Materiales publicados por OA. */
export function materialPorOa(materials: Rec[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of materials) if (isPublished(m)) for (const id of new Set(Array.isArray(m.oas) ? m.oas : [])) if (typeof id === 'string') out.set(id, (out.get(id) ?? 0) + 1);
  return out;
}

export const fmtPct = (x: number | null | undefined): string => (typeof x === 'number' && Number.isFinite(x) ? `${x.toLocaleString('es-CL', { maximumFractionDigits: 1 })} %` : '—');
export const fmtNum = (x: number | null | undefined, dec = 0): string => (typeof x === 'number' && Number.isFinite(x) ? x.toLocaleString('es-CL', { maximumFractionDigits: dec }) : '—');
