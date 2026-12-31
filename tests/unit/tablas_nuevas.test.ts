/** Publicar una API con tablas nuevas: qué pasa antes y después de `bootstrap`, respaldo, cierre de año y medición. */
import { beforeEach, describe, expect, it } from 'vitest';
import { medirCarga } from '../../backends/api-libro/src/medir';
import { teacherRecordId } from '../../backends/api-libro/src/teacher_rules';
import { cliente, code, rev, sesion } from './apoyo';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

const NUEVAS = ['teacher_records', 'cases', 'workshops'];
const DOC = sesion('usr_doc', 'docente', ['crs_1a']);
const ADMIN = sesion('usr_admin', 'admin');
const EVENTO = { student_id: 'stu_1', course_id: 'crs_1a', date: `${TEST_YEAR}-05-05`, area: 'docente', kind: 'anotacion', polaridad: 'positiva', summary: 'x' };
const ADH = { kind: 'adhesiva', texto: 'x' };
let env: SimEnv;
let api: ReturnType<typeof cliente>;
let libro: string;

/** Un libro con datos creado con la versión anterior del esquema y, si se pide, su `_meta` ya en caché. */
beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('BACKUP_FOLDER_ID', 'respaldos');
  bootstrapService(env, 'API_CORE');
  libro = bootstrapService(env, 'API_LIBRO')[0]!.spreadsheetId;
  api = cliente(env, 'API_LIBRO');
  const raw = env.sheets.books.get(libro)!;
  raw.sheets = raw.sheets.filter((s) => !NUEVAS.includes(s.title));
  const meta = raw.sheets.find((s) => s.title === '_meta')!;
  const antes = meta.cells.length;
  meta.cells = meta.cells.filter((r) => !NUEVAS.some((t) => r?.[0] === `table_rev:${t}`));
  meta.rowCount -= antes - meta.cells.length;
  expect(antes - meta.cells.length).toBe(3);
  env.cache.removeAll([...env.cache.keys()]);
  expect(code(api.guardar(DOC, 'student_events', 'sev_1', 0, EVENTO))).toBe('OK');
});

describe('API publicada antes de crear las pestañas', () => {
  it('lo de siempre se lee, se guarda y se respalda; solo falla lo nuevo, y el diagnóstico lo avisa', () => {
    for (const enCache of [true, false]) {
      if (!enCache) env.cache.removeAll([...env.cache.keys()]);
      expect(api.sync(DOC, 'student_events').filas.length).toBeGreaterThan(0);
      expect(code(api.guardar(DOC, 'student_events', `sev_${enCache}`, 0, EVENTO))).toBe('OK');
      expect(code(api.post(DOC, 'sync', { tables: ['teacher_records'] }))).toBe('INTERNAL_ERROR');
      expect(code(api.guardar(DOC, 'teacher_records', 'trc_1', 0, ADH))).toBe('INTERNAL_ERROR');
    }
    expect(code(api.post(ADMIN, 'admin.backup'))).toBe('OK');
    expect(api.post(ADMIN, 'admin.diagnostico')).toMatchObject({ data: { missingTables: { DB_LIBRO: NUEVAS } } });
  });

  it('`bootstrap` las agrega sin tocar los datos y quedan en uso de inmediato', () => {
    api.sync(DOC, 'student_events'); // deja en caché el `_meta` anterior
    const antes = JSON.stringify(env.sheets.dump(libro, 'student_events'));
    expect(bootstrapService(env, 'API_LIBRO')[0]).toMatchObject({ created: false, addedSheets: NUEVAS, drift: [] });
    expect(JSON.stringify(env.sheets.dump(libro, 'student_events'))).toBe(antes);
    expect(api.sync(DOC, 'teacher_records').filas).toEqual([]);
    // El `_meta` releído reemplaza al anterior en caché: no se vuelve a pedir en cada solicitud.
    env.sheets.resetCounters();
    api.sync(DOC, 'teacher_records');
    expect(env.sheets.calls.batchGet).toBe(1);
    expect(code(api.guardar(DOC, 'teacher_records', 'trc_1', 0, ADH))).toBe('OK');
    expect(api.sync(DOC, 'teacher_records').filas).toHaveLength(1);
    expect(api.post(ADMIN, 'admin.diagnostico')).toMatchObject({ data: { missingTables: {} } });
  });
});

describe('con las tablas creadas', () => {
  it('el respaldo las incluye y el cierre de año deja el libro anterior solo de consulta', () => {
    bootstrapService(env, 'API_LIBRO');
    const clases = { kind: 'clases', course_id: 'crs_1a', asignatura: 'mat', periodo: `${TEST_YEAR}-03`, clases: [] };
    const id = teacherRecordId(clases, 'usr_doc');
    const r = rev(api.guardar(DOC, 'teacher_records', id, 0, clases));
    expect(code(api.post(ADMIN, 'admin.backup'))).toBe('OK');
    env.clock.t = Date.UTC(TEST_YEAR + 1, 0, 5, 15);
    expect(code(api.post(ADMIN, 'admin.closeYear', { year: TEST_YEAR, confirm: `CERRAR ${TEST_YEAR}` }))).toBe('OK');
    expect(api.sync(DOC, 'teacher_records').filas).toEqual([]);
    const anterior = { ...DOC, coursesByYear: { [TEST_YEAR]: ['crs_1a'] } };
    expect(api.post(anterior, 'sync', { year: TEST_YEAR, tables: ['teacher_records'] })).toMatchObject({ data: { changes: { teacher_records: { upserts: [{ id }] } } } });
    expect(code(api.post(anterior, 'mutate', { year: TEST_YEAR, ops: [{ table: 'teacher_records', op: 'upsert', id, expectedRev: r, data: clases }] }))).toBe('READONLY_ARCHIVE');
  });
});

describe('medirCarga', () => {
  it('usa una planilla temporal y la envía a la papelera, sin tocar el libro ni las propiedades', () => {
    bootstrapService(env, 'API_LIBRO');
    const antes = JSON.stringify([...env.props.map]);
    const revAntes = api.sync(DOC, 'student_events').rev;
    const trashed: string[] = [];
    const m = medirCarga(env, env.schema, { ...env.drive, trashFile: (id: string) => void trashed.push(id) } as unknown as Parameters<typeof medirCarga>[2], 0.05, 1);
    expect(m.filas).toBe(17 * 12);
    expect(m.kbRecibeDocente).toBeGreaterThan(0);
    expect(trashed).toHaveLength(1);
    expect(trashed[0]).not.toBe(libro);
    expect(JSON.stringify([...env.props.map])).toBe(antes);
    expect(api.sync(DOC, 'student_events').rev).toBe(revAntes);
  });
});
