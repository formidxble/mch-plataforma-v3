/**
 * Horarios, actividades permanentes y espacios (Actividades → Organización académica), como en la plataforma
 * publicada: grilla de bloques M1–T7, cursos ausentes, vigencia de la matriz semanal y ocupación de espacios.
 * Funciones puras, sin E/S.
 */
import { absenceKind, absenceOn, affectedBlocks, BLOQUES, blockCode, type Cover, type CoverageData, inJornada, jornadaText, suspensionFor, toMin } from './cobertura';
import { addDays, isoWeekday, sameWeekday } from './dates';
import { cicloDeCurso, ciclosDelTexto, claseCiclos, claseEvento, esPie, type CicloId } from './secciones';
import { shortName, weekTitle } from './semana';
import { dayMonth, schoolWeek } from './semanas';
import type { Rec } from './sync';

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const list = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map(s).filter(Boolean)
    : s(v)
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
const norm = (v: unknown) =>
  s(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

// ---------- bloques ----------

export type BlockRow = (typeof BLOQUES)[number];

/**
 * Bloques M1…T7 que ocupa un horario: los que cubre en más de 30 minutos (una clase de 08:00 a 09:30 ocupa M1 y M2;
 * una de 14:00 a 14:45 solo T1, aunque roce M8). Si no llena ninguno, el que más se traslapa.
 */
export function slotsOf(start: unknown, end: unknown): string[] {
  const a = toMin(start);
  const b = toMin(end);
  if (Number.isNaN(a) || Number.isNaN(b)) return [];
  const out = BLOQUES.filter((k) => Math.min(b, k.b) - Math.max(a, k.a) > 30).map((k) => k.code);
  if (out.length) return out;
  const best = blockCode(start, end);
  return best ? [best] : [];
}

/** Filas de la grilla: los bloques usados más los de la jornada (sin M8 ni T7 si están vacíos). */
export function rowsFor(used: Iterable<string>, jornada: 'manana' | 'tarde' | 'ambas'): BlockRow[] {
  const u = new Set(used);
  return BLOQUES.filter((r) => {
    if (u.has(r.code)) return true;
    if (r.code === 'M8' || r.code === 'T7') return false;
    if (jornada === 'ambas') return true;
    return jornada === 'tarde' ? r.code.startsWith('T') : r.code.startsWith('M');
  });
}

/** Bloques de la lista agrupados por «código|día» (día 1–5). */
export function cellsOf(blocks: Rec[]): Map<string, Rec[]> {
  const m = new Map<string, Rec[]>();
  for (const b of blocks) {
    const d = dayNum(b.day);
    if (!d || d > 5) continue;
    for (const c of slotsOf(b.start, b.end)) {
      const k = `${c}|${d}`;
      m.set(k, [...(m.get(k) ?? []), b]);
    }
  }
  return m;
}

const DAY_KEYS = ['lu', 'ma', 'mi', 'ju', 'vi', 'sa', 'do'];
/** Día 1–7 de un bloque (`day` numérico, «lunes» o «LU»); 0 si no se reconoce. */
export function dayNum(day: unknown): number {
  const n = Number(day);
  if (Number.isInteger(n) && n >= 1 && n <= 7) return n;
  const k = norm(day).slice(0, 2);
  const i = DAY_KEYS.indexOf(k);
  return i >= 0 ? i + 1 : 0;
}

/** Tipos de bloque del horario, con los colores del calendario semanal (ver `lib/secciones.ts`). */
export const BLOCK_KINDS: Record<string, { label: string; cls: string }> = {
  clase: { label: 'Clase lectiva', cls: 'k-est' },
  codocencia: { label: 'Co-docencia PIE', cls: 'k-pie' },
  no_lectivo: { label: 'No lectivo / Preparación', cls: 'k-ext' },
  recurso: { label: 'Aula de recursos PIE', cls: 'k-pie' },
  colaborativo: { label: 'Trabajo colaborativo PIE', cls: 'k-pie' },
  colacion: { label: 'Colación', cls: 'k-ext' },
  turno: { label: 'Turno / Recreo', cls: 'k-col' },
  consejo: { label: 'Consejo de profesores', cls: 'k-col' },
  lineal: { label: 'Reunión lineal', cls: 'k-col' },
  depto: { label: 'Reunión de departamento', cls: 'k-col' },
  coord: { label: 'Coordinación / PIE', cls: 'k-pie' },
  gestion: { label: 'Gestión', cls: 'k-col' },
  apod: { label: 'Atención de apoderados', cls: 'k-col' },
  acle: { label: 'Taller ACLE', cls: 'k-tal' },
};
export const blockKind = (type: unknown) => BLOCK_KINDS[s(type)] ?? { label: s(type) || 'Gestión', cls: 'k-col' };

/** Color del bloque: la clase y la co-docencia llevan el del ciclo de su curso (o el que nombra la asignatura). */
export function claseBloque(b: Rec, courses: Map<string, Rec>): string {
  const k = blockKind(b.type);
  if (s(b.type) !== 'clase' && s(b.type) !== 'codocencia') return k.cls;
  const curso = cicloDeCurso(courses.get(s(b.course_id)));
  const ciclos = curso ? [curso] : ciclosDelTexto(b.subject);
  return ciclos.length ? claseCiclos(ciclos) : k.cls;
}

/** Leyenda del horario de una persona. */
export const LEYENDA_HORARIO: [string, string][] = [
  ['k-c1', 'Primer ciclo'],
  ['k-c2', 'Segundo ciclo'],
  ['k-em', 'Media'],
  ['k-pie', 'PIE'],
  ['k-col', 'Reuniones, gestión y apoderados'],
  ['k-ext', 'No lectivo y colación'],
  ['k-tal', 'Talleres'],
];

/** Bloques iguales y seguidos que se muestran en una sola tarjeta. */
export interface Tramo {
  /** Primera fila que ocupa (índice en `rows`) y cuántas. */
  fila: number;
  alto: number;
  /** Una tarjeta por grupo, con sus bloques en orden. */
  grupos: Rec[][];
  /** Apoyos que acompañan a la clase (co-docencia PIE en la vista del curso). */
  extras: Rec[];
}

const inicio = (g: Rec[]) => Math.min(...g.map((b) => toMin(b.start)));
const termino = (g: Rec[]) => Math.max(...g.map((b) => toMin(b.end)));

/**
 * Celdas de un día para la grilla. Con `unir`, las filas seguidas con las mismas tarjetas (`firma`) y sin tiempo entre
 * ellas son un solo tramo: 08:00–08:45 y 08:45–09:30 se unen; con un recreo entremedio, no.
 */
export function tramosDelDia(rows: BlockRow[], cells: Map<string, Rec[]>, dia: number, firma: (b: Rec) => string, { esExtra = () => false, unir = true }: { esExtra?: (b: Rec) => boolean; unir?: boolean } = {}): Tramo[] {
  const out: Tramo[] = [];
  let previas = new Map<string, Rec[]>();
  rows.forEach((r, fila) => {
    const list = (cells.get(`${r.code}|${dia}`) ?? []).slice().sort((a, b) => Number(a.type !== 'clase') - Number(b.type !== 'clase') || toMin(a.start) - toMin(b.start));
    const extras = list.filter(esExtra);
    const grupos = new Map<string, Rec[]>();
    for (const b of list) {
      if (esExtra(b)) continue;
      const k = firma(b);
      grupos.set(k, [...(grupos.get(k) ?? []), b]);
    }
    const t = out[out.length - 1];
    const sigue = unir && !!t && grupos.size > 0 && grupos.size === previas.size && [...grupos].every(([k, g]) => previas.has(k) && inicio(g) <= termino(previas.get(k)!));
    if (sigue) {
      t.alto += 1;
      t.grupos = t.grupos.map((g) => [...new Set([...g, ...grupos.get(firma(g[0]!))!])]);
      t.extras = [...new Set([...t.extras, ...extras])];
    } else out.push({ fila, alto: 1, grupos: [...grupos.values()], extras });
    previas = grupos;
  });
  return out;
}

/** El tramo como un solo bloque: el primero, con el inicio y el término de todos. */
export function unido(grupo: Rec[]): Rec {
  const a = grupo.reduce((x, b) => (toMin(b.start) < toMin(x.start) ? b : x));
  const z = grupo.reduce((x, b) => (toMin(b.end) > toMin(x.end) ? b : x));
  return grupo.length > 1 ? { ...a, end: z.end } : a;
}

/** Firma de una clase para unirla con la que sigue. */
export const firmaBloque = (b: Rec): string => [b.type, b.course_id, b.user_id, b.space_id, norm(b.subject), norm(b.detail)].map(s).join('|');

/** Filas del horario de una persona: desde su primer hasta su último bloque. */
export function filasDePersona(blocks: Rec[]): BlockRow[] {
  const used = new Set(blocks.filter((b) => dayNum(b.day) >= 1 && dayNum(b.day) <= 5).flatMap((b) => slotsOf(b.start, b.end)));
  const rows = rowsFor(used, 'ambas');
  const con = rows.map((r) => used.has(r.code));
  return used.size ? rows.slice(con.indexOf(true), con.lastIndexOf(true) + 1) : rows;
}

/** Electivo de 3° y 4° medio: la clase se reparte entre varios docentes («ver electivos»). */
export const isElectiveMark = (b: Rec) => /electivo/i.test(s(b.subject)) && !/·/.test(s(b.subject));

/** Horas semanales de los bloques de esos tipos (1,5 → «1,5»). */
export function hoursOf(blocks: Rec[], types: string[]): string {
  const min = blocks.filter((b) => types.includes(s(b.type))).reduce((n, b) => n + Math.max(0, toMin(b.end) - toMin(b.start)), 0);
  const h = Math.round((min / 60) * 10) / 10;
  return String(h).replace('.', ',');
}

// ---------- semana ----------

/** Lunes a viernes de la semana de la fecha. */
export function weekOf(date: string): string[] {
  const monday = addDays(date, 1 - isoWeekday(date));
  return [0, 1, 2, 3, 4].map((i) => addDays(monday, i));
}

/** «12 Oct al 16 Oct». */
export const weekRange = (days: string[]) => `${dayMonth(days[0]!)} al ${dayMonth(days[4]!)}`;

// ---------- cursos y ausencias ----------

const ord = (v: unknown) => (s(v) === '' || !Number.isFinite(Number(v)) ? 999 : Number(v));
const byOrder = (a: Rec, b: Rec) => ord(a.orden) - ord(b.orden) || s(a.name).localeCompare(s(b.name), 'es', { numeric: true });
export const sortCourses = (courses: Rec[]) => courses.filter((c) => c.status !== 'inactivo' && !c.deleted_at).sort(byOrder);

/** Ciclos en el orden de sus cursos (Parvularia, Primer ciclo, Segundo ciclo, Media…). */
export function ciclosOf(courses: Rec[]): string[] {
  const out: string[] = [];
  for (const c of sortCourses(courses)) {
    const k = s(c.ciclo) || 'Sin ciclo';
    if (!out.includes(k)) out.push(k);
  }
  return out;
}
export const cicloOf = (c: Rec | undefined) => s(c?.ciclo) || 'Sin ciclo';

/** Jornada del curso: «tarde» solo si así está registrada. */
export const courseJornada = (c: Rec | undefined): 'manana' | 'tarde' => (/tarde/i.test(s(c?.jornada)) ? 'tarde' : 'manana');

export interface Absent {
  absence: Rec;
  cover: Cover | null;
}

/** Bloques de clase sin su docente en la fecha (ausencias que dejan clases), con quién los cubre. */
export function absentBlocks(data: CoverageData, date: string): Map<string, Absent> {
  const out = new Map<string, Absent>();
  for (const a of data.absences) {
    if (!absenceOn(a, date)) continue;
    for (const x of affectedBlocks(data, a, date)) out.set(x.block.id, { absence: a, cover: x.cover });
  }
  return out;
}

/** Suspensiones de clases que tocan al curso en la semana (para el aviso «Sin clases»). */
export function courseSuspensions(data: Pick<CoverageData, 'suspensions'>, courseId: string, days: string[]): { date: string; s: Rec }[] {
  const out: { date: string; s: Rec }[] = [];
  for (const d of days) {
    const x = suspensionFor(data, courseId, d, '00:00', '23:59');
    if (x) out.push({ date: d, s: x });
  }
  return out;
}

/** Sala de un bloque: la del bloque o, en una clase, la sala base del curso. */
export function spaceOfBlock(b: Rec, courses: Map<string, Rec>): string {
  return s(b.space_id) || (s(b.type) === 'clase' ? s(courses.get(s(b.course_id))?.sala_id) : '');
}

// ---------- personas ----------

const hasEst = (u: Rec, e: string) => list(u.estamento).some((x) => norm(x) === norm(e));
const isPieUser = (u: Rec) => u.role === 'pie' || /pie/i.test(s(u.departamento)) || /\bpie\b/i.test(s(u.cargo));

/** Funcionarios agrupados como en el selector de la plataforma publicada. */
export function peopleGroups(users: Rec[]): { label: string; users: Rec[] }[] {
  const active = users.filter((u) => u.status !== 'inactive' && !u.deleted_at).sort((a, b) => `${s(a.nombres)} ${s(a.apellidos)}`.localeCompare(`${s(b.nombres)} ${s(b.apellidos)}`, 'es'));
  const groups: [string, (u: Rec) => boolean][] = [
    ['Docentes', (u) => hasEst(u, 'Docente') || (!s(u.estamento) && u.role === 'docente')],
    ['Equipo PIE', (u) => !hasEst(u, 'Docente') && isPieUser(u)],
    ['Asistentes de la educación', (u) => !hasEst(u, 'Docente') && !isPieUser(u) && hasEst(u, 'Asistente')],
    ['Gestión', (u) => !hasEst(u, 'Docente') && !isPieUser(u) && !hasEst(u, 'Asistente') && hasEst(u, 'Gestión')],
  ];
  const used = new Set<string>();
  const out = groups.map(([label, f]) => {
    const l = active.filter((u) => !used.has(u.id) && f(u));
    for (const u of l) used.add(u.id);
    return { label, users: l };
  });
  out.push({ label: 'Sin estamento', users: active.filter((u) => !used.has(u.id)) });
  return out.filter((g) => g.users.length);
}

export type VistaPersonal = 'docente' | 'pie' | 'asistente';
/** Personas de cada pestaña de Horarios. Gestión y quienes no tienen estamento van con los docentes, para no perderlos. */
export function personalDe(users: Rec[], vista: VistaPersonal): { label: string; users: Rec[] }[] {
  const pie = vista === 'pie';
  const grupos = peopleGroups(users.filter((u) => isPieUser(u) === pie));
  if (pie) return [{ label: 'Equipo PIE', users: grupos.flatMap((g) => g.users) }].filter((g) => g.users.length);
  return grupos.filter((g) => (g.label === 'Asistentes de la educación') === (vista === 'asistente'));
}

/** Horas de contrato (solo visibles con permiso de usuarios); «—» si no hay dato. */
export function contractHours(u: Rec | undefined): string {
  const h = u?.horas;
  const v = h && typeof h === 'object' ? (h as Record<string, unknown>).contrato : undefined;
  return v === undefined || v === null || v === '' ? '—' : String(v).replace('.', ',');
}

// ---------- actividades permanentes (weekly_matrix) ----------

export const MATRIX_CATS: [string, string][] = [
  ['TALLER_ACLE', 'Talleres ACLE'],
  ['REFORZAMIENTO', 'Reforzamientos'],
  ['REUNION_FIJA', 'Reuniones fijas'],
  ['USO_ESPACIO', 'Usos fijos de espacios'],
];
/** Clase de color de cada categoría (punto de la píldora y borde de la tarjeta). */
export function matrixClass(m: Rec): string {
  const c = s(m.category);
  if (c === 'TALLER_ACLE' || c === 'REFORZAMIENTO') return 'k-tal';
  if (c === 'REUNION_FIJA') return esPie(m) ? 'k-pie' : 'k-col';
  return 'k-ext';
}

// ---------- uso de los gimnasios ----------

export type NumGim = 1 | 2 | 3;
/** Cada gimnasio lleva el color del ciclo que más lo usa: 1 Media, 2 primer ciclo, 3 segundo ciclo. */
export const GIMNASIOS: { n: NumGim; label: string; cls: string }[] = [
  { n: 1, label: 'Gim. 1', cls: 'k-em' },
  { n: 2, label: 'Gim. 2', cls: 'k-c1' },
  { n: 3, label: 'Gim. 3', cls: 'k-c2' },
];
const GIM_DE_CICLO: Record<CicloId, NumGim> = { EM: 1, C1: 2, C2: 3 };

/**
 * Número de cada espacio que es un gimnasio: el que diga su nombre («Gimnasio 3»); si no lo dice, el de la Matriz es el 1,
 * el de Ciclo Menor el 2 y otro toma el número libre. Las oficinas no cuentan.
 */
export function gimnasiosDe(spaces: Rec[]): Map<string, NumGim> {
  const out = new Map<string, NumGim>();
  const sueltos: Rec[] = [];
  for (const x of spaces.filter((e) => !e.deleted_at && /\bgim/.test(norm(e.name)) && norm(e.tipo) !== 'oficina').sort(bySpaceOrder)) {
    const t = norm(x.name);
    const n = Number(/\bgim\w*\.?\s*(?:n\s*°\s*)?([123])\b/.exec(t)?.[1]) || (/matriz/.test(t) ? 1 : /ciclo menor/.test(t) ? 2 : 0);
    if (n) out.set(x.id, n as NumGim);
    else sueltos.push(x);
  }
  for (const x of sueltos) {
    const libre = GIMNASIOS.find((g) => ![...out.values()].includes(g.n));
    if (libre) out.set(x.id, libre.n);
  }
  return out;
}

const esEdFisica = (t: unknown) => /\bed(ucacion)?\.?\s*fisica\b/.test(norm(t));
const seTopan = (a: Rec, b: Rec) => dayNum(a.day) === dayNum(b.day) && toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);

/**
 * Uso semanal de los gimnasios: las actividades permanentes que los ocupan y las clases de Ed. Física del horario. La
 * clase va en el gimnasio de su bloque o, si el horario solo registra la sala del curso, en el de su ciclo. La que ya
 * está como uso fijo del mismo curso a esa hora no se repite. Cada registro trae `gim`; las clases, además, `clase`.
 */
export function usoGimnasios({ matrix, blocks, courses, spaces, users }: { matrix: Rec[]; blocks: Rec[]; courses: Rec[]; spaces: Rec[]; users: Rec[] }): Rec[] {
  const gim = gimnasiosDe(spaces);
  const cursos = new Map(courses.map((c) => [c.id, c]));
  const personas = new Map(users.map((u) => [u.id, u]));
  const fijas = matrix.filter((m) => gim.has(s(m.space_id))).map((m): Rec => ({ ...m, gim: gim.get(s(m.space_id))! }));
  const clases: Rec[] = [];
  for (const b of blocks.filter((x) => s(x.type) === 'clase' && !x.deleted_at && esEdFisica(x.subject)).sort((x, y) => dayNum(x.day) - dayNum(y.day) || toMin(x.start) - toMin(y.start))) {
    const c = cursos.get(s(b.course_id));
    const ciclo = cicloDeCurso(c) ?? ciclosDelTexto(b.subject)[0] ?? 'EM';
    const n = gim.get(s(b.space_id)) ?? GIM_DE_CICLO[ciclo];
    const title = c ? `Ed. Física ${s(c.name)}` : s(b.subject);
    const nombre = norm(c?.name);
    if (nombre && fijas.some((m) => esEdFisica(m.title) && norm(`${s(m.title)} ${s(m.group)}`).includes(nombre) && seTopan(m, b))) continue;
    const quien = shortName(personas.get(s(b.user_id)));
    const t = clases.find((x) => x.title === title && x.gim === n && dayNum(x.day) === dayNum(b.day) && toMin(b.start) <= toMin(x.end));
    if (t) {
      if (toMin(b.end) > toMin(t.end)) t.end = b.end;
      if (quien && !s(t.group).split(', ').includes(quien)) t.group = [s(t.group), quien].filter(Boolean).join(', ');
    } else clases.push({ id: `gim_${b.id}`, rev: 0, title, day: dayNum(b.day), start: b.start, end: b.end, group: quien, gim: n, clase: true });
  }
  return [...fijas, ...clases];
}

/** ¿Terminó antes de la fecha? */
export const matrixEnded = (m: Rec, today: string) => !!s(m.valid_to) && s(m.valid_to) < today;

/** ¿Se hace esa fecha? (día, vigencia y semanas excluidas). */
export function matrixOnDate(m: Rec, date: string): boolean {
  if (!sameWeekday(m.day, date)) return false;
  if (s(m.valid_from) && date < s(m.valid_from)) return false;
  if (s(m.valid_to) && date > s(m.valid_to)) return false;
  return !list(m.excluded_dates).includes(date);
}

/** «Terminó 13 Dic», o «Desde 2 Mar · Hasta 18 Dic · No se hace: 21 Dic» (solo las fechas desde esta semana). */
export function vigencia(m: Rec, today: string): string {
  if (matrixEnded(m, today)) return `Terminó ${dayMonth(s(m.valid_to))}`;
  const monday = addDays(today, 1 - isoWeekday(today));
  const skip = list(m.excluded_dates)
    .filter((x) => x >= monday)
    .sort();
  return [s(m.valid_from) > today ? `Desde ${dayMonth(s(m.valid_from))}` : '', s(m.valid_to) ? `Hasta ${dayMonth(s(m.valid_to))}` : '', skip.length ? `No se hace: ${skip.map(dayMonth).join(', ')}` : ''].filter(Boolean).join(' · ');
}

export interface Lane {
  m: Rec;
  a: number;
  b: number;
  /** Carril dentro del grupo de actividades que se cruzan. */
  k: number;
  /** Carriles del grupo. */
  n: number;
}

/** Reparte las actividades de un día en carriles: las que se cruzan comparten el ancho de la columna. */
export function lanes(items: Rec[]): Lane[] {
  const l: Lane[] = items
    .map((m) => ({ m, a: toMin(m.start), b: Math.max(toMin(m.end), toMin(m.start) + 20), k: 0, n: 1 }))
    .filter((x) => !Number.isNaN(x.a))
    .sort((x, y) => x.a - y.a || y.b - x.b);
  let group: Lane[] = [];
  let end = -1;
  const flush = () => {
    const ends: number[] = [];
    for (const x of group) {
      let k = ends.findIndex((e) => e <= x.a);
      if (k < 0) {
        k = ends.length;
        ends.push(0);
      }
      ends[k] = x.b;
      x.k = k;
    }
    for (const x of group) x.n = ends.length;
  };
  for (const x of l) {
    if (x.a >= end && group.length) {
      flush();
      group = [];
    }
    group.push(x);
    end = Math.max(end, x.b);
  }
  if (group.length) flush();
  return l;
}

// ---------- espacios ----------

export const BUILDINGS: [string, string][] = [
  ['ED_MATRIZ', 'Edificio Matriz'],
  ['ED_CICLO_MENOR', 'Edificio Ciclo Menor y Párvulo'],
  ['ED_PIE', 'Aulas de Recursos PIE y Especialidades'],
  ['ED_COMUNES', 'Espacios Deportivos, CRA y Gestión'],
];
const BUILDING_LABEL = new Map(BUILDINGS);
export const buildingLabel = (k: unknown) => BUILDING_LABEL.get(s(k)) ?? (s(k) || 'Sin edificio');

/** Edificios a mostrar: los cuatro del colegio y los demás que tengan espacios. */
export function buildingsOf(spaces: Rec[]): [string, string][] {
  const extra = [...new Set(spaces.map((x) => s(x.edificio)))].filter((k) => !BUILDING_LABEL.has(k)).sort();
  return [...BUILDINGS, ...extra.map((k): [string, string] => [k, buildingLabel(k)])];
}

export const bySpaceOrder = (a: Rec, b: Rec) => (s(a.orden) === '' ? 1e4 : Number(a.orden)) - (s(b.orden) === '' ? 1e4 : Number(b.orden)) || s(a.name).localeCompare(s(b.name), 'es', { numeric: true });

export interface Use {
  txt: string;
  cls: string;
}

export interface SpaceData {
  blocks: Rec[];
  courses: Rec[];
  users: Rec[];
  matrix: Rec[];
  bookings: Rec[];
  events: Rec[];
}

const courseShort = (c: Rec | undefined, id: string) => s(c?.name) || id;
const personShort = (u: Rec | undefined) => `${s(u?.nombres).split(/\s+/)[0] ?? ''} ${s(u?.apellidos).split(/\s+/)[0] ?? ''}`.trim();

/** Ocupación semanal de un espacio por «código|día»: clases, horas fijas, matriz, reservas y actividades de la semana. */
export function occupancy(spaceId: string, data: SpaceData, monday: string): Map<string, Use[]> {
  const out = new Map<string, Use[]>();
  const courses = new Map(data.courses.map((c) => [c.id, c]));
  const users = new Map(data.users.map((u) => [u.id, u]));
  const add = (day: number, start: unknown, end: unknown, txt: string, cls: string) => {
    if (!day || day > 5) return;
    for (const c of slotsOf(start, end)) {
      const k = `${c}|${day}`;
      const l = out.get(k) ?? [];
      if (!l.some((x) => x.txt === txt)) l.push({ txt, cls });
      out.set(k, l);
    }
  };
  for (const b of data.blocks) {
    if (spaceOfBlock(b, courses) !== spaceId || s(b.type) === 'colacion') continue;
    const txt = s(b.type) === 'clase' ? `${courseShort(courses.get(s(b.course_id)), s(b.course_id))} · ${s(b.subject)}` : `${blockKind(b.type).label} · ${personShort(users.get(s(b.user_id)))}`;
    add(dayNum(b.day), b.start, b.end, txt, claseBloque(b, courses));
  }
  for (const m of data.matrix) {
    if (s(m.space_id) !== spaceId) continue;
    const d = dayNum(m.day);
    if (!d || d > 5 || !matrixOnDate(m, addDays(monday, d - 1))) continue;
    add(d, m.start, m.end, s(m.title), matrixClass(m));
  }
  for (let d = 1; d <= 5; d++) {
    const f = addDays(monday, d - 1);
    for (const r of data.bookings) if (s(r.date) === f && s(r.space_id) === spaceId) add(d, r.start, r.end, `Reserva · ${[courseShort(courses.get(s(r.course_id)), s(r.course_id)), s(r.group), s(r.activity)].filter(Boolean).join(' · ')}`, 'k-col');
    for (const e of data.events) if (s(e.date) === f && s(e.space_id) === spaceId) add(d, s(e.time).split(/[-–]/)[0] || '08:00', s(e.time).split(/[-–]/)[1] || s(e.time) || '19:45', `Evento · ${s(e.title)}`, claseEvento(e, courses));
  }
  return out;
}

/** Porcentaje de bloques semanales ocupados (sobre los 15 bloques × 5 días). */
export const occupancyPct = (n: number) => Math.round((n / (BLOQUES.length * 5)) * 100);
/** Color de la barra: verde hasta 25 %, azul hasta 60 % y rosado sobre eso. */
export const occupancyTone = (p: number) => (p > 60 ? 'pink' : p > 25 ? 'blue' : 'green');

export interface DayUse {
  a: number;
  b: number;
  txt: string;
  /** Reserva propia (se puede anular). */
  mine: boolean;
  id: string;
}

/** Ocupación de un espacio en una fecha (para pedirlo): clases con curso, matriz, reservas y actividades. */
export function dayUses(spaceId: string, date: string, data: SpaceData & { suspensions: Rec[] }, me: string): DayUse[] {
  const out: DayUse[] = [];
  const d = isoWeekday(date);
  if (d > 5) return out;
  const courses = new Map(data.courses.map((c) => [c.id, c]));
  for (const b of data.blocks) {
    if (s(b.type) !== 'clase' || dayNum(b.day) !== d || spaceOfBlock(b, courses) !== spaceId) continue;
    if (suspensionFor(data, b.course_id, date, b.start, b.end)) continue;
    out.push({ a: toMin(b.start), b: toMin(b.end), txt: `Clase ${courseShort(courses.get(s(b.course_id)), s(b.course_id))}`.trim(), mine: false, id: '' });
  }
  for (const m of data.matrix) if (s(m.space_id) === spaceId && matrixOnDate(m, date)) out.push({ a: toMin(m.start), b: toMin(m.end), txt: s(m.title), mine: false, id: '' });
  for (const r of data.bookings) {
    if (s(r.date) !== date || s(r.space_id) !== spaceId) continue;
    const what = [courseShort(courses.get(s(r.course_id)), s(r.course_id)), s(r.group), s(r.activity) || s(r.subject)].filter(Boolean).join(' ');
    out.push({ a: toMin(r.start), b: toMin(r.end), txt: `Reservado: ${what}`.trim(), mine: !!me && s(r.user_id) === me, id: r.id });
  }
  for (const e of data.events) {
    if (s(e.date) !== date || s(e.space_id) !== spaceId) continue;
    const [st, en] = s(e.time).split(/[-–]/).map((x) => x.trim());
    if (!st) continue;
    out.push({ a: toMin(st), b: en ? toMin(en) : toMin(st) + 45, txt: s(e.title), mine: false, id: '' });
  }
  return out.filter((x) => !Number.isNaN(x.a) && !Number.isNaN(x.b)).sort((x, y) => x.a - y.a);
}

export interface Alternativas {
  /** Otros espacios reservables libres a la misma hora (primero los del mismo edificio). */
  espacios: Rec[];
  /** Otras horas libres del mismo espacio ese día, las más cercanas primero. */
  horas: { start: string; end: string }[];
}

/** Qué ofrecer cuando el espacio pedido está ocupado: nunca cambia el día, el curso ni el motivo. */
export function alternativasDe(spaceId: string, date: string, start: string, end: string, data: SpaceData & { suspensions: Rec[] }, spaces: Rec[], max = 4): Alternativas {
  const a = toMin(start);
  const b = toMin(end);
  if (!(a < b) || isoWeekday(date) > 5) return { espacios: [], horas: [] };
  const libre = (id: string, x: number, y: number) => !dayUses(id, date, data, '').some((u) => u.a < y && u.b > x);
  const edificio = s(spaces.find((x) => x.id === spaceId)?.edificio);
  const espacios = spaces
    .filter((x) => x.id !== spaceId && !x.deleted_at && (x.reservable === true || x.reservable === 'true') && libre(x.id, a, b))
    .sort((x, y) => Number(s(y.edificio) === edificio) - Number(s(x.edificio) === edificio) || bySpaceOrder(x, y))
    .slice(0, max);
  const horas = BLOQUES.map((x) => ({ x: x.a, y: x.a + (b - a) }))
    .filter(({ x, y }) => x !== a && y <= BLOQUES[BLOQUES.length - 1]!.b && libre(spaceId, x, y))
    .sort((p, q) => Math.abs(p.x - a) - Math.abs(q.x - a))
    .slice(0, max)
    .map(({ x, y }) => ({ start: hhmm(x), end: hhmm(y) }));
  return { espacios, horas };
}

/** Bloques elegidos convertidos en un tramo continuo (o un error si no son seguidos). */
export function selectionRange(codes: string[]): { start: string; end: string } | { error: string } | null {
  const bl = BLOQUES.filter((b) => codes.includes(b.code)).sort((a, b) => a.a - b.a);
  if (!bl.length) return null;
  for (let i = 1; i < bl.length; i++) if (bl[i]!.a > bl[i - 1]!.b + 15) return { error: 'Los bloques elegidos no son seguidos: haz una reserva por tramo.' };
  return { start: bl[0]!.start, end: bl[bl.length - 1]!.end };
}

/** Cursos de una persona: donde hace clases, es jefe o profesor/a PIE. */
export function myCourses(blocks: Rec[], courses: Rec[], uid: string): string[] {
  return [...new Set([...blocks.filter((b) => s(b.user_id) === uid && s(b.type) === 'clase' && s(b.course_id)).map((b) => s(b.course_id)), ...courses.filter((c) => s(c.profesor_jefe_id) === uid || s(c.profesor_pie_id) === uid).map((c) => c.id)])];
}

/** Une bloques seguidos iguales (2 horas de la misma clase = un solo tramo). */
export function mergeBlocks(blocks: Rec[]): Rec[] {
  const out: Rec[] = [];
  for (const b of [...blocks].sort((x, y) => toMin(x.start) - toMin(y.start))) {
    const t = out[out.length - 1];
    if (t && s(t.type) === s(b.type) && s(t.course_id) === s(b.course_id) && s(t.subject).trim() === s(b.subject).trim() && s(t.space_id) === s(b.space_id) && toMin(b.start) <= toMin(t.end) + 15) {
      if (toMin(b.end) > toMin(t.end)) t.end = b.end;
      continue;
    }
    out.push({ ...b });
  }
  return out;
}

/** «Semana 31 de clases», la etiqueta del receso o nada si la semana no está en el calendario. */
export function weekLabel(weeks: Rec[], date: string): string {
  const w = schoolWeek(weeks, date);
  return w ? weekTitle(w) : '';
}

/** Campos propios de un registro, sin los metadatos del motor (para reescribirlo con `expectedRev`). */
export function ownFields(r: Rec): Record<string, unknown> {
  const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = r;
  return rest;
}

export interface BlockMove {
  block: Rec;
  day: number;
  start: string;
  end: string;
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * Arrastrar en la grilla: los bloques de la celda de origen pasan a la de destino y los del destino a la de
 * origen (intercambio). Cada bloque conserva su duración y se corre lo mismo que separa ambas franjas.
 * Las celdas son «M3|2» (franja|día).
 */
export function swapPlan(base: Rec[], from: string, to: string): { moves: BlockMove[]; swapped?: boolean; error?: string } {
  if (from === to) return { moves: [] };
  const [fc, fd] = from.split('|');
  const [tc, td] = to.split('|');
  const sf = BLOQUES.find((b) => b.code === fc);
  const st = BLOQUES.find((b) => b.code === tc);
  const dayFrom = Number(fd);
  const dayTo = Number(td);
  if (!sf || !st || !(dayFrom >= 1 && dayFrom <= 5) || !(dayTo >= 1 && dayTo <= 5)) return { moves: [], error: 'Celda inválida' };
  const cells = cellsOf(base);
  const a = cells.get(from) ?? [];
  if (!a.length) return { moves: [] };
  const aIds = new Set(a.map((b) => b.id));
  const b = (cells.get(to) ?? []).filter((x) => !aIds.has(x.id));
  if ((cells.get(to) ?? []).some((x) => aIds.has(x.id))) return { moves: [], error: 'El bloque ya ocupa ese horario' };
  const delta = st.a - sf.a;
  const moves: BlockMove[] = [];
  for (const [list, day, shift] of [
    [a, dayTo, delta],
    [b, dayFrom, -delta],
  ] as const) {
    for (const x of list) {
      const s0 = toMin(x.start) + shift;
      const e0 = toMin(x.end) + shift;
      if (!(s0 >= 0 && e0 < 24 * 60)) return { moves: [], error: 'El bloque quedaría fuera del día' };
      moves.push({ block: x, day, start: hhmm(s0), end: hhmm(e0) });
    }
  }
  return { moves, swapped: b.length > 0 };
}

export interface BlockDraft {
  id?: string;
  user_id: string;
  type: string;
  day: number;
  start: string;
  end: string;
  course_id: string;
  space_id: string;
}

/**
 * Conflictos horarios al editar un bloque: docente ocupado en otro bloque o actividad fija, ausencia del
 * docente en la fecha de referencia, espacio ocupado (permitiendo co-docencia con la clase del mismo curso)
 * y curso ocupado en otro bloque de clase no electivo.
 */
export function blockConflicts(
  draft: BlockDraft,
  data: { blocks: Rec[]; matrix: Rec[]; users: Rec[]; courses: Rec[]; spaces: Rec[]; absences?: Rec[]; date?: string },
): string[] {
  const A = toMin(draft.start);
  const B = toMin(draft.end);
  if (Number.isNaN(A) || Number.isNaN(B) || A >= B || draft.type === 'colacion' || draft.type === 'no_lectivo') return [];
  const hit = (st: unknown, en: unknown) => toMin(st) < B && toMin(en) > A;
  const users = new Map(data.users.map((u) => [u.id, u]));
  const courses = new Map(data.courses.map((c) => [c.id, c]));
  const spaces = new Map(data.spaces.map((x) => [x.id, x]));
  const courseName = (id: string) => s(courses.get(id)?.name) || id;
  const spaceName = (id: string) => s(spaces.get(id)?.name) || id;
  const who = (id: string) => personShort(users.get(id)) || id;
  const out: string[] = [];
  const add = (msg: string) => {
    if (msg && !out.includes(msg)) out.push(msg);
  };
  const activeBlocks = data.blocks.filter((x) => !x.deleted_at && x.id !== draft.id && dayNum(x.day) === draft.day && hit(x.start, x.end));
  const activeMatrix = data.matrix.filter((m) => !m.deleted_at && dayNum(m.day) === draft.day && hit(m.start, m.end));

  if (draft.user_id) {
    for (const x of activeBlocks) {
      if (s(x.user_id) !== draft.user_id || s(x.type) === 'colacion' || s(x.type) === 'no_lectivo') continue;
      const what = s(x.type) === 'clase' ? `Clase ${[courseName(s(x.course_id)), s(x.subject)].filter(Boolean).join(' · ')}` : blockKind(x.type).label;
      add(`Docente ocupado/a: ${who(draft.user_id)} ya tiene ${what} (${s(x.start)}–${s(x.end)})`);
    }
    for (const m of activeMatrix) {
      if (!list(m.participant_ids).includes(draft.user_id)) continue;
      add(`Docente en actividad fija: ${s(m.title)} (${s(m.start)}–${s(m.end)})`);
    }
    if (data.absences && data.date) {
      for (const a of data.absences) {
        if (a.deleted_at || s(a.user_id) !== draft.user_id || !absenceOn(a, data.date) || !inJornada(a.jornada, draft.start, draft.end)) continue;
        const jor = jornadaText(a.jornada);
        add(`Docente ausente: ${who(draft.user_id)} (${absenceKind(a.kind)}${jor ? `, ${jor}` : ''})`);
      }
    }
  }

  const room = draft.space_id || (draft.type === 'clase' ? s(courses.get(draft.course_id)?.sala_id) : '');
  if (room) {
    for (const x of activeBlocks) {
      if (s(x.type) === 'colacion' || spaceOfBlock(x, courses) !== room) continue;
      const isCodocPair =
        draft.course_id &&
        s(x.course_id) === draft.course_id &&
        ((draft.type === 'clase' && s(x.type) === 'codocencia') || (draft.type === 'codocencia' && s(x.type) === 'clase'));
      if (isCodocPair) continue;
      const what = s(x.type) === 'clase' ? `clase ${courseName(s(x.course_id))}` : blockKind(x.type).label;
      add(`Espacio ocupado (${spaceName(room)}): ${what} (${s(x.start)}–${s(x.end)})`);
    }
    for (const m of activeMatrix) {
      if (s(m.space_id) !== room) continue;
      add(`Espacio ocupado (${spaceName(room)}): ${s(m.title)} (${s(m.start)}–${s(m.end)})`);
    }
  }

  if (draft.type === 'clase' && draft.course_id) {
    const draftIsElective = /electivo/i.test(s(draft.course_id));
    for (const x of activeBlocks) {
      if (s(x.type) !== 'clase' || s(x.course_id) !== draft.course_id) continue;
      if (draftIsElective && isElectiveMark(x)) continue;
      add(`Curso ocupado (${courseName(draft.course_id)}): ya tiene ${s(x.subject) || 'otra clase'} (${s(x.start)}–${s(x.end)})`);
    }
  }

  return out;
}
