/**
 * Trayectorias SIMCE (sin interfaz, para poder probarlo). Todo se deriva del catálogo oficial:
 * cada prueba SIMCE agrupa los estándares de una asignatura y curso; la ruta de un estándar son los OA
 * vinculados (directos del curso evaluado, de progresión del curso anterior e indirectos de años previos);
 * las líneas de la escalera agrupan los estándares por eje según su código (`L4-INT-02` → `INT`).
 */
import type { Catalog, CatEstandar, CatOa, Vinculo } from './catalog';
import type { Rec } from './sync';

export interface Prueba {
  id: string;
  asignatura: string;
  curso: string;
  label: string;
  tramo: string;
  cutElemental: number | null;
  cutAdecuado: number | null;
  puntajeElemental: string;
  puntajeAdecuado: string;
  standards: CatEstandar[];
}

const SUBJECT_ORDER = ['Lectura', 'Matemática', 'Historia, Geografía y Ciencias Sociales'];
const subjectRank = (a: string) => (SUBJECT_ORDER.indexOf(a) + 1 || 99);
export const subjectShortName = (a: string) => (a.startsWith('Historia') ? 'Historia' : a);
const slug = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)[0] ?? '';

/** Primer número de «215 a 264 puntos» o «265 puntos o más». */
export function cutScore(text: string): number | null {
  const m = /\d+/.exec(text);
  return m ? Number(m[0]) : null;
}

/** Orden de los cursos según el catálogo (1° Básico … 4° Medio). */
export function courseRank(cat: Catalog): (curso: string) => number {
  const order = new Map(cat.cursos.map((c, i) => [c.id, i]));
  return (curso) => order.get(curso) ?? 999;
}

/** Orden de lectura de los estándares: por línea (Números, Álgebra, Geometría, Medición, Datos; Localizar, Interpretar, Reflexionar) y código. */
export const codeOrder = (a: CatEstandar, b: CatEstandar) => {
  const rank = (s: CatEstandar) => Object.keys(FAMILY_LABEL).indexOf(lineOf(s)) + 1 || 99;
  return rank(a) - rank(b) || a.codigo.localeCompare(b.codigo, 'es', { numeric: true });
};

export function pruebas(cat: Catalog): Prueba[] {
  const rank = courseRank(cat);
  const groups = new Map<string, CatEstandar[]>();
  for (const s of cat.estandares_simce) {
    const id = `${slug(s.asignatura)}-${s.curso}`;
    groups.set(id, [...(groups.get(id) ?? []), s]);
  }
  return [...groups.entries()]
    .map(([id, list]): Prueba => {
      const first = list[0]!;
      const nombre = cat.cursos.find((c) => c.id === first.curso)?.nombre ?? first.curso;
      return {
        id,
        asignatura: first.asignatura,
        curso: first.curso,
        label: `${subjectShortName(first.asignatura)} ${nombre}`,
        tramo: first.tramo,
        cutElemental: cutScore(first.puntaje_elemental),
        cutAdecuado: cutScore(first.puntaje_adecuado),
        puntajeElemental: first.puntaje_elemental,
        puntajeAdecuado: first.puntaje_adecuado,
        standards: list.slice().sort(codeOrder),
      };
    })
    .sort((a, b) => subjectRank(a.asignatura) - subjectRank(b.asignatura) || rank(a.curso) - rank(b.curso));
}

/* ---------- Líneas de progresión (escalera) ---------- */

const FAMILY_ALIAS: Record<string, string> = { PAT: 'ALG', PRO: 'DAT' };
const FAMILY_LABEL: Record<string, string> = {
  LOC: 'Localizar información',
  INT: 'Interpretar y relacionar',
  REF: 'Reflexionar',
  NUM: 'Números y operaciones',
  ALG: 'Patrones, álgebra y funciones',
  GEO: 'Geometría',
  MED: 'Medición',
  DAT: 'Datos y probabilidades',
};

/** Línea de progresión de un estándar según su código (`M6-PAT-01` y `M8-ALG-02` → `ALG`). */
export function lineOf(s: CatEstandar): string {
  const part = s.codigo.split('-')[1] ?? '';
  return FAMILY_ALIAS[part] ?? part;
}
export const lineLabel = (line: string, fallback = '') => FAMILY_LABEL[line] ?? (fallback || line);

export interface LadderRow {
  line: string;
  label: string;
  cells: CatEstandar[][];
}

/** Escalera de una asignatura: filas por línea, columnas por prueba (curso evaluado). */
export function ladder(all: Prueba[], asignatura: string): { columns: Prueba[]; rows: LadderRow[] } {
  const columns = all.filter((p) => p.asignatura === asignatura);
  const lines: string[] = [];
  const labels = new Map<string, string>();
  for (const p of columns)
    for (const s of p.standards) {
      const l = lineOf(s);
      if (!lines.includes(l)) lines.push(l);
      if (!labels.has(l)) labels.set(l, s.eje);
    }
  const known = Object.keys(FAMILY_LABEL);
  lines.sort((a, b) => (known.indexOf(a) + 1 || 99) - (known.indexOf(b) + 1 || 99));
  return { columns, rows: lines.map((line) => ({ line, label: lineLabel(line, labels.get(line)), cells: columns.map((p) => p.standards.filter((s) => lineOf(s) === line)) })) };
}

/** Asignaturas con más de una prueba (las que tienen escalera). */
export function ladderSubjects(all: Prueba[]): string[] {
  const n = new Map<string, number>();
  for (const p of all) n.set(p.asignatura, (n.get(p.asignatura) ?? 0) + 1);
  return [...n].filter(([, c]) => c > 1).map(([a]) => a);
}

/* ---------- Líneas longitudinales enriquecidas (1°B → 2°M) ---------- */

export interface LongitudinalLine {
  id: string;
  axis: string;
  label: string;
  description: string;
  color: string;
}

const normText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export const LONGITUDINAL_LINES: Record<string, LongitudinalLine> = {
  // Lectura (2°B → 2°M)
  'LEC-LOC': {
    id: 'LEC-LOC',
    axis: 'Localizar información',
    label: 'Localización de información explícita',
    description: 'Búsqueda y extracción de datos explícitos desde oraciones simples hasta tablas y sintaxis compleja.',
    color: '#1d4ed8',
  },
  'LEC-INT-TEMA': {
    id: 'LEC-INT-TEMA',
    axis: 'Interpretar y relacionar',
    label: 'Tema, propósito global y conclusiones',
    description: 'Comprensión global, integración de partes del texto, comparación e inferencias de sentido.',
    color: '#047857',
  },
  'LEC-INT-CAUSA': {
    id: 'LEC-INT-CAUSA',
    axis: 'Interpretar y relacionar',
    label: 'Secuencia cronológica y causa–consecuencia',
    description: 'Reconstrucción temporal de acciones o procesos y relaciones causales explícitas e implícitas.',
    color: '#0d9488',
  },
  'LEC-INT-PERS': {
    id: 'LEC-INT-PERS',
    axis: 'Interpretar y relacionar',
    label: 'Personajes, motivaciones y estereotipos',
    description: 'Análisis de sentimientos, intenciones, conflictos humanos y estereotipos en los textos.',
    color: '#0891b2',
  },
  'LEC-INT-LENG': {
    id: 'LEC-INT-LENG',
    axis: 'Interpretar y relacionar',
    label: 'Vocabulario contextual, lenguaje figurado y símbolos',
    description: 'Inferencia de significado en contexto, correferencia, recursos gráficos, símbolos y lenguaje figurado.',
    color: '#2563eb',
  },
  'LEC-REF': {
    id: 'LEC-REF',
    axis: 'Reflexionar',
    label: 'Reflexión crítica, opinión y evaluación del texto',
    description: 'Aplicación de lo leído, postura fundamentada y evaluación crítica de propósito y argumentación.',
    color: '#7c3aed',
  },

  // Matemática (4°B → 2°M)
  'MAT-NUM-OPER': {
    id: 'MAT-NUM-OPER',
    axis: 'Números',
    label: 'Números, orden, operatoria y potencias',
    description: 'Progresión desde valor posicional y operatoria básica hasta enteros, reales, potencias, raíces y logaritmos.',
    color: '#1e40af',
  },
  'MAT-NUM-FRAC': {
    id: 'MAT-NUM-FRAC',
    axis: 'Números',
    label: 'Fracciones, decimales, razones y porcentajes',
    description: 'Desde fracciones y decimales hasta razones, proporciones, porcentajes y variación porcentual constante.',
    color: '#2563eb',
  },
  'MAT-ALG-ECU': {
    id: 'MAT-ALG-ECU',
    axis: 'Álgebra y funciones',
    label: 'Lenguaje algebraico, ecuaciones e inecuaciones',
    description: 'Modelamiento con ecuaciones e inecuaciones, expresiones equivalentes, sistemas 2×2 y ecuaciones cuadráticas.',
    color: '#c2410c',
  },
  'MAT-ALG-FUNC': {
    id: 'MAT-ALG-FUNC',
    axis: 'Álgebra y funciones',
    label: 'Patrones, proporcionalidad y funciones',
    description: 'De secuencias y reglas de formación a función lineal, afín, cuadrática e inversa.',
    color: '#ea580c',
  },
  'MAT-GEO-FIG': {
    id: 'MAT-GEO-FIG',
    axis: 'Geometría',
    label: 'Figuras, transformaciones, semejanza y teoremas',
    description: 'Representación espacial, ángulos, isometrías, Pitágoras, semejanza, homotecia, Tales y trigonometría.',
    color: '#0f766e',
  },
  'MAT-MED': {
    id: 'MAT-MED',
    axis: 'Medición',
    label: 'Medición, perímetro, área y volumen',
    description: 'Conversión de unidades, tiempo y cálculo de perímetro, área y volumen desde figuras 2D hasta cuerpos curvos.',
    color: '#7c3aed',
  },
  'MAT-DAT-EST': {
    id: 'MAT-DAT-EST',
    axis: 'Datos y probabilidades',
    label: 'Tablas, gráficos y estadística',
    description: 'Lectura e interpretación de representaciones de datos, medidas de tendencia central, posición y dispersión.',
    color: '#be123c',
  },
  'MAT-DAT-PROB': {
    id: 'MAT-DAT-PROB',
    axis: 'Datos y probabilidades',
    label: 'Probabilidad, azar y combinatoria',
    description: 'Ocurrencia de eventos, probabilidad teórica y experimental, variables aleatorias y combinatoria.',
    color: '#db2777',
  },

  // Historia, Geografía y Ciencias Sociales (5°B → 8°B)
  'HIS-HCH': {
    id: 'HIS-HCH',
    axis: 'Historia de Chile y América',
    label: 'Historia de Chile y América',
    description: 'Procesos prehispánicos, conquista, colonia, independencia y consolidación republicana.',
    color: '#1e40af',
  },
  'HIS-HUN': {
    id: 'HIS-HUN',
    axis: 'Historia Universal',
    label: 'Historia Universal',
    description: 'Evolución desde primeras civilizaciones hasta Edad Moderna y grandes revoluciones contemporáneas.',
    color: '#7c3aed',
  },
  'HIS-GEO': {
    id: 'HIS-GEO',
    axis: 'Geografía',
    label: 'Geografía y territorio',
    description: 'Localización, zonas geográficas, actividades económicas y dinámicas del geosistema.',
    color: '#0f766e',
  },
  'HIS-FCI': {
    id: 'HIS-FCI',
    axis: 'Formación Ciudadana',
    label: 'Formación ciudadana y economía',
    description: 'Institucionalidad democrática, derechos humanos, ciudadanía y conceptos económicos esenciales.',
    color: '#c2410c',
  },
  'HIS-FUE': {
    id: 'HIS-FUE',
    axis: 'Análisis de fuentes',
    label: 'Análisis de fuentes y evidencia',
    description: 'Evaluación crítica de fuentes escritas, iconográficas, tablas y gráficos históricos.',
    color: '#047857',
  },
  'HIS-UTE': {
    id: 'HIS-UTE',
    axis: 'Ubicación temporal y espacial',
    label: 'Ubicación temporal y espacial',
    description: 'Secuenciación cronológica, continuidad y cambio histórico y lectura de mapas temáticos.',
    color: '#2563eb',
  },

  // Ciencias Naturales (respaldo semántico extensible)
  'CIE-BIO': {
    id: 'CIE-BIO',
    axis: 'Ciencias de la Vida',
    label: 'Ciencias de la Vida y Biología',
    description: 'Estructura celular, sistemas del cuerpo, herencia, evolución y dinámica de ecosistemas.',
    color: '#047857',
  },
  'CIE-FIS': {
    id: 'CIE-FIS',
    axis: 'Ciencias Físicas',
    label: 'Ciencias Físicas y Energía',
    description: 'Fuerza, movimiento, ondas, electricidad, energía, Tierra y universo.',
    color: '#1d4ed8',
  },
  'CIE-QUI': {
    id: 'CIE-QUI',
    axis: 'Ciencias Químicas',
    label: 'Ciencias Químicas y Materia',
    description: 'Propiedades de la materia, mezclas, estructura atómica, enlaces y reacciones químicas.',
    color: '#7c3aed',
  },
  'CIE-HAB': {
    id: 'CIE-HAB',
    axis: 'Habilidades científicas',
    label: 'Habilidades de Investigación Científica',
    description: 'Observación, formulación de hipótesis, diseño experimental y análisis de evidencia científica.',
    color: '#c2410c',
  },
};

const LONGITUDINAL_ORDER = Object.keys(LONGITUDINAL_LINES);
const HISTORIA_MAP: Record<string, string> = {
  HCH: 'HIS-HCH',
  HUN: 'HIS-HUN',
  GEO: 'HIS-GEO',
  FCI: 'HIS-FCI',
  FUE: 'HIS-FUE',
  UTE: 'HIS-UTE',
};

/** Clasificación longitudinal semántica de un estándar a partir de su eje, código y tema. */
export function semanticLineOf(s: CatEstandar): string {
  const code = lineOf(s);
  const t = normText(s.tema);
  const asig = normText(s.asignatura);

  if (asig.startsWith('lectura')) {
    if (code === 'LOC') return 'LEC-LOC';
    if (code === 'REF') return 'LEC-REF';
    if (code === 'INT') {
      if (/secuenci|cronolog|causa|consecuenci/.test(t)) return 'LEC-INT-CAUSA';
      if (/personaj|sentimient|motivacion|estereotip|problemas humanos/.test(t)) return 'LEC-INT-PERS';
      if (/vocabulario|figurado|simbol|ilustracion|icon|correferenci|recursos grafic/.test(t)) return 'LEC-INT-LENG';
      return 'LEC-INT-TEMA';
    }
  }

  if (asig.startsWith('matematica')) {
    if (code === 'MED') return 'MAT-MED';
    if (code === 'GEO') return /perimetro|area|volumen|sector/.test(t) ? 'MAT-MED' : 'MAT-GEO-FIG';
    if (code === 'NUM') {
      if (/fraccion|decimal|razon|proporcion|porcentaj|mixto/.test(t) && !/enteros/.test(t)) return 'MAT-NUM-FRAC';
      return 'MAT-NUM-OPER';
    }
    if (code === 'ALG') {
      if (/porcentual|porcentaj/.test(t)) return 'MAT-NUM-FRAC';
      if (/ecuacion|inecuacion|algebraico|factorizacion|productos notables|sistemas/.test(t)) return 'MAT-ALG-ECU';
      return 'MAT-ALG-FUNC';
    }
    if (code === 'DAT') return /probabil|azar|permutacion|combinatoria|aleatoria/.test(t) ? 'MAT-DAT-PROB' : 'MAT-DAT-EST';
  }

  if (asig.startsWith('historia')) {
    return HISTORIA_MAP[code] ?? 'HIS-HCH';
  }

  if (asig.includes('ciencias')) {
    const combined = `${normText(s.eje)} ${t}`;
    if (code === 'BIO' || /biolog|vida|celul|ecosistem|herencia|organismo/.test(combined)) return 'CIE-BIO';
    if (code === 'QUI' || /quimic|materia|mezcla|reaccion|atom|disolucion/.test(combined)) return 'CIE-QUI';
    if (code === 'FIS' || /fisic|fuerza|energi|onda|electric|tierra|universo/.test(combined)) return 'CIE-FIS';
    if (code === 'HAB' || /investigac|cientific|evidencia|experimen|hipotes/.test(combined)) return 'CIE-HAB';
  }

  return code || s.eje;
}

/** Familias longitudinales de un estándar (incluye cruces reales entre hilos convergentes). */
export function semanticFamiliesOf(s: CatEstandar): string[] {
  const primary = semanticLineOf(s);
  const families = [primary];
  const code = lineOf(s);
  const t = normText(s.tema);
  if (normText(s.asignatura).startsWith('matematica') && code === 'NUM' && /racional/.test(t) && /enteros/.test(t)) {
    if (!families.includes('MAT-NUM-FRAC')) families.push('MAT-NUM-FRAC');
  }
  return families;
}

/** Metadatos de una línea longitudinal (con respaldo limpio si aparece un eje nuevo). */
export function semanticLineInfo(id: string, fallbackAxis = ''): LongitudinalLine {
  const found = LONGITUDINAL_LINES[id];
  if (found) return found;
  const fallbackLabel = lineLabel(id, fallbackAxis || id);
  return { id, axis: fallbackAxis || fallbackLabel, label: fallbackLabel, description: '', color: '#64748b' };
}

export interface LongitudinalLadderRow extends LongitudinalLine {
  line: string;
  cells: CatEstandar[][];
}

/** Escalera longitudinal enriquecida: filas por línea semántica y columnas por hito SIMCE. */
export function longitudinalLadder(all: Prueba[], asignatura: string): { columns: Prueba[]; rows: LongitudinalLadderRow[] } {
  const columns = all.filter((p) => p.asignatura === asignatura);
  const lines: string[] = [];
  const axes = new Map<string, string>();
  for (const p of columns) {
    for (const s of p.standards) {
      const l = semanticLineOf(s);
      if (!lines.includes(l)) lines.push(l);
      if (!axes.has(l)) axes.set(l, s.eje);
    }
  }
  lines.sort((a, b) => (LONGITUDINAL_ORDER.indexOf(a) + 1 || 999) - (LONGITUDINAL_ORDER.indexOf(b) + 1 || 999) || a.localeCompare(b, 'es'));
  return {
    columns,
    rows: lines.map((line) => {
      const info = semanticLineInfo(line, axes.get(line));
      return {
        ...info,
        line,
        cells: columns.map((p) => p.standards.filter((s) => semanticLineOf(s) === line)),
      };
    }),
  };
}

/* ---------- Niveles ---------- */

export type Nivel = 'elemental' | 'adecuado' | 'sobre';
export const NIVEL_LABEL: Record<Nivel, string> = { elemental: 'Elemental', adecuado: 'Adecuado', sobre: 'Sobre Adecuado' };
export function descriptor(s: CatEstandar, nivel: Nivel): string {
  return nivel === 'elemental' ? s.descriptor_elemental : nivel === 'adecuado' ? s.descriptor_adecuado : s.descriptor_sobre_adecuado;
}

export type Salto = 'ins-ele' | 'ele-ade' | 'ade-sob';
export const SALTOS: { value: Salto; label: string; target: Nivel }[] = [
  { value: 'ins-ele', label: 'Insuficiente → Elemental', target: 'elemental' },
  { value: 'ele-ade', label: 'Elemental → Adecuado', target: 'adecuado' },
  { value: 'ade-sob', label: 'Adecuado → Sobre Adecuado', target: 'sobre' },
];

/* ---------- Ruta de OA ---------- */

export type Alcance = 'inmediato' | 'completo';
export const VINCULO_ORDEN: Record<Vinculo, number> = { indirecto: 0, progresion: 1, directo: 2 };

export interface RouteStep {
  curso: string;
  vinculo: Vinculo;
  oas: CatOa[];
}

/**
 * OA que conducen a un estándar, por curso (del más temprano al evaluado). El tramo inmediato solo considera
 * los vínculos directos y de progresión; la cobertura completa suma los indirectos de años anteriores.
 */
export function route(cat: Catalog, oas: CatOa[], stdId: string, alcance: Alcance): RouteStep[] {
  const rank = courseRank(cat);
  const steps = new Map<string, RouteStep>();
  for (const o of oas) {
    const link = o.estandares_simce.find((e) => e.id === stdId);
    if (!link || (alcance === 'inmediato' && link.vinculo === 'indirecto')) continue;
    const step = steps.get(o.curso) ?? { curso: o.curso, vinculo: link.vinculo, oas: [] };
    if (VINCULO_ORDEN[link.vinculo] > VINCULO_ORDEN[step.vinculo]) step.vinculo = link.vinculo;
    step.oas.push(o);
    steps.set(o.curso, step);
  }
  return [...steps.values()]
    .map((s) => ({ ...s, oas: s.oas.slice().sort((a, b) => a.asignatura.localeCompare(b.asignatura) || a.numero - b.numero) }))
    .sort((a, b) => rank(a.curso) - rank(b.curso));
}

/** Materiales publicados del banco por OA. */
export function materialsPerOa(materials: Rec[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of materials) {
    if (m.status !== 'activo' || !Array.isArray(m.oas)) continue;
    for (const id of m.oas) if (typeof id === 'string') out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
}

export interface JumpItem {
  std: CatEstandar;
  target: string;
  bridge: CatOa[];
  gaps: CatOa[];
}

/**
 * Ruta para subir de nivel en una prueba: por estándar, lo que se pide en el nivel de destino y los OA puente
 * (directos y de progresión), marcando los que no tienen material en el banco. Omite los estándares que no
 * describen ese nivel.
 */
export function levelJump(cat: Catalog, prueba: Prueba, oasOf: (std: string) => CatOa[], salto: Salto, perOa: Map<string, number>): { items: JumpItem[]; bridgeTotal: number; gapTotal: number } {
  const target = SALTOS.find((s) => s.value === salto)!.target;
  const items = prueba.standards
    .filter((s) => descriptor(s, target).trim())
    .map((s) => {
      // Como la plataforma anterior: todos los OA de la cobertura completa del estándar, curso a curso.
      const bridge = route(cat, oasOf(s.id), s.id, 'completo').flatMap((st) => st.oas);
      return { std: s, target: descriptor(s, target), bridge, gaps: bridge.filter((o) => !perOa.get(o.id)) };
    });
  const bridgeIds = new Set(items.flatMap((i) => i.bridge.map((o) => o.id)));
  const gapIds = new Set(items.flatMap((i) => i.gaps.map((o) => o.id)));
  return { items, bridgeTotal: bridgeIds.size, gapTotal: gapIds.size };
}

/* ---------- Texto para copiar ---------- */

export const VINCULO_TEXTO: Record<Vinculo, string> = { directo: 'directo', progresion: 'progresión', indirecto: 'base previa' };

export function trajectoryText(opts: { prueba: Prueba; std: CatEstandar; steps: RouteStep[]; cursoName: (id: string) => string; asigName: (id: string) => string; perOa: Map<string, number> }): string {
  const { prueba, std, steps } = opts;
  const lines = [
    `Trayectoria hacia el estándar SIMCE ${std.codigo} · ${prueba.label}`,
    `Eje: ${std.eje} · Tema: ${std.tema}`,
    `Puntajes: Elemental ${prueba.puntajeElemental} · Adecuado ${prueba.puntajeAdecuado}`,
    '',
    'Niveles del estándar:',
  ];
  for (const n of ['elemental', 'adecuado', 'sobre'] as Nivel[]) if (descriptor(std, n)) lines.push(`• ${NIVEL_LABEL[n]}: ${descriptor(std, n)}`);
  lines.push('', 'Objetivos de Aprendizaje por curso:');
  for (const st of steps) {
    lines.push('', `${opts.cursoName(st.curso)} (${VINCULO_TEXTO[st.vinculo]}), ${st.oas.length} OA:`);
    for (const o of st.oas) {
      const n = opts.perOa.get(o.id) ?? 0;
      lines.push(`  - ${o.codigo} ${opts.asigName(o.asignatura)}: ${o.descripcion}${n ? '' : ' [sin material en el banco]'}`);
    }
  }
  return lines.join('\n');
}
