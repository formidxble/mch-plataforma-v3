/**
 * Apuntes del docente (`teacher_records`, docs/02): notas de apoyo, leccionario, plano de sala y notas adhesivas. Son
 * opcionales: el documento oficial es el libro de papel y no se mezclan con `grades`.
 *
 * - Los ve y los edita solo su autor. Ni otro docente, ni UTP, ni administración, ni quien lo reemplaza.
 * - Con `visibility: 'compartido'` los lee también quien tiene `libro.edit_fichas` (UTP y administración), sin editarlos.
 *   Las adhesivas no se comparten.
 * - Hay una sola planilla por curso, asignatura, período y autor: el id sale de esos datos (`teacherRecordId`). Por eso
 *   no se eliminan (no podrían volver a crearse): se vacían. Las adhesivas sí se eliminan.
 */
import { validation } from '../../shared/errors';
import { hasPerm, type SessionClaims } from '../../shared/jwt_auth';
import type { HeadlessRecord, MutateOp } from '../../shared/sheets_engine';
import { clave, entero, fecha, ids, lista, objeto, opcion, RE, sinRepetir, texto, type Data } from '../../shared/validar';

export const TEACHER_KINDS = ['notas', 'clases', 'plano', 'adhesiva'] as const;

/** ¿Usa el Libro de alguna forma? Basta para tener notas adhesivas y para recibir lo que le compartan. */
export const usaLibro = (u: SessionClaims) => ['libro.view_fichas', 'libro.course_events', 'libro.create_events', 'libro.attendance_edit'].some((p) => hasPerm(u, p));

const sinPrefijo = (id: unknown) => String(id ?? '').replace(/^[a-z]+_/, '');

/** Id de una planilla. En las adhesivas es libre. */
export function teacherRecordId(d: Data, author: string): string {
  return `trc_${[d.kind, sinPrefijo(d.course_id), d.asignatura, d.periodo, sinPrefijo(author)].filter(Boolean).join('_')}`;
}

export function teacherVisible(u: SessionClaims, r: HeadlessRecord, inScope: boolean): HeadlessRecord | null | undefined {
  if (r.author_id === u.sub) return r;
  if (r.kind === 'adhesiva' || !hasPerm(u, 'libro.edit_fichas') || !inScope) return undefined;
  if (r.visibility === 'compartido') return r;
  // Dejó de compartirse: hay que retirarlo de la copia local de UTP. Si nunca se compartió, no se informa que existe.
  return r.compartido_el ? null : undefined;
}

export function teacherAuthorize(u: SessionClaims, op: MutateOp, cur: HeadlessRecord | undefined, inScope: (course: string) => boolean): boolean {
  if (cur ? cur.author_id !== u.sub : op.expectedRev > 0) return false;
  const d = op.op === 'delete' ? cur : op.data;
  if (!d || (cur && cur.kind !== d.kind)) return false;
  if (d.kind === 'adhesiva') return usaLibro(u);
  return op.op !== 'delete' && hasPerm(u, 'libro.course_events') && inScope(String(d.course_id ?? ''));
}

export function prepareTeacherRecord(u: SessionClaims, op: MutateOp, cur: Data | undefined, year: number | undefined, now: string): Data {
  const d = op.data ?? {};
  const kind = opcion(d.kind, 'kind', TEACHER_KINDS);
  if (kind === 'adhesiva') return { kind, course_id: '', asignatura: '', periodo: '', author_id: u.sub, visibility: 'propio', ...adhesiva(d) };

  const visibility = opcion(d.visibility, 'visibility', ['propio', 'compartido'], 'propio');
  const compartido_el = cur?.compartido_el || (visibility === 'compartido' ? now : '');
  const base = {
    kind,
    course_id: clave(d.course_id, 'course_id', RE.course),
    asignatura: kind === 'plano' ? '' : clave(d.asignatura, 'asignatura', RE.subject),
    author_id: u.sub,
    visibility,
    ...(compartido_el ? { compartido_el } : {}),
  };
  let out: Data;
  if (kind === 'notas') out = { ...base, periodo: opcion(d.periodo, 'periodo', ['s1', 's2']), ...notas(d) };
  else if (kind === 'plano') out = { ...base, periodo: clave(d.periodo || 'general', 'periodo', /^[a-z0-9_-]{1,60}$/), ...plano(d) };
  else {
    const periodo = clave(d.periodo, 'periodo', /^\d{4}-(0[1-9]|1[0-2])$/);
    if (year && !periodo.startsWith(`${year}-`)) throw validation(`El libro de ${year} solo recibe clases de ${year}`, { field: 'periodo' });
    out = { ...base, periodo, clases: clases(d, periodo) };
  }
  if (op.id !== teacherRecordId(out, u.sub)) throw validation('El id no corresponde al curso, asignatura y período', { id: op.id, field: 'id' });
  return out;
}

const COLUMN_RE = /^[A-Za-z0-9_-]{1,60}$/;

/** Notas de 10 a 70 (45 = 4,5) o `NA` (no evaluado). Una nota vacía no se guarda. `peso` pondera la columna. */
function notas(d: Data): Data {
  const columnas = lista(d.columnas, 'columnas', 40).map((raw) => {
    const c = objeto(raw, 'columnas');
    return {
      id: clave(c.id, 'columnas', COLUMN_RE),
      titulo: texto(c.titulo, 'titulo', 120, true),
      fecha: fecha(c.fecha, 'fecha'),
      evaluacion_id: clave(c.evaluacion_id, 'evaluacion_id', /^evl_[A-Za-z0-9_-]{1,80}$/, false),
      peso: c.peso === undefined || c.peso === '' ? 1 : entero(c.peso, 'peso', 1, 100),
    };
  });
  sinRepetir(columnas.map((c) => c.id), 'columnas', 'Hay columnas repetidas');
  const known = new Set(columnas.map((c) => c.id));
  const filas: Record<string, Record<string, number | 'NA'>> = {};
  const entries = Object.entries(objeto(d.filas ?? {}, 'filas'));
  if (entries.length > 80) throw validation('Una planilla admite hasta 80 estudiantes', { field: 'filas' });
  for (const [student, raw] of entries) {
    const fila: Record<string, number | 'NA'> = {};
    for (const [col, v] of Object.entries(objeto(raw, 'filas'))) {
      if (!known.has(col)) throw validation('Hay notas en una columna que no existe', { field: 'filas' });
      if (v !== '' && v !== null) fila[col] = v === 'NA' ? 'NA' : entero(v, 'nota', 10, 70);
    }
    if (Object.keys(fila).length > 0) filas[clave(student, 'filas', RE.student)] = fila;
  }
  return { columnas, filas };
}

function clases(d: Data, periodo: string): Data[] {
  const out = lista(d.clases, 'clases', 200).map((raw) => {
    const c = objeto(raw, 'clases');
    const dia = fecha(c.fecha, 'fecha', true);
    if (!dia.startsWith(periodo)) throw validation(`La clase del ${dia} no es de ${periodo}`, { field: 'fecha' });
    return {
      fecha: dia,
      bloque: texto(c.bloque, 'bloque', 40),
      objetivo: texto(c.objetivo, 'objetivo', 500),
      hecho: texto(c.hecho, 'hecho', 2000),
      pendiente: texto(c.pendiente, 'pendiente', 500),
      oas: ids(c.oas, 'oas', RE.oa, 30),
    };
  });
  sinRepetir(out.map((c) => `${c.fecha} ${c.bloque}`), 'clases', 'Hay dos anotaciones para la misma clase');
  return out;
}

function plano(d: Data): Data {
  const filas = entero(d.filas, 'filas', 1, 15);
  const columnas = entero(d.columnas, 'columnas', 1, 15);
  const puestos = lista(d.puestos, 'puestos', 80).map((raw) => {
    const p = objeto(raw, 'puestos');
    return { fila: entero(p.fila, 'fila', 1, filas), columna: entero(p.columna, 'columna', 1, columnas), student_id: clave(p.student_id, 'student_id', RE.student) };
  });
  sinRepetir(puestos.map((p) => `${p.fila}-${p.columna}`), 'puestos', 'Hay dos estudiantes en el mismo puesto');
  sinRepetir(puestos.map((p) => p.student_id), 'puestos', 'Un estudiante aparece en dos puestos');
  return { filas, columnas, puestos };
}

function adhesiva(d: Data): Data {
  return { texto: texto(d.texto, 'texto', 2000, true), color: clave(d.color, 'color', /^[a-z]{1,20}$/, false), vence: fecha(d.vence, 'vence'), hecha: d.hecha === true };
}
