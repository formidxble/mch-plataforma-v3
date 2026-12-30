/**
 * Libro `.xlsx` mínimo, sin dependencias: un ZIP sin compresión con una hoja por tabla y celdas de texto o número.
 * Sirve para «Descargar base unificada» en Datos y nóminas (respaldo legible en Excel o Google Sheets).
 */

export type Cell = string | number | boolean | null | undefined;
/** Formatos fijos para las planillas que se completan a mano (p. ej. el formato PIE). */
const ESTILOS = ['titulo', 'nota', 'cabeza', 'calculado', 'entrada', 'dato'] as const;
export type Estilo = (typeof ESTILOS)[number];
/** Celda con formato y, si se quiere, fórmula (`v` es su resultado ya calculado). */
export interface CeldaConEstilo {
  v?: string | number;
  f?: string;
  s?: Estilo;
}
export interface Sheet {
  name: string;
  rows: (Cell | CeldaConEstilo)[][];
  /** Anchos de columna; si faltan, se estiman desde el contenido. */
  anchos?: number[];
  /** Columnas ocultas (desde 0). */
  ocultas?: number[];
  /** Filas y columnas fijas; por defecto, la primera fila. */
  fijar?: { filas: number; columnas: number };
  /** Reglas de ingreso: un número entre 0 y `max`, o una lista de sugerencias (admite otros textos). */
  reglas?: { rango: string; max?: number; lista?: string[] }[];
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** ZIP «stored» (método 0) con nombres UTF-8. */
export function zipStored(files: { name: string; data: Uint8Array }[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true);
    head.setUint16(8, 0, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, f.data.length, true);
    head.setUint32(22, f.data.length, true);
    head.setUint16(26, name.length, true);
    local.push(new Uint8Array(head.buffer), name, f.data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, f.data.length, true);
    cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const parts = [...local, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Texto apto para XML: sin caracteres de control y con `& < > "` escapados. */
export function xmlText(v: string): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Nombre de hoja válido para Excel (máx. 31 caracteres, sin `[]:*?/\`) y único dentro del libro. */
export function sheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Hoja').slice(0, 31);
  let out = base;
  for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
  used.add(out.toLowerCase());
  return out;
}

export function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Anchos de columna estimados desde el contenido (mín. 10, máx. 60). */
export function colWidths(rows: Cell[][]): number[] {
  const maxCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols === 0) return [];
  const widths: number[] = [];
  for (let c = 0; c < maxCols; c++) {
    let maxLen = 0;
    for (let r = 0; r < rows.length; r++) {
      const v = rows[r]?.[c];
      if (v === null || v === undefined || v === '') continue;
      const text = typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v);
      const rawLen = text.split(/\r?\n/).reduce((m, line) => Math.max(m, line.length), 0);
      const len = r === 0 ? Math.ceil(rawLen * 1.1) : rawLen;
      if (len > maxLen) maxLen = len;
    }
    widths.push(Math.min(60, Math.max(10, Math.round((maxLen + 3) * 10) / 10)));
  }
  return widths;
}

const esEstilo = (v: Cell | CeldaConEstilo): v is CeldaConEstilo => typeof v === 'object' && v !== null;

function reglaXml(r: NonNullable<Sheet['reglas']>[number]): string {
  if (r.lista) return `<dataValidation type="list" allowBlank="1" showErrorMessage="0" sqref="${r.rango}"><formula1>${xmlText(`"${r.lista.join(',')}"`)}</formula1></dataValidation>`;
  const max = r.max ?? 44;
  return `<dataValidation type="decimal" operator="between" allowBlank="1" showErrorMessage="1" errorTitle="Horas" error="Escriba un número entre 0 y ${max}." sqref="${r.rango}"><formula1>0</formula1><formula2>${max}</formula2></dataValidation>`;
}

function sheetXml(sheet: Sheet): string {
  const { rows, fijar = { filas: 1, columnas: 0 }, reglas = [] } = sheet;
  const widths = sheet.anchos ?? colWidths(rows.map((r) => r.map((c) => (esEstilo(c) ? c.v : c))));
  const ocultas = new Set(sheet.ocultas);
  const pane = `<pane${fijar.columnas ? ` xSplit="${fijar.columnas}"` : ''} ySplit="${fijar.filas}" topLeftCell="${colName(fijar.columnas)}${fijar.filas + 1}" activePane="${fijar.columnas ? 'bottomRight' : 'bottomLeft'}" state="frozen"/>`;
  const colsXml = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}"${ocultas.has(i) ? ' hidden="1"' : ''} customWidth="1"/>`).join('')}</cols>` : '';
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((celda, c) => {
          const estilo = esEstilo(celda) && celda.s ? ESTILOS.indexOf(celda.s) + 2 : 0;
          if (esEstilo(celda)) {
            const { v } = celda;
            const at = `r="${colName(c)}${r + 1}"${estilo ? ` s="${estilo}"` : ''}`;
            if (celda.f) return `<c ${at}><f>${xmlText(celda.f)}</f><v>${Number(v) || 0}</v></c>`;
            if (v === undefined || v === '') return estilo ? `<c ${at}/>` : '';
            return typeof v === 'number' ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xmlText(v)}</t></is></c>`;
          }
          const v = celda;
          if (v === null || v === undefined || v === '') return '';
          const ref = `${colName(c)}${r + 1}`;
          if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
          const text = typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v).slice(0, 32767);
          return `<c r="${ref}" t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlText(text)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>${colsXml}<sheetData>${body}</sheetData>${reglas.length ? `<dataValidations count="${reglas.length}">${reglas.map(reglaXml).join('')}</dataValidations>` : ''}</worksheet>`;
}

/** Formatos de celda, en el orden de `ESTILOS` (después de los dos básicos). */
const XF_ESTILOS = [
  { font: 2, fill: 0, border: 0, centro: false },
  { font: 3, fill: 0, border: 0, centro: false },
  { font: 1, fill: 2, border: 1, centro: true },
  { font: 1, fill: 3, border: 1, centro: true },
  { font: 0, fill: 4, border: 1, centro: true },
  { font: 0, fill: 0, border: 1, centro: false },
]
  .map((x) => `<xf numFmtId="0" fontId="${x.font}" fillId="${x.fill}" borderId="${x.border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${x.centro ? '<alignment horizontal="center" vertical="center" wrapText="1"/>' : ''}</xf>`)
  .join('');

/** Arma el `.xlsx` (bytes) con las hojas dadas, en orden. */
export function buildXlsx(sheets: Sheet[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const used = new Set<string>();
  const names = sheets.map((s) => sheetName(s.name, used));
  const ns = 'http://schemas.openxmlformats.org';
  const files: { name: string; data: string }[] = [
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlText(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: 'xl/styles.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="13"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF555555"/><name val="Calibri"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${['FFD9E2F3', 'FFEDEDED', 'FFFFF9E5'].map((c) => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`).join('')}</fills><borders count="2"><border/><border>${['left', 'right', 'top', 'bottom'].map((l) => `<${l} style="thin"><color rgb="FFBFBFBF"/></${l}>`).join('')}</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>${XF_ESTILOS}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ];
  return zipStored(files.map((f) => ({ name: f.name, data: enc.encode(f.data) })));
}

/** Filas de una tabla: encabezado con `id` primero y el resto de los campos en orden de aparición. */
export function tableRows(records: Record<string, unknown>[]): Cell[][] {
  const cols: string[] = ['id'];
  for (const r of records) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  const cell = (v: unknown): Cell => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : (v as Cell));
  return [cols, ...records.map((r) => cols.map((c) => cell(r[c])))];
}
