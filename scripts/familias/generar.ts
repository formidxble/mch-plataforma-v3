/**
 * Arma `apps/web/dist/evaluaciones/` con lo que entregan `public.cursos` y `public.evaluaciones`: un índice y una página por
 * curso. Lo corre GitHub Actions al publicar y dos veces al día (`npm run build:familias`). Si Google no responde, falla
 * y queda en línea lo publicado antes: nunca se publica un calendario a medias.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { todayIso } from '../../apps/web/src/lib/dates';
import { archivoCurso, paginaCurso, paginaIndice, type CursoPublico, type EvaluacionPublica } from '../../apps/web/src/lib/publico';

const CORE = process.env.VITE_API_CORE_URL;
const LIBRO = process.env.VITE_API_LIBRO_URL;
const DESTINO = 'apps/web/dist/evaluaciones';

async function leer<T>(url: string, params: Record<string, string>): Promise<T> {
  let error: unknown;
  for (let intento = 0; intento < 4; intento++) {
    if (intento) await new Promise((r) => setTimeout(r, 3000 * intento));
    try {
      const res = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(60_000) });
      const r = (await res.json()) as { ok?: boolean; data?: T };
      if (r.ok === true && r.data) return r.data;
      error = new Error(`Respuesta inválida de ${params.action}`);
    } catch (e) {
      error = e;
    }
  }
  throw error;
}

if (!CORE || !LIBRO) throw new Error('Faltan VITE_API_CORE_URL y VITE_API_LIBRO_URL');
const { cursos } = await leer<{ cursos: CursoPublico[] }>(CORE, { action: 'public.cursos' });
if (!cursos.length || new Set(cursos.map((c) => archivoCurso(c.id))).size !== cursos.length) throw new Error('Lista de cursos vacía o con direcciones repetidas');
const hoy = todayIso();
const paginas: [string, string][] = [['index.html', paginaIndice(cursos, hoy)]];
// De a uno: el cupo de Google es compartido con todo el colegio.
for (const c of cursos) {
  const { evaluaciones } = await leer<{ evaluaciones: EvaluacionPublica[] }>(LIBRO, { action: 'public.evaluaciones', curso: c.id });
  paginas.push([archivoCurso(c.id), paginaCurso(c, evaluaciones, hoy)]);
}
mkdirSync(DESTINO, { recursive: true });
for (const [nombre, html] of paginas) writeFileSync(`${DESTINO}/${nombre}`, html);
console.log(`Calendario de evaluaciones: ${cursos.length} cursos`);
