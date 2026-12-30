/**
 * Historial de planificaciones, cronograma anual y reporte de brechas (docs/12-historial-planificacion.md).
 * Módulo puro sin interfaz: tipos, normalizadores tolerantes, filtros, orden de cursos, cronograma anual
 * (desde registros cronograma o deducido de inicio/término), reporte de brechas (§4), comparación 2025 vs 2026,
 * conversión a unidad borrador del Planificador y armado de hojas para Excel (`lib/xlsx.ts`).
 */
import type { CatalogIndex } from '../modules/material/useCatalog';
import type { Rec } from './sync';
import type { Cell, Sheet } from './xlsx';

/* ---------- Tipos de dominio ---------- */

export type PlanTipo = 'unidad' | 'cronograma' | 'mensual' | 'otro';
export type PlanOrigen = 'drive' | 'plataforma';
export type PlanEstado = 'completa' | 'parcial' | 'vacia';
export type GapStatus = 'completa' | 'parcial' | 'falta';

export interface PlanArchivo {
  nombre: string;
  drive_id: string;
  tipo: string;
}

export interface PlanCronogramaItem {
  oa: string;
  texto: string;
  meses: number[];
  sesiones: number | null;
}

export interface PlanHistory {
  id: string;
  rev: number;
  anio: number;
  curso: string;
  asignatura: string;
  unidad: string;
  tipo: PlanTipo;
  origen: PlanOrigen;
  estado: PlanEstado;
  titulo: string;
  asignatura_nombre: string;
  letras: string[];
  docentes: string[];
  oas: string[];
  oa_codigos: string[];
  resumen: string;
  inicio: string;
  termino: string;
  sesiones_previstas: number | null;
  sesiones_escritas: number;
  evaluaciones: number;
  faltas: string[];
  aprobacion: string;
  archivos: PlanArchivo[];
  cronograma: PlanCronogramaItem[];
  detalle_ids: string[];
}

export interface PlanDetailFila {
  objetivo: string;
  habilidad: string;
  contenidos: string;
  indicadores: string;
  tiempo: string;
  recursos: string;
  evaluacion: string;
  actividades: string;
  sesiones_reales: string;
  nivel_logro: string;
}

export interface PlanDetailClase {
  n: number;
  objetivo: string;
  contenido: string;
  actividad: string;
  indicador: string;
  habilidad: string;
  recursos: string;
  instrumento: string;
  oa: string;
  evaluacion: string;
  realizada: boolean | null;
}

export interface PlanDetail {
  id: string;
  transversal: string;
  medio_ambiente: string;
  notas: string;
  filas: PlanDetailFila[];
  clases: PlanDetailClase[];
  incompleto: boolean;
}

export interface PlanExpectedUnit {
  unidad: string;
  nombre: string;
  oas: string[];
}

export interface PlanExpectation {
  id: string;
  rev: number;
  anio: number;
  curso: string;
  asignatura: string;
  asignatura_nombre: string;
  letras: string[];
  docentes: string[];
  es_electivo: boolean;
  cronograma: boolean;
  unidades: PlanExpectedUnit[];
  fuente: string;
}

/* ---------- Catálogo de cursos (incluye NT1/NT2), ciclos y meses ---------- */

export const CURSO_ORDER = [
  'nt1',
  'nt2',
  '1b',
  '2b',
  '3b',
  '4b',
  '5b',
  '6b',
  '7b',
  '8b',
  '1m',
  '2m',
  '3m',
  '4m',
  '3m4m',
  'hc',
] as const;

const CURSO_NAMES: Record<string, string> = {
  nt1: 'NT1 (Prekínder)',
  nt2: 'NT2 (Kínder)',
  '1b': '1° Básico',
  '2b': '2° Básico',
  '3b': '3° Básico',
  '4b': '4° Básico',
  '5b': '5° Básico',
  '6b': '6° Básico',
  '7b': '7° Básico',
  '8b': '8° Básico',
  '1m': '1° Medio',
  '2m': '2° Medio',
  '3m': '3° Medio',
  '4m': '4° Medio',
  '3m4m': '3° y 4° Medio',
  hc: 'Electivos HC',
};

const ASIG_FALLBACK_NAMES: Record<string, string> = {
  religion: 'Religión',
  interculturalidad: 'Interculturalidad',
  geometria: 'Geometría',
  parvularia: 'Educación Parvularia',
  orientacion: 'Orientación',
  'lenguaje-y-comunicacion': 'Lenguaje y Comunicación',
  'lengua-y-literatura': 'Lengua y Literatura',
  matematica: 'Matemática',
  'ciencias-naturales': 'Ciencias Naturales',
  'historia-geografia-y-ciencias-sociales': 'Historia, Geografía y Ciencias Sociales',
  ingles: 'Inglés',
  'artes-visuales': 'Artes Visuales',
  musica: 'Música',
  'educacion-fisica-y-salud': 'Educación Física y Salud',
  tecnologia: 'Tecnología',
};

export const CICLOS_HISTORIAL = ['Educación Parvularia', '1° Ciclo', '2° Ciclo', 'Enseñanza Media'] as const;

const CURSO_CICLO: Record<string, string> = {
  nt1: 'Educación Parvularia',
  nt2: 'Educación Parvularia',
  '1b': '1° Ciclo',
  '2b': '1° Ciclo',
  '3b': '1° Ciclo',
  '4b': '1° Ciclo',
  '5b': '2° Ciclo',
  '6b': '2° Ciclo',
  '7b': '2° Ciclo',
  '8b': '2° Ciclo',
  '1m': 'Enseñanza Media',
  '2m': 'Enseñanza Media',
  '3m': 'Enseñanza Media',
  '4m': 'Enseñanza Media',
  '3m4m': 'Enseñanza Media',
  hc: 'Enseñanza Media',
};

export interface MonthDef {
  n: number;
  code: string;
  short: string;
  label: string;
}

export const SCHOOL_MONTHS: readonly MonthDef[] = [
  { n: 3, code: 'mes-03', short: 'Mar', label: 'Marzo' },
  { n: 4, code: 'mes-04', short: 'Abr', label: 'Abril' },
  { n: 5, code: 'mes-05', short: 'May', label: 'Mayo' },
  { n: 6, code: 'mes-06', short: 'Jun', label: 'Junio' },
  { n: 7, code: 'mes-07', short: 'Jul', label: 'Julio' },
  { n: 8, code: 'mes-08', short: 'Ago', label: 'Agosto' },
  { n: 9, code: 'mes-09', short: 'Sep', label: 'Septiembre' },
  { n: 10, code: 'mes-10', short: 'Oct', label: 'Octubre' },
  { n: 11, code: 'mes-11', short: 'Nov', label: 'Noviembre' },
  { n: 12, code: 'mes-12', short: 'Dic', label: 'Diciembre' },
];

const MONTH_BY_NUM = new Map(SCHOOL_MONTHS.map((m) => [m.n, m]));
const MONTH_BY_CODE = new Map(SCHOOL_MONTHS.map((m) => [m.code, m]));

export function cursoRank(curso: string): number {
  const idx = CURSO_ORDER.indexOf(curso.trim().toLowerCase() as (typeof CURSO_ORDER)[number]);
  return idx === -1 ? 999 : idx;
}

export function compareCursos(a: string, b: string): number {
  return cursoRank(a) - cursoRank(b) || a.localeCompare(b, 'es');
}

export function cursoNameOf(curso: string, catalogIndex?: CatalogIndex | null): string {
  const k = curso.trim().toLowerCase();
  if (k === 'nt1' || k === 'nt2') return CURSO_NAMES[k]!;
  if (k === 'hc') return 'Electivos HC';
  const fromCat = catalogIndex?.cursoName(k);
  if (fromCat && fromCat !== k) return fromCat;
  return CURSO_NAMES[k] ?? curso;
}

export function cicloDeCurso(curso: string): string {
  return CURSO_CICLO[curso.trim().toLowerCase()] ?? 'Otros';
}

export function asigNameOf(asignatura: string, fallbackNombre = '', catalogIndex?: CatalogIndex | null): string {
  const k = asignatura.trim();
  if (fallbackNombre.trim()) return fallbackNombre.trim();
  const fromCat = catalogIndex?.asigName(k);
  if (fromCat && fromCat !== k) return fromCat;
  return ASIG_FALLBACK_NAMES[k] ?? k;
}

export function unidadLabel(unidad: string, tipo?: PlanTipo, short = false): string {
  const u = unidad.trim();
  if (!u) return tipo === 'cronograma' ? (short ? 'Cron.' : 'Cronograma anual') : short ? '—' : 'Sin unidad';
  const m = MONTH_BY_CODE.get(u.toLowerCase());
  if (m) return short ? m.short : m.label;
  if (u === '0') return short ? 'U0' : 'Unidad 0 (Diagnóstica)';
  if (/^\d+$/.test(u)) return short ? `U${u}` : `Unidad ${u}`;
  return u;
}

export function unidadRank(unidad: string, tipo?: PlanTipo): number {
  if (tipo === 'cronograma' || unidad === '') return -1;
  if (/^\d+$/.test(unidad)) return Number(unidad);
  const m = /^mes-(\d{2})$/i.exec(unidad);
  if (m) return 100 + Number(m[1]);
  return 500;
}

export function normText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function driveOpenUrl(driveId: string): string | null {
  const id = driveId.trim();
  if (!/^[A-Za-z0-9_-]{8,140}$/.test(id)) return null;
  return `https://drive.google.com/open?id=${encodeURIComponent(id)}`;
}

/* ---------- Normalizadores tolerantes a campos faltantes ---------- */

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const numOrNull = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : []);

function asTipo(v: unknown, cronogramaLen: number, unidad: string): PlanTipo {
  const t = str(v).toLowerCase();
  if (t === 'unidad' || t === 'cronograma' || t === 'mensual' || t === 'otro') return t;
  if (cronogramaLen > 0) return 'cronograma';
  if (/^mes-\d{2}$/i.test(unidad)) return 'mensual';
  return unidad ? 'unidad' : 'otro';
}

function asOrigen(v: unknown): PlanOrigen {
  return str(v).toLowerCase() === 'plataforma' ? 'plataforma' : 'drive';
}

function asEstado(v: unknown): PlanEstado {
  const s = str(v).toLowerCase();
  if (s === 'completa' || s === 'parcial' || s === 'vacia') return s;
  return 'parcial';
}

function parseMonthsArray(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out = new Set<number>();
  for (const x of v) {
    const n = numOrNull(x);
    if (n !== null && Number.isInteger(n) && n >= 3 && n <= 12) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

export function normalizePlanHistory(r: Rec | Record<string, unknown>): PlanHistory {
  const cronogramaRaw = Array.isArray(r.cronograma) ? r.cronograma : [];
  const cronograma: PlanCronogramaItem[] = cronogramaRaw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((c) => ({
      oa: str(c.oa),
      texto: str(c.texto),
      meses: parseMonthsArray(c.meses),
      sesiones: numOrNull(c.sesiones),
    }))
    .filter((c) => c.oa || c.texto || c.meses.length > 0);

  const archivosRaw = Array.isArray(r.archivos) ? r.archivos : [];
  const archivos: PlanArchivo[] = archivosRaw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((a) => ({
      nombre: str(a.nombre) || 'Archivo',
      drive_id: str(a.drive_id),
      tipo: str(a.tipo),
    }))
    .filter((a) => a.nombre || a.drive_id);

  const unidad = str(r.unidad);
  const tipo = asTipo(r.tipo, cronograma.length, unidad);

  return {
    id: str(r.id),
    rev: numOrNull(r.rev) ?? 0,
    anio: numOrNull(r.anio) ?? 0,
    curso: str(r.curso).toLowerCase(),
    asignatura: str(r.asignatura),
    unidad,
    tipo,
    origen: asOrigen(r.origen),
    estado: asEstado(r.estado),
    titulo: str(r.titulo),
    asignatura_nombre: str(r.asignatura_nombre),
    letras: strArr(r.letras),
    docentes: strArr(r.docentes),
    oas: strArr(r.oas),
    oa_codigos: strArr(r.oa_codigos),
    resumen: str(r.resumen),
    inicio: str(r.inicio),
    termino: str(r.termino),
    sesiones_previstas: numOrNull(r.sesiones_previstas),
    sesiones_escritas: numOrNull(r.sesiones_escritas) ?? 0,
    evaluaciones: numOrNull(r.evaluaciones) ?? 0,
    faltas: strArr(r.faltas),
    aprobacion: str(r.aprobacion),
    archivos,
    cronograma,
    detalle_ids: strArr(r.detalle_ids),
  };
}

export function normalizePlanExpectation(r: Rec | Record<string, unknown>): PlanExpectation {
  const unidadesRaw = Array.isArray(r.unidades) ? r.unidades : [];
  const unidades: PlanExpectedUnit[] = unidadesRaw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((u) => ({
      unidad: str(u.unidad),
      nombre: str(u.nombre),
      oas: strArr(u.oas),
    }))
    .filter((u) => u.unidad !== '');

  return {
    id: str(r.id),
    rev: numOrNull(r.rev) ?? 0,
    anio: numOrNull(r.anio) ?? 0,
    curso: str(r.curso).toLowerCase(),
    asignatura: str(r.asignatura),
    asignatura_nombre: str(r.asignatura_nombre),
    letras: strArr(r.letras),
    docentes: strArr(r.docentes),
    es_electivo: r.es_electivo === true,
    cronograma: r.cronograma !== false,
    unidades,
    fuente: str(r.fuente),
  };
}

export function normalizePlanDetail(raw: Record<string, unknown>): PlanDetail {
  const filasRaw = Array.isArray(raw.filas) ? raw.filas : [];
  const filas: PlanDetailFila[] = filasRaw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((f) => ({
      objetivo: str(f.objetivo),
      habilidad: str(f.habilidad),
      contenidos: str(f.contenidos),
      indicadores: str(f.indicadores),
      tiempo: str(f.tiempo),
      recursos: str(f.recursos),
      evaluacion: str(f.evaluacion),
      actividades: str(f.actividades),
      sesiones_reales: str(f.sesiones_reales),
      nivel_logro: str(f.nivel_logro),
    }));

  const clasesRaw = Array.isArray(raw.clases) ? raw.clases : [];
  const clases: PlanDetailClase[] = clasesRaw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((c, i) => ({
      n: numOrNull(c.n) ?? i + 1,
      objetivo: str(c.objetivo),
      contenido: str(c.contenido),
      actividad: str(c.actividad),
      indicador: str(c.indicador),
      habilidad: str(c.habilidad),
      recursos: str(c.recursos),
      instrumento: str(c.instrumento),
      oa: str(c.oa),
      evaluacion: typeof c.evaluacion === 'boolean' ? (c.evaluacion ? 'Sí' : '') : str(c.evaluacion),
      realizada: typeof c.realizada === 'boolean' ? c.realizada : null,
    }));

  return {
    id: str(raw.id),
    transversal: str(raw.transversal),
    medio_ambiente: str(raw.medio_ambiente),
    notas: str(raw.notas),
    filas,
    clases,
    incompleto: raw.incompleto === true,
  };
}

/* ---------- Filtros y agrupación de la pestaña «Planificaciones» ---------- */

export interface HistoryFilters {
  anio?: number | string;
  curso?: string;
  asignatura?: string;
  unidad?: string;
  docente?: string;
  q?: string;
}

export interface HistorySubjectGroup {
  asignatura: string;
  asignaturaNombre: string;
  items: PlanHistory[];
}

export interface HistoryCourseGroup {
  curso: string;
  cursoNombre: string;
  ciclo: string;
  subjects: HistorySubjectGroup[];
  total: number;
}

export function filterPlanHistory(
  history: PlanHistory[],
  filters: HistoryFilters,
  catalogIndex?: CatalogIndex | null,
): PlanHistory[] {
  const anio = filters.anio !== undefined && filters.anio !== '' ? Number(filters.anio) : null;
  const curso = filters.curso?.trim().toLowerCase() ?? '';
  const asignatura = filters.asignatura?.trim() ?? '';
  const unidad = filters.unidad?.trim() ?? '';
  const docente = normText(filters.docente ?? '');
  const words = normText(filters.q ?? '')
    .split(/\s+/)
    .filter(Boolean);

  return history.filter((p) => {
    if (anio !== null && Number.isFinite(anio) && p.anio !== anio) return false;
    if (curso && p.curso !== curso) return false;
    if (asignatura && p.asignatura !== asignatura) return false;
    if (unidad) {
      if (unidad === '__cronograma__') {
        if (p.tipo !== 'cronograma') return false;
      } else if (p.unidad !== unidad) {
        return false;
      }
    }
    if (docente && !p.docentes.some((d) => normText(d).includes(docente))) return false;
    if (words.length > 0) {
      const hay = normText(
        [
          p.titulo,
          p.resumen,
          cursoNameOf(p.curso, catalogIndex),
          asigNameOf(p.asignatura, p.asignatura_nombre, catalogIndex),
          unidadLabel(p.unidad, p.tipo),
          p.docentes.join(' '),
          p.letras.join(' '),
          p.oas.join(' '),
          p.oa_codigos.join(' '),
          p.oas.map((id) => catalogIndex?.oa.get(id)?.codigo ?? '').join(' '),
          p.archivos.map((a) => a.nombre).join(' '),
        ].join(' '),
      );
      if (!words.every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export function groupPlanHistory(
  history: PlanHistory[],
  catalogIndex?: CatalogIndex | null,
): HistoryCourseGroup[] {
  const byCurso = new Map<string, Map<string, PlanHistory[]>>();
  for (const p of history) {
    let asigs = byCurso.get(p.curso);
    if (!asigs) {
      asigs = new Map();
      byCurso.set(p.curso, asigs);
    }
    const list = asigs.get(p.asignatura) ?? [];
    list.push(p);
    asigs.set(p.asignatura, list);
  }

  return [...byCurso.entries()]
    .sort(([a], [b]) => compareCursos(a, b))
    .map(([curso, asigs]) => {
      const subjects: HistorySubjectGroup[] = [...asigs.entries()]
        .map(([asignatura, items]) => {
          const fallbackName = items.find((i) => i.asignatura_nombre)?.asignatura_nombre ?? '';
          const sorted = items.slice().sort(
            (a, b) =>
              b.anio - a.anio ||
              unidadRank(a.unidad, a.tipo) - unidadRank(b.unidad, b.tipo) ||
              a.titulo.localeCompare(b.titulo, 'es'),
          );
          return {
            asignatura,
            asignaturaNombre: asigNameOf(asignatura, fallbackName, catalogIndex),
            items: sorted,
          };
        })
        .sort((a, b) => a.asignaturaNombre.localeCompare(b.asignaturaNombre, 'es'));

      const total = subjects.reduce((n, s) => n + s.items.length, 0);
      return {
        curso,
        cursoNombre: cursoNameOf(curso, catalogIndex),
        ciclo: cicloDeCurso(curso),
        subjects,
        total,
      };
    });
}

/* ---------- Reporte de brechas (§4) ---------- */

export interface GapFilters {
  anio?: number | string;
  ciclo?: string;
  curso?: string;
  asignatura?: string;
  soloConBrechas?: boolean;
}

export interface GapUnitStatus {
  unidad: string;
  nombre: string;
  status: GapStatus;
  planes: PlanHistory[];
  letrasFaltantes: string[];
}

export interface MissingOa {
  id: string;
  codigo: string;
  descripcion: string;
}

export interface GapRow {
  key: string;
  expectation: PlanExpectation;
  anio: number;
  ciclo: string;
  curso: string;
  cursoNombre: string;
  asignatura: string;
  asignaturaNombre: string;
  letras: string[];
  docentes: string[];
  cronogramaExigido: boolean;
  cronogramaStatus: GapStatus | 'no_exigido';
  cronogramaPlanes: PlanHistory[];
  cronogramaLetrasFaltantes: string[];
  unidades: GapUnitStatus[];
  /** Unidad 0 y otros planes fuera de `unidades` exigidas: se muestran, no suman ni restan. */
  unidad0Planes: PlanHistory[];
  extraPlanes: PlanHistory[];
  expectedOas: string[];
  missingOas: MissingOa[];
  hasOas: boolean;
  faltas: string[];
  exigidos: number;
  completas: number;
  parciales: number;
  faltantes: number;
  /** Fracción 0..1: `(completas + 0.5 * parciales) / exigidos`. */
  avance: number;
  /** Porcentaje 0..100 redondeado a 1 decimal. */
  avancePct: number;
  tieneBrechas: boolean;
}

export interface GapSummary {
  totalExpectations: number;
  exigidos: number;
  completas: number;
  parciales: number;
  /** Fracción 0..1. */
  avanceTotal: number;
  /** Porcentaje 0..100 con 1 decimal. */
  avanceTotalPct: number;
  cronogramasFaltantes: number;
  cronogramasParciales: number;
  unidadesFaltantes: number;
  unidadesParciales: number;
  oaSinPlanificar: number;
}

export interface GapReport {
  rows: GapRow[];
  summary: GapSummary;
  /** Planes del historial cuya tupla `(anio, curso, asignatura)` no tiene expectativa: se muestran aparte sin sumar ni restar. */
  unmatchedPlans: PlanHistory[];
  /** Columnas de unidad/mes presentes en las filas filtradas, ordenadas. */
  unitColumns: string[];
}

function roundPct(frac: number): number {
  return Math.round(frac * 1000) / 10;
}

function normOaCode(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase().replace(/^OA0+(\d)/, 'OA$1');
}

/**
 * Evalúa un ítem exigido (una unidad/mes o el cronograma) contra los planes coincidentes.
 * Regla §1 + §4:
 * - Una planificación sin `letras` sirve a todas las letras del nivel.
 * - Si el curso espera varias letras y solo algunas tienen plan específico, queda `parcial` con `letrasFaltantes`.
 * - Los registros `vacia` nunca completan ni parcializan.
 */
function evalSlotStatus(plans: PlanHistory[], expectedLetras: string[]): { status: GapStatus; letrasFaltantes: string[] } {
  const nonEmpty = plans.filter((p) => p.estado !== 'vacia');
  const normLetras = [...new Set(expectedLetras.map((l) => l.trim().toUpperCase()).filter(Boolean))];
  if (nonEmpty.length === 0) {
    return { status: 'falta', letrasFaltantes: normLetras.length > 1 ? normLetras : [] };
  }
  const levelPlans = nonEmpty.filter((p) => p.letras.length === 0);
  if (levelPlans.some((p) => p.estado === 'completa')) {
    return { status: 'completa', letrasFaltantes: [] };
  }
  if (normLetras.length <= 1) {
    if (nonEmpty.some((p) => p.estado === 'completa')) return { status: 'completa', letrasFaltantes: [] };
    return { status: 'parcial', letrasFaltantes: [] };
  }
  const perLetter = normLetras.map((l) => {
    const matching = nonEmpty.filter((p) => p.letras.length === 0 || p.letras.some((x) => x.trim().toUpperCase() === l));
    if (matching.some((p) => p.estado === 'completa')) return { l, status: 'completa' as GapStatus };
    if (matching.some((p) => p.estado === 'parcial')) return { l, status: 'parcial' as GapStatus };
    return { l, status: 'falta' as GapStatus };
  });
  const letrasFaltantes = perLetter.filter((x) => x.status === 'falta').map((x) => x.l);
  if (perLetter.every((x) => x.status === 'completa')) return { status: 'completa', letrasFaltantes: [] };
  return { status: 'parcial', letrasFaltantes };
}

export function buildGapReport(
  history: PlanHistory[],
  expectations: PlanExpectation[],
  catalogIndex?: CatalogIndex | null,
  filters: GapFilters = {},
): GapReport {
  const anio = filters.anio !== undefined && filters.anio !== '' ? Number(filters.anio) : null;
  const ciclo = filters.ciclo?.trim() ?? '';
  const curso = filters.curso?.trim().toLowerCase() ?? '';
  const asignatura = filters.asignatura?.trim() ?? '';
  const soloConBrechas = filters.soloConBrechas === true;

  const matchesScope = (item: { anio: number; curso: string; asignatura: string }) => {
    if (anio !== null && Number.isFinite(anio) && item.anio !== anio) return false;
    if (ciclo && cicloDeCurso(item.curso) !== ciclo) return false;
    if (curso && item.curso !== curso) return false;
    if (asignatura && item.asignatura !== asignatura) return false;
    return true;
  };

  // Índice de planes por (anio|curso|asignatura)
  const historyByKey = new Map<string, PlanHistory[]>();
  for (const h of history) {
    const k = `${h.anio}|${h.curso}|${h.asignatura}`;
    const list = historyByKey.get(k) ?? [];
    list.push(h);
    historyByKey.set(k, list);
  }

  const expectationKeys = new Set(expectations.map((e) => `${e.anio}|${e.curso}|${e.asignatura}`));
  const filteredExps = expectations.filter(matchesScope);

  const allRows: GapRow[] = filteredExps.map((exp) => {
    const key = `${exp.anio}|${exp.curso}|${exp.asignatura}`;
    const matching = historyByKey.get(key) ?? [];

    // Cronograma
    const cronogramaPlanes = matching.filter((p) => p.tipo === 'cronograma');
    const cronEval = exp.cronograma
      ? evalSlotStatus(cronogramaPlanes, exp.letras)
      : { status: 'no_exigido' as const, letrasFaltantes: [] as string[] };

    // Unidades exigidas (la unidad 0 nunca suma ni resta)
    const requiredDefs = exp.unidades.filter((u) => u.unidad !== '0');
    const requiredIds = new Set(requiredDefs.map((u) => u.unidad));

    const unidades: GapUnitStatus[] = requiredDefs.map((u) => {
      const unitPlans = matching.filter((p) => p.tipo !== 'cronograma' && p.unidad === u.unidad);
      const ev = evalSlotStatus(unitPlans, exp.letras);
      return {
        unidad: u.unidad,
        nombre: u.nombre,
        status: ev.status,
        planes: unitPlans,
        letrasFaltantes: ev.letrasFaltantes,
      };
    });

    const unidad0Planes = matching.filter((p) => p.tipo !== 'cronograma' && p.unidad === '0');
    const extraPlanes = matching.filter((p) => p.tipo !== 'cronograma' && p.unidad !== '0' && !requiredIds.has(p.unidad));

    // OA esperados y faltantes (solo si la asignatura tiene OA en las unidades exigidas)
    const expectedOas = [...new Set(requiredDefs.flatMap((u) => u.oas))];
    const hasOas = expectedOas.length > 0;
    const coveredOaIds = new Set<string>();
    const coveredOaCodes = new Set<string>();
    for (const p of matching) {
      if (p.estado === 'vacia') continue;
      for (const id of p.oas) coveredOaIds.add(id);
      for (const c of p.cronograma) {
        if (!c.oa) continue;
        coveredOaIds.add(c.oa);
        if (!c.oa.startsWith('oa_')) coveredOaCodes.add(normOaCode(c.oa));
      }
    }
    const missingOas: MissingOa[] = hasOas
      ? expectedOas
          .filter((oaId) => {
            if (coveredOaIds.has(oaId)) return false;
            const catOa = catalogIndex?.oa.get(oaId);
            if (catOa && coveredOaCodes.has(normOaCode(catOa.codigo))) return false;
            return true;
          })
          .map((oaId) => {
            const catOa = catalogIndex?.oa.get(oaId);
            return {
              id: oaId,
              codigo: catOa?.codigo ?? oaId,
              descripcion: catOa?.descripcion ?? '',
            };
          })
      : [];

    // Avance: (completas + 0,5 * parciales) / exigidos, contando el cronograma como un exigido más
    const exigidos = (exp.cronograma ? 1 : 0) + unidades.length;
    const completas = (cronEval.status === 'completa' ? 1 : 0) + unidades.filter((u) => u.status === 'completa').length;
    const parciales = (cronEval.status === 'parcial' ? 1 : 0) + unidades.filter((u) => u.status === 'parcial').length;
    const faltantes = (cronEval.status === 'falta' ? 1 : 0) + unidades.filter((u) => u.status === 'falta').length;
    const avance = exigidos > 0 ? (completas + 0.5 * parciales) / exigidos : 1;

    // Faltas y docentes combinados
    const faltas = [...new Set(matching.flatMap((p) => p.faltas))];
    const docentes = exp.docentes.length > 0 ? exp.docentes : [...new Set(matching.flatMap((p) => p.docentes))];
    const fallbackName = exp.asignatura_nombre || matching.find((p) => p.asignatura_nombre)?.asignatura_nombre || '';

    const tieneBrechas =
      cronEval.status === 'falta' ||
      cronEval.status === 'parcial' ||
      unidades.some((u) => u.status !== 'completa') ||
      missingOas.length > 0;

    return {
      key,
      expectation: exp,
      anio: exp.anio,
      ciclo: cicloDeCurso(exp.curso),
      curso: exp.curso,
      cursoNombre: cursoNameOf(exp.curso, catalogIndex),
      asignatura: exp.asignatura,
      asignaturaNombre: asigNameOf(exp.asignatura, fallbackName, catalogIndex),
      letras: exp.letras,
      docentes,
      cronogramaExigido: exp.cronograma,
      cronogramaStatus: cronEval.status,
      cronogramaPlanes,
      cronogramaLetrasFaltantes: cronEval.letrasFaltantes,
      unidades,
      unidad0Planes,
      extraPlanes,
      expectedOas,
      missingOas,
      hasOas,
      faltas,
      exigidos,
      completas,
      parciales,
      faltantes,
      avance,
      avancePct: roundPct(avance),
      tieneBrechas,
    };
  });

  const rows = (soloConBrechas ? allRows.filter((r) => r.tieneBrechas) : allRows).sort(
    (a, b) => b.anio - a.anio || compareCursos(a.curso, b.curso) || a.asignaturaNombre.localeCompare(b.asignaturaNombre, 'es'),
  );

  const totalExigidos = rows.reduce((n, r) => n + r.exigidos, 0);
  const totalCompletas = rows.reduce((n, r) => n + r.completas, 0);
  const totalParciales = rows.reduce((n, r) => n + r.parciales, 0);
  const avanceTotal = totalExigidos > 0 ? (totalCompletas + 0.5 * totalParciales) / totalExigidos : 0;

  const summary: GapSummary = {
    totalExpectations: rows.length,
    exigidos: totalExigidos,
    completas: totalCompletas,
    parciales: totalParciales,
    avanceTotal,
    avanceTotalPct: roundPct(avanceTotal),
    cronogramasFaltantes: rows.filter((r) => r.cronogramaStatus === 'falta').length,
    cronogramasParciales: rows.filter((r) => r.cronogramaStatus === 'parcial').length,
    unidadesFaltantes: rows.reduce((n, r) => n + r.unidades.filter((u) => u.status === 'falta').length, 0),
    unidadesParciales: rows.reduce((n, r) => n + r.unidades.filter((u) => u.status === 'parcial').length, 0),
    oaSinPlanificar: rows.reduce((n, r) => n + r.missingOas.length, 0),
  };

  const unmatchedPlans = history
    .filter((h) => matchesScope(h) && !expectationKeys.has(`${h.anio}|${h.curso}|${h.asignatura}`))
    .sort((a, b) => b.anio - a.anio || compareCursos(a.curso, b.curso) || a.asignatura.localeCompare(b.asignatura, 'es') || unidadRank(a.unidad, a.tipo) - unidadRank(b.unidad, b.tipo));

  const unitColumns = [...new Set(rows.flatMap((r) => r.unidades.map((u) => u.unidad)))].sort(
    (a, b) => unidadRank(a) - unidadRank(b) || a.localeCompare(b, 'es'),
  );

  return { rows, summary, unmatchedPlans, unitColumns };
}

/* ---------- Comparación 2025 vs 2026 ---------- */

export interface YearComparisonRow {
  curso: string;
  cursoNombre: string;
  asignatura: string;
  asignaturaNombre: string;
  avanceA: number | null;
  avanceB: number | null;
  delta: number | null;
  cronogramaA: GapStatus | 'no_exigido' | null;
  cronogramaB: GapStatus | 'no_exigido' | null;
  faltantesA: number;
  faltantesB: number;
  oaFaltantesA: number;
  oaFaltantesB: number;
}

export interface YearComparison {
  yearA: number;
  yearB: number;
  summaryA: GapSummary;
  summaryB: GapSummary;
  deltaAvancePct: number;
  rows: YearComparisonRow[];
}

export function compareYears(
  history: PlanHistory[],
  expectations: PlanExpectation[],
  catalogIndex?: CatalogIndex | null,
  yearA = 2025,
  yearB = 2026,
  filters: Omit<GapFilters, 'anio' | 'soloConBrechas'> = {},
): YearComparison {
  const repA = buildGapReport(history, expectations, catalogIndex, { ...filters, anio: yearA });
  const repB = buildGapReport(history, expectations, catalogIndex, { ...filters, anio: yearB });
  const mapA = new Map(repA.rows.map((r) => [`${r.curso}|${r.asignatura}`, r]));
  const mapB = new Map(repB.rows.map((r) => [`${r.curso}|${r.asignatura}`, r]));
  const keys = [...new Set([...mapA.keys(), ...mapB.keys()])];

  const rows: YearComparisonRow[] = keys
    .map((k) => {
      const a = mapA.get(k);
      const b = mapB.get(k);
      const ref = b ?? a!;
      return {
        curso: ref.curso,
        cursoNombre: ref.cursoNombre,
        asignatura: ref.asignatura,
        asignaturaNombre: ref.asignaturaNombre,
        avanceA: a ? a.avancePct : null,
        avanceB: b ? b.avancePct : null,
        delta: a && b ? Math.round((b.avancePct - a.avancePct) * 10) / 10 : null,
        cronogramaA: a ? a.cronogramaStatus : null,
        cronogramaB: b ? b.cronogramaStatus : null,
        faltantesA: a ? a.unidades.filter((u) => u.status === 'falta').length : 0,
        faltantesB: b ? b.unidades.filter((u) => u.status === 'falta').length : 0,
        oaFaltantesA: a ? a.missingOas.length : 0,
        oaFaltantesB: b ? b.missingOas.length : 0,
      };
    })
    .sort((a, b) => compareCursos(a.curso, b.curso) || a.asignaturaNombre.localeCompare(b.asignaturaNombre, 'es'));

  return {
    yearA,
    yearB,
    summaryA: repA.summary,
    summaryB: repB.summary,
    deltaAvancePct: Math.round((repB.summary.avanceTotalPct - repA.summary.avanceTotalPct) * 10) / 10,
    rows,
  };
}

/* ---------- Cronograma anual (marzo–diciembre) ---------- */

export interface AnnualGridFilters {
  anio?: number | string;
  ciclo?: string;
  curso?: string;
  asignatura?: string;
}

export interface AnnualGridCellItem {
  label: string;
  texto: string;
  planId: string;
  sesiones: number | null;
}

export interface AnnualGridDetailItem {
  oa: string;
  codigo: string;
  texto: string;
  meses: number[];
  sesiones: number | null;
  unidad: string;
  planId: string;
  deducido: boolean;
}

export interface AnnualGridRow {
  key: string;
  anio: number;
  ciclo: string;
  curso: string;
  cursoNombre: string;
  asignatura: string;
  asignaturaNombre: string;
  docentes: string[];
  source: 'cronograma' | 'deducido' | 'sin_datos';
  deducido: boolean;
  /** Meses 3..12 → entradas en ese mes. */
  months: Record<number, AnnualGridCellItem[]>;
  /** Detalle por OA/unidad y meses. */
  items: AnnualGridDetailItem[];
  planIds: string[];
}

function parseIsoMonth(iso: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

function monthsFromUnitDates(p: PlanHistory): number[] {
  const start = parseIsoMonth(p.inicio);
  const end = parseIsoMonth(p.termino);
  if (start) {
    const mStart = start.month;
    const mEnd = end ? (end.year > start.year ? 12 : end.year < start.year ? mStart : Math.max(mStart, end.month)) : mStart;
    const out: number[] = [];
    for (let m = Math.max(3, mStart); m <= Math.min(12, mEnd); m++) out.push(m);
    if (out.length > 0) return out;
  } else if (end) {
    if (end.month >= 3 && end.month <= 12) return [end.month];
  }
  const mesMatch = /^mes-(0[3-9]|1[0-2])$/i.exec(p.unidad);
  if (mesMatch) return [Number(mesMatch[1])];
  return [];
}

export function annualGrid(
  history: PlanHistory[],
  catalogIndex?: CatalogIndex | null,
  filters: AnnualGridFilters = {},
): AnnualGridRow[] {
  const anio = filters.anio !== undefined && filters.anio !== '' ? Number(filters.anio) : null;
  const ciclo = filters.ciclo?.trim() ?? '';
  const curso = filters.curso?.trim().toLowerCase() ?? '';
  const asignatura = filters.asignatura?.trim() ?? '';

  const groups = new Map<string, PlanHistory[]>();
  for (const p of history) {
    if (p.estado === 'vacia') continue;
    if (anio !== null && Number.isFinite(anio) && p.anio !== anio) continue;
    if (ciclo && cicloDeCurso(p.curso) !== ciclo) continue;
    if (curso && p.curso !== curso) continue;
    if (asignatura && p.asignatura !== asignatura) continue;
    const k = `${p.anio}|${p.curso}|${p.asignatura}`;
    const list = groups.get(k) ?? [];
    list.push(p);
    groups.set(k, list);
  }

  const rows: AnnualGridRow[] = [];
  for (const [key, list] of groups.entries()) {
    const sample = list[0]!;
    const months: Record<number, AnnualGridCellItem[]> = {};
    for (const m of SCHOOL_MONTHS) months[m.n] = [];
    const items: AnnualGridDetailItem[] = [];
    const cronRecords = list.filter((p) => p.tipo === 'cronograma' && p.cronograma.length > 0);
    const docentes = [...new Set(list.flatMap((p) => p.docentes))];
    const fallbackName = list.find((p) => p.asignatura_nombre)?.asignatura_nombre ?? '';

    let source: 'cronograma' | 'deducido' | 'sin_datos' = 'sin_datos';
    if (cronRecords.length > 0) {
      source = 'cronograma';
      for (const rec of cronRecords) {
        for (const c of rec.cronograma) {
          const catOa = c.oa ? catalogIndex?.oa.get(c.oa) : undefined;
          const codigo = catOa?.codigo ?? c.oa;
          const texto = c.texto || catOa?.descripcion || '';
          const label = codigo || texto.slice(0, 24) || 'OA';
          items.push({
            oa: c.oa,
            codigo: codigo || '—',
            texto,
            meses: c.meses,
            sesiones: c.sesiones,
            unidad: '',
            planId: rec.id,
            deducido: false,
          });
          for (const m of c.meses) {
            if (MONTH_BY_NUM.has(m)) {
              months[m]!.push({ label, texto, planId: rec.id, sesiones: c.sesiones });
            }
          }
        }
      }
    } else {
      const units = list
        .filter((p) => p.tipo !== 'cronograma')
        .sort((a, b) => unidadRank(a.unidad, a.tipo) - unidadRank(b.unidad, b.tipo));
      for (const u of units) {
        const ms = monthsFromUnitDates(u);
        if (ms.length === 0) continue;
        source = 'deducido';
        const uLabel = unidadLabel(u.unidad, u.tipo, true);
        for (const m of ms) {
          months[m]!.push({
            label: uLabel,
            texto: u.titulo || unidadLabel(u.unidad, u.tipo),
            planId: u.id,
            sesiones: u.sesiones_previstas,
          });
        }
        if (u.oas.length > 0) {
          for (const oaId of u.oas) {
            const catOa = catalogIndex?.oa.get(oaId);
            items.push({
              oa: oaId,
              codigo: catOa?.codigo ?? oaId,
              texto: catOa?.descripcion ?? u.titulo,
              meses: ms,
              sesiones: u.sesiones_previstas,
              unidad: u.unidad,
              planId: u.id,
              deducido: true,
            });
          }
        } else if (u.oa_codigos.length > 0) {
          for (const code of u.oa_codigos) {
            items.push({
              oa: code,
              codigo: code,
              texto: u.titulo,
              meses: ms,
              sesiones: u.sesiones_previstas,
              unidad: u.unidad,
              planId: u.id,
              deducido: true,
            });
          }
        } else {
          items.push({
            oa: '',
            codigo: uLabel,
            texto: u.titulo || unidadLabel(u.unidad, u.tipo),
            meses: ms,
            sesiones: u.sesiones_previstas,
            unidad: u.unidad,
            planId: u.id,
            deducido: true,
          });
        }
      }
    }

    rows.push({
      key,
      anio: sample.anio,
      ciclo: cicloDeCurso(sample.curso),
      curso: sample.curso,
      cursoNombre: cursoNameOf(sample.curso, catalogIndex),
      asignatura: sample.asignatura,
      asignaturaNombre: asigNameOf(sample.asignatura, fallbackName, catalogIndex),
      docentes,
      source,
      deducido: source === 'deducido',
      months,
      items,
      planIds: list.map((p) => p.id),
    });
  }

  return rows.sort(
    (a, b) => b.anio - a.anio || compareCursos(a.curso, b.curso) || a.asignaturaNombre.localeCompare(b.asignaturaNombre, 'es'),
  );
}

/* ---------- Conversión «Usar como base» → unit_plannings ---------- */

export interface UnitPlanningLesson {
  numero: number;
  fecha_estimada: string;
  objetivo: string;
  actividades: string;
  evaluacion: string;
  material_ids: string[];
}

export interface UnitPlanningDraft {
  title: string;
  curso: string;
  asignatura: string;
  unidad: string;
  anio: number;
  oas: string[];
  observations: string;
  status: 'borrador';
  lessons: UnitPlanningLesson[];
  school_week_ids: string[];
  standards_simce: string[];
}

export function buildUnitPlanningFromHistory(
  plan: PlanHistory,
  detail: PlanDetail | null,
  activeYear: number,
  catalogIndex?: CatalogIndex | null,
): UnitPlanningDraft {
  const lessons: UnitPlanningLesson[] = [];
  if (detail && detail.clases.length > 0) {
    detail.clases.forEach((c, i) => {
      const obj = [c.oa ? `[${c.oa}]` : '', c.objetivo || c.contenido].filter(Boolean).join(' ').trim();
      const act = [
        c.actividad,
        c.contenido && c.contenido !== c.objetivo ? `Contenidos: ${c.contenido}` : '',
        c.habilidad ? `Habilidad: ${c.habilidad}` : '',
        c.recursos ? `Recursos: ${c.recursos}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const eva = [c.instrumento, c.evaluacion, c.indicador ? `Indicador: ${c.indicador}` : ''].filter(Boolean).join(' · ');
      lessons.push({
        numero: i + 1,
        fecha_estimada: '',
        objetivo: obj,
        actividades: act,
        evaluacion: eva,
        material_ids: [],
      });
    });
  } else if (detail && detail.filas.length > 0) {
    detail.filas.forEach((f, i) => {
      const act = [
        f.actividades,
        f.contenidos ? `Contenidos: ${f.contenidos}` : '',
        f.habilidad ? `Habilidad: ${f.habilidad}` : '',
        f.tiempo ? `Tiempo: ${f.tiempo}` : '',
        f.recursos ? `Recursos: ${f.recursos}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const eva = [f.evaluacion, f.indicadores ? `Indicadores: ${f.indicadores}` : ''].filter(Boolean).join(' · ');
      lessons.push({
        numero: i + 1,
        fecha_estimada: '',
        objetivo: f.objetivo || f.contenidos || '',
        actividades: act,
        evaluacion: eva,
        material_ids: [],
      });
    });
  }

  const obsParts = [
    `Basado en planificación ${plan.anio || ''} (${plan.titulo || unidadLabel(plan.unidad, plan.tipo)})`.trim(),
    detail?.transversal ? `Aprendizaje transversal: ${detail.transversal}` : '',
    detail?.medio_ambiente ? `Medio ambiente: ${detail.medio_ambiente}` : '',
    detail?.notas ?? '',
  ].filter(Boolean);

  const standards = catalogIndex
    ? [...new Set(plan.oas.flatMap((oaId) => catalogIndex.oa.get(oaId)?.estandares_simce.map((e) => e.id) ?? []))].sort()
    : [];

  const title = plan.titulo || `${asigNameOf(plan.asignatura, plan.asignatura_nombre, catalogIndex)} · ${unidadLabel(plan.unidad, plan.tipo)}`;

  return {
    title,
    curso: plan.curso,
    asignatura: plan.asignatura,
    unidad: plan.unidad,
    anio: activeYear,
    oas: [...plan.oas],
    observations: obsParts.join('\n\n'),
    status: 'borrador',
    lessons,
    school_week_ids: [],
    standards_simce: standards,
  };
}

/* ---------- Filas para exportar a Excel (`lib/xlsx.ts`) ---------- */

export const GAP_STATUS_LABEL: Record<GapStatus | 'no_exigido', string> = {
  completa: 'Completa',
  parcial: 'Parcial',
  falta: 'Falta',
  no_exigido: 'No aplica',
};

export function gapReportExportRows(report: GapReport): Cell[][] {
  const unitCols = report.unitColumns;
  const head: Cell[] = [
    'Año',
    'Ciclo',
    'Curso',
    'Asignatura',
    'Letras',
    'Docentes',
    'Avance (%)',
    'Cronograma',
    ...unitCols.map((u) => unidadLabel(u, undefined, true)),
    'OA esperados',
    'OA sin planificar',
    'Códigos OA faltantes',
    'Observaciones / Faltas',
  ];
  const body = report.rows.map((r) => {
    const byUnit = new Map(r.unidades.map((u) => [u.unidad, u]));
    return [
      r.anio,
      r.ciclo,
      r.cursoNombre,
      r.asignaturaNombre,
      r.letras.join(', '),
      r.docentes.join(', '),
      r.avancePct,
      r.cronogramaLetrasFaltantes.length
        ? `${GAP_STATUS_LABEL[r.cronogramaStatus]} (falta ${r.cronogramaLetrasFaltantes.join(', ')})`
        : GAP_STATUS_LABEL[r.cronogramaStatus],
      ...unitCols.map((u) => {
        const slot = byUnit.get(u);
        if (!slot) return '—';
        return slot.letrasFaltantes.length
          ? `${GAP_STATUS_LABEL[slot.status]} (falta ${slot.letrasFaltantes.join(', ')})`
          : GAP_STATUS_LABEL[slot.status];
      }),
      r.expectedOas.length,
      r.missingOas.length,
      r.missingOas.map((o) => o.codigo).join(', '),
      r.faltas.join(' · '),
    ] as Cell[];
  });
  return [head, ...body];
}

export function gapReportSheets(report: GapReport, comparison?: YearComparison | null): Sheet[] {
  const s = report.summary;
  const sheets: Sheet[] = [
    {
      name: 'Resumen',
      rows: [
        ['Indicador', 'Valor'],
        ['Avance total (%)', s.avanceTotalPct],
        ['Elementos exigidos', s.exigidos],
        ['Completos', s.completas],
        ['Parciales', s.parciales],
        ['Cronogramas faltantes', s.cronogramasFaltantes],
        ['Unidades faltantes', s.unidadesFaltantes],
        ['Unidades parciales', s.unidadesParciales],
        ['OA sin planificar', s.oaSinPlanificar],
        ['Asignaturas evaluadas', s.totalExpectations],
        ['Planes sin expectativa (no suman)', report.unmatchedPlans.length],
      ],
    },
    {
      name: 'Brechas por curso',
      rows: gapReportExportRows(report),
    },
    {
      name: 'OA sin planificar',
      rows: [
        ['Año', 'Curso', 'Asignatura', 'Código OA', 'Descripción', 'Docentes'],
        ...report.rows.flatMap((r) =>
          r.missingOas.map((o) => [r.anio, r.cursoNombre, r.asignaturaNombre, o.codigo, o.descripcion, r.docentes.join(', ')] as Cell[]),
        ),
      ],
    },
  ];
  if (comparison && comparison.rows.length > 0) {
    sheets.push({
      name: `${comparison.yearA} vs ${comparison.yearB}`,
      rows: [
        [
          'Curso',
          'Asignatura',
          `Avance ${comparison.yearA} (%)`,
          `Avance ${comparison.yearB} (%)`,
          'Variación (pts)',
          `Unidades faltantes ${comparison.yearA}`,
          `Unidades faltantes ${comparison.yearB}`,
          `OA faltantes ${comparison.yearA}`,
          `OA faltantes ${comparison.yearB}`,
        ],
        ...comparison.rows.map((r) => [
          r.cursoNombre,
          r.asignaturaNombre,
          r.avanceA ?? '—',
          r.avanceB ?? '—',
          r.delta ?? '—',
          r.faltantesA,
          r.faltantesB,
          r.oaFaltantesA,
          r.oaFaltantesB,
        ] as Cell[]),
      ],
    });
  }
  return sheets;
}
