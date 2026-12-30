/**
 * Medición de `teacher_records` en Google real, solo desde el editor (`medirCarga`). Usa una planilla temporal con datos
 * inventados, que va a la papelera al terminar: no lee ni escribe los libros del colegio, ni sus propiedades.
 *
 * Supuesto: 26 cursos, 13 asignaturas, 10 meses de leccionario y 2 semestres de notas, con el uso indicado.
 */
import { bootstrapSpreadsheets } from '../../shared/bootstrap';
import type { HeadlessSchema } from '../../shared/schema';
import { HeadlessBook, type EngineDeps, type MutateOp } from '../../shared/sheets_engine';
import type { DriveApi } from '../../shared/types';
import { teacherVisible } from './teacher_rules';
import type { SessionClaims } from '../../shared/jwt_auth';

export interface Medicion {
  filas: number;
  /** Milisegundos (mediana de las repeticiones). */
  ms: { primeraCarga: number; sinCambios: number; unCambio: number; guardar: number };
  kbRecibeDocente: number;
}

const YEAR = 2027;
const LOTE = 200;

function registros(uso: number): MutateOp[] {
  const ops: MutateOp[] = [];
  const add = (author: string, data: Record<string, unknown>) =>
    ops.push({ table: 'teacher_records', op: 'upsert', id: `trc_${ops.length}`, expectedRev: 0, data: { ...data, author_id: author, visibility: 'propio' } });
  const total = 26 * 13;
  for (let i = 0; i < Math.round(total * uso); i++) {
    const base = { course_id: `crs_${Math.floor(i / 13)}`, asignatura: `a${i % 13}` };
    const author = `usr_${i % 13}`;
    for (let m = 3; m <= 12; m++) {
      const periodo = `${YEAR}-${String(m).padStart(2, '0')}`;
      const clases = Array.from({ length: 12 }, (_, d) => ({ fecha: `${periodo}-${String(d + 1).padStart(2, '0')}`, bloque: '1', objetivo: 'o'.repeat(120), hecho: 'h'.repeat(220), pendiente: 'p'.repeat(80), oas: [] }));
      add(author, { ...base, kind: 'clases', periodo, clases });
    }
    for (const periodo of ['s1', 's2']) {
      const columnas = Array.from({ length: 10 }, (_, c) => ({ id: `c${c}`, titulo: 'Prueba de unidad', fecha: `${YEAR}-04-10`, evaluacion_id: '', peso: 1 }));
      const filas = Object.fromEntries(Array.from({ length: 32 }, (_, s) => [`stu_${'0'.repeat(30)}${s}`, Object.fromEntries(columnas.map((c) => [c.id, 55]))]));
      add(author, { ...base, kind: 'notas', periodo, columnas, filas });
    }
  }
  return ops;
}

export function medirCarga(deps: EngineDeps, schema: HeadlessSchema, drive: DriveApi, uso = 0.3, repeticiones = 3): Medicion {
  const libro = schema.books.DB_LIBRO!;
  const soloNotas: HeadlessSchema = { ...schema, books: { DB_LIBRO: { ...libro, tables: { _meta: libro.tables._meta!, teacher_records: libro.tables.teacher_records! } } } };
  const props = new Map<string, string>();
  // Lock y propiedades propios: mientras mide, no detiene los guardados de nadie.
  const propios = { ...deps, lock: { withLock: <T>(_ms: number, fn: () => T) => fn() } };
  const report = bootstrapSpreadsheets(
    { schema: soloNotas, service: 'API_LIBRO', year: YEAR },
    { sheets: deps.sheets, clock: deps.clock, props: { get: (k) => props.get(k) ?? null, set: (k, v) => void props.set(k, v) } },
  )[0]!;
  try {
    const libroTemporal = new HeadlessBook(soloNotas.books.DB_LIBRO!, report.spreadsheetId, propios, schema.engine);
    const ops = registros(uso);
    for (let i = 0; i < ops.length; i += LOTE) libroTemporal.mutate(ops.slice(i, i + LOTE), { userId: 'usr_medicion' });

    const docente = { sub: 'usr_0', role: 'docente', perms: ['libro.course_events'], courses: ['*'] } as unknown as SessionClaims;
    const leer = (sinceRev: number) => libroTemporal.sync({ sinceRev, tables: ['teacher_records'], filter: (_t, r) => teacherVisible(docente, r, true) });
    const tiempo = <T>(fn: () => T): [number, T] => {
      const t0 = deps.clock.now();
      const out = fn();
      return [deps.clock.now() - t0, out];
    };
    const mediana = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    const t = { primeraCarga: [] as number[], sinCambios: [] as number[], unCambio: [] as number[], guardar: [] as number[] };
    let kb = 0;
    const primero = ops[0]!;
    for (let i = 0; i < repeticiones; i++) {
      const [a, carga] = tiempo(() => leer(0));
      t.primeraCarga.push(a);
      kb = Math.round(JSON.stringify(carga).length / 1000);
      t.sinCambios.push(tiempo(() => leer(carga.rev))[0]);
      const actual = carga.changes.teacher_records!.upserts.find((r) => r.id === primero.id)!;
      t.guardar.push(tiempo(() => libroTemporal.mutate([{ ...primero, expectedRev: actual.rev }], { userId: 'usr_medicion' }))[0]);
      t.unCambio.push(tiempo(() => leer(carga.rev))[0]);
    }
    return { filas: ops.length, ms: { primeraCarga: mediana(t.primeraCarga), sinCambios: mediana(t.sinCambios), unCambio: mediana(t.unCambio), guardar: mediana(t.guardar) }, kbRecibeDocente: kb };
  } finally {
    drive.trashFile(report.spreadsheetId);
  }
}
