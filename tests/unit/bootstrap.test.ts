import { beforeEach, describe, expect, it } from 'vitest';
import { bootstrapSpreadsheets } from '../../backends/shared/bootstrap';
import { HeadlessBook } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
beforeEach(() => {
  env = createSimEnv();
});

describe('bootstrapSpreadsheets() desde schemas/headless-tables.json', () => {
  it('cada servicio aprovisiona solo sus libros, con nombre y propiedad correctos', () => {
    const core = bootstrapService(env, 'API_CORE');
    const libro = bootstrapService(env, 'API_LIBRO');
    const material = bootstrapService(env, 'API_MATERIAL');
    expect(core.map((r) => [r.book, r.title, r.propertyKey])).toEqual([
      ['DB_CORE', 'DB_CORE', 'DB_CORE_ID'],
      ['DB_GESTION', `DB_GESTION_${TEST_YEAR}`, `DB_GESTION_${TEST_YEAR}_ID`],
      ['DB_AUDIT', `DB_AUDIT_${TEST_YEAR}`, `DB_AUDIT_${TEST_YEAR}_ID`],
    ]);
    expect(libro.map((r) => r.title)).toEqual([`DB_LIBRO_${TEST_YEAR}`]);
    expect(material.map((r) => r.title)).toEqual(['DB_MATERIAL']);
    for (const r of [...core, ...libro, ...material]) {
      expect(r.created).toBe(true);
      expect(env.props.get(r.propertyKey)).toBe(r.spreadsheetId);
    }
  });

  it('crea exactamente las pestañas del esquema con encabezados y grilla justa (sin columnas extra)', () => {
    const [report] = bootstrapService(env, 'API_LIBRO');
    const id = report!.spreadsheetId;
    const book = env.schema.books.DB_LIBRO!;
    expect(env.sheets.getSheets(id).map((s) => s.title)).toEqual(Object.keys(book.tables));
    for (const t of Object.values(book.tables)) {
      const size = env.sheets.gridSize(id, t.name);
      expect(size.columnCount).toBe(t.columns.length);
      expect(env.sheets.dump(id, t.name)[0]).toEqual(t.columns);
    }
    expect(env.schema.books.DB_LIBRO!.tables.student_events!.columns.slice(-4)).toEqual(['payload_0', 'payload_1', 'payload_2', 'payload_3']);
  });

  it('inicializa _meta con global_rev, table_rev por tabla, año y readonly', () => {
    const [report] = bootstrapService(env, 'API_LIBRO');
    const meta = Object.fromEntries(env.sheets.dump(report!.spreadsheetId, '_meta').slice(1).map((r) => [r[0], r[1]]));
    expect(meta).toMatchObject({ global_rev: 0, year: TEST_YEAR, readonly: false, 'table_rev:student_events': 0, 'table_rev:evidences': 0 });
  });

  it('DB_AUDIT queda con audit_log y user_access_summary (append-only, sin _meta)', () => {
    const audit = bootstrapService(env, 'API_CORE').find((r) => r.book === 'DB_AUDIT')!;
    expect(env.sheets.getSheets(audit.spreadsheetId).map((s) => s.title)).toEqual(['audit_log', 'user_access_summary']);
  });

  it('mueve los libros a la carpeta headless configurada', () => {
    const reports = bootstrapSpreadsheets(
      { schema: env.schema, service: 'API_MATERIAL', year: TEST_YEAR, folderId: 'carpeta-prueba' },
      { sheets: env.sheets, props: env.props, clock: env.clock, drive: env.drive },
    );
    expect(env.drive.moves).toEqual([{ fileId: reports[0]!.spreadsheetId, folderId: 'carpeta-prueba' }]);
  });

  it('es idempotente: la segunda ejecución no crea ni escribe nada', () => {
    bootstrapService(env, 'API_CORE');
    env.sheets.resetCounters();
    const again = bootstrapService(env, 'API_CORE');
    expect(env.sheets.calls.createSpreadsheet).toBe(0);
    expect(env.sheets.calls.batchUpdate + env.sheets.calls.append + env.sheets.calls.addSheets).toBe(0);
    for (const r of again) expect(r).toMatchObject({ created: false, addedSheets: [], headersWritten: [], metaKeysAdded: [], drift: [] });
  });

  it('un año nuevo crea libros anuales nuevos y reutiliza los singleton', () => {
    const y1 = bootstrapService(env, 'API_CORE', 2026);
    const y2 = bootstrapService(env, 'API_CORE', 2027);
    expect(y2.find((r) => r.book === 'DB_CORE')).toMatchObject({ created: false, spreadsheetId: y1[0]!.spreadsheetId });
    expect(y2.find((r) => r.book === 'DB_GESTION')).toMatchObject({ created: true, title: 'DB_GESTION_2027' });
  });

  it('repara pestañas y claves _meta faltantes sin tocar datos existentes', () => {
    const [first] = bootstrapService(env, 'API_LIBRO');
    const id = first!.spreadsheetId;
    // Simula un libro creado con una versión anterior del esquema: falta `evidences` y su table_rev.
    const raw = env.sheets.books.get(id)!;
    raw.sheets = raw.sheets.filter((s) => s.title !== 'evidences');
    const metaGrid = raw.sheets.find((s) => s.title === '_meta')!;
    const evRow = metaGrid.cells.findIndex((r) => r?.[0] === 'table_rev:evidences');
    metaGrid.cells.splice(evRow, 1);
    metaGrid.rowCount -= 1;

    const [report] = bootstrapService(env, 'API_LIBRO');
    expect(report).toMatchObject({ created: false, addedSheets: ['evidences'], metaKeysAdded: ['table_rev:evidences'], drift: [] });
    expect(env.sheets.dump(id, 'evidences')[0]).toEqual(env.schema.books.DB_LIBRO!.tables.evidences!.columns);
  });

  it('actualiza en caliente un DB_CORE previo agregando enrollments y enrollment_forms sin tocar students y es idempotente', () => {
    const coreFirst = bootstrapService(env, 'API_CORE').find((r) => r.book === 'DB_CORE')!;
    const coreId = coreFirst.spreadsheetId;
    const coreBook = env.schema.books.DB_CORE!;

    // Inserta un estudiante previo para verificar que no se altera al agregar las pestañas de matrícula.
    const hb = new HeadlessBook(coreBook, coreId, env, env.schema.engine);
    hb.mutate(
      [
        {
          table: 'students',
          op: 'upsert',
          id: 'stu_previo_01',
          expectedRev: 0,
          data: { rut_norm: 'ficticio01', course_id: 'crs_1ma', status: 'activo', nombres: 'Camila', apellido_paterno: 'Rojas' },
        },
      ],
      { userId: 'system' },
    );
    const studentsAntes = structuredClone(env.sheets.dump(coreId, 'students'));

    // Simula un DB_CORE creado antes de V3.1 (sin `enrollments`, `enrollment_forms` ni sus `table_rev`).
    const raw = env.sheets.books.get(coreId)!;
    raw.sheets = raw.sheets.filter((s) => s.title !== 'enrollments' && s.title !== 'enrollment_forms');
    const metaGrid = raw.sheets.find((s) => s.title === '_meta')!;
    metaGrid.cells = metaGrid.cells.filter((r) => r?.[0] !== 'table_rev:enrollments' && r?.[0] !== 'table_rev:enrollment_forms');
    metaGrid.rowCount = metaGrid.cells.length;

    const updated = bootstrapService(env, 'API_CORE').find((r) => r.book === 'DB_CORE')!;
    expect(updated).toMatchObject({
      created: false,
      addedSheets: ['enrollments', 'enrollment_forms'],
      headersWritten: ['enrollments', 'enrollment_forms'],
      metaKeysAdded: ['table_rev:enrollments', 'table_rev:enrollment_forms'],
      drift: [],
    });
    expect(env.sheets.dump(coreId, 'enrollments')[0]).toEqual(coreBook.tables.enrollments!.columns);
    expect(env.sheets.dump(coreId, 'enrollment_forms')[0]).toEqual(coreBook.tables.enrollment_forms!.columns);
    expect(env.sheets.gridSize(coreId, 'enrollments').columnCount).toBe(coreBook.tables.enrollments!.columns.length);
    expect(env.sheets.gridSize(coreId, 'enrollment_forms').columnCount).toBe(coreBook.tables.enrollment_forms!.columns.length);

    const meta = Object.fromEntries(env.sheets.dump(coreId, '_meta').slice(1).map((r) => [r[0], r[1]]));
    expect(meta).toMatchObject({ 'table_rev:enrollments': 0, 'table_rev:enrollment_forms': 0 });
    expect(env.sheets.dump(coreId, 'students')).toEqual(studentsAntes);

    // Repetir bootstrapService es idempotente y no vuelve a escribir.
    env.sheets.resetCounters();
    const again = bootstrapService(env, 'API_CORE').find((r) => r.book === 'DB_CORE')!;
    expect(again).toMatchObject({ created: false, addedSheets: [], headersWritten: [], metaKeysAdded: [], drift: [] });
    expect(env.sheets.calls.createSpreadsheet + env.sheets.calls.addSheets + env.sheets.calls.batchUpdate + env.sheets.calls.append).toBe(0);
  });

  it('informa diferencias de encabezado como drift y no las sobrescribe', () => {
    const [first] = bootstrapService(env, 'API_LIBRO');
    env.sheets.poke(first!.spreadsheetId, 'grades', 1, 3, 'otra_columna');
    const [report] = bootstrapService(env, 'API_LIBRO');
    expect(report!.drift).toHaveLength(1);
    expect(report!.drift[0]).toMatch(/^grades:/);
    expect(env.sheets.dump(first!.spreadsheetId, 'grades')[0]?.[2]).toBe('otra_columna');
  });

  it('si la propiedad apunta a un libro inaccesible se detiene y no crea un reemplazo', () => {
    env.props.set(`DB_LIBRO_${TEST_YEAR}_ID`, 'id-que-no-existe');
    expect(() => bootstrapService(env, 'API_LIBRO')).toThrow(/no es accesible/);
    expect(env.sheets.calls.createSpreadsheet).toBe(0);
  });

  it('los libros aprovisionados quedan operativos para el motor', () => {
    for (const service of ['API_CORE', 'API_LIBRO', 'API_MATERIAL'] as const) {
      for (const report of bootstrapService(env, service)) {
        const book = env.schema.books[report.book]!;
        if (!book.tables._meta) continue;
        const hb = new HeadlessBook(book, report.spreadsheetId, env, env.schema.engine);
        const table = Object.values(book.tables).find((t) => t.kind === 'data')!;
        const r = hb.mutate([{ table: table.name, op: 'upsert', id: `${table.idPrefix}prueba`, expectedRev: 0, data: { nota: 'ok' } }], { userId: 'system' });
        expect(r.rev).toBe(1);
        expect(hb.sync({ sinceRev: 0, tables: [table.name] }).changes[table.name]?.upserts).toHaveLength(1);
      }
    }
  });
});
