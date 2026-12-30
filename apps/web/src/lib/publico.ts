/** Consultas sin sesión (GET): lo que ven las familias. */
export interface EvaluacionPublica {
  fecha: string;
  asignatura: string;
  tipo: string;
}

export const esPublica = (hash: string) => /^#\/evaluaciones-curso(\/|$)/.test(hash);
/** Dirección para compartir con las familias de un curso (o para que elijan el suyo). */
export const enlacePublico = (base: string, curso = '') => `${base.split('#')[0]}#/evaluaciones-curso${curso ? `/${curso}` : ''}`;

export async function leerPublico<T>(url: string, params: Record<string, string>, fetcher: typeof fetch = fetch): Promise<T> {
  const res = await fetcher(`${url}?${new URLSearchParams(params)}`, { credentials: 'omit', redirect: 'follow', signal: AbortSignal.timeout(60_000) });
  const r = (await res.json()) as { ok?: boolean; data?: T };
  if (r.ok !== true || !r.data) throw new Error('Respuesta inválida');
  return r.data;
}

export function evaluacionesPorDia(list: EvaluacionPublica[]): { fecha: string; items: EvaluacionPublica[] }[] {
  const dias = new Map<string, EvaluacionPublica[]>();
  for (const e of [...list].sort((a, b) => a.fecha.localeCompare(b.fecha))) dias.set(e.fecha, [...(dias.get(e.fecha) ?? []), e]);
  return [...dias.entries()].map(([fecha, items]) => ({ fecha, items }));
}
