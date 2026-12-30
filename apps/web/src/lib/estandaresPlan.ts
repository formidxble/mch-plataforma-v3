/**
 * Estándares de aprendizaje SIMCE al planificar: a cuáles tributan los OA de una unidad, qué exige cada nivel
 * y la sugerencia para guías de cada OA. Todo sale del catálogo público; no hay datos de estudiantes (docs/13).
 */
import type { CatEstandar, CatOa, Vinculo } from './catalog';
import { NIVEL_LABEL, descriptor, type Nivel } from './trayectorias';

const PESO: Record<Vinculo, number> = { directo: 0, progresion: 1, indirecto: 2 };
type Stds = Map<string, CatEstandar>;

export interface EstandarDeUnidad {
  std: CatEstandar;
  /** OA que tributan al estándar, del vínculo más directo al más lejano. */
  oas: { oa: CatOa; vinculo: Vinculo }[];
}

/** Estándares a los que tributan estos OA: primero los de vínculo más directo. */
export function estandaresDeOas(oas: CatOa[], stds: Stds): EstandarDeUnidad[] {
  const out = new Map<string, EstandarDeUnidad>();
  for (const oa of oas) {
    for (const e of oa.estandares_simce) {
      const std = stds.get(e.id);
      if (!std) continue;
      const g = out.get(e.id) ?? { std, oas: [] };
      g.oas.push({ oa, vinculo: e.vinculo });
      out.set(e.id, g);
    }
  }
  for (const g of out.values()) g.oas.sort((a, b) => PESO[a.vinculo] - PESO[b.vinculo] || a.oa.numero - b.oa.numero);
  return [...out.values()].sort((a, b) => PESO[a.oas[0]!.vinculo] - PESO[b.oas[0]!.vinculo] || a.std.codigo.localeCompare(b.std.codigo, 'es'));
}

/** Niveles que el estándar describe, desde el Adecuado: es la meta habitual de una clase. */
export function nivelesDe(std: CatEstandar): { nivel: Nivel; label: string; texto: string }[] {
  return (['adecuado', 'elemental', 'sobre'] as const).flatMap((nivel) => {
    const texto = descriptor(std, nivel).replace(/\s+/g, ' ').trim();
    return texto ? [{ nivel, label: NIVEL_LABEL[nivel], texto }] : [];
  });
}

/** Lo que pide el estándar, listo para la evaluación de una clase. */
export function evaluacionDesdeEstandar(std: CatEstandar, nivel: Nivel): string {
  const n = nivelesDe(std).find((x) => x.nivel === nivel);
  return n ? `${std.codigo}, nivel ${n.label}: ${n.texto}` : '';
}

let pending: Promise<Record<string, string>> | null = null;

/** Sugerencia para guías por OA. Es un apoyo: si no se puede descargar, el Planificador sigue igual. */
export function loadSugerencias(version: string, fetcher: typeof fetch = fetch): Promise<Record<string, string>> {
  pending ??= fetcher(`./catalogo/oa-sugerencias.json?v=${encodeURIComponent(version)}`).then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r.json() as Promise<Record<string, string>>;
  });
  return pending.catch(() => {
    pending = null;
    return {};
  });
}
