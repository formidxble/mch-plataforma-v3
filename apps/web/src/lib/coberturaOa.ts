/**
 * Cobertura curricular OA (sin interfaz, para poder probarlo): por curso, asignatura y unidad del programa, cuántos
 * OA tienen material publicado en el banco, y el resumen por ciclo. Más el verificador de privacidad que revisa un
 * texto antes de subir un archivo a Drive (PII y datos de necesidades educativas especiales).
 */
import { cicloDeNivel } from './bancoCiclos';
import type { Catalog } from './catalog';
import type { Rec } from './sync';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const s = (v: unknown) => (typeof v === 'string' ? v : '');

export interface CovOa {
  id: string;
  codigo: string;
  descripcion: string;
  count: number;
}
export interface CovRow {
  key: string;
  ciclo: string;
  curso: string;
  asignatura: string;
  unidad: string;
  etiqueta: string;
  oas: CovOa[];
  covered: number;
  pct: number;
  archivos: number;
}
export interface CicloCov {
  ciclo: string;
  covered: number;
  total: number;
  pct: number;
  recursos: number;
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

/** Filas de la tabla: una por curso, asignatura y unidad del catálogo que tenga OA. */
export function coverageRows(cat: Catalog, materials: Rec[]): CovRow[] {
  const active = materials.filter((m) => (s(m.status) || 'activo') === 'activo');
  const perOa = new Map<string, number>();
  const perUnit = new Map<string, number>();
  for (const m of active) {
    for (const id of arr(m.oas)) perOa.set(id, (perOa.get(id) ?? 0) + 1);
    const k = `${s(m.curso)}|${s(m.asignatura)}|${s(m.unidad)}`;
    perUnit.set(k, (perUnit.get(k) ?? 0) + 1);
  }
  const rank = new Map(cat.cursos.map((c, i) => [c.id, i]));
  const asigName = new Map(cat.asignaturas.map((a) => [a.id, a.nombre]));
  const rows: CovRow[] = [];
  for (const u of cat.unidades) {
    const oas = cat.oas
      .filter((o) => o.curso === u.curso && o.asignatura === u.asignatura && o.unidades.includes(u.unidad))
      .sort((a, b) => a.numero - b.numero)
      .map((o) => ({ id: o.id, codigo: o.codigo, descripcion: o.descripcion, count: perOa.get(o.id) ?? 0 }));
    if (!oas.length) continue;
    const covered = oas.filter((o) => o.count > 0).length;
    rows.push({ key: `${u.curso}|${u.asignatura}|${u.unidad}`, ciclo: cicloDeNivel(u.curso), curso: u.curso, asignatura: u.asignatura, unidad: u.unidad, etiqueta: u.etiqueta, oas, covered, pct: pct(covered, oas.length), archivos: perUnit.get(`${u.curso}|${u.asignatura}|${u.unidad}`) ?? 0 });
  }
  return rows.sort((a, b) => (rank.get(a.curso) ?? 99) - (rank.get(b.curso) ?? 99) || (asigName.get(a.asignatura) ?? '').localeCompare(asigName.get(b.asignatura) ?? '', 'es') || a.unidad.localeCompare(b.unidad, 'es', { numeric: true }));
}

/** Resumen por ciclo: OA distintos cubiertos sobre el total del ciclo y recursos publicados. */
export function cicloSummary(cat: Catalog, materials: Rec[], ciclos: string[]): CicloCov[] {
  const active = materials.filter((m) => (s(m.status) || 'activo') === 'activo');
  const withMat = new Set(active.flatMap((m) => arr(m.oas)));
  return ciclos.map((ciclo) => {
    const oas = cat.oas.filter((o) => cicloDeNivel(o.curso) === ciclo);
    const covered = oas.filter((o) => withMat.has(o.id)).length;
    const recursos = active.filter((m) => (s(m.ciclo) || cicloDeNivel(s(m.curso))) === ciclo).length;
    return { ciclo, covered, total: oas.length, pct: pct(covered, oas.length), recursos };
  });
}

/* ---------- Verificador de privacidad ---------- */

export interface PrivacyFinding {
  kind: string;
  label: string;
  count: number;
}

const CHECKS: { kind: string; label: string; scope: 'raw' | 'words'; re: RegExp }[] = [
  { kind: 'rut', label: 'RUN o RUT', scope: 'raw', re: /\b\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK]\b/g },
  { kind: 'correo', label: 'Correo electrónico', scope: 'raw', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  { kind: 'telefono', label: 'Teléfono', scope: 'raw', re: /(?:\+?56\s?)?9\s?\d{4}\s?\d{4}\b/g },
  {
    kind: 'nee',
    label: 'Diagnóstico o término clínico / NEE (PIE, TEA, Conners, anamnesis, psicopedagógica)',
    scope: 'words',
    re: /(?<![\p{L}\p{N}])(?:PIE|NEE|TEA|TDAH|TEL|asperger|autismo|d[eé]ficit atencional|diagn[oó]stico|informe psicol[oó]gico|psicopedag[oó]gic[oa]|conners|anamnesis|fonoaudi[oó]log[oa]|psiquiatr[aí]a?|wisc(?:-?[ivx0-9]+)?|terapeuta ocupacional|medicamento|neur[oó]log[oa])(?![\p{L}\p{N}])/giu,
  },
  {
    kind: 'plan_nee',
    label: 'Plan individual o adecuación curricular (PACI / PAI / PAEC)',
    scope: 'words',
    re: /(?<![\p{L}\p{N}])(?:PACI|PAI|PAEC|plan de adecuaci[oó]n curricular|plan de apoyo individual|plan de acompa[nñ]amiento emocional)(?![\p{L}\p{N}])/giu,
  },
  {
    kind: 'observacion_aula',
    label: 'Ficha de observación o retroalimentación de aula (documento interno)',
    scope: 'words',
    re: /(?<![\p{L}\p{N}])(?:ficha (?:de )?(?:retroalimentaci[oó]n|observaci[oó]n)|pauta (?:de )?(?:observaci[oó]n|retroalimentaci[oó]n)|observaci[oó]n (?:de )?aula|retroalimentaci[oó]n (?:de )?(?:aula|docente|clases?)|acompa[nñ]amiento al aula)(?![\p{L}\p{N}])/giu,
  },
  { kind: 'ficha', label: 'Campos de ficha personal (nombre del estudiante, apoderado, dirección)', scope: 'words', re: /(?<![\p{L}\p{N}])(?:nombre del (?:estudiante|alumno|alumna)|apoderad[oa]|direcci[oó]n|fecha de nacimiento)\s*:/giu },
];

/** Revisa un texto y (opcionalmente) el nombre del archivo; cuenta lo que no debe subirse al banco sin devolver los datos encontrados. */
export function privacyCheck(text: string, fileName = ''): PrivacyFinding[] {
  const rawTarget = [fileName.replace(/_/g, ' '), text].filter(Boolean).join('\n');
  const cleanName = fileName.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[_.\-/\\]+/g, ' ');
  const wordTarget = [cleanName, text].filter(Boolean).join('\n');
  return CHECKS.map((c) => {
    const haystack = c.scope === 'raw' ? rawTarget : wordTarget;
    return { kind: c.kind, label: c.label, count: (haystack.match(c.re) ?? []).length };
  }).filter((f) => f.count > 0);
}
