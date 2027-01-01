/**
 * Plan de trabajo (Actividades → Plan de trabajo): las mismas tareas en dos vistas, un tablero por semana
 * y una Gantt anual. Reglas del tablero, de la delegación y del equipo. Funciones puras, sin E/S.
 *
 * Las personas del plan son nombres o cargos escritos en «Equipo» (`plan_config`), no cuentas de la plataforma.
 */
import catalog from '../../../../schemas/plan-catalog.json' with { type: 'json' };
import { addDays, isoWeekday, mondayOf } from './dates';
import type { Rec } from './sync';
import type { Sheet } from './xlsx';

export const GRUPOS = catalog.grupos;
export const CODIGOS = catalog.codigos;
/** Dimensiones del PME. La de cada proyecto está en `area`. */
export const DIMENSIONES = catalog.dimensiones;
export const PROYECTOS = catalog.proyectos;
export const FUENTES = catalog.fuentes;

const codigoDe = new Map(CODIGOS.map((c) => [c.id, c]));
const grupoDe = new Map(GRUPOS.map((g) => [g.id, g]));
const proyectoDe = new Map(PROYECTOS.map((p) => [p.id, p]));

export const codigoLabel = (id: string) => `${id} · ${codigoDe.get(id)?.nombre ?? ''}`;
export const grupoLabel = (id: string) => `${id} · ${grupoDe.get(id)?.nombre ?? ''}`;
export const grupoDeCodigo = (codigo: string) => codigoDe.get(codigo)?.grupo ?? '';
export const proyecto = (id: string) => proyectoDe.get(id);
export const dimensionLabel = (id: string) => DIMENSIONES.find((d) => d.id === id)?.nombre ?? id;

export type Kind = 'U' | 'T' | 'C' | 'E';
export type Lane = '' | 'espera' | 'revisar';
export type Columna = 'tomar' | 'curso' | 'espera' | 'revisar' | 'hecha';

export const KINDS: { value: Kind; label: string }[] = [
  { value: 'U', label: 'Entregas UTP' },
  { value: 'T', label: 'Trabajo técnico' },
  { value: 'C', label: 'Actividades del colegio' },
  { value: 'E', label: 'Otras entregas' },
];
export const STATUSES = [
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'en_curso', label: 'En curso' },
  { value: 'hecha', label: 'Hecha' },
];
export const CHECKS = [
  { value: 'propuesta', label: 'Propuesta' },
  { value: 'normativo', label: 'Fin normativo' },
  { value: 'validada', label: 'Validada' },
];
export const labelIn = (list: readonly { value: string; label: string }[], v: string) => list.find((x) => x.value === v)?.label ?? v;

/** Tareas en curso a la vez por persona del equipo principal. */
export const LIMITE = 3;

export interface Equipo {
  team: string[];
  colab: string[];
  groups: string[];
}
export const EQUIPO_BASE: Equipo = {
  team: ['Jefatura UTP', 'Coord. 1° ciclo', 'Coord. 2° ciclo', 'Coord. E. Media', 'Orientadora'],
  colab: ['Depto. Matemática', 'Depto. Ciencias', 'Depto. Ed. Física', 'Depto. Lenguaje', 'Depto. Historia', 'Depto. Inglés', 'Depto. Artes', 'Coordinación ACLE', 'CRA', 'Informática'],
  groups: ['Profesores', 'Profesores jefes'],
};
export const EQUIPO_PARTES = [
  ['team', 'Equipo principal'],
  ['colab', 'Colaboradores'],
  ['groups', 'Grupos'],
] as const;

export interface Evidencia {
  titulo: string;
  url: string;
}

export interface PlanTask {
  id: string;
  rev: number;
  anio: number;
  codigo: string;
  status: string;
  date_start: string;
  date_end: string;
  title: string;
  /** Acción anual: agrupa en la Gantt las fechas que se repiten. */
  action: string;
  project: string;
  /** Dimensión del PME elegida a mano. Vacía: la de su proyecto (ver `dimensionDe`). */
  pme: string;
  kind: Kind;
  owner: string;
  source: string;
  check: string;
  product: string;
  note: string;
  drive_ref: string;
  /** En la papelera (se puede restaurar). */
  trashed: boolean;
  /** Solo en curso y delegada: esperando la entrega o recibida y por revisar. */
  lane: Lane;
  delegate_to: string;
  ask_date: string;
  /** Oculta del tablero hasta esa fecha, sin cambiar el plazo. */
  sleep_until: string;
  sleep_why: string;
  expected: string;
  /** Entregas esperadas y recibidas de un grupo. */
  total: number | '';
  count: number | '';
  /** Enlaces que respaldan la tarea. */
  evidencias: Evidencia[];
}

const s = (v: unknown): string => (typeof v === 'string' ? v : '');
const n = (v: unknown): number | '' => (typeof v === 'number' ? v : '');

export function toTask(r: Rec): PlanTask {
  return {
    id: r.id,
    rev: r.rev,
    anio: Number(r.anio),
    codigo: String(r.codigo ?? ''),
    status: s(r.status) || 'pendiente',
    date_start: s(r.date_start),
    date_end: s(r.date_end) || s(r.date_start),
    title: s(r.title),
    action: s(r.action) || s(r.title),
    project: s(r.project),
    pme: s(r.pme),
    kind: (s(r.kind) || 'T') as Kind,
    owner: s(r.owner),
    source: s(r.source),
    check: s(r.check) || 'propuesta',
    product: s(r.product),
    note: s(r.note),
    drive_ref: s(r.drive_ref),
    trashed: r.trashed === true,
    lane: s(r.lane) as Lane,
    delegate_to: s(r.delegate_to),
    ask_date: s(r.ask_date),
    sleep_until: s(r.sleep_until),
    sleep_why: s(r.sleep_why),
    expected: s(r.expected),
    total: n(r.total),
    count: n(r.count),
    evidencias: Array.isArray(r.evidencias) ? (r.evidencias as Evidencia[]).map((e) => ({ titulo: s(e?.titulo), url: s(e?.url) })) : [],
  };
}

/** Contenido que se guarda (sin id ni revisión). */
export function toData(t: PlanTask): Record<string, unknown> {
  const { id: _id, rev: _rev, ...data } = t;
  return data;
}

export const dimensionDe = (t: Pick<PlanTask, 'pme' | 'project'>): string => t.pme || (proyecto(t.project)?.area ?? '');
/** Fija la dimensión. Si es la de su proyecto no se guarda aparte. */
export const conDimension = (t: PlanTask, dimension: string): PlanTask => ({ ...t, pme: dimension === proyecto(t.project)?.area ? '' : dimension });

export const sameTask = (a: PlanTask, b: PlanTask) => JSON.stringify(toData(a)) === JSON.stringify(toData(b));

/** Tarea en blanco: los valores que faltan los completa quien la crea. */
export function blankTask(anio: number, over: Partial<PlanTask>): PlanTask {
  return toTask({ id: '', rev: 0, anio, codigo: '00', project: 'CUR', kind: 'T', source: 'INT', ...over } as Rec);
}

export function toEquipo(r: Rec | undefined): Equipo {
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return r ? { team: list(r.team), colab: list(r.colab), groups: list(r.groups) } : EQUIPO_BASE;
}
export const roster = (e: Equipo) => [...e.team, ...e.colab, ...e.groups];

/* ---------- fechas y semanas ---------- */

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIA = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
export const MESES = MES.map((m) => m[0]!.toUpperCase() + m.slice(1));
/** «05 mar». */
export const corta = (iso: string) => (iso ? `${iso.slice(8, 10)} ${MES[Number(iso.slice(5, 7)) - 1]}` : '');
/** «vie 5 mar». */
export const conDia = (iso: string) => (iso ? `${DIA[isoWeekday(iso) - 1]} ${Number(iso.slice(8, 10))} ${MES[Number(iso.slice(5, 7)) - 1]}` : '');

/** Lunes de cada semana del año. */
export function semanasDe(year: number): string[] {
  const out: string[] = [];
  let d = mondayOf(`${year}-01-07`);
  for (; d <= `${year}-12-31`; d = addDays(d, 7)) out.push(d);
  return out;
}
/** Semana que contiene la fecha, o la primera o última del año si queda fuera. */
export const semanaDe = (weeks: string[], iso: string): string => [...weeks].reverse().find((d) => d <= iso) ?? weeks[0]!;
/** Semana que se abre al presionar un mes o un día de la Gantt: si el lunes cae antes y la semana ya pasó, la siguiente. */
export function semanaDesde(weeks: string[], iso: string, esMes: boolean): string {
  const w = semanaDe(weeks, iso);
  return esMes && w < iso && addDays(w, 4) < iso ? (weeks[weeks.indexOf(w) + 1] ?? w) : w;
}

/* ---------- filtros ---------- */

export interface Filtros {
  q: string;
  pme: string;
  grupo: string;
  owner: string;
  status: string;
  /** Mes de la Gantt (su control de fecha, no un filtro a la vista). */
  month: string;
}
export const SIN_FILTROS: Filtros = { q: '', pme: '', grupo: '', owner: '', status: '', month: '' };

const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Rango de fechas de la vista: el año o el mes elegido. */
export function rango(year: number, month: string): { from: string; to: string; days: number } {
  const m = Number(month);
  const from = `${year}-${String(m || 1).padStart(2, '0')}-01`;
  const to = new Date(Date.UTC(year, m || 12, 0)).toISOString().slice(0, 10);
  return { from, to, days: dayNumber(to) - dayNumber(from) + 1 };
}
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

export function filtrar(tasks: PlanTask[], f: Filtros, year: number): PlanTask[] {
  const q = norm(f.q.trim());
  const { from, to } = rango(year, f.month);
  return tasks.filter(
    (t) =>
      (!f.pme || dimensionDe(t) === f.pme) &&
      (!f.grupo || grupoDeCodigo(t.codigo) === f.grupo) &&
      (!f.owner || t.owner === f.owner || esperaA(t, f.owner)) &&
      (!f.status || t.status === f.status) &&
      t.date_start <= to &&
      t.date_end >= from &&
      (!q || norm([t.action, t.title, codigoLabel(t.codigo), grupoLabel(grupoDeCodigo(t.codigo)), t.drive_ref, t.owner, t.delegate_to, t.product, t.source, t.note, proyecto(t.project)?.nombre ?? '', dimensionLabel(dimensionDe(t))].join(' ')).includes(q)),
  );
}

/* ---------- tablero semanal ---------- */

export const columnaDe = (t: PlanTask): Columna => (t.status === 'hecha' ? 'hecha' : t.status === 'en_curso' ? t.lane || 'curso' : 'tomar');

export function estadoDe(t: PlanTask, today: string): string {
  if (t.lane === 'espera') return `Esperando a ${faltanDe(t)}`;
  if (t.lane === 'revisar') return 'Por revisar';
  if (t.status === 'pendiente' && t.sleep_until > today) return `Dormida hasta el ${corta(t.sleep_until)}`;
  return labelIn(STATUSES, t.status);
}

/** Tareas en curso de una persona (lo delegado no cuenta). */
export const enCurso = (tasks: PlanTask[], persona: string) => tasks.filter((t) => !t.trashed && t.owner === persona && t.status === 'en_curso' && !t.lane).length;
/** ¿Ya no puede tomar otra? Solo el equipo principal tiene tope. */
export const alTope = (tasks: PlanTask[], e: Equipo, persona: string) => e.team.includes(persona) && enCurso(tasks, persona) >= LIMITE;

const porPlazo = (a: PlanTask, b: PlanTask) => a.date_end.localeCompare(b.date_end) || a.title.localeCompare(b.title, 'es');

export interface Tablero {
  tomar: { titulo: string; tareas: PlanTask[] }[];
  /** Abiertas que ya venían y vencen después de esta semana. */
  conPlazo: PlanTask[];
  curso: PlanTask[];
  espera: PlanTask[];
  revisar: PlanTask[];
  dormidas: PlanTask[];
  hechas: PlanTask[];
  /** De las hechas, las que correspondían a esta semana (las anteriores se conservan para poder reabrirlas). */
  hechasSemana: PlanTask[];
  /** Todo lo visible en la semana, para contar por persona. */
  activas: PlanTask[];
}

export function tablero(visible: PlanTask[], week: string, actual: boolean): Tablero {
  const sun = addDays(week, 6);
  const atrasada = (t: PlanTask) => actual && t.date_end < week;
  const pool = visible.filter((t) => (t.date_start <= sun && t.date_end >= week) || atrasada(t) || (actual && t.status === 'en_curso')).sort(porPlazo);
  const dormida = (t: PlanTask) => t.status === 'pendiente' && t.sleep_until > sun;
  const col = (c: Columna) => pool.filter((t) => columnaDe(t) === c && !dormida(t));
  const vuelve = (t: PlanTask) => t.sleep_until >= week && t.sleep_until <= sun;
  const todo = col('tomar');
  const resto = todo.filter((t) => !atrasada(t));
  return {
    tomar: [
      { titulo: 'Pendiente de semanas anteriores', tareas: todo.filter(atrasada) },
      { titulo: 'Volvieron esta semana', tareas: resto.filter(vuelve) },
      { titulo: 'Vencen esta semana', tareas: resto.filter((t) => !vuelve(t) && t.date_end <= sun) },
      { titulo: 'Parten esta semana', tareas: resto.filter((t) => !vuelve(t) && t.date_end > sun && t.date_start >= week) },
    ].filter((g) => g.tareas.length > 0),
    conPlazo: resto.filter((t) => !vuelve(t) && t.date_end > sun && t.date_start < week),
    curso: col('curso'),
    espera: col('espera'),
    revisar: col('revisar'),
    dormidas: pool.filter(dormida),
    hechas: col('hecha'),
    hechasSemana: col('hecha').filter((t) => !atrasada(t)),
    activas: pool.filter((t) => !dormida(t) && t.status !== 'hecha'),
  };
}

/** Las tareas de la semana por responsable, con el equipo principal primero. Lo hecho cuenta si su plazo era esta semana. */
export function porResponsable(b: Tablero, team: string[]): { persona: string; tareas: PlanTask[] }[] {
  const abiertas = [...b.tomar.flatMap((g) => g.tareas), ...b.curso, ...b.espera, ...b.revisar].sort(porPlazo);
  const m = new Map<string, PlanTask[]>();
  for (const t of [...abiertas, ...b.hechasSemana]) m.set(t.owner, [...(m.get(t.owner) ?? []), t]);
  const lugar = (p: string) => (team.includes(p) ? team.indexOf(p) : team.length);
  return [...m].map(([persona, tareas]) => ({ persona, tareas })).sort((x, y) => lugar(x.persona) - lugar(y.persona) || x.persona.localeCompare(y.persona, 'es'));
}

/** Año que se abre: el de hoy si tiene plan, el último planificado o el que viene a fin de año. */
export const anioDelPlan = (conPlan: number[], today: string): number => {
  const actual = Number(today.slice(0, 4));
  return conPlan.includes(actual) ? actual : conPlan.length ? Math.max(...conPlan) : Number(addDays(today, 31).slice(0, 4));
};

/** Envía de a 400, lo que admite el servidor en una solicitud, con margen. Se detiene en el primer rechazo. */
export async function enLotes<T>(ops: T[], enviar: (lote: T[]) => Promise<unknown>, lote = 400): Promise<boolean> {
  for (let i = 0; i < ops.length; i += lote) if (!(await enviar(ops.slice(i, i + lote)))) return false;
  return true;
}

/* ---------- cambios de una tarea ---------- */

const LIBRE = { lane: '' as Lane, delegate_to: '', ask_date: '', sleep_until: '', sleep_why: '', total: '' as const, count: '' as const };

export const tomar = (t: PlanTask, persona: string): PlanTask => ({ ...t, ...LIBRE, owner: persona, status: 'en_curso' });
export const terminar = (t: PlanTask): PlanTask => ({ ...t, ...LIBRE, status: 'hecha' });
export const reabrir = (t: PlanTask): PlanTask => ({ ...t, ...LIBRE, status: 'pendiente' });
export const dormir = (t: PlanTask, hasta: string, why: string): PlanTask => ({ ...t, ...LIBRE, status: 'pendiente', sleep_until: hasta, sleep_why: why });
export const recibir = (t: PlanTask): PlanTask => ({ ...t, lane: 'revisar' });
export const devolver = (t: PlanTask): PlanTask => ({ ...t, lane: 'espera' });
/** Entre varias personas: «Ana; Luis ✓» (la marca dice quién ya entregó). Así cabe en la misma celda y se lee sola en la Hoja. */
export interface Entrega {
  persona: string;
  lista: boolean;
}
export const entregasDe = (t: Pick<PlanTask, 'delegate_to'>): Entrega[] =>
  t.delegate_to
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => ({ persona: x.replace(/\s*✓$/, ''), lista: /✓$/.test(x) }));
export const unirEntregas = (l: Entrega[]) => l.map((x) => `${x.persona}${x.lista ? ' ✓' : ''}`).join('; ');
export const esperaA = (t: Pick<PlanTask, 'delegate_to'>, persona: string) => entregasDe(t).some((x) => x.persona === persona);
/** Quiénes faltan por entregar, para leer: «Ana, Luis». */
export const faltanDe = (t: Pick<PlanTask, 'delegate_to'>) => {
  const l = entregasDe(t);
  return (l.filter((x) => !x.lista).length ? l.filter((x) => !x.lista) : l).map((x) => x.persona).join(', ');
};
export const anotarEntregas = (t: PlanTask, l: Entrega[]): PlanTask => ({ ...t, delegate_to: unirEntregas(l), total: l.length, count: l.filter((x) => x.lista).length });
export interface Delegacion {
  owner: string;
  to: string;
  ask: string;
  expected: string;
  total: number | '';
}
export const delegar = (t: PlanTask, d: Delegacion): PlanTask => ({ ...t, ...LIBRE, owner: d.owner, status: 'en_curso', lane: 'espera', delegate_to: d.to, ask_date: d.ask, expected: d.expected, total: d.total });

/** Coherencia al guardar la ficha: la delegación solo vale en curso y dormir solo vale pendiente y dentro del plazo. */
export function ordenar(t: PlanTask): PlanTask {
  let out: PlanTask = { ...t, title: t.title.trim(), action: t.action.trim() || t.title.trim(), owner: t.owner.trim(), product: t.product.trim(), note: t.note.trim() };
  if (out.status !== 'en_curso') out = { ...out, lane: '', delegate_to: '', ask_date: '', total: '', count: '' };
  if (out.status !== 'pendiente' || out.sleep_until > out.date_end) out = { ...out, sleep_until: '', sleep_why: '' };
  return out;
}

/** Motivo por el que la ficha no se puede guardar, o vacío. `antes`: la tarea guardada (vacío si es nueva). */
export function errorDeFicha(t: PlanTask, antes: PlanTask | null): string {
  if (!t.title.trim()) return 'Escribe la reunión, actividad o entrega.';
  if (!t.date_start || !t.date_end) return 'Indica el inicio y el fin.';
  if (![t.date_start, t.date_end].every((d) => d.startsWith(`${t.anio}-`))) return `Las fechas deben ser de ${t.anio}.`;
  if (t.date_start > t.date_end) return 'La fecha final debe ser igual o posterior al inicio.';
  if (!t.owner.trim()) return 'Indica quién responde.';
  if (!t.product.trim()) return 'Describe el producto o respaldo.';
  if (t.evidencias.some((e) => !e.titulo.trim() || !/^https:\/\/[^\s"'<>]+$/.test(e.url.trim()))) return 'Cada evidencia necesita un nombre y un enlace que empiece con https://';
  if (t.check === 'normativo' && antes && (t.date_end !== antes.date_end || t.source !== antes.source)) return 'El fin normativo no se mueve: para cambiar el vencimiento o la fuente, cambia antes la validación de fecha.';
  if (t.check === 'validada' && !t.note.trim()) return 'Indica en Observaciones el acuerdo u oficio que respalda la fecha.';
  return '';
}

/** Lunes hasta los que se puede dormir desde la semana abierta. */
export function opcionesDormir(week: string, year: number): { label: string; date: string }[] {
  const m = Number(week.slice(5, 7));
  const first = m === 12 ? '' : mondayOf(addDays(`${year}-${String(m + 1).padStart(2, '0')}-01`, 6));
  const list = [
    { label: 'Próxima semana', date: addDays(week, 7) },
    { label: 'En dos semanas', date: addDays(week, 14) },
    { label: 'Primer lunes del mes siguiente', date: first },
  ];
  return list.filter((o, i) => o.date && list.findIndex((x) => x.date === o.date) === i);
}

/** Cuándo preguntar por lo delegado: dos días antes del plazo, sin pasar de dos semanas y en día hábil. */
export function fechaPreguntar(t: PlanTask, week: string): string {
  let d = addDays(t.date_end, -2);
  if (d > addDays(week, 14)) d = addDays(week, 14);
  if (d < week) d = addDays(week, 2);
  while (isoWeekday(d) > 5) d = addDays(d, -1);
  return d;
}

/** A quién proponer según el código, cuando la tarea todavía es de UTP en general. */
const HABITUAL: Record<string, string> = {
  '00': 'Profesores',
  1: 'Coord. 1° ciclo',
  2: 'Coord. 2° ciclo',
  3: 'Coord. E. Media',
  4: 'Orientadora',
  5: 'Coordinación ACLE',
  6: 'CRA',
  12: 'Depto. Matemática',
  13: 'Depto. Ciencias',
  14: 'Depto. Ed. Física',
  15: 'Depto. Lenguaje',
  16: 'Depto. Historia',
  17: 'Depto. Inglés',
  18: 'Depto. Artes',
  19: 'Coord. 1° ciclo',
};
export const sugerido = (t: PlanTask, e: Equipo) => (e.team.includes(t.owner) || t.owner === 'UTP' || t.owner.includes('+') ? (HABITUAL[t.codigo] ?? '') : t.owner);

/** Responsables del plan que no están en «Equipo» y sirven para delegar (sin «UTP» ni responsables compartidos). */
export function otrosEquipos(tasks: PlanTask[], e: Equipo): string[] {
  const known = new Set(roster(e));
  return [...new Set(tasks.map((t) => t.owner))].filter((o) => o && !o.includes('UTP') && !o.includes('+') && !known.has(o)).sort((a, b) => a.localeCompare(b, 'es'));
}

export const recordatorio = (t: PlanTask) => `Hola. ¿Cómo va «${t.title}»? El plazo es el ${conDia(t.date_end)}. Se espera: ${t.expected || t.product || 'la entrega acordada'}`;

/**
 * Nombres cambiados en «Equipo»: si una lista conserva su largo, el nombre nuevo de una línea reemplaza al anterior y
 * sus tareas lo siguen. Devuelve solo las tareas que cambian.
 */
export function renombrar(antes: Equipo, despues: Equipo, tasks: PlanTask[]): PlanTask[] {
  const m = new Map<string, string>();
  for (const [k] of EQUIPO_PARTES) {
    if (antes[k].length !== despues[k].length) continue;
    antes[k].forEach((p, i) => {
      if (!despues[k].includes(p)) m.set(p, despues[k][i]!);
    });
  }
  if (!m.size) return [];
  return tasks
    .filter((t) => m.has(t.owner) || entregasDe(t).some((x) => m.has(x.persona)))
    .map((t) => ({ ...t, owner: m.get(t.owner) ?? t.owner, delegate_to: unirEntregas(entregasDe(t).map((x) => ({ ...x, persona: m.get(x.persona) ?? x.persona }))) }));
}

/* ---------- Gantt anual ---------- */

export interface Accion {
  key: string;
  nombre: string;
  tareas: PlanTask[];
}
export interface CodigoGantt {
  key: string;
  codigo: string;
  acciones: Accion[];
}
export interface BloqueGantt {
  key: string;
  nombre: string;
  codigos: CodigoGantt[];
}
/** Cómo se ordenan las acciones en la Gantt: por grupo de trabajo o por dimensión del PME. */
export type Orden = 'grupo' | 'pme';

const mismaAccion = (a: PlanTask, b: PlanTask) => a.codigo === b.codigo && norm(a.action.trim()) === norm(b.action.trim());

/** Las demás fechas de la acción que quedarían en otra dimensión: la dimensión es de la acción completa. */
export const otrasDeLaAccion = (tasks: PlanTask[], t: PlanTask): PlanTask[] => tasks.filter((x) => x.id !== t.id && x.anio === t.anio && mismaAccion(x, t) && dimensionDe(x) !== dimensionDe(t));

/** Código → acción anual, en el orden del catálogo y con las fechas de cada acción ordenadas. */
function porCodigo(tasks: PlanTask[], prefijo: string): CodigoGantt[] {
  const byCode = new Map<string, Map<string, Accion>>();
  for (const t of [...tasks].sort((a, b) => a.date_start.localeCompare(b.date_start) || porPlazo(a, b))) {
    const acciones = byCode.get(t.codigo) ?? new Map<string, Accion>();
    byCode.set(t.codigo, acciones);
    const k = norm(t.action.trim());
    const a = acciones.get(k);
    if (a) a.tareas.push(t);
    else acciones.set(k, { key: `${prefijo}|${t.codigo}|${k}`, nombre: t.action, tareas: [t] });
  }
  return CODIGOS.filter((c) => byCode.has(c.id)).map((c) => ({ key: `${prefijo}|${c.id}`, codigo: c.id, acciones: [...byCode.get(c.id)!.values()] }));
}

/** Bloques de la Gantt: grupo de trabajo o dimensión del PME → código → acción anual. */
export function agrupar(tasks: PlanTask[], orden: Orden = 'grupo'): BloqueGantt[] {
  const bloques =
    orden === 'pme'
      ? DIMENSIONES.map((d) => ({ key: d.id, nombre: d.nombre, es: (t: PlanTask) => dimensionDe(t) === d.id }))
      : GRUPOS.map((g) => ({ key: g.id, nombre: grupoLabel(g.id), es: (t: PlanTask) => grupoDeCodigo(t.codigo) === g.id }));
  return bloques.map(({ key, nombre, es }) => ({ key: `${orden}|${key}`, nombre, codigos: porCodigo(tasks.filter(es), `${orden}|${key}`) })).filter((b) => b.codigos.length > 0);
}

/** Posición de cada barra (en % del rango) y su carril, para que las que se cruzan no se tapen. */
export function barras(list: PlanTask[], year: number, month: string): { t: PlanTask; left: number; width: number; carril: number; hito: boolean }[] {
  const { from, days } = rango(year, month);
  const lo = dayNumber(from);
  const carriles: string[] = [];
  return list.map((t) => {
    let carril = carriles.findIndex((end) => end < t.date_start);
    if (carril < 0) carril = carriles.length;
    carriles[carril] = t.date_end;
    const left = Math.max(0, dayNumber(t.date_start) - lo);
    const right = Math.min(days, dayNumber(t.date_end) + 1 - lo);
    return { t, left: (100 * left) / days, width: (100 * (right - left)) / days, carril, hito: t.date_start === t.date_end };
  });
}

/** Divisiones del encabezado: los meses del año o los días del mes. `date` es el día que se abre en el tablero. */
export function divisiones(year: number, month: string): { label: string; date: string; left: number; width: number }[] {
  const { from, days } = rango(year, month);
  if (month) return Array.from({ length: days }, (_, i) => ({ label: String(i + 1), date: addDays(from, i), left: (100 * i) / days, width: 100 / days }));
  return MESES.map((label, i) => {
    const r = rango(year, String(i + 1));
    return { label, date: r.from, left: (100 * (dayNumber(r.from) - dayNumber(from))) / days, width: (100 * r.days) / days };
  });
}

/** Posición de hoy en el rango, o `null` si queda fuera. */
export function posicionHoy(today: string, year: number, month: string): number | null {
  const { from, to, days } = rango(year, month);
  return today >= from && today <= to ? (100 * (dayNumber(today) - dayNumber(from) + 0.5)) / days : null;
}

/* ---------- Excel ---------- */

export function hojasExcel(tasks: PlanTask[], today: string): Sheet[] {
  const activas = tasks.filter((t) => !t.trashed).sort((a, b) => a.date_start.localeCompare(b.date_start) || porPlazo(a, b));
  const fila = (t: PlanTask) => [
    grupoLabel(grupoDeCodigo(t.codigo)),
    codigoLabel(t.codigo),
    t.action,
    t.title,
    proyecto(t.project)?.nombre ?? t.project,
    dimensionLabel(dimensionDe(t)),
    labelIn(KINDS, t.kind),
    t.owner,
    estadoDe(t, today),
    t.date_start,
    t.date_end,
    labelIn(CHECKS, t.check),
    t.source,
    t.product,
    t.delegate_to,
    t.ask_date,
    t.total === '' ? '' : `${t.count || 0} de ${t.total}`,
    t.note,
    t.drive_ref,
  ];
  const cuenta = (list: PlanTask[], m: number) => {
    const mm = String(m + 1).padStart(2, '0');
    return list.filter((t) => t.date_start.slice(5, 7) <= mm && t.date_end.slice(5, 7) >= mm).length || '';
  };
  return [
    {
      name: 'Tareas',
      rows: [['Grupo', 'Código', 'Acción anual', 'Reunión, actividad o entrega', 'Proyecto', 'Dimensión PME', 'Tipo', 'Responsable', 'Estado', 'Inicio', 'Fin', 'Validación de fecha', 'Fuente', 'Producto y respaldo', 'Delegada a', 'Preguntar el', 'Recibidas', 'Observaciones', 'Referencia Drive'], ...activas.map(fila)],
    },
    {
      name: 'Acciones',
      rows: [
        ['Código', 'Acción anual', 'Dimensión PME', ...MESES, 'Fechas', 'Hechas'],
        ...agrupar(activas).flatMap((b) => b.codigos.flatMap((c) => c.acciones.map((a) => [codigoLabel(c.codigo), a.nombre, [...new Set(a.tareas.map((t) => dimensionLabel(dimensionDe(t))))].join(' / '), ...MESES.map((_, m) => cuenta(a.tareas, m)), a.tareas.length, a.tareas.filter((t) => t.status === 'hecha').length]))),
      ],
    },
    { name: 'Fuentes', rows: [['Clave', 'Referencia', 'Enlace'], ...FUENTES.map((x) => [x.id, x.texto, x.url])] },
  ];
}
