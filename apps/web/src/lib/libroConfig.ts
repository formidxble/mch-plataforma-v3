/**
 * Configuración del Libro (`libro_config`, docs/09): un registro por clave, con id `lcf_<clave>`. No guarda datos de
 * estudiantes. La edita `libro.edit_fichas`; la lee quien usa el Libro.
 */
import type { MutateOp, Rec } from './sync';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);

export type ClaveConfig = 'plantillas_cartas' | 'plantillas_correos' | 'firmantes' | 'metas_entrevistas' | 'normativas' | 'traspaso' | 'catalogo_prebasica' | 'variables' | 'calendario' | 'evaluaciones' | 'faltas';

export const configDe = (list: Rec[] | undefined, clave: ClaveConfig): Rec | undefined => (list ?? []).find((r) => r.id === `lcf_${clave}`);

/** Guarda una clave completa sobre su revisión vigente (409 si otra persona la cambió antes). */
export function opConfig(list: Rec[], clave: ClaveConfig, data: Record<string, unknown>): MutateOp {
  return { table: 'libro_config', op: 'upsert', id: `lcf_${clave}`, expectedRev: configDe(list, clave)?.rev ?? 0, data: { ...data, clave } };
}

// ---------- Días de clases del año ----------

export const DIAS_CLASES = 180;

/**
 * Días de clases del año, para todo el Libro: los de `lcf_calendario` (Hoy → Control de asistencia); si faltan, los de
 * `variables`; si tampoco están, 180. Es la única fuente: asistencia, cartas y consejo deben dar el mismo porcentaje.
 */
export function diasTotales(config: Rec[] | undefined, variables: Rec[] = []): { n: number; definido: boolean } {
  const n = Number(configDe(config, 'calendario')?.dias_totales_clases ?? variables.find((v) => v.id === 'var_dias_totales_clases')?.value);
  const definido = Number.isInteger(n) && n > 0 && n <= 260;
  return { n: definido ? n : DIAS_CLASES, definido };
}

// ---------- Variables del Libro ----------

export interface TipoDocumento {
  id: string;
  label: string;
}

export interface VariablesLibro {
  /** Días de clases del año (`diasTotales`): no se edita aquí. */
  dias_clases: number;
  asistencia_minima: number;
  /** Bajo esta nota una asignatura se considera en riesgo (reprobada: bajo 4,0). */
  nota_riesgo: number;
  /** Con cuántos días de anticipación se avisa que un plan o documento vence. */
  dias_aviso: number;
  /** Tipos de documento que agrega el colegio a los predeterminados. */
  tipos_documento: TipoDocumento[];
}

export const VARIABLES_BASE: VariablesLibro = { dias_clases: DIAS_CLASES, asistencia_minima: 85, nota_riesgo: 5, dias_aviso: 30, tipos_documento: [] };

export function variablesDe(list: Rec[] | undefined): VariablesLibro {
  const c = configDe(list, 'variables');
  const num = (v: unknown, base: number, min: number, max: number) => (typeof v === 'number' && v >= min && v <= max ? v : base);
  return {
    dias_clases: diasTotales(list).n,
    asistencia_minima: num(c?.asistencia_minima, VARIABLES_BASE.asistencia_minima, 1, 100),
    nota_riesgo: num(c?.nota_riesgo, VARIABLES_BASE.nota_riesgo, 4, 7),
    dias_aviso: num(c?.dias_aviso, VARIABLES_BASE.dias_aviso, 0, 180),
    tipos_documento: arr(c?.tipos_documento)
      .map((t) => ({ id: s(t.id), label: s(t.label) }))
      .filter((t) => t.id && t.label),
  };
}

// ---------- Normativas y documentos de referencia ----------

export type UsoNormativa = 'cartas' | 'actas' | 'ia';
export const USOS_NORMATIVA: { id: UsoNormativa; label: string }[] = [
  { id: 'cartas', label: 'Cartas' },
  { id: 'actas', label: 'Actas' },
  { id: 'ia', label: 'Sugerencias con IA' },
];

export interface Normativa {
  id: string;
  titulo: string;
  texto: string;
  enlace: string;
  usos: UsoNormativa[];
}

/** Normativas guardadas; con `uso`, solo las que se marcaron para cartas, actas o IA. */
export function normativasDe(list: Rec[] | undefined, uso?: UsoNormativa): Normativa[] {
  return arr(configDe(list, 'normativas')?.documentos)
    .map((d) => ({ id: s(d.id), titulo: s(d.titulo), texto: s(d.texto), enlace: s(d.enlace) || s(d.url), usos: (Array.isArray(d.usos) ? d.usos : ['cartas', 'actas']).filter((u): u is UsoNormativa => USOS_NORMATIVA.some((x) => x.id === u)) }))
    .filter((d) => d.id && d.titulo && (!uso || d.usos.includes(uso)));
}

/** Extracto de las normativas marcadas para IA (acotado: el servidor admite 8.000 caracteres por consulta). */
export function contextoNormativo(list: Rec[] | undefined, max = 2500): string {
  let out = '';
  for (const n of normativasDe(list, 'ia')) {
    const t = `[${n.titulo}] ${n.texto.replace(/\s+/g, ' ').slice(0, 800)}\n`;
    if (out.length + t.length > max) break;
    out += t;
  }
  return out;
}

// ---------- Faltas y medidas del reglamento interno, y plazos de los casos ----------

export const GRAVEDADES = [
  { value: 'leve', label: 'Leve' },
  { value: 'grave', label: 'Grave' },
  { value: 'gravisima', label: 'Gravísima' },
] as const;
export type Gravedad = (typeof GRAVEDADES)[number]['value'];
const esGravedad = (v: unknown): v is Gravedad => GRAVEDADES.some((g) => g.value === v);

export interface Falta {
  id: string;
  nombre: string;
  gravedad: Gravedad;
  /** Medidas que el reglamento contempla para esa falta. */
  medidas: string[];
}

export function faltasDe(list: Rec[] | undefined): Falta[] {
  const orden = (f: Falta) => GRAVEDADES.findIndex((g) => g.value === f.gravedad);
  return arr(configDe(list, 'faltas')?.faltas)
    .map((f) => ({ id: s(f.id), nombre: s(f.nombre), gravedad: esGravedad(f.gravedad) ? f.gravedad : ('leve' as const), medidas: Array.isArray(f.medidas) ? f.medidas.map(s).filter(Boolean) : [] }))
    .filter((f) => f.id && f.nombre)
    .sort((a, b) => orden(a) - orden(b) || a.nombre.localeCompare(b.nombre, 'es'));
}

/** Así queda escrita en el registro o caso: si el reglamento cambia después, lo ya registrado no se altera. */
export const textoFalta = (f: Falta) => `${GRAVEDADES.find((g) => g.value === f.gravedad)!.label} · ${f.nombre}`;

export interface PlazosConvivencia {
  /** Meses para terminar la investigación. */
  investigacion_meses: number;
  /** Máximo de días hábiles de una suspensión de resguardo. */
  suspension_dias: number;
}
export const PLAZOS_BASE: PlazosConvivencia = { investigacion_meses: 2, suspension_dias: 15 };
export const LIMITES_PLAZOS = { investigacion_meses: { min: 1, max: 12 }, suspension_dias: { min: 1, max: 60 } } as const;

export function plazosConvivencia(list: Rec[] | undefined): PlazosConvivencia {
  const p = configDe(list, 'faltas')?.plazos as Record<string, unknown> | undefined;
  const num = (k: keyof PlazosConvivencia) => {
    const v = p?.[k];
    return typeof v === 'number' && Number.isInteger(v) && v >= LIMITES_PLAZOS[k].min && v <= LIMITES_PLAZOS[k].max ? v : PLAZOS_BASE[k];
  };
  return { investigacion_meses: num('investigacion_meses'), suspension_dias: num('suspension_dias') };
}

/** Lista pegada desde el reglamento: una falta por línea, `gravedad; falta; medida | medida`. */
export function leerFaltas(texto: string, makeId: () => string): { faltas: Falta[]; errores: string[] } {
  const faltas: Falta[] = [];
  const errores: string[] = [];
  texto.split(/\r?\n/).forEach((linea, i) => {
    if (!linea.trim()) return;
    const [g = '', nombre = '', medidas = ''] = linea.split(linea.includes('\t') ? '\t' : ';').map((x) => x.trim());
    const gravedad = g.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!esGravedad(gravedad) || !nombre) errores.push(`Línea ${i + 1}: ${nombre ? 'la gravedad debe ser leve, grave o gravísima' : 'falta el nombre'}.`);
    else faltas.push({ id: makeId(), nombre: nombre.slice(0, 200), gravedad, medidas: medidas.split('|').map((m) => m.trim()).filter(Boolean) });
  });
  return { faltas, errores };
}
