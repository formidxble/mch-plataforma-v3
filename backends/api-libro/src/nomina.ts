/**
 * Curso vigente del estudiante en API_LIBRO (docs/15c §5.2). El `course_id` de un registro lo envía el cliente: sin
 * contrastarlo con la ficha, quien tuvo al estudiante antes de un cambio de paralelo (o su reemplazo) podría seguir
 * creándole registros con el curso anterior.
 *
 * - Se revisa al crear un registro o al asociarlo a otro estudiante. Lo ya registrado conserva su curso de origen y su
 *   autor puede seguir completándolo o cerrándolo.
 * - No aplica a quien trabaja con todo el colegio (`'*'`) ni a los libros de años anteriores.
 * - Lee `students` de DB_CORE con la propiedad `DB_CORE_ID` (la misma de `session_ver`). Sin ella no se comprueba: lo
 *   informa `admin.diagnostico` en `sessionCheck`. Si DB_CORE no responde, el guardado se rechaza y se puede reintentar.
 */
import { ApiError } from '../../shared/errors';
import { isAdmin, type SessionClaims } from '../../shared/jwt_auth';
import type { AccessContext, RouterConfig } from '../../shared/router';
import { bookPropertyKey, type HeadlessSchema } from '../../shared/schema';
import { HeadlessBook } from '../../shared/sheets_engine';

type Data = Record<string, unknown>;
/** Curso vigente de cada estudiante pedido (sin los que no existen), o `null` si este servicio no puede leer DB_CORE. */
export type CursosVigentes = (ids: string[]) => Map<string, string> | null;

/** Registros que siempre son de estudiantes. Asistencia y notas se agregan por curso y las escriben perfiles con `'*'`. */
const TABLAS = new Set(['student_events', 'agreements', 'plans', 'evidences', 'attendance', 'grades']);

const str = (v: unknown) => (typeof v === 'string' ? v : '');

function estudiantesDe(r: Data | undefined): string[] {
  if (!r) return [];
  const lista = Array.isArray(r.student_ids) ? r.student_ids.map(str) : [];
  return [...new Set([str(r.student_id), r.scope_type === 'student' ? str(r.scope_id) : '', ...lista])].filter(Boolean);
}

export function lectorCursos(deps: () => Pick<RouterConfig['deps'], 'sheets' | 'cache' | 'lock' | 'clock' | 'props'>, schema: HeadlessSchema): CursosVigentes {
  return (ids) => {
    const d = deps();
    const core = schema.books.DB_CORE!;
    const id = d.props.get(bookPropertyKey(core, undefined));
    if (!id) return null;
    try {
      const book = new HeadlessBook(core, id, d, schema.engine);
      // La caché de este servicio no se entera de lo que escribe API_CORE: se parte del `_meta` vigente.
      book.getMeta(true);
      return new Map([...book.readByIds('students', ids)].map(([k, r]) => [k, str(r.course_id)]));
    } catch {
      throw new ApiError('UPSTREAM_ERROR', 'No se pudo comprobar el curso del estudiante. Intente de nuevo en unos segundos.');
    }
  };
}

/** Lanza `FORBIDDEN` si algún estudiante que se agrega no está hoy en un curso de la persona. */
export function exigirCursoVigente(u: SessionClaims, ctx: AccessContext, cursos: CursosVigentes | undefined): void {
  if (!cursos || ctx.action !== 'mutate' || isAdmin(u) || u.courses.includes('*')) return;
  if (ctx.year !== undefined && ctx.activeYear !== undefined && ctx.year < ctx.activeYear) return;
  const ids = new Set<string>();
  for (const op of ctx.ops ?? []) {
    if (op.op === 'delete' || !TABLAS.has(op.table)) continue;
    const antes = estudiantesDe(ctx.currentByIds(op.table, [op.id]).get(op.id));
    for (const id of estudiantesDe(op.data)) if (!antes.includes(id)) ids.add(id);
  }
  if (ids.size === 0) return;
  const vigentes = cursos([...ids]);
  if (vigentes && [...ids].some((id) => !u.courses.includes(vigentes.get(id) ?? ''))) {
    throw new ApiError('FORBIDDEN', 'El estudiante ya no está en uno de sus cursos. Actualice la página para ver su lista vigente.', { motivo: 'curso_vigente' });
  }
}
