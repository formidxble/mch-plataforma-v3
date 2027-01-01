/**
 * Secciones del calendario de actividades y el color de cada tarjeta, igual en Hoy, Semana y Calendario:
 * - Información (rojo), Externa (gris) y Talleres, que incluye los reforzamientos (verde pálido).
 * - Estudiantes según el ciclo: primero celeste (con párvulos), segundo amarillo, media naranjo y azul si
 *   participa más de un ciclo o no se indica ninguno.
 * - Colegio azul, salvo las actividades que dicen PIE, que van en rosado.
 */
import { parseDetail } from './detalle';
import type { Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export const SECTION_IDS = ['INFO', 'ESTUDIANTES', 'COLEGIO', 'EXTERNA', 'TALLERES'] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export const SECTION_LABEL: Record<SectionId, string> = { INFO: 'Información', ESTUDIANTES: 'Estudiantes', COLEGIO: 'Colegio', EXTERNA: 'Externa', TALLERES: 'Talleres' };
/** Las actividades guardadas como UTP o PIE pertenecen a Colegio; no hace falta reescribirlas. */
const ANTIGUAS: Record<string, SectionId> = { UTP: 'COLEGIO', PIE: 'COLEGIO' };

/** Sección del evento (las desconocidas cuentan como actividades de estudiantes). */
export function sectionOf(e: Rec): SectionId {
  const v = s(e.section).toUpperCase();
  return (SECTION_IDS as readonly string[]).includes(v) ? (v as SectionId) : (ANTIGUAS[v] ?? 'ESTUDIANTES');
}

/* ---------- Ciclos ---------- */

export const CICLOS = [
  { id: 'C1', label: 'Primer ciclo' },
  { id: 'C2', label: 'Segundo ciclo' },
  { id: 'EM', label: 'Media' },
] as const;
export type CicloId = (typeof CICLOS)[number]['id'];

const ROMAN: Record<string, string> = { i: '1', ii: '2', iii: '3', iv: '4' };
const norm = (t: unknown) =>
  s(t)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/º/g, '°')
    .replace(/\b(iv|iii|ii|i)(?=\s*°|\s+medio)/g, (m) => ROMAN[m] ?? m)
    .replace(/\s+/g, ' ');

const basico = (n: number): CicloId => (n <= 4 ? 'C1' : 'C2');

/** Ciclos que nombra un texto: «1° ciclo», «E. Media», «4° básicos», «3°MA», «1° a 8°», «Kínder»… */
export function ciclosDelTexto(text: unknown): CicloId[] {
  const t = norm(text);
  const out = new Set<CicloId>();
  if (!t.trim()) return [];
  const tramo = (a: number, b: number, nivel: string) => {
    if (nivel.startsWith('m')) out.add('EM');
    else for (const n of [a, b]) if (n >= 1 && n <= 8) out.add(basico(n));
  };
  if (/\btodos( los)? (cursos|ciclos|estudiantes)\b/.test(t)) return CICLOS.map((c) => c.id);
  if (/\b(parvul\w*|pre ?-?kinder|kinder|pk|nt ?[12])\b/.test(t) || /\bprimer ciclo\b/.test(t)) out.add('C1');
  if (/\bsegundo ciclo\b/.test(t)) out.add('C2');
  // «Ciclo 3» y «Ciclo 4» son 1°-2° y 3°-4° medio.
  for (const m of t.matchAll(/\b([1-4])\s*°?\s*ciclo\b|\bciclo\s*([1-4])\b/g)) {
    const n = Number(m[1] ?? m[2]);
    out.add(n === 1 ? 'C1' : n === 2 ? 'C2' : 'EM');
  }
  if (/\b(e|ed|ens|ensenanza|educacion)\.? ?media\b/.test(t) || /\b(media|medios)\b(?! (hora|jornada|manana|tarde|ambiente))/.test(t)) out.add('EM');
  if (/\b[1-4]\s*°?\s*m(edio|edios|[a-d])?\b/.test(t) || /\b[1-4] ?tos ?m(edios?)?\b/.test(t)) out.add('EM');
  for (const m of t.matchAll(/\b([1-8])\s*°?\s*(?:b[a-d]?|basicos?)\b/g)) out.add(basico(Number(m[1])));
  for (const m of t.matchAll(/\b([1-8])\s*°?\s*(?:a|al|y|e|-|–)\s*([1-8])\s*°?\s*(basicos?|medios?)\b/g)) tramo(Number(m[1]), Number(m[2]), m[3]!);
  // «1° a 8°», sin decir el nivel: son básicos.
  for (const m of t.matchAll(/\b([1-8])\s*°\s*(?:a|al|y|-|–)\s*([1-8])\s*°(?!\s*(?:m|b|ciclo|recreo|semestre|periodo|sesion|hora|bloque))/g)) tramo(Number(m[1]), Number(m[2]), 'b');
  for (const m of t.matchAll(/\bsimce ([468])\s*°(?!\s*m)/g)) out.add(basico(Number(m[1])));
  return CICLOS.map((c) => c.id).filter((id) => out.has(id));
}

/** Ciclo de un curso según su ficha o su nombre (párvulos cuenta como primer ciclo). */
export function cicloDeCurso(c: Rec | undefined): CicloId | undefined {
  return c ? (ciclosDelTexto(c.ciclo)[0] ?? ciclosDelTexto(c.name)[0]) : undefined;
}

/** Color de los cursos de una clase, evaluación o cita: el de su ciclo, o azul si son de varios. */
export function claseCursos(cursos: readonly (Rec | { ciclo?: unknown; name?: unknown; nombre?: unknown })[]): string {
  const ids = cursos.map((c) => ciclosDelTexto(c.ciclo)[0] ?? ciclosDelTexto(c.name ?? c.nombre)[0]);
  return claseCiclos(CICLOS.map((c) => c.id).filter((id) => ids.includes(id)));
}

/** Ciclos que nombran el título, el detalle y los cursos de la actividad. */
export function ciclosDetectados(e: Rec, courses?: Map<string, Rec>): CicloId[] {
  const out = new Set<CicloId>(ciclosDelTexto(e.title));
  for (const i of parseDetail(e.detail_lines)) for (const c of ciclosDelTexto('sub' in i ? i.sub : `${i.curso} · ${i.act}`)) out.add(c);
  for (const id of arr(e.courses)) {
    const c = cicloDeCurso(courses?.get(id));
    if (c) out.add(c);
  }
  return CICLOS.map((c) => c.id).filter((id) => out.has(id));
}

/** Ciclos de la actividad: los marcados en el formulario o, si no se tocaron, los que nombra. */
export function ciclosDe(e: Rec, courses?: Map<string, Rec>): CicloId[] {
  if (Array.isArray(e.ciclos)) return CICLOS.map((c) => c.id).filter((id) => (e.ciclos as unknown[]).includes(id));
  return ciclosDetectados(e, courses);
}

/* ---------- Color ---------- */

const CLASE_CICLO: Record<CicloId, string> = { C1: 'k-c1', C2: 'k-c2', EM: 'k-em' };
export const claseCiclos = (ciclos: readonly CicloId[]): string => (ciclos.length === 1 ? CLASE_CICLO[ciclos[0]!] : 'k-est');

/** ¿Es una actividad del PIE? En mayúsculas, para no confundirla con «a pie»; también el trabajo colaborativo. */
export const esPie = (e: Rec): boolean => s(e.section).toUpperCase() === 'PIE' || /\bP\.?I\.?E\b/.test(s(e.title)) || /trabajo colaborativo/.test(norm(e.title));

/** Clase de color de la tarjeta. */
export function claseEvento(e: Rec, courses?: Map<string, Rec>): string {
  switch (sectionOf(e)) {
    case 'INFO':
      return 'k-nota';
    case 'EXTERNA':
      return 'k-ext';
    case 'TALLERES':
      return 'k-tal';
    case 'COLEGIO':
      return esPie(e) ? 'k-pie' : 'k-col';
    default:
      return claseCiclos(ciclosDe(e, courses));
  }
}

/** Leyenda común de Semana, PDF carta y Calendario. */
export const LEYENDA: [string, string][] = [
  ['k-nota', 'Información'],
  ['k-c1', 'Primer ciclo'],
  ['k-c2', 'Segundo ciclo'],
  ['k-em', 'Media'],
  ['k-col', 'Varios ciclos o colegio'],
  ['k-pie', 'PIE'],
  ['k-ext', 'Externa'],
  ['k-tal', 'Talleres y reforzamientos'],
];

/* ---------- Dónde aparece ---------- */

const si = (v: unknown) => v === true || v === 'true' || v === 'SI';
/** Aparece en la Semana: siempre, salvo que se haya desmarcado. */
export const isWeekly = (e: Rec) => !(e.weekly === false || e.weekly === 'false' || e.weekly === 'NO');
/** Hito del calendario mensual (`monthly`). */
export const isMonthly = (e: Rec) => si(e.monthly);
export const isWeb = (e: Rec) => si(e.web);
export const isTv = (e: Rec) => si(e.tv);
