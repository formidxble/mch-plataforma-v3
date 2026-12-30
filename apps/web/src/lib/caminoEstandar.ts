/**
 * Lógica pura de «Camino al estándar» y del Excel «OA por estándar».
 * Reutiliza las líneas longitudinales y rutas de `trayectorias.ts` y los tipos de `informesMaterial.ts`.
 */
import type { Catalog, CatEstandar, CatOa, Vinculo } from './catalog';
import { simceDeCurso, type SimceReport } from './informesMaterial';
import {
  courseRank,
  LONGITUDINAL_LINES,
  route,
  semanticFamiliesOf,
  semanticLineInfo,
  semanticLineOf,
  subjectShortName,
  VINCULO_ORDEN,
  VINCULO_TEXTO,
  type LongitudinalLine,
  type Prueba,
} from './trayectorias';
import type { Cell, Sheet } from './xlsx';

/** Orden preferido de asignaturas en «Camino al estándar». */
export const CAMINO_SUBJECT_ORDER = ['Matemática', 'Lectura', 'Historia, Geografía y Ciencias Sociales'];

export function orderCaminoSubjects(subjects: string[]): string[] {
  const rank = (s: string) => {
    const i = CAMINO_SUBJECT_ORDER.indexOf(s);
    return i === -1 ? 99 : i;
  };
  return subjects.slice().sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'es'));
}

/** Curso evaluado inicial según asignatura (coherente con las mediciones más consultadas). */
export const DEFAULT_CURSO_BY_SUBJECT: Record<string, string> = {
  Matemática: '4b',
  Lectura: '4b',
  'Historia, Geografía y Ciencias Sociales': '8b',
};

/** Nombres breves para los botones de habilidad; el título completo se muestra en el detalle. */
export const SHORT_SKILL_NAME: Record<string, string> = {
  'LEC-LOC': 'Localizar',
  'LEC-INT-TEMA': 'Tema y propósito',
  'LEC-INT-CAUSA': 'Secuencia y causas',
  'LEC-INT-PERS': 'Personajes',
  'LEC-INT-LENG': 'Vocabulario y símbolos',
  'LEC-REF': 'Reflexionar',
  'MAT-NUM-OPER': 'Números y operatoria',
  'MAT-NUM-FRAC': 'Fracciones y porcentajes',
  'MAT-ALG-ECU': 'Ecuaciones',
  'MAT-ALG-FUNC': 'Patrones y funciones',
  'MAT-GEO-FIG': 'Figuras y teoremas',
  'MAT-MED': 'Medición',
  'MAT-DAT-EST': 'Tablas y gráficos',
  'MAT-DAT-PROB': 'Probabilidad',
  'HIS-HCH': 'Chile y América',
  'HIS-HUN': 'Historia Universal',
  'HIS-GEO': 'Geografía',
  'HIS-FCI': 'Ciudadanía',
  'HIS-FUE': 'Fuentes',
  'HIS-UTE': 'Tiempo y espacio',
};

export const skillShortLabel = (lineId: string): string => SHORT_SKILL_NAME[lineId] ?? semanticLineInfo(lineId).label;

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const LINE_TO_EJE: Record<string, RegExp> = {
  'MAT-NUM-OPER': /^numeros/,
  'MAT-NUM-FRAC': /^numeros/,
  'MAT-ALG-ECU': /algebra|funciones/,
  'MAT-ALG-FUNC': /algebra|funciones/,
  'MAT-GEO-FIG': /^geometria/,
  'MAT-MED': /^medicion|^geometria/,
  'MAT-DAT-EST': /datos|probabil|azar|estadist/,
  'MAT-DAT-PROB': /datos|probabil|azar|estadist/,
  'LEC-LOC': /^localizar/,
  'LEC-INT-TEMA': /^interpretar/,
  'LEC-INT-CAUSA': /^interpretar/,
  'LEC-INT-PERS': /^interpretar/,
  'LEC-INT-LENG': /^interpretar/,
  'LEC-REF': /^reflexionar/,
  'HIS-HCH': /^historia/,
  'HIS-HUN': /^historia/,
  'HIS-UTE': /^historia/,
  'HIS-GEO': /^geografia/,
  'HIS-FCI': /ciudadana/,
  'HIS-FUE': /fuente/,
};

/**
 * Eje del informe SIMCE al que aporta una habilidad longitudinal.
 * En 4° básico Medición es un eje propio; en 8° básico y 2° medio va dentro de Geometría.
 */
export function ejeDeHabilidad(lineId: string, report: Pick<SimceReport, 'ejes'> | null | undefined): string | null {
  if (!report || !report.ejes.length) return null;
  if (lineId === 'MAT-MED') {
    const med = report.ejes.find((e) => /^medicion/.test(norm(e.eje)));
    if (med) return med.eje;
    const geo = report.ejes.find((e) => /^geometria/.test(norm(e.eje)));
    return geo?.eje ?? null;
  }
  const re = LINE_TO_EJE[lineId];
  if (re) {
    return report.ejes.find((e) => re.test(norm(e.eje)))?.eje ?? null;
  }
  const axisFirstWord = norm(semanticLineInfo(lineId).axis).split(/\s+/)[0];
  if (!axisFirstWord) return null;
  return report.ejes.find((e) => norm(e.eje).startsWith(axisFirstWord))?.eje ?? null;
}

export interface SimceEjeScore {
  eje: string;
  valor: number;
}

export interface SimceFocus {
  lowest: number | null;
  weak: SimceEjeScore[];
  parejos: boolean;
}

/** Eje o ejes con menor resultado en el informe SIMCE; indica si todos los ejes evaluados están parejos. */
export function enfoqueSimce(report: Pick<SimceReport, 'ejes'> | null | undefined): SimceFocus {
  if (!report) return { lowest: null, weak: [], parejos: false };
  const scored: SimceEjeScore[] = report.ejes.flatMap((e) =>
    typeof e.valor === 'number' && Number.isFinite(e.valor) ? [{ eje: e.eje, valor: e.valor }] : [],
  );
  if (!scored.length) return { lowest: null, weak: [], parejos: false };
  const lowest = Math.min(...scored.map((e) => e.valor));
  if (scored.some((e) => e.valor > lowest)) {
    return { lowest, weak: scored.filter((e) => e.valor === lowest), parejos: false };
  }
  return { lowest, weak: [], parejos: true };
}

/** Siguiente curso evaluado de la misma asignatura que sí tiene resultado SIMCE cargado. */
export function proximoCursoConSimce(cat: Catalog, tests: Prueba[], current: Prueba, simce: SimceReport[]): Prueba | null {
  const rank = courseRank(cat);
  const currentRank = rank(current.curso);
  const candidates = tests
    .filter((t) => t.asignatura === current.asignatura && rank(t.curso) > currentRank)
    .sort((a, b) => rank(a.curso) - rank(b.curso));
  return candidates.find((t) => simceDeCurso(simce, t.curso, t.asignatura) !== null) ?? null;
}

/** Texto de significancia estadística según lo informado por la Agencia de Calidad. */
export function significanciaTexto(juicio: string, kind: 'anterior' | 'comparacion'): string {
  const clean = juicio.trim();
  if (!clean) return '';
  if (clean === 'similar') {
    return kind === 'anterior' ? 'Similar a la medición anterior' : 'En un nivel similar';
  }
  if (kind === 'anterior') {
    return `Significativamente ${clean} que la medición anterior`;
  }
  return `Significativamente ${clean}`;
}

export interface HabilidadCamino {
  id: string;
  info: LongitudinalLine;
  shortLabel: string;
  standards: CatEstandar[];
  oaByCourse: Map<string, CatOa[]>;
  directOaByStd: Map<string, Set<string>>;
  allOas: CatOa[];
}

export interface CaminoData {
  courses: string[];
  habilidades: HabilidadCamino[];
  allOas: CatOa[];
}

const LINE_ORDER = Object.keys(LONGITUDINAL_LINES);

/** Agrupa los estándares y OA de una prueba SIMCE por habilidad longitudinal, en orden curricular. */
export function habilidadesDePrueba(cat: Catalog, prueba: Prueba, oasOf: (stdId: string) => CatOa[]): CaminoData {
  const rank = courseRank(cat);
  const courseSet = new Set<string>();
  const allOaMap = new Map<string, CatOa>();
  const groups = new Map<string, CatEstandar[]>();

  for (const std of prueba.standards) {
    const families = semanticFamiliesOf(std);
    for (const f of families) {
      const list = groups.get(f) ?? [];
      if (!list.some((x) => x.id === std.id)) list.push(std);
      groups.set(f, list);
    }
    for (const step of route(cat, oasOf(std.id), std.id, 'completo')) {
      courseSet.add(step.curso);
      for (const oa of step.oas) allOaMap.set(oa.id, oa);
    }
  }

  const courses = [...courseSet].sort((a, b) => rank(a) - rank(b));
  const ids = [...groups.keys()].sort((a, b) => (LINE_ORDER.indexOf(a) + 1 || 999) - (LINE_ORDER.indexOf(b) + 1 || 999) || a.localeCompare(b, 'es'));

  const habilidades: HabilidadCamino[] = ids.map((id) => {
    const standards = groups.get(id)!;
    const oaByCourse = new Map<string, CatOa[]>();
    const oaByCourseMap = new Map<string, Map<string, CatOa>>();
    const directOaByStd = new Map<string, Set<string>>();
    const skillOas = new Map<string, CatOa>();

    for (const std of standards) {
      const directSet = new Set<string>();
      for (const step of route(cat, oasOf(std.id), std.id, 'completo')) {
        const cm = oaByCourseMap.get(step.curso) ?? new Map<string, CatOa>();
        for (const oa of step.oas) {
          cm.set(oa.id, oa);
          skillOas.set(oa.id, oa);
          if (oa.estandares_simce.some((e) => e.id === std.id && e.vinculo === 'directo')) {
            directSet.add(oa.id);
          }
        }
        oaByCourseMap.set(step.curso, cm);
      }
      directOaByStd.set(std.id, directSet);
    }

    for (const c of courses) {
      const cm = oaByCourseMap.get(c);
      oaByCourse.set(c, cm ? [...cm.values()].sort((a, b) => a.asignatura.localeCompare(b.asignatura) || a.numero - b.numero) : []);
    }

    return {
      id,
      info: semanticLineInfo(id, standards[0]?.eje),
      shortLabel: skillShortLabel(id),
      standards,
      oaByCourse,
      directOaByStd,
      allOas: [...skillOas.values()],
    };
  });

  return { courses, habilidades, allOas: [...allOaMap.values()] };
}

export type SkillBarState = 'none' | 'gap' | 'part' | 'full';

export function skillBarState(oas: CatOa[], perOa: Map<string, number>, cursoName: string): { state: SkillBarState; covered: number; total: number; label: string } {
  const total = oas.length;
  if (!total) return { state: 'none', covered: 0, total: 0, label: `${cursoName}: sin OA de esta habilidad` };
  const covered = oas.filter((o) => (perOa.get(o.id) ?? 0) > 0).length;
  const state: SkillBarState = covered === 0 ? 'gap' : covered < total ? 'part' : 'full';
  return { state, covered, total, label: `${cursoName}: ${covered} de ${total} OA con material` };
}

/** Recorta listas con viñetas largas en las tarjetas curso a curso, manteniendo el sentido principal. */
export function descripcionCorta(desc: string): string {
  const first = desc.split('•')[0] ?? desc;
  const clean = first.replace(/\s+/g, ' ').trim().replace(/:$/, '');
  return clean || desc.trim();
}

const pctRounded = (covered: number, total: number): number => (total > 0 ? Math.round((covered / total) * 1000) / 10 : 0);

const capFirst = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

export interface CatalogLookup {
  cat: Catalog;
  cursoName: (id: string) => string;
  asigName: (id: string) => string;
  oasDeEstandar: (stdId: string) => CatOa[];
}

/**
 * Construye las 4 hojas del Excel «OA por estándar» con valores calculados (sin fórmulas):
 * Resumen, Relaciones, Estándares y OA.
 */
export function oaPorEstandarSheets(index: CatalogLookup, all: Prueba[], perOa: Map<string, number>): Sheet[] {
  const { cat } = index;
  const rank = courseRank(cat);

  const resumenRows: Cell[][] = [
    ['Asignatura', 'Prueba', 'Curso evaluado', 'Estándares', 'Relaciones', 'OA únicos', 'OA con material', 'OA sin material', '% con material'],
  ];
  const relacionesRows: Cell[][] = [
    ['Prueba', 'Estándar', 'Tema', 'Eje', 'Exigido desde', 'Habilidad', 'Curso', 'OA', 'Descripción', 'Vínculo', 'Recursos'],
  ];
  const estandaresRows: Cell[][] = [
    ['Prueba', 'Código', 'Tema', 'Eje', 'Exigido desde', 'Habilidad', 'Elemental', 'Adecuado', 'Sobre Adecuado', 'OA que tributan', 'OA sin material', '% OA con material', 'Lista de OA'],
  ];

  // Índices inversos para la hoja OA (una fila por OA vinculado al menos a un estándar).
  const oaPruebas = new Map<string, Set<string>>();
  const oaHabilidades = new Map<string, Set<string>>();
  const oaCodigos = new Map<string, Set<string>>();
  const oaMejorVinculo = new Map<string, Vinculo>();
  const linkedOas = new Map<string, CatOa>();

  for (const p of all) {
    const pruebaName = `${subjectShortName(p.asignatura)} ${index.cursoName(p.curso)}`;
    const pruebaOaIds = new Set<string>();
    let relacionesCount = 0;

    for (const s of p.standards) {
      const skillLabel = semanticLineInfo(semanticLineOf(s), s.eje).label;
      const stdOas = index.oasDeEstandar(s.id).slice().sort((a, b) => rank(a.curso) - rank(b.curso) || a.asignatura.localeCompare(b.asignatura) || a.numero - b.numero);
      let stdSinMaterial = 0;
      const stdOaLabels: string[] = [];

      for (const oa of stdOas) {
        const link = oa.estandares_simce.find((e) => e.id === s.id);
        if (!link) continue;
        relacionesCount += 1;
        pruebaOaIds.add(oa.id);
        const rec = perOa.get(oa.id) ?? 0;
        if (!rec) stdSinMaterial += 1;
        const oaCurso = index.cursoName(oa.curso);
        stdOaLabels.push(`${oaCurso} ${oa.codigo}`);

        relacionesRows.push([
          pruebaName,
          s.codigo,
          s.tema,
          s.eje,
          s.nivel_minimo,
          skillLabel,
          oaCurso,
          oa.codigo,
          oa.descripcion,
          capFirst(VINCULO_TEXTO[link.vinculo]),
          rec,
        ]);

        linkedOas.set(oa.id, oa);
        const ps = oaPruebas.get(oa.id) ?? new Set<string>();
        ps.add(pruebaName);
        oaPruebas.set(oa.id, ps);
        const hs = oaHabilidades.get(oa.id) ?? new Set<string>();
        hs.add(skillLabel);
        oaHabilidades.set(oa.id, hs);
        const cs = oaCodigos.get(oa.id) ?? new Set<string>();
        cs.add(s.codigo);
        oaCodigos.set(oa.id, cs);
        const prev = oaMejorVinculo.get(oa.id);
        if (!prev || VINCULO_ORDEN[link.vinculo] > VINCULO_ORDEN[prev]) {
          oaMejorVinculo.set(oa.id, link.vinculo);
        }
      }

      const stdTotal = stdOas.length;
      estandaresRows.push([
        pruebaName,
        s.codigo,
        s.tema,
        s.eje,
        s.nivel_minimo,
        skillLabel,
        s.descriptor_elemental || '',
        s.descriptor_adecuado || '',
        s.descriptor_sobre_adecuado || '',
        stdTotal,
        stdSinMaterial,
        pctRounded(stdTotal - stdSinMaterial, stdTotal),
        stdOaLabels.join('; '),
      ]);
    }

    const uniqueTotal = pruebaOaIds.size;
    let uniqueCovered = 0;
    for (const id of pruebaOaIds) if ((perOa.get(id) ?? 0) > 0) uniqueCovered += 1;
    resumenRows.push([
      subjectShortName(p.asignatura),
      pruebaName,
      index.cursoName(p.curso),
      p.standards.length,
      relacionesCount,
      uniqueTotal,
      uniqueCovered,
      uniqueTotal - uniqueCovered,
      pctRounded(uniqueCovered, uniqueTotal),
    ]);
  }

  const oaRows: Cell[][] = [
    ['ID del OA', 'Asignatura', 'Curso', 'OA', 'Eje del OA', 'Descripción', 'Pruebas', 'Vínculo más directo', 'Habilidades', 'Códigos de estándar', 'N° de estándares', 'Unidades', 'Recursos', 'Tiene material'],
  ];
  const sortedOas = [...linkedOas.values()].sort(
    (a, b) => a.asignatura.localeCompare(b.asignatura, 'es') || rank(a.curso) - rank(b.curso) || a.numero - b.numero,
  );
  for (const oa of sortedOas) {
    const rec = perOa.get(oa.id) ?? 0;
    const codigos = [...(oaCodigos.get(oa.id) ?? [])];
    const mejor = oaMejorVinculo.get(oa.id);
    oaRows.push([
      oa.id,
      index.asigName(oa.asignatura),
      index.cursoName(oa.curso),
      oa.codigo,
      oa.eje,
      oa.descripcion,
      [...(oaPruebas.get(oa.id) ?? [])].join('; '),
      mejor ? capFirst(VINCULO_TEXTO[mejor]) : '',
      [...(oaHabilidades.get(oa.id) ?? [])].join('; '),
      codigos.join('; '),
      codigos.length,
      oa.unidades.map((u) => (/^\d+$/.test(u) ? `Unidad ${u}` : u)).join('; '),
      rec,
      rec > 0 ? 'Sí' : 'No',
    ]);
  }

  return [
    { name: 'Resumen', rows: resumenRows },
    { name: 'Relaciones', rows: relacionesRows },
    { name: 'Estándares', rows: estandaresRows },
    { name: 'OA', rows: oaRows },
  ];
}
