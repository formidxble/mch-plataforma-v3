import { useEffect, useState } from 'react';
import schema from '../../../../schemas/oa-catalog.json' with { type: 'json' };
import { loadCatalog, type Catalog, type CatEstandar, type CatOa } from './catalog';

export const CATALOG_VERSION = (schema as { catalog_version: string }).catalog_version;

export interface CatalogIndex {
  cat: Catalog;
  oa: Map<string, CatOa>;
  std: Map<string, CatEstandar>;
  cursoName: (id: string) => string;
  asigName: (id: string) => string;
  /** Asignaturas con OA en un curso del catálogo. */
  asignaturasDe: (curso: string) => { id: string; nombre: string }[];
  unidadesDe: (curso: string, asignatura: string) => { value: string; label: string }[];
  /** OA vinculados a un estándar SIMCE. */
  oasDeEstandar: (std: string) => CatOa[];
}

let cachedCat: Catalog | null = null;
let cachedIndex: CatalogIndex | null = null;

/** Índice singleton compartido entre todas las vistas (evita reconstruir mapas en cada montaje). */
export function buildCatalogIndex(cat: Catalog): CatalogIndex {
  if (cachedCat === cat && cachedIndex) return cachedIndex;
  const cursos = new Map(cat.cursos.map((c) => [c.id, c.nombre]));
  const asigs = new Map(cat.asignaturas.map((a) => [a.id, a.nombre]));
  const byStd = new Map<string, CatOa[]>();
  const asigsByCurso = new Map<string, Set<string>>();
  const unidadesByKey = new Map<string, { value: string; label: string }[]>();
  for (const o of cat.oas) {
    for (const e of o.estandares_simce) {
      let list = byStd.get(e.id);
      if (!list) byStd.set(e.id, (list = []));
      list.push(o);
    }
    let set = asigsByCurso.get(o.curso);
    if (!set) asigsByCurso.set(o.curso, (set = new Set()));
    set.add(o.asignatura);
  }
  for (const u of cat.unidades) {
    const k = `${u.curso}\u0000${u.asignatura}`;
    let list = unidadesByKey.get(k);
    if (!list) unidadesByKey.set(k, (list = []));
    list.push({ value: u.unidad, label: u.nombre ? `${u.etiqueta}: ${u.nombre}` : u.etiqueta });
  }
  const index: CatalogIndex = {
    cat,
    oa: new Map(cat.oas.map((o) => [o.id, o])),
    std: new Map(cat.estandares_simce.map((s) => [s.id, s])),
    cursoName: (id) => cursos.get(id) ?? id,
    asigName: (id) => asigs.get(id) ?? id,
    asignaturasDe: (curso) =>
      [...(asigsByCurso.get(curso) ?? [])]
        .map((id) => ({ id, nombre: asigs.get(id) ?? id }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')),
    unidadesDe: (curso, asignatura) => unidadesByKey.get(`${curso}\u0000${asignatura}`) ?? [],
    oasDeEstandar: (std) => byStd.get(std) ?? [],
  };
  cachedCat = cat;
  cachedIndex = index;
  return index;
}

export function useCatalog(): { index: CatalogIndex | null; error: string | null } {
  const [index, setIndex] = useState<CatalogIndex | null>(() => cachedIndex);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (cachedIndex) return;
    let alive = true;
    loadCatalog(CATALOG_VERSION).then(
      (c) => alive && setIndex(buildCatalogIndex(c)),
      (e: unknown) => alive && setError(e instanceof Error ? e.message : 'No se pudo cargar el catálogo curricular.'),
    );
    return () => {
      alive = false;
    };
  }, []);
  return { index, error };
}
