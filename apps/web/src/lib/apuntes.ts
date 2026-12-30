/**
 * Apuntes del docente (`teacher_records`, sin interfaz): lo común a las notas de apoyo y el leccionario. Son opcionales y
 * los ve solo su autor; si los comparte, también UTP (docs/05). El documento oficial es el libro de papel.
 */
import { ApiError } from './api';
import { ownFields } from './horarios';
import type { MutateOp, Rec, SyncClient } from './sync';

export const TABLA = 'teacher_records';
export type Tipo = 'notas' | 'clases' | 'plano';
export type Datos = Record<string, unknown>;

const s = (v: unknown) => (typeof v === 'string' ? v : '');
const sinPrefijo = (id: string) => id.replace(/^[a-z]+_/, '');

export interface Clave {
  kind: Tipo;
  course_id: string;
  asignatura: string;
  /** `s1`/`s2` en las notas; `AAAA-MM` en el leccionario; `general` en el plano de sala (que no lleva asignatura). */
  periodo: string;
  author_id: string;
}

/** Id de la planilla: hay una sola por curso, asignatura, período y autor (igual que `teacherRecordId` del servidor). */
export const idApunte = (k: Clave) => `trc_${[k.kind, sinPrefijo(k.course_id), k.asignatura, k.periodo, sinPrefijo(k.author_id)].filter(Boolean).join('_')}`;

const mismaMateria = (r: Rec, k: Clave) => r.kind === k.kind && r.course_id === k.course_id && r.asignatura === k.asignatura && r.author_id === k.author_id;

/** Compartir vale para todo el curso y asignatura: un período nuevo hereda lo decidido en los anteriores. */
export const estaCompartido = (recs: Rec[], k: Clave) => recs.some((r) => mismaMateria(r, k) && r.visibility === 'compartido');

/** Planillas de esa materia que hay que cambiar para compartir o dejar de compartir. */
export const porCompartir = (recs: Rec[], k: Clave, compartir: boolean) => recs.filter((r) => mismaMateria(r, k) && (r.visibility === 'compartido') !== compartir);

type Cliente = Pick<SyncClient, 'get' | 'select' | 'sync' | 'queueMutate'>;

/**
 * Guarda un cambio pequeño (`cambio`) sobre la última versión de la planilla. Si otra ventana o teléfono la modificó
 * antes, trae esa versión y vuelve a aplicar solo este cambio: no se pierde lo escrito en ninguno de los dos.
 */
export async function guardarApunte(sync: Cliente, k: Clave, cambio: (d: Datos) => Datos): Promise<void> {
  const id = idApunte(k);
  for (let intento = 0; ; intento++) {
    const cur = sync.get(TABLA, id);
    const base: Datos = cur ? ownFields(cur) : { ...k, visibility: estaCompartido(sync.select(TABLA), k) ? 'compartido' : 'propio' };
    const op: MutateOp = { table: TABLA, op: 'upsert', id, expectedRev: cur?.rev ?? 0, data: cambio(base) };
    try {
      await sync.queueMutate([op], { delayMs: 600 });
      return;
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'CONFLICT' || intento >= 3) throw Object.assign(err as Error, { ops: [op] });
      await sync.sync([TABLA]);
    }
  }
}

export const semestreDe = (fecha: string): 's1' | 's2' => (Number(fecha.slice(5, 7)) <= 7 ? 's1' : 's2');

// ---------- asignaturas ----------

export interface Asignatura {
  id: string;
  nombre: string;
}

const plano = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const palabras = (v: string) =>
  plano(v)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !['de', 'del', 'la', 'las', 'los', 'y', 'e'].includes(w));
const slug = (v: string) =>
  plano(v)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
    .replace(/-$/, '');

/**
 * Asignatura de un bloque del horario, que es texto libre («Lenguaje», «Ed. Física»). Se busca entre las del catálogo
 * para ese curso; si ninguna calza sin dudas (Religión, talleres), se usa el mismo texto como asignatura propia.
 */
export function asignaturaDeTexto(texto: string, catalogo: Asignatura[]): Asignatura | null {
  const limpio = (texto.split('·')[0] ?? '').trim();
  const id = slug(limpio);
  if (id.length < 2) return null;
  const buscadas = palabras(limpio);
  const calza = (a: Asignatura) => {
    const suyas = palabras(a.nombre);
    return buscadas.length > 0 && buscadas.every((w) => suyas.some((x) => x.startsWith(w) || (x.length >= 5 && w.startsWith(x))));
  };
  const exacta = catalogo.find((a) => plano(a.nombre) === plano(limpio));
  if (exacta) return exacta;
  const hits = catalogo.filter(calza);
  // «Educación Física y Salud» y «Educación Física y Salud 1»: la primera es la base de las demás.
  const base = hits.find((a) => hits.every((b) => plano(b.nombre).startsWith(plano(a.nombre))));
  return base ?? { id, nombre: limpio };
}

/** Asignaturas para elegir en un curso: primero las que la persona hace ahí según su horario. */
export function asignaturasPara(catalogo: Asignatura[], bloques: Rec[], cursoId: string, userId: string): { mias: Asignatura[]; otras: Asignatura[] } {
  const mias = new Map<string, Asignatura>();
  for (const b of bloques) {
    if (b.user_id !== userId || b.course_id !== cursoId || b.type !== 'clase') continue;
    const a = asignaturaDeTexto(s(b.subject), catalogo);
    if (a) mias.set(a.id, a);
  }
  return { mias: [...mias.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), otras: catalogo.filter((a) => !mias.has(a.id)) };
}

/** Nombre de una asignatura que puede no estar en el catálogo. */
export function nombreAsignatura(id: string, catalogo: Asignatura[]): string {
  const hit = catalogo.find((a) => a.id === id);
  if (hit) return hit.nombre;
  const t = id.replace(/-/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
