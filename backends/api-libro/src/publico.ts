/**
 * `public.evaluaciones` (GET sin sesión): calendario de evaluaciones de un curso para las familias.
 * Solo fecha, asignatura y tipo: ni título, ni observaciones, ni quién la registró. En caché 20 minutos; lo que no está
 * en la caché de un curso conocido se responde vacío, para que una dirección inventada no obligue a leer la planilla.
 */
import { validation } from '../../shared/errors';
import type { ActionContext, ApiSuccess } from '../../shared/router';
import { RE } from '../../shared/validar';

export const EVALUACIONES_TTL = 20 * 60;
const s = (v: unknown) => (typeof v === 'string' ? v : '');

export interface EvaluacionPublica {
  fecha: string;
  asignatura: string;
  tipo: string;
}

export function libroGetActions(): Record<string, (ctx: ActionContext) => ApiSuccess> {
  return {
    'public.evaluaciones': (ctx) => {
      const curso = s(ctx.payload.curso);
      if (!RE.course.test(curso)) throw validation('Falta el curso', { field: 'curso' });
      const year = ctx.activeYear();
      const clave = (c: string) => `mch:evalpub:${year}:${c}`;
      const responde = (evaluaciones: EvaluacionPublica[]): ApiSuccess => ({ ok: true, data: { year, curso, evaluaciones } });
      const { cache } = ctx.deps;
      try {
        const guardado = cache.get(clave(curso));
        if (guardado) return responde(JSON.parse(guardado) as EvaluacionPublica[]);
        const cursos = cache.get(clave('cursos'));
        if (cursos && !(JSON.parse(cursos) as string[]).includes(curso)) return responde([]);
      } catch {
        /* caché corrupta: se recalcula */
      }
      const porCurso = new Map<string, EvaluacionPublica[]>();
      for (const e of ctx.openBook('DB_LIBRO').sync({ sinceRev: 0, tables: ['evaluations'] }).changes.evaluations?.upserts ?? []) {
        const c = s(e.course_id);
        porCurso.set(c, [...(porCurso.get(c) ?? []), { fecha: s(e.date), asignatura: s(e.asignatura), tipo: s(e.tipo) }]);
      }
      for (const [c, lista] of porCurso) {
        lista.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.asignatura.localeCompare(b.asignatura));
        cache.put(clave(c), JSON.stringify(lista), EVALUACIONES_TTL);
      }
      cache.put(clave('cursos'), JSON.stringify([...porCurso.keys()]), EVALUACIONES_TTL);
      return responde(porCurso.get(curso) ?? []);
    },
  };
}
