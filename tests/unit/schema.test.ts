import { describe, expect, it } from 'vitest';
import { columnLetter, parseRowSpan, quoteSheet } from '../../backends/shared/a1';
import { bookPropertyKey, findTableBook, loadSchema, SYSTEM_COLUMNS } from '../../backends/shared/schema';
import rawSchema from '../../schemas/headless-tables.json';

describe('schemas/headless-tables.json', () => {
  const schema = loadSchema();

  it('toda tabla de datos tiene columnas de sistema, prefijo de ID y payload fragmentable', () => {
    for (const book of Object.values(schema.books)) {
      for (const t of Object.values(book.tables)) {
        if (t.kind !== 'data') continue;
        for (const c of SYSTEM_COLUMNS) expect(t.indexColumns, `${t.name}.${c}`).toContain(c);
        expect(t.idPrefix).toMatch(/^[a-z]+_$/);
        expect(t.payloadColumns).toEqual(['payload_0', 'payload_1', 'payload_2', 'payload_3']);
      }
    }
  });

  it('mantiene los prefijos y el orden físico del historial en DB_MATERIAL', () => {
    const tables = schema.books.DB_MATERIAL!.tables;
    for (const [name, prefix, fields] of [
      ['plan_history', 'plh_', ['anio', 'curso', 'asignatura', 'unidad', 'tipo', 'origen', 'estado']],
      ['plan_history_detail', 'phd_', ['anio']],
      ['plan_expectations', 'pxp_', ['anio', 'curso', 'asignatura']],
      ['material_reports', 'rpt_', ['kind', 'anio', 'periodo', 'curso', 'asignatura', 'letra']],
    ] as const) {
      expect(tables[name]).toMatchObject({
        idPrefix: prefix, indexColumns: ['id', 'rev', ...fields, 'updated_at', 'updated_by', 'deleted_at', 'schema_v'],
      });
    }
  });

  it('los nombres de tabla son únicos entre libros', () => {
    expect(findTableBook(schema, 'student_events')?.key).toBe('DB_LIBRO');
    expect(findTableBook(schema, 'users')?.key).toBe('DB_CORE');
    expect(findTableBook(schema, '_meta')).toBeUndefined();
  });

  it('resuelve propiedades por año sin IDs en el código', () => {
    expect(bookPropertyKey(schema.books.DB_LIBRO!, 2026)).toBe('DB_LIBRO_2026_ID');
    expect(bookPropertyKey(schema.books.DB_CORE!)).toBe('DB_CORE_ID');
    expect(() => bookPropertyKey(schema.books.DB_LIBRO!)).toThrow();
  });

  it('rechaza esquemas inválidos', () => {
    const clone = JSON.parse(JSON.stringify(rawSchema));
    clone.books.DB_MATERIAL.tables.materials.indexColumns = ['id', 'rev'];
    expect(() => loadSchema(clone)).toThrow(/columna de sistema/);
    const dup = JSON.parse(JSON.stringify(rawSchema));
    dup.books.DB_MATERIAL.tables.users = dup.books.DB_CORE.tables.users;
    expect(() => loadSchema(dup)).toThrow(/repetida/);
  });
});

describe('notación A1', () => {
  it('columnas, comillas y rangos de append', () => {
    expect([0, 25, 26, 701, 702].map(columnLetter)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
    expect(quoteSheet("hoja d'prueba")).toBe("'hoja d''prueba'");
    expect(parseRowSpan('users!A7:N9')).toEqual({ startRow: 7, endRow: 9 });
    expect(parseRowSpan("'mi hoja'!A7:N7")).toEqual({ startRow: 7, endRow: 7 });
    expect(parseRowSpan('audit_log!A12')).toEqual({ startRow: 12, endRow: 12 });
  });
});
