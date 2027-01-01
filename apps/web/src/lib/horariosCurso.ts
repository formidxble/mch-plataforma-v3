/**
 * Horarios por curso y ocupación de espacios (Mantenimiento), sin interfaz para poder probarla: grilla de cada curso,
 * disponibilidad de un bloque (con el motivo cuando no cabe), choques, generación automática, «bloques sin clases» y
 * uso de salas. Los bloques ubicados se guardan en `staffing_sessions` (API_CORE 0.9.0); `p` es el bloque en la
 * jornada del primer curso de la unidad y los choques se comparan por hora real, porque hay varias jornadas.
 */
import { claseCursos } from './secciones';
import type { Rec } from './sync';
import { courseUnitHours, jornadaOf, toMin, type Curso, type Espacio, type Periodo, type PlanConfig, type Unit } from './mantenimiento';
import { actividadAplica, noDisponible, sessionInterval, type Actividad, type DocItem, type FetReglas, type Sesion } from './horarioDocente';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export interface Tramo {
  ini: number;
  fin: number;
}
export interface NuevoBloque {
  unidad: string;
  dia: number;
  p: number;
  len: number;
}
export type Bloque = NuevoBloque & Pick<Sesion, 'id' | 'rev' | 'fijo'>;

export interface HorarioCtx {
  plan: PlanConfig;
  units: Unit[];
  sessions: Bloque[];
  teachers: Rec[];
  actividades: Actividad[];
  codes: Map<string, string>;
  fet: FetReglas;
}

export const slotKey = (dia: number, p: number) => `${dia}-${p}`;
const overlap = (a: Tramo, b: Tramo) => a.ini < b.fin && b.ini < a.fin;
const tramo = (p: Periodo): Tramo => ({ ini: toMin(p[0]), fin: toMin(p[1]) });

export const periodsOf = (plan: PlanConfig, curso: Curso | undefined): Periodo[] => (curso ? (jornadaOf(plan, curso.jornada)?.periodos ?? []) : []);

/** Los bloques `p … p+len-1` existen y van seguidos (sin recreo entre ellos). */
export function contiguous(per: Periodo[], p: number, len: number): boolean {
  for (let k = p; k < p + len; k++) if (!per[k] || (k > p && per[k - 1]![1] !== per[k]![0])) return false;
  return true;
}
const maxRun = (per: Periodo[]) => {
  let best = 0;
  for (let p = 0; p < per.length; p++) for (let n = 1; contiguous(per, p, n); n++) best = Math.max(best, n);
  return best;
};

/* ───────────────────────── Índice de unidades y salas ───────────────────────── */

/**
 * Salas que usa una unidad: el `espacio` de sus asignaciones; si no tiene, un recinto del tipo que pide la asignatura
 * (gimnasio, laboratorio…), de preferencia en la sede del curso, y para clases en aula la sala de cada curso.
 */
export function unitRooms(unit: Unit, plan: PlanConfig): string[] {
  const own = [...new Set(unit.miembros.map((a) => str(a.espacio)).filter(Boolean))];
  if (own.length) return own;
  const tipo = plan.asignaturas.find((x) => x.id === str(unit.miembros[0]?.asignatura))?.sala || 'aula';
  const rooms = new Set<string>();
  for (const cid of unit.cursos) {
    const sala = plan.cursos.find((c) => c.id === cid)?.sala ?? '';
    const recintos = tipo === 'aula' ? [] : plan.espacios.filter((e) => e.tipo === tipo);
    const sede = plan.espacios.find((e) => e.id === sala)?.sede;
    const pick = (recintos.find((e) => e.sede === sede) ?? recintos[0])?.id ?? sala;
    if (pick) rooms.add(pick);
  }
  return [...rooms];
}

interface Indice {
  plan: PlanConfig;
  units: Map<string, Unit>;
  rooms: Map<string, string[]>;
}
const indices = new WeakMap<Unit[], Indice>();
/** Unidades y salas por clave (se calculan una vez por lista de unidades: la generación consulta miles de veces). */
function indice(units: Unit[], plan: PlanConfig): Indice {
  const hit = indices.get(units);
  if (hit?.plan === plan) return hit;
  const x: Indice = { plan, units: new Map(units.map((u) => [u.key, u])), rooms: new Map(units.map((u) => [u.key, unitRooms(u, plan)])) };
  indices.set(units, x);
  return x;
}

export function placedByUnit(sessions: Pick<Bloque, 'unidad' | 'len'>[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of sessions) m.set(s.unidad, (m.get(s.unidad) ?? 0) + s.len);
  return m;
}

/* ───────────────────────── Disponibilidad y choques ───────────────────────── */

export type Nivel = 'ok' | 'mismo' | 'no';
export interface Disponibilidad {
  nivel: Nivel;
  motivo: string;
}
const no = (motivo: string): Disponibilidad => ({ nivel: 'no', motivo });

/**
 * ¿Puede ir la unidad el día `dia` desde el bloque `p` por `len` bloques? Revisa jornada, recreos, bloques sin clases,
 * curso, docente, sala, «no disponible» y actividades no lectivas. `ignore` excluye un bloque (el que se mueve).
 */
export function disponibilidad(unit: Unit, dia: number, p: number, len: number, ctx: HorarioCtx, ignore?: string): Disponibilidad {
  const { plan } = ctx;
  const ix = indice(ctx.units, plan);
  const cursos = unit.cursos.map((id) => plan.cursos.find((c) => c.id === id)).filter((c): c is Curso => !!c);
  const base = cursos[0];
  if (!base) return no('La asignación no tiene un curso del año.');
  const per = periodsOf(plan, base);
  if (p < 0 || p + len > per.length) return no(`Queda fuera de la jornada de ${base.nombre}.`);
  if (!contiguous(per, p, len)) return no('El bloque cruzaría un recreo.');
  const mine: Tramo = { ini: toMin(per[p]![0]), fin: toMin(per[p + len - 1]![1]) };
  for (const c of cursos) {
    const suyos = periodsOf(plan, c).map((x, k) => ({ k, t: tramo(x) }));
    const usa = suyos.filter((x) => overlap(x.t, mine));
    if (!usa.length || usa[0]!.t.ini > mine.ini || usa[usa.length - 1]!.t.fin < mine.fin) return no(`Queda fuera de la jornada de ${c.nombre}.`);
    if (usa.some((x) => c.sin_clases.includes(slotKey(dia, x.k)))) return no(`${c.nombre} no tiene clases en ese bloque.`);
  }

  const mismaHora: { u: Unit; t: Tramo }[] = [];
  let mismoDia = false;
  for (const s of ctx.sessions) {
    if (s.dia !== dia || s.id === ignore) continue;
    const u = ix.units.get(s.unidad);
    if (!u) continue;
    if (u.key === unit.key) mismoDia = true;
    const o = sessionInterval(s, u, plan);
    if (o && overlap(o, mine)) mismaHora.push({ u, t: o });
  }
  for (const { u } of mismaHora) {
    const c = cursos.find((x) => u.cursos.includes(x.id));
    if (c) return no(`${c.nombre} ya tiene ${u.etiqueta} a esa hora.`);
  }
  for (const d of unit.docentes) {
    const t = ctx.teachers.find((x) => x.id === d);
    const quien = ctx.codes.get(d) || str(t?.nombre) || 'El docente';
    const hit = mismaHora.find(({ u }) => u.docentes.includes(d));
    if (hit) return no(`${quien} ya tiene ${hit.u.etiqueta} a esa hora (${hit.u.cursos.map((id) => plan.cursos.find((c) => c.id === id)?.nombre ?? id).join(', ')}).`);
    if (!t) continue;
    const nd = noDisponible(t).find((x) => x.dia === dia && overlap({ ini: toMin(x.ini), fin: toMin(x.fin) }, mine));
    if (nd) return no(`${quien} no está disponible${nd.motivo ? `: ${nd.motivo}` : ''}.`);
    const a = ctx.actividades.find((x) => x.dias.includes(dia) && overlap({ ini: toMin(x.ini), fin: toMin(x.fin) }, mine) && actividadAplica(x, t));
    if (a) return no(`${quien} tiene «${a.titulo}» a esa hora.`);
  }
  if (ctx.fet.salas)
    for (const r of ix.rooms.get(unit.key) ?? unitRooms(unit, plan)) {
      const uso = mismaHora.filter(({ u }) => ix.rooms.get(u.key)?.includes(r));
      const esp = plan.espacios.find((e) => e.id === r);
      const cap = Math.max(1, esp?.capacidad ?? 1);
      if (roomPeak(uso.map((x) => x.t), mine) >= cap) return no(`${esp?.nombre ?? r} está ocupada a esa hora (${uso[0]!.u.etiqueta}).`);
    }
  return mismoDia ? { nivel: 'mismo', motivo: 'Disponible, pero ya hay un bloque de esa asignatura ese día.' } : { nivel: 'ok', motivo: 'Disponible.' };
}

/** Máximo de reservas simultáneas de una sala en cualquier instante dentro de `mine`. */
function roomPeak(intervals: Tramo[], mine: Tramo): number {
  if (intervals.length === 0) return 0;
  const events: { at: number; d: number }[] = [];
  for (const x of intervals) {
    const ini = Math.max(x.ini, mine.ini);
    const fin = Math.min(x.fin, mine.fin);
    if (ini >= fin) continue;
    events.push({ at: ini, d: 1 }, { at: fin, d: -1 });
  }
  events.sort((a, b) => a.at - b.at || a.d - b.d);
  let cur = 0;
  let peak = 0;
  for (const e of events) {
    cur += e.d;
    if (cur > peak) peak = cur;
  }
  return peak;
}

export interface Hueco {
  dia: number;
  p: number;
  nivel: 'ok' | 'mismo';
  motivo: string;
  ini: number;
  fin: number;
}
/**
 * Dónde cabe un bloque (jornada, curso, docente y sala), del más parecido al más lejano: primero sin repetir la
 * asignatura en el día, luego el mismo día y la hora más cercana a la de `desde`.
 */
export function huecosDe(unit: Unit, len: number, ctx: HorarioCtx, desde?: { id?: string; dia: number; p: number }): Hueco[] {
  const per = periodsOf(ctx.plan, ctx.plan.cursos.find((c) => c.id === unit.cursos[0]));
  const out: Hueco[] = [];
  for (let dia = 0; dia < 5; dia++)
    for (let p = 0; p + len <= per.length; p++) {
      if (desde && desde.dia === dia && desde.p === p) continue;
      const d = disponibilidad(unit, dia, p, len, ctx, desde?.id);
      if (d.nivel !== 'no') out.push({ dia, p, nivel: d.nivel, motivo: d.motivo, ini: toMin(per[p]![0]), fin: toMin(per[p + len - 1]![1]) });
    }
  const lejos = (h: Hueco) => (h.nivel === 'ok' ? 0 : 1000) + (desde ? Math.abs(h.dia - desde.dia) * 20 + Math.abs(h.p - desde.p) : 0);
  return out.sort((a, b) => lejos(a) - lejos(b) || a.dia - b.dia || a.p - b.p);
}

/** Cursos a la vez en un espacio durante un tramo, y cuántos admite. */
export function usoEspacio(espacio: string, dia: number, t: Tramo, ctx: Pick<HorarioCtx, 'plan' | 'units' | 'sessions'>): { usados: number; capacidad: number } {
  const ix = indice(ctx.units, ctx.plan);
  const intervalos = ctx.sessions.flatMap((s) => {
    const u = s.dia === dia ? ix.units.get(s.unidad) : undefined;
    const o = u && ix.rooms.get(u.key)?.includes(espacio) ? sessionInterval(s, u, ctx.plan) : null;
    return o ? [o] : [];
  });
  return { usados: roomPeak(intervalos, t), capacidad: Math.max(1, ctx.plan.espacios.find((e) => e.id === espacio)?.capacidad ?? 1) };
}

/** Próximo bloque (de las jornadas en uso) con lugar en el espacio, desde una hora; pasa a los días siguientes si hace falta. */
export function siguienteLibre(espacio: string, dia: number, desde: number, ctx: Pick<HorarioCtx, 'plan' | 'units' | 'sessions'>): { dia: number; ini: number; fin: number } | null {
  const usadas = new Set(ctx.plan.cursos.map((c) => jornadaOf(ctx.plan, c.jornada)?.id));
  const tramos = [...new Map(ctx.plan.jornadas.filter((j) => usadas.has(j.id)).flatMap((j) => j.periodos.map(tramo)).map((t) => [`${t.ini}-${t.fin}`, t])).values()].sort((a, b) => a.ini - b.ini || a.fin - b.fin);
  for (let k = 0; k < 5; k++) {
    const d = (dia + k) % 5;
    for (const t of tramos) {
      if (k === 0 && t.ini < desde) continue;
      const u = usoEspacio(espacio, d, t, ctx);
      if (u.usados < u.capacidad) return { dia: d, ...t };
    }
  }
  return null;
}

/** Bloques ya ubicados que no podrían ir donde están (id → motivo). */
export function choques(ctx: HorarioCtx): Map<string, string> {
  const ix = indice(ctx.units, ctx.plan);
  const out = new Map<string, string>();
  for (const s of ctx.sessions) {
    const u = ix.units.get(s.unidad);
    if (!u) continue;
    const d = disponibilidad(u, s.dia, s.p, s.len, ctx, s.id);
    if (d.nivel === 'no') out.set(s.id, d.motivo);
  }
  return out;
}

/* ───────────────────────── Generación ───────────────────────── */

/** Largo de bloque preferido de una unidad: respeta `bloque` propio de sus asignaciones (1–3) antes que la asignatura. */
export function preferredBlockOf(unit: Unit, plan: PlanConfig): number {
  const custom = unit.miembros.map((m) => Number(m.bloque)).find((n) => Number.isInteger(n) && n >= 1 && n <= 3);
  if (custom) return custom;
  const pref = plan.asignaturas.find((x) => x.id === str(unit.miembros[0]?.asignatura))?.bloque;
  return pref && pref >= 1 ? pref : 2;
}

/** Bloques en que se reparten `horas` de una unidad: el bloque preferido de la asignación o asignatura, si cabe entre recreos. */
export function piecesOf(unit: Unit, plan: PlanConfig, horas: number): number[] {
  const per = periodsOf(plan, plan.cursos.find((c) => c.id === unit.cursos[0]));
  const pref = preferredBlockOf(unit, plan);
  const n = Math.max(1, Math.min(pref, maxRun(per)));
  const out: number[] = [];
  for (let h = Math.round(horas); h > 0; h -= n) out.push(Math.min(n, h));
  return out;
}

export type GenerarModo = 'rapido' | 'normal' | 'profundo';
export const GENERAR_MODOS: Record<GenerarModo, { label: string; presupuestoMs: number; maxIntentos: number }> = {
  rapido: { label: 'Rápido (2 s)', presupuestoMs: 2000, maxIntentos: 12 },
  normal: { label: 'Normal (6 s)', presupuestoMs: 6000, maxIntentos: 40 },
  profundo: { label: 'Profundo (15 s)', presupuestoMs: 15000, maxIntentos: 120 },
};

export interface CostoHorario {
  total: number;
  sinUbicar: number;
  ventanas: number;
  mismoDia: number;
}

export interface GenerarProgreso {
  intentos: number;
  transcurridoMs: number;
  presupuestoMs: number;
  sinUbicarHoras: number;
  ventanas: number;
}

export interface GenerarOpciones {
  intentos?: number;
  presupuestoMs?: number;
  semilla?: number;
}

export interface GenerarAsyncOpciones extends GenerarOpciones {
  cursos?: string[];
  modo?: GenerarModo;
  signal?: AbortSignal;
  onProgreso?: (p: GenerarProgreso) => void;
}

export interface Generado {
  nuevos: NuevoBloque[];
  sinUbicar: { unidad: string; horas: number }[];
  ventanas?: number;
  intentos?: number;
}

/** PRNG determinista (Mulberry32) para multi-start reproducible en pruebas y en la app. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Función de costo para compactación docente:
 * prioriza ubicar todas las horas, luego minimizar ventanas docentes (huecos ≥ 45 min; recreos y colación suman 0),
 * excesos sobre el tope de ventanas de cada docente y repeticiones de la misma unidad en un día.
 */
export function costoHorario(ctx: HorarioCtx, sessions: Bloque[], sinUbicarHoras = 0): CostoHorario {
  const ix = indice(ctx.units, ctx.plan);
  const limites = new Map(ctx.teachers.map((t) => [t.id, reglasDocente(t)]));
  const tramosPorDoc = new Map<string, Tramo[][]>();
  const diasPorUnidad = new Map<string, number[]>();
  for (const s of sessions) {
    const u = ix.units.get(s.unidad);
    if (!u) continue;
    const counts = diasPorUnidad.get(u.key) ?? [0, 0, 0, 0, 0];
    counts[s.dia] = counts[s.dia]! + 1;
    diasPorUnidad.set(u.key, counts);
    const iv = sessionInterval(s, u, ctx.plan);
    if (!iv) continue;
    for (const d of u.docentes) {
      let dias = tramosPorDoc.get(d);
      if (!dias) {
        dias = [[], [], [], [], []];
        tramosPorDoc.set(d, dias);
      }
      dias[s.dia]!.push(iv);
    }
  }
  let ventanas = 0;
  let excesoVentanas = 0;
  for (const [docId, dias] of tramosPorDoc) {
    let vDoc = 0;
    for (const xs of dias) {
      if (xs.length < 2) continue;
      xs.sort((a, b) => a.ini - b.ini);
      for (let i = 1; i < xs.length; i++) {
        const gap = xs[i]!.ini - xs[i - 1]!.fin;
        if (gap >= 45) vDoc += Math.floor(gap / 45);
      }
    }
    ventanas += vDoc;
    const maxV = limites.get(docId)?.ventanas ?? ctx.fet.ventanas;
    if (maxV !== null && vDoc > maxV) excesoVentanas += vDoc - maxV;
  }
  let mismoDia = 0;
  for (const counts of diasPorUnidad.values()) {
    for (const c of counts) if (c > 1) mismoDia += c - 1;
  }
  return {
    total: sinUbicarHoras * 100_000 + ventanas * 100 + excesoVentanas * 250 + mismoDia * 30,
    sinUbicar: sinUbicarHoras,
    ventanas,
    mismoDia,
  };
}

interface GenState {
  ctx: HorarioCtx;
  ix: Indice;
  sessions: Bloque[];
  byDay: Bloque[][];
  teacherDayHours: Map<string, number[]>;
  teacherDayCount: Map<string, number>;
  limites: Map<string, ReglasDocente>;
  movableIds: Set<string>;
  seq: number;
  baseCount: number;
  coursePeriods: Map<string, Periodo[]>;
  courseRooms: Map<string, string>;
  roomCap: Map<string, number>;
  teacherById: Map<string, Rec>;
  teacherNd: Map<string, { dia: number; ini: number; fin: number }[]>;
  teacherActs: Map<string, { dias: number[]; ini: number; fin: number }[]>;
  sinClases: Map<string, Set<string>>;
}

function buildGenState(ctx: HorarioCtx): GenState {
  const ix = indice(ctx.units, ctx.plan);
  const byDay: Bloque[][] = [[], [], [], [], []];
  const teacherDayHours = new Map<string, number[]>();
  const teacherDayCount = new Map<string, number>();
  const addTeacherLoad = (d: string, dia: number, len: number) => {
    let h = teacherDayHours.get(d);
    if (!h) {
      h = [0, 0, 0, 0, 0];
      teacherDayHours.set(d, h);
    }
    if (h[dia] === 0 && len > 0) teacherDayCount.set(d, (teacherDayCount.get(d) ?? 0) + 1);
    h[dia] = h[dia]! + len;
  };
  const sessions = [...ctx.sessions];
  for (const s of sessions) {
    byDay[s.dia]?.push(s);
    const u = ix.units.get(s.unidad);
    if (u) for (const d of u.docentes) addTeacherLoad(d, s.dia, s.len);
  }
  const coursePeriods = new Map<string, Periodo[]>();
  const sinClases = new Map<string, Set<string>>();
  for (const c of ctx.plan.cursos) {
    coursePeriods.set(c.id, periodsOf(ctx.plan, c));
    sinClases.set(c.id, new Set(c.sin_clases));
  }
  const roomCap = new Map<string, number>();
  for (const e of ctx.plan.espacios) roomCap.set(e.id, Math.max(1, e.capacidad ?? 1));
  const teacherById = new Map<string, Rec>();
  const teacherNd = new Map<string, { dia: number; ini: number; fin: number }[]>();
  const teacherActs = new Map<string, { dias: number[]; ini: number; fin: number }[]>();
  const limites = new Map<string, ReglasDocente>();
  for (const t of ctx.teachers) {
    teacherById.set(t.id, t);
    limites.set(t.id, reglasDocente(t));
    teacherNd.set(t.id, noDisponible(t).map((x) => ({ dia: x.dia, ini: toMin(x.ini), fin: toMin(x.fin) })));
    teacherActs.set(
      t.id,
      ctx.actividades.filter((a) => actividadAplica(a, t)).map((a) => ({ dias: a.dias, ini: toMin(a.ini), fin: toMin(a.fin) })),
    );
  }
  return {
    ctx,
    ix,
    sessions,
    byDay,
    teacherDayHours,
    teacherDayCount,
    limites,
    movableIds: new Set<string>(),
    seq: 0,
    baseCount: sessions.length,
    coursePeriods,
    courseRooms: new Map(),
    roomCap,
    teacherById,
    teacherNd,
    teacherActs,
    sinClases,
  };
}

function addBloque(st: GenState, u: Unit, dia: number, p: number, len: number, movable = true, idOverride?: string): Bloque {
  const b: Bloque = { id: idOverride ?? `nuevo-${++st.seq}`, rev: 0, unidad: u.key, dia, p, len, fijo: false };
  st.sessions.push(b);
  st.byDay[dia]!.push(b);
  if (movable) st.movableIds.add(b.id);
  for (const d of u.docentes) {
    let h = st.teacherDayHours.get(d);
    if (!h) {
      h = [0, 0, 0, 0, 0];
      st.teacherDayHours.set(d, h);
    }
    if (h[dia] === 0 && len > 0) st.teacherDayCount.set(d, (st.teacherDayCount.get(d) ?? 0) + 1);
    h[dia] = h[dia]! + len;
  }
  return b;
}

function removeBloque(st: GenState, b: Bloque): void {
  const idx = st.sessions.indexOf(b);
  if (idx >= 0) st.sessions.splice(idx, 1);
  const dList = st.byDay[b.dia]!;
  const di = dList.indexOf(b);
  if (di >= 0) dList.splice(di, 1);
  st.movableIds.delete(b.id);
  const u = st.ix.units.get(b.unidad);
  if (!u) return;
  for (const d of u.docentes) {
    const h = st.teacherDayHours.get(d);
    if (!h) continue;
    h[b.dia] = Math.max(0, h[b.dia]! - b.len);
    if (h[b.dia] === 0) st.teacherDayCount.set(d, Math.max(0, (st.teacherDayCount.get(d) ?? 0) - 1));
  }
}

function teacherLimitsOk(st: GenState, u: Unit, dia: number, len: number, ignoreBloque?: Bloque): boolean {
  const ignoreU = ignoreBloque ? st.ix.units.get(ignoreBloque.unidad) : undefined;
  for (const d of u.docentes) {
    const h = st.teacherDayHours.get(d);
    const curDia = h ? h[dia]! : 0;
    const subLen = ignoreBloque && ignoreBloque.dia === dia && ignoreU?.docentes.includes(d) ? ignoreBloque.len : 0;
    const effDia = Math.max(0, curDia - subLen);
    const max = st.limites.get(d)?.bloques_dia ?? st.ctx.fet.bloques_dia;
    if (max !== null && effDia + len > max) return false;
    if (effDia === 0) {
      let dias = st.teacherDayCount.get(d) ?? 0;
      if (ignoreBloque && ignoreBloque.dia === dia && subLen > 0 && curDia - subLen === 0) dias = Math.max(0, dias - 1);
      if (dias >= (st.limites.get(d)?.dias_max ?? 5)) return false;
    }
  }
  return true;
}

/** Valida restricciones fijas (jornada, recreos, sin_clases, no_disponible, actividades) y devuelve los choques con sesiones de ese día. */
function slotConflicts(st: GenState, u: Unit, dia: number, p: number, len: number, ignoreId?: string): { hard: boolean; blockers: Bloque[]; mine: Tramo | null } {
  const baseId = u.cursos[0];
  const basePer = baseId ? st.coursePeriods.get(baseId) : undefined;
  if (!basePer || p < 0 || p + len > basePer.length || !contiguous(basePer, p, len)) return { hard: true, blockers: [], mine: null };
  const mine: Tramo = { ini: toMin(basePer[p]![0]), fin: toMin(basePer[p + len - 1]![1]) };
  for (const cid of u.cursos) {
    const per = st.coursePeriods.get(cid);
    if (!per || !per.length) return { hard: true, blockers: [], mine: null };
    const sc = st.sinClases.get(cid);
    let first = -1;
    let last = -1;
    for (let k = 0; k < per.length; k++) {
      const t = tramo(per[k]!);
      if (overlap(t, mine)) {
        if (first < 0) first = k;
        last = k;
        if (sc?.has(slotKey(dia, k))) return { hard: true, blockers: [], mine: null };
      }
    }
    if (first < 0 || toMin(per[first]![0]) > mine.ini || toMin(per[last]![1]) < mine.fin) return { hard: true, blockers: [], mine: null };
  }
  for (const d of u.docentes) {
    const nds = st.teacherNd.get(d);
    if (nds?.some((x) => x.dia === dia && x.ini < mine.fin && mine.ini < x.fin)) return { hard: true, blockers: [], mine: null };
    const acts = st.teacherActs.get(d);
    if (acts?.some((x) => x.dias.includes(dia) && x.ini < mine.fin && mine.ini < x.fin)) return { hard: true, blockers: [], mine: null };
  }
  const blockers: Bloque[] = [];
  const rooms = st.ctx.fet.salas ? (st.ix.rooms.get(u.key) ?? []) : [];
  const roomUses = rooms.length ? new Map<string, { s: Bloque; t: Tramo }[]>() : null;
  for (const s of st.byDay[dia]!) {
    if (s.id === ignoreId) continue;
    const ou = st.ix.units.get(s.unidad);
    if (!ou) continue;
    const o = sessionInterval(s, ou, st.ctx.plan);
    if (!o || !overlap(o, mine)) continue;
    if (u.cursos.some((cid) => ou.cursos.includes(cid)) || u.docentes.some((d) => ou.docentes.includes(d))) {
      blockers.push(s);
    }
    if (roomUses) {
      const oRooms = st.ix.rooms.get(ou.key) ?? [];
      for (const r of rooms) {
        if (!oRooms.includes(r)) continue;
        const list = roomUses.get(r) ?? [];
        list.push({ s, t: o });
        roomUses.set(r, list);
      }
    }
  }
  if (roomUses) {
    for (const [r, list] of roomUses) {
      const cap = st.roomCap.get(r) ?? 1;
      if (roomPeak(list.map((x) => x.t), mine) < cap) continue;
      // Encontrar los bloques que ocupan el punto de saturación; si basta quitar uno, 1-swap puede resolverlo.
      const remaining = list.filter((x) => !blockers.includes(x.s));
      if (roomPeak(remaining.map((x) => x.t), mine) < cap) continue;
      const single = remaining.find((x) => roomPeak(remaining.filter((y) => y.s !== x.s).map((y) => y.t), mine) < cap);
      if (single) blockers.push(single.s);
      else for (const x of remaining) blockers.push(x.s);
    }
  }
  return { hard: false, blockers, mine };
}

/** Penalización estimada de ventana docente si `(u, mine)` se ubica en `dia`. */
function slotGapPenalty(st: GenState, u: Unit, dia: number, mine: Tramo, ignoreId?: string): number {
  let pen = 0;
  for (const d of u.docentes) {
    let minGap = Number.POSITIVE_INFINITY;
    let touches = false;
    for (const s of st.byDay[dia]!) {
      if (s.id === ignoreId) continue;
      const ou = st.ix.units.get(s.unidad);
      if (!ou?.docentes.includes(d)) continue;
      const o = sessionInterval(s, ou, st.ctx.plan);
      if (!o) continue;
      const gap = mine.ini >= o.fin ? mine.ini - o.fin : o.ini >= mine.fin ? o.ini - mine.fin : 0;
      if (gap < 45) {
        touches = true;
        break;
      }
      if (gap < minGap) minGap = gap;
    }
    if (!touches && Number.isFinite(minGap)) pen += Math.floor(minGap / 45);
  }
  return pen;
}

function findBestSlot(st: GenState, u: Unit, len: number, ignoreBloque?: Bloque, rng?: () => number): { dia: number; p: number; score: number } | null {
  const basePer = st.coursePeriods.get(u.cursos[0] ?? '');
  if (!basePer?.length) return null;
  const n = basePer.length;
  const carga = [0, 0, 0, 0, 0];
  const propios = new Set<number>();
  for (const s of st.sessions) {
    if (ignoreBloque && s.id === ignoreBloque.id) continue;
    if (s.unidad === u.key) propios.add(s.dia);
    const ou = st.ix.units.get(s.unidad);
    if (ou && u.cursos.some((c) => ou.cursos.includes(c))) carga[s.dia]! += s.len;
  }
  let best: { dia: number; p: number; score: number } | null = null;
  for (let dia = 0; dia < 5; dia++) {
    if (!teacherLimitsOk(st, u, dia, len, ignoreBloque)) continue;
    const sameDay = propios.has(dia) ? 1 : 0;
    const dayLoad = carga[dia]!;
    for (let p = 0; p + len <= n; p++) {
      const conf = slotConflicts(st, u, dia, p, len, ignoreBloque?.id);
      if (conf.hard || conf.blockers.length > 0 || !conf.mine) continue;
      const gap = slotGapPenalty(st, u, dia, conf.mine, ignoreBloque?.id);
      const jitter = rng ? rng() * 0.25 : 0;
      const score = sameDay * 500 + gap * 120 + dayLoad * 10 + p * 0.5 + dia * 0.05 + jitter;
      if (!best || score < best.score) best = { dia, p, score };
    }
  }
  return best;
}

/** Intenta ubicar `(u, len)` desplazando exactamente 1 bloque movible hacia un hueco válido. */
function tryOneSwap(st: GenState, u: Unit, len: number, rng?: () => number): boolean {
  const basePer = st.coursePeriods.get(u.cursos[0] ?? '');
  if (!basePer?.length) return false;
  const n = basePer.length;
  for (let dia = 0; dia < 5; dia++) {
    for (let p = 0; p + len <= n; p++) {
      const conf = slotConflicts(st, u, dia, p, len);
      if (conf.hard || conf.blockers.length !== 1) continue;
      const blocker = conf.blockers[0]!;
      if (!st.movableIds.has(blocker.id)) continue;
      const bu = st.ix.units.get(blocker.unidad);
      if (!bu) continue;
      // Comprobar límites docentes para `u` sin el bloqueador (y verificando que el propio `blocker` pueda reubicarse).
      if (!teacherLimitsOk(st, u, dia, len, blocker)) continue;
      removeBloque(st, blocker);
      const placed = addBloque(st, u, dia, p, len, true);
      const alt = findBestSlot(st, bu, blocker.len, undefined, rng);
      if (alt) {
        addBloque(st, bu, alt.dia, alt.p, blocker.len, true, blocker.id);
        return true;
      }
      // Restaurar exactamente el estado previo.
      removeBloque(st, placed);
      addBloque(st, bu, blocker.dia, blocker.p, blocker.len, true, blocker.id);
    }
  }
  return false;
}

/** Pase acotado de compactación docente (1-move y 1-swap de igual largo entre bloques movibles). */
function compactar(st: GenState, maxEvals: number): void {
  if (maxEvals <= 0) return;
  const docVentanas = (docId: string): number => {
    let v = 0;
    for (let d = 0; d < 5; d++) {
      const ivs: Tramo[] = [];
      for (const s of st.byDay[d]!) {
        const ou = st.ix.units.get(s.unidad);
        if (!ou?.docentes.includes(docId)) continue;
        const iv = sessionInterval(s, ou, st.ctx.plan);
        if (iv) ivs.push(iv);
      }
      if (ivs.length < 2) continue;
      ivs.sort((a, b) => a.ini - b.ini);
      for (let i = 1; i < ivs.length; i++) {
        const gap = ivs[i]!.ini - ivs[i - 1]!.fin;
        if (gap >= 45) v += Math.floor(gap / 45);
      }
    }
    return v;
  };
  let curCost = costoHorario(st.ctx, st.sessions, 0).total;
  let evals = 0;
  const candidates = st.sessions.filter((s) => st.movableIds.has(s.id));
  for (const s of candidates) {
    if (evals >= maxEvals) break;
    const u = st.ix.units.get(s.unidad);
    if (!u || !u.docentes.some((d) => docVentanas(d) > 0)) continue;
    const orig = { dia: s.dia, p: s.p };
    const slot = findBestSlot(st, u, s.len, s);
    evals++;
    if (!slot || (slot.dia === orig.dia && slot.p === orig.p)) continue;
    removeBloque(st, s);
    const moved = addBloque(st, u, slot.dia, slot.p, s.len, true, s.id);
    const nextCost = costoHorario(st.ctx, st.sessions, 0).total;
    if (nextCost < curCost) {
      curCost = nextCost;
    } else {
      removeBloque(st, moved);
      addBloque(st, u, orig.dia, orig.p, s.len, true, s.id);
    }
  }
}

function runSingleAttempt(ctx: HorarioCtx, cursos: string[] | undefined, rng: (() => number) | null, compactEvals: number): { generado: Generado; costo: CostoHorario } {
  const st = buildGenState(ctx);
  const placed = placedByUnit(st.sessions);
  const baseUnits = ctx.units
    .filter((u) => (!cursos || u.cursos.some((c) => cursos.includes(c))) && u.horas > (placed.get(u.key) ?? 0))
    .map((u) => ({ u, jitter: rng ? rng() : 0 }))
    .sort((a, b) => {
      const diff = b.u.cursos.length + b.u.docentes.length - a.u.cursos.length - a.u.docentes.length;
      if (diff !== 0) return diff;
      if (rng) return b.u.horas - a.u.horas + (a.jitter - b.jitter) * 3;
      return b.u.horas - a.u.horas || a.u.key.localeCompare(b.u.key);
    })
    .map((x) => x.u);

  const sinUbicar: Generado['sinUbicar'] = [];
  const pendientes: { u: Unit; len: number }[] = [];

  for (const u of baseUnits) {
    const pieces = piecesOf(u, ctx.plan, u.horas - (placed.get(u.key) ?? 0));
    for (const len of pieces) {
      const slot = findBestSlot(st, u, len, undefined, rng ?? undefined);
      if (slot) {
        addBloque(st, u, slot.dia, slot.p, len, true);
        continue;
      }
      if (len === 1) {
        pendientes.push({ u, len: 1 });
        continue;
      }
      // Intentar partir en bloques de 1 h; lo que no quepa va a reparación 1-swap.
      for (let k = 0; k < len; k++) {
        const s1 = findBestSlot(st, u, 1, undefined, rng ?? undefined);
        if (s1) addBloque(st, u, s1.dia, s1.p, 1, true);
        else pendientes.push({ u, len: 1 });
      }
    }
  }

  const faltanPorUnidad = new Map<string, number>();
  for (const p of pendientes) {
    if (tryOneSwap(st, p.u, p.len, rng ?? undefined)) continue;
    faltanPorUnidad.set(p.u.key, (faltanPorUnidad.get(p.u.key) ?? 0) + p.len);
  }
  for (const [unidad, horas] of faltanPorUnidad) sinUbicar.push({ unidad, horas });

  const totalSinUbicar = sinUbicar.reduce((n, x) => n + x.horas, 0);
  if (compactEvals > 0 && st.movableIds.size > 0) compactar(st, compactEvals);

  const nuevos: NuevoBloque[] = st.sessions.slice(st.baseCount).map((s) => ({ unidad: s.unidad, dia: s.dia, p: s.p, len: s.len }));
  const costo = costoHorario(ctx, st.sessions, totalSinUbicar);
  return {
    generado: { nuevos, sinUbicar, ventanas: costo.ventanas, intentos: 1 },
    costo,
  };
}

/**
 * Generación automática (multi-start acotado con reparación 1-swap y compactación docente): ubica lo que falta de cada
 * unidad sin mover lo ya ubicado, respetando estrictamente `bloques_dia` y `dias_max` por docente.
 * Función síncrona pura (retrocompatible y reproducible).
 */
export function generarHorario(ctx: HorarioCtx, cursos?: string[], opts: GenerarOpciones = {}): Generado {
  const maxIntentos = Math.max(1, opts.intentos ?? 3);
  const presupuestoMs = opts.presupuestoMs ?? 1500;
  const seed = opts.semilla ?? 20270001;
  const t0 = performance.now();
  const compactEvals = ctx.units.length > 120 ? 25 : 60;
  let best: { generado: Generado; costo: CostoHorario } | null = null;
  let intentos = 0;

  for (let i = 0; i < maxIntentos; i++) {
    if (i > 0 && performance.now() - t0 >= presupuestoMs) break;
    const rng = i === 0 ? null : mulberry32(seed + i * 7919);
    const cur = runSingleAttempt(ctx, cursos, rng, compactEvals);
    intentos++;
    if (!best || cur.costo.total < best.costo.total) best = cur;
    if (best.costo.sinUbicar === 0 && best.costo.ventanas === 0 && best.costo.mismoDia === 0) break;
  }

  return { ...best!.generado, intentos };
}

/**
 * Generación automática multi-start asíncrona con cesión de hilo (`setTimeout(0)`), progreso en vivo y cancelación.
 */
export async function generarHorarioAsync(ctx: HorarioCtx, opts: GenerarAsyncOpciones = {}): Promise<Generado> {
  const cfgModo = GENERAR_MODOS[opts.modo ?? 'rapido'];
  const maxIntentos = Math.max(1, opts.intentos ?? cfgModo.maxIntentos);
  const presupuestoMs = opts.presupuestoMs ?? cfgModo.presupuestoMs;
  const seed = opts.semilla ?? 20270001;
  const t0 = performance.now();
  const compactEvals = ctx.units.length > 120 ? 25 : 60;
  let best: { generado: Generado; costo: CostoHorario } | null = null;
  let intentos = 0;

  for (let i = 0; i < maxIntentos; i++) {
    if (opts.signal?.aborted) break;
    if (i > 0 && performance.now() - t0 >= presupuestoMs) break;
    const rng = i === 0 ? null : mulberry32(seed + i * 7919);
    const cur = runSingleAttempt(ctx, opts.cursos, rng, compactEvals);
    intentos++;
    if (!best || cur.costo.total < best.costo.total) best = cur;
    opts.onProgreso?.({
      intentos,
      transcurridoMs: Math.round(performance.now() - t0),
      presupuestoMs,
      sinUbicarHoras: best.costo.sinUbicar,
      ventanas: best.costo.ventanas,
    });
    if (best.costo.sinUbicar === 0 && best.costo.ventanas === 0 && best.costo.mismoDia === 0) break;
    if (i + 1 < maxIntentos && !opts.signal?.aborted && performance.now() - t0 < presupuestoMs) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  return best ? { ...best.generado, intentos } : { nuevos: [], sinUbicar: [], ventanas: 0, intentos: 0 };
}

export interface ReglasDocente {
  dias_max: number | null;
  bloques_dia: number | null;
  ventanas: number | null;
}
export const SIN_REGLAS: ReglasDocente = { dias_max: null, bloques_dia: null, ventanas: null };
/** Condiciones propias del docente para el horario (vacío = regla general). */
export function reglasDocente(t: Rec | undefined): ReglasDocente {
  const f = (t?.fet && typeof t.fet === 'object' ? t.fet : {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' ? v : null);
  return { dias_max: n(f.dias_max), bloques_dia: n(f.bloques_dia), ventanas: n(f.ventanas) };
}

/** Cuántas condiciones propias tiene (0 = sigue la regla general). */
export const excepcionesDe = (t: Rec | undefined): number => Object.values(reglasDocente(t)).filter((v) => v !== null).length;

export interface CambioSesiones {
  borrar: Bloque[];
  /** Bloques vigentes que cambian de lugar (conservan su id). */
  mover: { de: Bloque; a: NuevoBloque }[];
  crear: NuevoBloque[];
}
/**
 * Diferencia mínima para que lo vigente (`actual`) quede como `meta`. Repetirla tras un corte solo devuelve lo que falta.
 */
export function diffSesiones(actual: Bloque[], meta: NuevoBloque[]): CambioSesiones {
  const k = (b: NuevoBloque) => `${b.unidad}|${b.dia}|${b.p}|${b.len}`;
  const libres = [...actual];
  const faltan = meta.filter((m) => {
    const i = libres.findIndex((s) => k(s) === k(m));
    if (i >= 0) libres.splice(i, 1);
    return i < 0;
  });
  const mover: CambioSesiones['mover'] = [];
  const crear = faltan.filter((m) => {
    const i = libres.findIndex((s) => s.unidad === m.unidad);
    if (i >= 0) mover.push({ de: libres.splice(i, 1)[0]!, a: m });
    return i < 0;
  });
  return { borrar: libres, mover, crear };
}

/** Asignación cuyo resultado externo no se aplica completo por sus bloques fijados. */
export interface DiferenciaResultado {
  unit: Unit;
  omitidos: NuevoBloque[];
  /** Horas de la asignación que quedan sin ubicar. */
  faltan: number;
}
export interface PlanResultado {
  /** Bloques vigentes no fijados que se reemplazan. */
  actual: Bloque[];
  meta: NuevoBloque[];
  /** Bloques del resultado que quedan en el horario (los de `meta` y los que ya estaban fijados igual). */
  quedan: number;
  diferencias: DiferenciaResultado[];
}
/**
 * Cómo aplicar un resultado externo (FET) sobre lo vigente. Los bloques fijados mandan, aunque se hayan fijado después de
 * exportar: no se aplica un bloque que se cruce con uno fijado de su asignación, y lo fijado más lo aplicado no supera sus
 * horas (redondeadas, como al exportar). Depende solo del resultado y de lo fijado: repetirlo tras un corte da lo mismo.
 */
export function planResultado(vigentes: Bloque[], bloques: NuevoBloque[], units: Unit[]): PlanResultado {
  const por = new Map(units.map((u) => [u.key, u]));
  const out: PlanResultado = { actual: [], meta: [], quedan: 0, diferencias: [] };
  for (const key of new Set(bloques.map((b) => b.unidad))) {
    const unit = por.get(key);
    if (!unit) continue;
    const suyos = vigentes.filter((s) => s.unidad === key);
    const fijos = suyos.filter((s) => s.fijo);
    out.actual.push(...suyos.filter((s) => !s.fijo));
    const cruza = (b: NuevoBloque) => fijos.some((f) => f.dia === b.dia && f.p < b.p + b.len && b.p < f.p + f.len);
    const cubierto = (b: NuevoBloque) => Array.from({ length: b.len }, (_, k) => b.p + k).every((p) => fijos.some((f) => f.dia === b.dia && f.p <= p && p < f.p + f.len));
    const propios = bloques.filter((b) => b.unidad === key);
    const iguales = propios.filter(cubierto);
    const libres = propios.filter((b) => !cruza(b));
    const horasFijas = fijos.reduce((n, f) => n + f.len, 0);
    const cupo = Math.max(0, Math.round(unit.horas) - horasFijas);
    // La combinación que más horas completa sin pasarse; a igualdad, deja fuera los del mismo día que un bloque fijado.
    const enDiaFijo = (b: NuevoBloque) => Number(fijos.some((f) => f.dia === b.dia));
    const suma = new Map<number, NuevoBloque[]>([[0, []]]);
    for (const b of [...libres].sort((x, y) => enDiaFijo(x) - enDiaFijo(y)))
      for (const [h, xs] of [...suma]) if (h + b.len <= cupo && !suma.has(h + b.len)) suma.set(h + b.len, [...xs, b]);
    const horas = Math.max(...suma.keys());
    const van = new Set(suma.get(horas));
    out.meta.push(...libres.filter((b) => van.has(b)));
    out.quedan += van.size + iguales.length;
    const omitidos = propios.filter((b) => !van.has(b) && !iguales.includes(b));
    if (omitidos.length) out.diferencias.push({ unit, omitidos, faltan: cupo - horas });
  }
  return out;
}

/* ───────────────────────── Grilla del curso ───────────────────────── */

export interface CeldaCurso {
  s: Bloque;
  unit: Unit;
  first: boolean;
}
/** Bloques ubicados del curso por celda `día-bloque` de su jornada (varios si hay un choque). */
export function courseCells(curso: Curso, ctx: Pick<HorarioCtx, 'plan' | 'units' | 'sessions'>): Map<string, CeldaCurso[]> {
  const ix = indice(ctx.units, ctx.plan);
  const per = periodsOf(ctx.plan, curso).map(tramo);
  const m = new Map<string, CeldaCurso[]>();
  for (const s of ctx.sessions) {
    const unit = ix.units.get(s.unidad);
    const o = unit?.cursos.includes(curso.id) ? sessionInterval(s, unit, ctx.plan) : null;
    if (!unit || !o) continue;
    let first = true;
    per.forEach((t, p) => {
      if (!overlap(t, o)) return;
      const key = slotKey(s.dia, p);
      m.set(key, [...(m.get(key) ?? []), { s, unit, first }]);
      first = false;
    });
  }
  return m;
}

/**
 * «Calcular sin clases»: si la jornada tiene más bloques que horas de clase, marca los últimos de la semana, desde el
 * viernes hacia atrás. No toca los bloques `ocupados`.
 */
export function calcularSinClases(curso: Curso, plan: PlanConfig, units: Unit[], ocupados: Set<string> = new Set()): string[] {
  const n = periodsOf(plan, curso).length;
  let libres = n * 5 - courseUnitHours(units, curso.id);
  const out: string[] = [];
  for (let p = n - 1; p >= 0; p--)
    for (let d = 4; d >= 0 && libres > 0; d--) {
      if (ocupados.has(slotKey(d, p))) continue;
      out.push(slotKey(d, p));
      libres--;
    }
  return out.sort();
}

/* ───────────────────────── Ocupación de espacios ───────────────────────── */

type OcupacionCtx = Pick<HorarioCtx, 'plan' | 'units' | 'sessions' | 'codes'>;

/** Bloques de un espacio en la semana (para la grilla por franjas). */
export function ocupacion(espacio: string, ctx: OcupacionCtx): DocItem[] {
  const ix = indice(ctx.units, ctx.plan);
  return ctx.sessions.flatMap((s): DocItem[] => {
    const u = ix.units.get(s.unidad);
    const iv = u && ix.rooms.get(u.key)?.includes(espacio) ? sessionInterval(s, u, ctx.plan) : null;
    if (!u || !iv) return [];
    const docentes = u.docentes.map((d) => ctx.codes.get(d) ?? '').filter(Boolean).join(', ');
    return [{ dia: s.dia, ...iv, titulo: u.cursos.map((c) => ctx.plan.cursos.find((x) => x.id === c)?.nombre ?? c).join(', '), detalle: [u.etiqueta, docentes].filter(Boolean).join(' · '), sala: '', tipo: 'clase', sesionId: s.id, cls: claseCursos(ctx.plan.cursos.filter((x) => u.cursos.includes(x.id))) }];
  });
}

export interface FilaEspacio {
  espacio: Espacio;
  sede: string;
  cursos: string[];
  porDia: number[];
  total: number;
}
/** Cursos que tienen cada espacio como sala y horas pedagógicas de uso por día. */
export function resumenEspacios(ctx: OcupacionCtx): FilaEspacio[] {
  const ix = indice(ctx.units, ctx.plan);
  const uso = new Map(ctx.plan.espacios.map((e) => [e.id, [0, 0, 0, 0, 0]]));
  for (const s of ctx.sessions) for (const r of ix.rooms.get(s.unidad) ?? []) if (uso.has(r)) uso.get(r)![s.dia]! += s.len;
  return ctx.plan.espacios.map((espacio) => {
    const porDia = uso.get(espacio.id)!;
    return { espacio, sede: ctx.plan.sedes.find((x) => x.id === espacio.sede)?.nombre ?? espacio.sede, cursos: ctx.plan.cursos.filter((c) => c.sala === espacio.id).map((c) => c.nombre), porDia, total: porDia.reduce((a, b) => a + b, 0) };
  });
}
