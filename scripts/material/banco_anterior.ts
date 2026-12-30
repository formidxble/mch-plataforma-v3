/**
 * Conversión pura de los datos publicados por el banco anterior (`mch-material`) a registros de esta plataforma:
 * `materials` (solo los que faltan) y `material_reports` (SIMCE, DIA e importación). Sin red ni archivos, para probarla.
 */
import { createHash } from 'node:crypto';
import type { Catalog } from '../../apps/web/src/lib/catalog.ts';

type Raw = Record<string, any>;
export type Registro = Record<string, unknown> & { id: string };

const KIND: Record<string, string> = {
  Diagnóstico: 'diagnostico', Evaluación: 'evaluacion', 'Gestión/Transversal': 'gestion', Guía: 'guia', Lectura: 'lectura',
  Planificación: 'planificacion', Presentación: 'presentacion', Rúbrica: 'pauta', 'Taller/Actividad': 'taller', 'Formación Docente': 'formacion',
};
const EJES_CIENCIAS = new Set(['Biología', 'Física', 'Química']);
const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const md5 = (s: string) => createHash('md5').update(s).digest('hex');
const texto = (v: unknown) => (typeof v === 'string' ? v : '');

export interface Conteos {
  [k: string]: number;
}

/** Búsqueda por nombre en el catálogo oficial. */
export function buscador(cat: Catalog) {
  const cursos = new Map(cat.cursos.map((c) => [c.nombre, c.id]));
  cursos.set('Electivos', 'hc');
  const asigs = new Map(cat.asignaturas.map((a) => [norm(a.nombre), a.id]));
  const unidades = new Map(cat.unidades.map((u) => [`${u.curso}|${u.asignatura}|${u.etiqueta}`, u.unidad]));
  const oas = new Map(cat.oas.map((o) => [`${o.curso}|${o.asignatura}|${o.codigo}`, o]));
  return {
    curso: (nombre: string) => cursos.get(nombre) ?? '',
    asignatura: (nombre: string) => asigs.get(norm(nombre)) ?? '',
    unidad: (curso: string, asignatura: string, etiqueta: string) => unidades.get(`${curso}|${asignatura}|${etiqueta}`) ?? '',
    oa: (curso: string, asignatura: string, codigo: string) => oas.get(`${curso}|${asignatura}|${codigo}`),
  };
}

/** Material del banco → registro `materials`. El id depende solo del código anterior: repetir la carga no duplica. */
export function materiales(banco: Raw, cat: Catalog, yaCargados: ReadonlySet<string>): { registros: Registro[]; conteos: Conteos } {
  const b = buscador(cat);
  const D = banco.dict as Record<string, string[]>;
  const de = (lista: string, i: unknown) => (typeof i === 'number' ? (D[lista]?.[i] ?? '') : '');
  const registros: Registro[] = [];
  const conteos: Conteos = { total: 0, ya_cargados: 0, nuevos: 0, sin_curso: 0, sin_asignatura: 0, sin_unidad: 0, oa_reconocidos: 0, oa_sin_reconocer: 0 };
  for (const fila of banco.materials as unknown[][]) {
    conteos.total!++;
    const [mid, drive, name, fileKind, folder, anio, ci, cu, as, el, un, ti, oal, ext, fu, vg] = fila;
    const id = `mat_${md5(`banco:${mid}`)}`;
    if (yaCargados.has(id)) {
      conteos.ya_cargados!++;
      continue;
    }
    const cursoN = de('cursos', cu);
    const asigN = de('asigs', as);
    const unidadN = de('unidades', un);
    const tipo = de('tipos', ti);
    const curso = b.curso(cursoN);
    let asignatura = curso ? b.asignatura(asigN) : '';
    let etiqueta = unidadN;
    // Ciencias de 1° y 2° medio: el catálogo tiene una sola asignatura y el eje va en la unidad.
    if ((curso === '1m' || curso === '2m') && EJES_CIENCIAS.has(asigN)) {
      asignatura = 'ciencias-naturales';
      if (!unidadN.includes('·') && /^Unidad/.test(unidadN)) etiqueta = `${asigN} · ${unidadN}`;
    }
    const unidad = asignatura ? b.unidad(curso, asignatura, etiqueta) || (etiqueta === 'Transversal' ? b.unidad(curso, asignatura, 'Transversal (todas las unidades)') : '') : '';
    const oas: string[] = [];
    const sin: string[] = [];
    for (const codigo of (Array.isArray(oal) ? oal : []) as string[]) {
      const o = asignatura ? b.oa(curso, asignatura, codigo) : undefined;
      if (o) oas.push(o.id);
      else sin.push(codigo);
    }
    conteos.nuevos!++;
    if (!curso) conteos.sin_curso!++;
    if (!asignatura) conteos.sin_asignatura!++;
    if (!unidad) conteos.sin_unidad!++;
    conteos.oa_reconocidos! += oas.length;
    conteos.oa_sin_reconocer! += sin.length;
    registros.push({
      id, drive_id: drive, name, file_kind: fileKind, folder_id: folder, anio, ciclo: de('ciclos', ci), curso, asignatura, unidad,
      curso_label: cursoN, asignatura_label: asigN, unidad_label: unidadN, es_electivo: el === 1, kind: KIND[tipo] ?? 'otro', tipo,
      origen: de('fuentes', fu) || 'Docentes Colegio', oas, oas_legacy: sin, extracto: texto(ext).slice(0, 1500), version_group: texto(vg),
      status: 'activo', legacy_id: mid, source: 'banco_anterior',
    });
  }
  return { registros, conteos };
}

const SIMCE_ASIG: Record<string, string> = { Historia: 'Historia, Geografía y Ciencias Sociales' };

/** Panel de resultados → `material_reports`. Solo agregados del curso; no copia nombres, claves ni enlaces. */
export function informes(panel: Raw, importacion: Raw | null, cat: Catalog): { registros: Registro[]; conteos: Conteos } {
  const b = buscador(cat);
  const registros: Registro[] = [];
  const conteos: Conteos = { simce: 0, dia: 0, importacion: 0, oa_reconocidos: 0, oa_sin_reconocer: 0 };
  const id = (...p: unknown[]) => `rpt_${md5(p.join('|'))}`;
  for (const r of (panel.simce ?? []) as Raw[]) {
    const curso = b.curso(r.curso);
    const asignatura = SIMCE_ASIG[r.asignatura] ?? r.asignatura;
    if (!curso) throw new Error('Un resultado SIMCE no tiene un curso del catálogo.');
    conteos.simce!++;
    registros.push({
      id: id('simce', r.anio, curso, asignatura), kind: 'simce', anio: r.anio, periodo: '', curso, asignatura, letra: '',
      puntaje: r.puntaje, nacional: r.nacional, gse: r.gse, dependencia: r.dependencia, niveles: r.niveles ?? null, historia: r.historia ?? [], ejes: r.ejes ?? [],
      vs_nacional: texto(r.vs_nacional), vs_gse: texto(r.vs_gse), vs_anterior: texto(r.vs_anterior), nota: texto(r.nota), fuente: texto(panel.meta?.simce_fuente),
    });
  }
  for (const r of (panel.dia ?? []) as Raw[]) {
    const curso = b.curso(r.curso);
    const asignatura = b.asignatura(r.asignatura);
    if (!curso || !asignatura) throw new Error('Un informe DIA no tiene curso o asignatura del catálogo.');
    const ref = (codigo: string) => {
      const o = b.oa(curso, asignatura, codigo);
      conteos[o ? 'oa_reconocidos' : 'oa_sin_reconocer']!++;
      return o;
    };
    conteos.dia!++;
    registros.push({
      id: id('dia', r.anio, r.periodo, curso, r.letra, asignatura), kind: 'dia', anio: r.anio, periodo: r.periodo, curso, asignatura, letra: r.letra,
      estudiantes: r.estudiantes ?? null, niveles: r.niveles ?? null, avanza: r.avanza ?? null, logro_promedio: r.logro_promedio ?? null,
      ejes: ((r.ejes ?? []) as Raw[]).map((e) => ({ eje: e.eje, logro: e.logro })),
      oas: ((r.oa ?? []) as Raw[]).map((o) => {
        const c = ref(o.oa);
        return { oa: c?.id ?? '', codigo: o.oa, eje: c?.eje ?? texto(o.eje), logro: o.logro, preguntas: o.preguntas };
      }),
      preguntas: ((r.preguntas ?? []) as Raw[]).map((q) => {
        const codigo = (q.oa ?? [])[0] ?? '';
        return { n: String(q.n), oa: b.oa(curso, asignatura, codigo)?.id ?? '', codigo, eje: texto(q.eje), indicador: texto(q.indicador), logro: q.logro ?? null, parcial: q.parcial ?? null };
      }),
    });
  }
  if (importacion) {
    conteos.importacion!++;
    registros.push({
      id: id('importacion'), kind: 'importacion', anio: Number(String(importacion.generado).slice(0, 4)), periodo: '', curso: '', asignatura: '', letra: '',
      generado: importacion.generado, pasos: importacion.pasos, detenidos: importacion.detenidos, por_aprobar: importacion.por_aprobar, grupos: importacion.grupos,
    });
  }
  return { registros, conteos };
}
