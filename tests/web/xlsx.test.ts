import { describe, expect, it } from 'vitest';
import { buildXlsx, colWidths, crc32, sheetName, tableRows, xmlText, zipStored } from '../../apps/web/src/lib/xlsx';
import { planDeXlsx } from '../../apps/web/src/modules/dotacion/importXlsx';

/** Lee las entradas de un ZIP «stored» por su directorio central. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(dv.getUint32(end, true)).toBe(0x06054b50);
  const count = dv.getUint16(end + 10, true);
  let at = dv.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(dv.getUint32(at, true)).toBe(0x02014b50);
    const crc = dv.getUint32(at + 16, true);
    const size = dv.getUint32(at + 24, true);
    const nameLen = dv.getUint16(at + 28, true);
    const off = dv.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    expect(dv.getUint32(off, true)).toBe(0x04034b50);
    const localName = dv.getUint16(off + 26, true);
    const data = bytes.subarray(off + 30 + localName, off + 30 + localName + size);
    expect(crc32(data)).toBe(crc);
    out.set(name, dec.decode(data));
    at += 46 + nameLen;
  }
  return out;
}

describe('xlsx mínimo (Descargar base unificada)', () => {
  it('crc32 coincide con el valor de referencia', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('el ZIP lista cada archivo con su CRC y su contenido', () => {
    const files = unzip(zipStored([{ name: 'a.txt', data: new TextEncoder().encode('hola') }, { name: 'ñ/b.xml', data: new TextEncoder().encode('<x/>') }]));
    expect([...files.keys()]).toEqual(['a.txt', 'ñ/b.xml']);
    expect(files.get('a.txt')).toBe('hola');
  });

  it('arma el libro con una hoja por tabla, encabezado e inline strings escapados', () => {
    const rows = tableRows([
      { id: 'crs_1', name: '1° Básico <A> & B', orden: 1, tags: ['x'] },
      { id: 'crs_2', ciclo: 'Primer ciclo' },
    ]);
    expect(rows[0]).toEqual(['id', 'name', 'orden', 'tags', 'ciclo']);
    expect(rows[1]).toEqual(['crs_1', '1° Básico <A> & B', 1, '["x"]', '']);
    const files = unzip(buildXlsx([{ name: 'LEEME', rows: [['Respaldo']] }, { name: 'courses', rows }]));
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="courses" sheetId="2" r:id="rId2"/>');
    const sheet = files.get('xl/worksheets/sheet2.xml')!;
    expect(sheet).toContain('1° Básico &lt;A&gt; &amp; B');
    expect(sheet).toContain('<c r="C2"><v>1</v></c>');
    expect(files.get('[Content_Types].xml')).toContain('/xl/worksheets/sheet2.xml');
  });

  it('nombres de hoja válidos y únicos', () => {
    const used = new Set<string>();
    expect(sheetName('a/b:c', used)).toBe('a b c');
    expect(sheetName('a b c', used)).toBe('a b c 2');
    expect(sheetName('x'.repeat(40), used)).toHaveLength(31);
    expect(xmlText('a\u0001b"')).toBe('ab&quot;');
  });

  it('calcula anchos <cols> entre 10 y 60 antes de <sheetData> y soporta multilínea', () => {
    const rows = [
      ['ID', 'Descripción larga', 'Multilínea', 'Enorme'],
      ['1', 'Texto de ejemplo mediano', 'línea corta\nlínea bastante más larga', 'x'.repeat(90)],
    ];
    const widths = colWidths(rows);
    expect(widths[0]).toBe(10);
    expect(widths[1]).toBe(27);
    expect(widths[2]).toBe(27);
    expect(widths[3]).toBe(60);
    const xml = unzip(buildXlsx([{ name: 'Datos', rows }])).get('xl/worksheets/sheet1.xml')!;
    const colsPos = xml.indexOf('<cols>');
    const dataPos = xml.indexOf('<sheetData>');
    expect(colsPos).toBeGreaterThan(0);
    expect(colsPos).toBeLessThan(dataPos);
    expect(xml).toContain('<col min="1" max="1" width="10" customWidth="1"/>');
    expect(xml).toContain('<col min="4" max="4" width="60" customWidth="1"/>');
  });

  it('lee un .xlsx limpio multi-hoja y hoja única con solo valores planos', async () => {
    const bytes = buildXlsx([
      { name: 'LEEME', rows: [['Solo lectura']] },
      { name: 'Docentes', rows: [['id', 'anio', 'nombre', 'vacante'], ['stt_1', 2027, 'Ana Prueba', false]] },
      { name: 'Asignaciones', rows: [['id', 'anio', 'asignatura', 'horas'], ['sta_1', 2027, 'len', 6]] },
    ]);
    const dot = await planDeXlsx(bytes, ['staffing_config', 'staffing_teachers', 'staffing_assignments'], 'staffing_teachers');
    expect(dot.errors).toEqual([]);
    expect(dot.parts.map((p) => p.table)).toEqual(['staffing_teachers', 'staffing_assignments']);
    expect(dot.parts[0]!.records[0]).toEqual({ id: 'stt_1', anio: 2027, nombre: 'Ana Prueba', vacante: false });

    const sesBytes = buildXlsx([
      { name: 'Hoja1', rows: [['id', 'anio', 'unidad', 'dia', 'p', 'len', 'fijo'], ['sts_1', '2027', 'A:sta_1', '1', '0', '2', 'si']] },
    ]);
    const ses = await planDeXlsx(sesBytes, ['staffing_sessions'], 'staffing_sessions');
    expect(ses.errors).toEqual([]);
    expect(ses.parts[0]!.records[0]).toEqual({ id: 'sts_1', anio: 2027, unidad: 'A:sta_1', dia: 1, p: 0, len: 2, fijo: true });

    const malo = await planDeXlsx(new TextEncoder().encode('no es zip') as Uint8Array<ArrayBuffer>, ['staffing_sessions'], 'staffing_sessions');
    expect(malo.parts).toEqual([]);
    expect(malo.errors[0]).toContain('no es un Excel');
  });
});
