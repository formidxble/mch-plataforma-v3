import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '../../backends/shared/errors';
import { chunkString, HeadlessBook, RECENT_MAX_BATCHES, RECENT_MAX_ROWS, type HeadlessRecord, type MutateOp } from '../../backends/shared/sheets_engine';
import { createSimEnv, openBook, type SimEnv } from './simulator';

const ADMIN = { userId: 'usr_admin' };

function sevData(extra: Record<string, unknown> = {}) {
  return {
    student_id: 'stu_0001',
    course_id: 'crs_1a',
    date: '2026-03-12',
    area: 'enfermeria',
    kind: 'atencion',
    confidentiality: 'normal',
    status: 'abierto',
    author_id: 'usr_admin',
    summary: 'Atención de prueba',
    details: { motivo: 'Dolor de cabeza', intervencion: 'Reposo' },
    ...extra,
  };
}

function upsert(id: string, expectedRev: number, extra: Record<string, unknown> = {}, table = 'student_events'): MutateOp {
  return { table, op: 'upsert', id, expectedRev, data: sevData(extra) };
}

function expectApiError(fn: () => unknown, code: string): ApiError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe(code);
    return err as ApiError;
  }
  throw new Error(`Se esperaba ApiError ${code}`);
}

let env: SimEnv;
let book: HeadlessBook;

beforeEach(() => {
  env = createSimEnv();
  book = openBook(env, 'DB_LIBRO', 'API_LIBRO');
  env.sheets.resetCounters();
});

describe('mutate + sync: ida y vuelta', () => {
  it('crea un registro con rev monotónico y lo devuelve en sync completo', () => {
    const r1 = book.mutate([upsert('sev_a', 0)], ADMIN);
    expect(r1.rev).toBe(1);
    expect(r1.results[0]).toMatchObject({ id: 'sev_a', status: 'applied', rev: 1 });

    const r2 = book.mutate([upsert('sev_b', 0)], ADMIN);
    expect(r2.rev).toBe(2);

    const sync = book.sync({ sinceRev: 0, tables: ['student_events'] });
    expect(sync).toMatchObject({ unchanged: false, full: true, rev: 2 });
    const rec = sync.changes.student_events?.upserts.find((r) => r.id === 'sev_a');
    expect(rec).toMatchObject({
      id: 'sev_a',
      rev: 1,
      student_id: 'stu_0001',
      area: 'enfermeria',
      summary: 'Atención de prueba',
      details: { motivo: 'Dolor de cabeza', intervencion: 'Reposo' },
      updated_by: 'usr_admin',
      updated_at: env.clock.now(),
      deleted_at: '',
      schema_v: 1,
    });
  });

  it('el registro devuelto por mutate es idéntico al que entrega sync', () => {
    const r = book.mutate([upsert('sev_a', 0, { flags: { seguro_escolar: true } })], ADMIN);
    const sync = book.sync({ sinceRev: 0, tables: ['student_events'] });
    expect(sync.changes.student_events?.upserts[0]).toEqual(r.results[0]?.record);
  });

  it('guarda columnas índice planas y el resto en payload JSON minificado', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    const rows = env.sheets.dump(book.spreadsheetId, 'student_events');
    const header = rows[0] as string[];
    const row = rows[1] as unknown[];
    expect(row[header.indexOf('area')]).toBe('enfermeria');
    expect(row[header.indexOf('rev')]).toBe(1);
    const payload = JSON.parse(String(row[header.indexOf('payload_0')]));
    expect(payload).toEqual({ summary: 'Atención de prueba', details: { motivo: 'Dolor de cabeza', intervencion: 'Reposo' } });
    expect(payload).not.toHaveProperty('area');
  });

  it('upsert reemplaza el registro completo (no mezcla campos antiguos)', () => {
    book.mutate([upsert('sev_a', 0, { extra_viejo: 'x' })], ADMIN);
    const r = book.mutate([upsert('sev_a', 1, { summary: 'Nuevo' })], ADMIN);
    expect(r.results[0]?.record).toMatchObject({ summary: 'Nuevo', rev: 2 });
    expect(r.results[0]?.record).not.toHaveProperty('extra_viejo');
  });

  it('ignora campos de sistema enviados por el cliente', () => {
    const r = book.mutate([upsert('sev_a', 0, { rev: 999, updated_by: 'usr_falso', deleted_at: 5 })], ADMIN);
    expect(r.results[0]?.record).toMatchObject({ rev: 1, updated_by: 'usr_admin', deleted_at: '' });
  });

  it('escribe texto con apariencia de fórmula como texto (RAW, sin inyección)', () => {
    book.mutate([upsert('sev_a', 0, { status: '=IMPORTXML("http://x")', summary: '+cmd|calc' })], ADMIN);
    const rec = book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts[0];
    expect(rec?.status).toBe('=IMPORTXML("http://x")');
    expect(rec?.summary).toBe('+cmd|calc');
  });

  it('un lote multi-tabla usa 1 batchUpdate y 1 append por tabla con altas', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    env.sheets.resetCounters();
    const r = book.mutate(
      [
        upsert('sev_a', 1, { summary: 'editado' }),
        upsert('sev_b', 0),
        { table: 'agreements', op: 'upsert', id: 'agr_1', expectedRev: 0, data: { scope_type: 'student', scope_id: 'stu_0001', due_date: '2026-03-20', text: 'Revisar' } },
      ],
      ADMIN,
    );
    expect(r.rev).toBe(2);
    expect(env.sheets.calls.batchUpdate).toBe(1);
    expect(env.sheets.calls.append).toBe(2);
    expect(r.results.every((x) => x.rev === 2)).toBe(true);
  });
});

describe('control optimista expectedRev → CONFLICT (409)', () => {
  it('rechaza un expectedRev desactualizado y aborta el lote completo sin escribir', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    book.mutate([upsert('sev_a', 1, { summary: 'v2' })], ADMIN);
    env.sheets.resetCounters();

    const err = expectApiError(() => book.mutate([upsert('sev_new', 0), upsert('sev_a', 1, { summary: 'pisaría v2' })], ADMIN), 'CONFLICT');
    expect(err.details).toMatchObject({ id: 'sev_a', serverRev: 2 });
    expect(env.sheets.calls.batchUpdate).toBe(0);
    expect(env.sheets.calls.append).toBe(0);

    const sync = book.sync({ sinceRev: 0, tables: ['student_events'] });
    expect(sync.rev).toBe(2);
    expect(sync.changes.student_events?.upserts.map((r) => r.id)).toEqual(['sev_a']);
    expect(sync.changes.student_events?.upserts[0]?.summary).toBe('v2');
  });

  it('dos usuarios editan el mismo registro: el segundo recibe CONFLICT', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    const seenRev = book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts[0]?.rev as number;

    book.mutate([upsert('sev_a', seenRev, { summary: 'usuario A' })], { userId: 'usr_a' });
    const err = expectApiError(() => book.mutate([upsert('sev_a', seenRev, { summary: 'usuario B' })], { userId: 'usr_b' }), 'CONFLICT');
    expect(err.details?.serverRev).toBe(2);
  });

  it('alta con expectedRev 0 sobre un ID existente → CONFLICT', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    expectApiError(() => book.mutate([upsert('sev_a', 0)], ADMIN), 'CONFLICT');
  });

  it('edición de un ID inexistente → CONFLICT con serverRev 0', () => {
    const err = expectApiError(() => book.mutate([upsert('sev_fantasma', 3)], ADMIN), 'CONFLICT');
    expect(err.details?.serverRev).toBe(0);
  });

  it('informa todos los conflictos del lote', () => {
    book.mutate([upsert('sev_a', 0), upsert('sev_b', 0)], ADMIN);
    const err = expectApiError(() => book.mutate([upsert('sev_a', 7), upsert('sev_b', 9)], ADMIN), 'CONFLICT');
    expect((err.details?.conflicts as unknown[]).length).toBe(2);
  });
});

describe('soft-delete con deleted_at (tombstones)', () => {
  it('marca deleted_at sin eliminar la fila y lo informa en deletes del delta', () => {
    book.mutate([upsert('sev_a', 0), upsert('sev_b', 0)], ADMIN);
    env.clock.advance(1000);
    const del = book.mutate([{ table: 'student_events', op: 'delete', id: 'sev_a', expectedRev: 1 }], ADMIN);
    expect(del.rev).toBe(2);

    const rows = env.sheets.dump(book.spreadsheetId, 'student_events');
    expect(rows.length).toBe(3); // encabezado + 2 filas: nada se borró físicamente
    const header = rows[0] as string[];
    const rowA = rows.find((r) => r[0] === 'sev_a') as unknown[];
    expect(rowA[header.indexOf('deleted_at')]).toBe(env.clock.now());
    expect(rowA[header.indexOf('payload_0')]).not.toBe(''); // el contenido se conserva para auditoría

    const delta = book.sync({ sinceRev: 1, tables: ['student_events'] });
    expect(delta.changes.student_events).toEqual({ upserts: [], deletes: ['sev_a'] });

    const full = book.sync({ sinceRev: 0, tables: ['student_events'] });
    expect(full.changes.student_events?.upserts.map((r) => r.id)).toEqual(['sev_b']);
    expect(full.changes.student_events?.deletes).toEqual([]);
  });

  it('eliminar algo ya eliminado es idempotente (noop, sin escribir)', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    book.mutate([{ table: 'student_events', op: 'delete', id: 'sev_a', expectedRev: 1 }], ADMIN);
    env.sheets.resetCounters();
    const r = book.mutate([{ table: 'student_events', op: 'delete', id: 'sev_a', expectedRev: 2 }], ADMIN);
    expect(r).toEqual({ rev: 2, results: [{ table: 'student_events', id: 'sev_a', op: 'delete', status: 'noop', rev: 2 }] });
    expect(env.sheets.calls.batchUpdate + env.sheets.calls.append).toBe(0);
  });

  it('un registro eliminado puede restaurarse con upsert y su rev vigente', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    book.mutate([{ table: 'student_events', op: 'delete', id: 'sev_a', expectedRev: 1 }], ADMIN);
    const r = book.mutate([upsert('sev_a', 2)], ADMIN);
    expect(r.results[0]?.record).toMatchObject({ deleted_at: '', rev: 3 });
  });

  it('eliminar exige expectedRev > 0', () => {
    expectApiError(() => book.mutate([{ table: 'student_events', op: 'delete', id: 'sev_a', expectedRev: 0 }], ADMIN), 'VALIDATION_ERROR');
  });
});

describe('delta sync(sinceRev) y CacheService', () => {
  it('sinceRev === globalRev responde unchanged sin tocar Google Sheets', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    env.sheets.resetCounters();
    expect(book.sync({ sinceRev: 1, tables: ['student_events'] })).toEqual({ unchanged: true, full: false, rev: 1, changes: {} });
    expect(env.sheets.totalCalls()).toBe(0);
  });

  it('el delta solo trae filas con rev > sinceRev', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    book.mutate([upsert('sev_b', 0)], ADMIN);
    book.mutate([upsert('sev_a', 1, { summary: 'editado' })], ADMIN);
    const delta = book.sync({ sinceRev: 2, tables: ['student_events'] });
    expect(delta.full).toBe(false);
    expect(delta.rev).toBe(3);
    expect(delta.changes.student_events?.upserts.map((r) => r.id)).toEqual(['sev_a']);
  });

  it('solo lee las tablas cuyo table_rev cambió (1 batchGet)', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    book.mutate([{ table: 'agreements', op: 'upsert', id: 'agr_1', expectedRev: 0, data: { scope_type: 'course', text: 'x' } }], ADMIN);
    env.sheets.resetCounters();
    const delta = book.sync({ sinceRev: 1, tables: ['student_events', 'agreements', 'course_events'] });
    expect(env.sheets.calls.batchGet).toBe(1);
    expect(env.sheets.batchGetLog[0]).toEqual(["'agreements'!A1:P1", "'agreements'!A2:P2"]);
    expect(Object.keys(delta.changes)).toEqual(['agreements']);
  });

  it('agrupa filas contiguas, deduplica revisiones y respeta bajas y visibilidad', () => {
    book.mutate(['a', 'b', 'c', 'd', 'e'].map(id => upsert('sev_' + id, 0)), ADMIN);
    book.mutate([upsert('sev_a', 1), upsert('sev_b', 1)], ADMIN);
    book.mutate([upsert('sev_a', 2), { table: 'student_events', id: 'sev_e', op: 'delete', expectedRev: 1 }], ADMIN);
    env.sheets.resetCounters();
    const delta = book.sync({ tables: ['student_events'], sinceRev: 1, filter: (_, r) => r.id === 'sev_b' ? null : r });
    expect(env.sheets.batchGetLog).toEqual([["'student_events'!A1:R1", "'student_events'!A2:R3", "'student_events'!A6:R6"]]);
    expect(delta.changes.student_events?.upserts.map(r => [r.id, r.rev])).toEqual([['sev_a', 3]]);
    expect(delta.changes.student_events?.deletes).toEqual(['sev_b', 'sev_e']);
  });

  it('si no hay historial continuo o expira la caché, conserva todos los cambios', () => {
    const bulk = RECENT_MAX_ROWS + 1;
    book.mutate([upsert('sev_a', 0)], ADMIN);
    book.mutate(Array.from({ length: bulk }, (_, i) => upsert('sev_' + i, 0)), ADMIN);
    book.mutate([upsert('sev_a', 1)], ADMIN);
    for (const cold of [false, true]) {
      if (cold) book.invalidateCache();
      env.sheets.resetCounters();
      const delta = book.sync({ tables: ['student_events'], sinceRev: 1 });
      expect(delta.changes.student_events?.upserts).toHaveLength(bulk + 1);
      expect(env.sheets.batchGetLog.flat()).toContain("'student_events'");
    }
  });

  it('si una fila cambió de posición descarta las lecturas parciales', () => {
    book.mutate([upsert('sev_a', 0), upsert('sev_b', 0)], ADMIN);
    book.mutate([upsert('sev_b', 1)], ADMIN);
    env.sheets.poke(book.spreadsheetId, 'student_events', 3, 1, 'sev_c');
    env.sheets.resetCounters();
    const delta = book.sync({ tables: ['student_events'], sinceRev: 1 });
    expect(env.sheets.batchGetLog[1]).toEqual(["'student_events'"]);
    expect(delta.changes.student_events?.upserts.map(r => r.id)).toEqual(['sev_c']);
  });

  it('combina varias tablas en una llamada y mantiene el resultado al vaciar la caché', () => {
    book.mutate([upsert('sev_a', 0), upsert('sev_b', 0)], ADMIN);
    book.mutate([upsert('sev_b', 1), { table: 'agreements', op: 'upsert', id: 'agr_1', expectedRev: 0, data: { text: 'x' } }], ADMIN);
    book.mutate([upsert('sev_b', 2, { summary: 'último' })], ADMIN);
    env.sheets.resetCounters();
    const req = { tables: ['agreements', 'student_events'], sinceRev: 1 };
    const delta = book.sync(req);
    expect(env.sheets.batchGetLog).toEqual([["'agreements'!A1:P1", "'agreements'!A2:P2", "'student_events'!A1:R1", "'student_events'!A3:R3"]]);
    book.invalidateCache();
    expect(book.sync(req)).toEqual(delta);
  });

  it('no omite cambios anteriores a la ventana de revisiones recientes', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    const total = RECENT_MAX_BATCHES + 1;
    for (let i = 0; i < total; i++) book.mutate([upsert('sev_' + i, 0)], ADMIN);
    env.sheets.resetCounters();
    expect(book.sync({ sinceRev: 1, tables: ['student_events'] }).changes.student_events?.upserts).toHaveLength(total);
    expect(env.sheets.batchGetLog).toEqual([["'student_events'"]]);
  });

  it('si las tablas pedidas no cambiaron, responde unchanged con el rev nuevo', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    book.mutate([{ table: 'agreements', op: 'upsert', id: 'agr_1', expectedRev: 0, data: { text: 'x' } }], ADMIN);
    env.sheets.resetCounters();
    expect(book.sync({ sinceRev: 1, tables: ['student_events'] })).toEqual({ unchanged: true, full: false, rev: 2, changes: {} });
    expect(env.sheets.totalCalls()).toBe(0);
  });

  it('un cliente adelantado (sinceRev > globalRev) recibe carga completa', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    const res = book.sync({ sinceRev: 50, tables: ['student_events'] });
    expect(res.full).toBe(true);
    expect(res.changes.student_events?.upserts).toHaveLength(1);
  });

  it('sin caché, relee _meta de la hoja y vuelve a cachearlo', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    env.cache.clear();
    env.sheets.resetCounters();
    expect(book.sync({ sinceRev: 1, tables: ['student_events'] }).unchanged).toBe(true);
    expect(env.sheets.calls.batchGet).toBe(1);
    env.sheets.resetCounters();
    book.sync({ sinceRev: 1, tables: ['student_events'] });
    expect(env.sheets.totalCalls()).toBe(0);
  });

  it('aplica el filtro de servidor (RBAC/confidencialidad) antes de responder', () => {
    book.mutate([upsert('sev_a', 0), upsert('sev_b', 0, { confidentiality: 'restricted', kind: 'protocolo' })], ADMIN);
    const res = book.sync({
      sinceRev: 0,
      tables: ['student_events'],
      filter: (_t, r) => (r.confidentiality === 'restricted' ? null : r),
    });
    expect(res.changes.student_events?.upserts.map((r) => r.id)).toEqual(['sev_a']);
  });

  it('delta: un registro que deja de ser visible llega como eliminado', () => {
    const r1 = book.mutate([upsert('sev_a', 0)], ADMIN);
    const hide = (_t: string, r: HeadlessRecord) => (r.confidentiality === 'restricted' ? null : r);
    book.mutate([upsert('sev_a', 1, { confidentiality: 'restricted' })], ADMIN);
    const res = book.sync({ sinceRev: r1.rev, tables: ['student_events'], filter: hide });
    expect(res.changes.student_events).toEqual({ upserts: [], deletes: ['sev_a'] });
  });

  it('la segunda mutación reutiliza el índice id→fila en caché (lectura mínima)', () => {
    book.mutate([upsert('sev_a', 0), upsert('sev_b', 0)], ADMIN);
    env.sheets.resetCounters();
    book.mutate([upsert('sev_b', 1, { summary: 'editado' })], ADMIN);
    expect(env.sheets.calls.batchGet).toBe(1);
    expect(env.sheets.batchGetLog[0]).toEqual(["'_meta'", "'student_events'!A3:M3"]);
  });

  it('si la caché expulsa el índice, se reconstruye leyendo solo id, rev y deleted_at', () => {
    book.mutate([upsert('sev_a', 0), upsert('sev_b', 0)], ADMIN);
    env.cache.evict((k) => k.includes(':idx:'));
    env.sheets.resetCounters();
    const r = book.mutate([upsert('sev_b', 1, { summary: 'editado' })], ADMIN);
    expect(r.rev).toBe(2);
    expect(env.sheets.batchGetLog[1]).toEqual(["'student_events'!A:A", "'student_events'!B:B", "'student_events'!M:M"]);
  });

  it('detecta un índice en caché que apunta a la fila equivocada y lo reconstruye', () => {
    book.mutate([upsert('sev_a', 0), upsert('sev_b', 0)], ADMIN);
    // Corrompe la caché: sev_b apunta a la fila de sev_a.
    const key = env.cache.keys().find((k) => k.endsWith(':student_events') && k.includes(':idx:')) as string;
    const header = JSON.parse(env.cache.get(key) as string);
    const fragKey = `${key}#0`;
    const [v, json] = (env.cache.get(fragKey) as string).split(/\|(.*)/s) as [string, string];
    const idx = JSON.parse(json);
    idx.ids.sev_b = idx.ids.sev_a;
    const newJson = JSON.stringify(idx);
    env.cache.put(fragKey, `${v}|${newJson}`, 3600);
    env.cache.put(key, JSON.stringify({ ...header, len: newJson.length }), 3600);

    const r = book.mutate([upsert('sev_b', 1, { summary: 'correcto' })], ADMIN);
    expect(r.rev).toBe(2);
    const recs = book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts ?? [];
    expect(recs.find((x) => x.id === 'sev_a')?.summary).toBe('Atención de prueba');
    expect(recs.find((x) => x.id === 'sev_b')?.summary).toBe('correcto');
  });

  it('un índice obsoleto que apunta fuera de la grilla no rompe la mutación', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    const key = env.cache.keys().find((k) => k.endsWith(':student_events') && k.includes(':idx:')) as string;
    const fragKey = `${key}#0`;
    const [v, json] = (env.cache.get(fragKey) as string).split(/\|(.*)/s) as [string, string];
    const idx = JSON.parse(json);
    idx.ids.sev_a = 999;
    const newJson = JSON.stringify(idx);
    env.cache.put(fragKey, `${v}|${newJson}`, 3600);
    env.cache.put(key, JSON.stringify({ ...JSON.parse(env.cache.get(key) as string), len: newJson.length }), 3600);

    expect(book.mutate([upsert('sev_a', 1, { summary: 'ok' })], ADMIN).rev).toBe(2);
  });

  it('fragmenta índices grandes (> 80 KB) en varias claves de caché', () => {
    const ops = Array.from({ length: 400 }, (_, i) => upsert(`sev_${'x'.repeat(100)}${i}`, 0));
    book.mutate(ops, ADMIN);
    const ops2 = Array.from({ length: 400 }, (_, i) => upsert(`sev_${'y'.repeat(100)}${i}`, 0));
    book.mutate(ops2, ADMIN);
    const fragments = env.cache.keys().filter((k) => k.includes(':idx:') && k.includes('student_events#'));
    expect(fragments.length).toBeGreaterThan(1);
    env.sheets.resetCounters();
    book.mutate([upsert(`sev_${'y'.repeat(100)}5`, 2, { summary: 'editado' })], ADMIN);
    expect(env.sheets.calls.batchGet).toBe(1); // índice recuperado desde la caché fragmentada
  });
});

describe('chunking de payload > 45.000 caracteres', () => {
  it('divide en payload_0..N y reconstruye el registro', () => {
    const largo = 'á'.repeat(100_000);
    book.mutate([upsert('sev_a', 0, { summary: largo })], ADMIN);
    const rows = env.sheets.dump(book.spreadsheetId, 'student_events');
    const header = rows[0] as string[];
    const row = rows[1] as unknown[];
    const chunks = ['payload_0', 'payload_1', 'payload_2', 'payload_3'].map((c) => String(row[header.indexOf(c)] ?? ''));
    expect(chunks.filter((c) => c !== '').length).toBe(3);
    expect(chunks.every((c) => c.length <= 45000)).toBe(true);
    const rec = book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts[0];
    expect(rec?.summary).toBe(largo);
  });

  it('no parte emojis (pares sustitutos) entre fragmentos', () => {
    const s = 'a' + '😀'.repeat(30);
    const parts = chunkString(s, 4);
    expect(parts.join('')).toBe(s);
    for (const p of parts) expect(() => encodeURIComponent(p)).not.toThrow();
  });

  it('una edición que acorta el payload limpia los fragmentos sobrantes', () => {
    book.mutate([upsert('sev_a', 0, { summary: 'x'.repeat(100_000) })], ADMIN);
    book.mutate([upsert('sev_a', 1, { summary: 'corto' })], ADMIN);
    const rec = book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts[0];
    expect(rec?.summary).toBe('corto');
  });

  it('rechaza registros que exceden payload_0..3 (los binarios van a Drive)', () => {
    expectApiError(() => book.mutate([upsert('sev_a', 0, { foto: 'A'.repeat(200_000) })], ADMIN), 'VALIDATION_ERROR');
  });
});

describe('validación, lock y archivo cerrado', () => {
  it.each([
    ['tabla desconocida', { table: 'no_existe', op: 'upsert', id: 'sev_a', expectedRev: 0, data: {} }],
    ['_meta no es mutable', { table: '_meta', op: 'upsert', id: 'sev_a', expectedRev: 0, data: {} }],
    ['prefijo incorrecto', { table: 'student_events', op: 'upsert', id: 'agr_a', expectedRev: 0, data: {} }],
    ['ID con caracteres inválidos', { table: 'student_events', op: 'upsert', id: 'sev_a/../b', expectedRev: 0, data: {} }],
    ['sin expectedRev', { table: 'student_events', op: 'upsert', id: 'sev_a', data: {} }],
    ['expectedRev negativo', { table: 'student_events', op: 'upsert', id: 'sev_a', expectedRev: -1, data: {} }],
    ['op desconocida', { table: 'student_events', op: 'drop', id: 'sev_a', expectedRev: 0 }],
    ['upsert sin data', { table: 'student_events', op: 'upsert', id: 'sev_a', expectedRev: 0 }],
    ['columna índice no escalar', { table: 'student_events', op: 'upsert', id: 'sev_a', expectedRev: 0, data: { area: { x: 1 } } }],
    ['clave __proto__', { table: 'student_events', op: 'upsert', id: 'sev_a', expectedRev: 0, data: JSON.parse('{"__proto__":{"x":1}}') }],
  ])('rechaza: %s', (_name, op) => {
    expectApiError(() => book.mutate([op as unknown as MutateOp], ADMIN), 'VALIDATION_ERROR');
    expect(env.lock.acquisitions).toBe(0); // se valida antes de tomar el lock
  });

  it('rechaza IDs duplicados en el mismo lote', () => {
    expectApiError(() => book.mutate([upsert('sev_a', 0), upsert('sev_a', 0)], ADMIN), 'VALIDATION_ERROR');
  });

  it('rechaza lotes vacíos o demasiado grandes', () => {
    expectApiError(() => book.mutate([], ADMIN), 'VALIDATION_ERROR');
    const ops = Array.from({ length: 501 }, (_, i) => upsert(`sev_${i}`, 0));
    expectApiError(() => book.mutate(ops, ADMIN), 'VALIDATION_ERROR');
  });

  it('si otra ejecución retiene el lock, responde RATE_LIMIT sin escribir', () => {
    env.lock.holdExternally();
    expectApiError(() => book.mutate([upsert('sev_a', 0)], ADMIN), 'RATE_LIMIT');
    expect(env.sheets.totalCalls()).toBe(0);
  });

  it('un libro anual cerrado (readonly) rechaza mutaciones con READONLY_ARCHIVE', () => {
    const meta = env.sheets.dump(book.spreadsheetId, '_meta');
    const row = meta.findIndex((r) => r[0] === 'readonly') + 1;
    env.sheets.poke(book.spreadsheetId, '_meta', row, 2, true);
    expectApiError(() => book.mutate([upsert('sev_a', 0)], ADMIN), 'READONLY_ARCHIVE');
    expect(env.sheets.calls.append + env.sheets.calls.batchUpdate).toBe(0);
  });

  it('un libro sin aprovisionar indica ejecutar bootstrapSpreadsheets()', () => {
    const id = env.sheets.createSpreadsheet('VACIO', [{ title: '_meta', rowCount: 1, columnCount: 3 }]);
    const raw = new HeadlessBook(env.schema.books.DB_LIBRO!, id, env, env.schema.engine);
    expect(() => raw.sync({ sinceRev: 0, tables: ['student_events'] })).toThrow(/bootstrapSpreadsheets/);
  });

  it('detecta una pestaña cuyo encabezado no coincide con el esquema', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    env.sheets.poke(book.spreadsheetId, 'student_events', 1, 3, 'columna_cambiada');
    expect(() => book.sync({ sinceRev: 0, tables: ['student_events'] })).toThrow(/no coincide con el esquema/);
  });
});

describe('resiliencia ante cortes de ejecución', () => {
  it('si falla el batchUpdate tras el append, global_rev no avanza y el reintento queda consistente', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    env.sheets.failNext('batchUpdate');
    expect(() => book.mutate([upsert('sev_b', 0, { summary: 'intento 1' })], ADMIN)).toThrow(/Falla simulada/);

    // El cliente que ya estaba al día no ve cambios: _meta no avanzó.
    expect(book.sync({ sinceRev: 1, tables: ['student_events'] }).unchanged).toBe(true);

    // Reintento del cliente: se aplica y la última fila gana sobre la huérfana.
    const r = book.mutate([upsert('sev_b', 0, { summary: 'intento 2' })], ADMIN);
    expect(r.rev).toBe(2);
    const recs = book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts ?? [];
    expect(recs.filter((x) => x.id === 'sev_b')).toHaveLength(1);
    expect(recs.find((x) => x.id === 'sev_b')?.summary).toBe('intento 2');

    // Y las ediciones posteriores apuntan a la fila vigente.
    const r2 = book.mutate([upsert('sev_b', 2, { summary: 'editado' })], ADMIN);
    expect(r2.rev).toBe(3);
    const after = book.sync({ sinceRev: 2, tables: ['student_events'] }).changes.student_events?.upserts ?? [];
    expect(after.map((x) => [x.id, x.summary])).toEqual([['sev_b', 'editado']]);
  });

  it('las filas huérfanas invalidan el índice en caché y se reconstruye', () => {
    book.mutate([upsert('sev_a', 0)], ADMIN);
    env.sheets.failNext('batchUpdate');
    expect(() => book.mutate([upsert('sev_orfana', 0)], ADMIN)).toThrow();
    book.mutate([upsert('sev_c', 0)], ADMIN); // append detecta el salto de fila
    env.sheets.resetCounters();
    book.mutate([upsert('sev_d', 0)], ADMIN);
    expect(env.sheets.calls.batchGet).toBe(2); // _meta + reconstrucción del índice
  });
});

describe('optimizaciones del motor headless', () => {
  it('cachea tablas maestras y libros readonly por table_rev e invalida al mutar o limpiar caché', () => {
    const core = new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID') ?? (() => {
      const id = env.sheets.createSpreadsheet('CORE', [{ title: '_meta', rowCount: 10, columnCount: 3 }]);
      return id;
    })(), env, env.schema.engine);
    // Usamos el libro DB_LIBRO congelado (readonly) para probar caché en libros cerrados.
    book.mutate([upsert('sev_1', 0, { summary: 'A' })], ADMIN);
    book.setReadonly(true);
    env.sheets.resetCounters();
    expect(book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts).toHaveLength(1);
    const firstCalls = env.sheets.calls.batchGet;
    expect(firstCalls).toBeGreaterThanOrEqual(1);
    env.sheets.resetCounters();
    expect(book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts).toHaveLength(1);
    expect(env.sheets.calls.batchGet).toBe(0);
    book.invalidateCache();
    env.sheets.resetCounters();
    expect(book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts).toHaveLength(1);
    expect(env.sheets.calls.batchGet).toBeGreaterThanOrEqual(1);
    book.setReadonly(false);
    // Tras volver a abrir y mutar, no sirve caché obsoleta.
    book.mutate([upsert('sev_1', 1, { summary: 'B' })], ADMIN);
    expect(book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts[0]?.summary).toBe('B');
    void core;
  });

  it('tombstones no ejecutan JSON.parse del payload', () => {
    book.mutate([upsert('sev_del', 0, { summary: 'borrado' })], ADMIN);
    book.mutate([{ table: 'student_events', op: 'delete', id: 'sev_del', expectedRev: 1 }], ADMIN);
    const t = env.schema.books.DB_LIBRO!.tables.student_events!;
    // Corrompe el JSON de payload_0 de la fila eliminada: si se llamara JSON.parse fallaría.
    env.sheets.poke(book.spreadsheetId, 'student_events', 2, t.col.payload_0! + 1, '{no-es-json');
    expect(book.sync({ sinceRev: 0, tables: ['student_events'] }).changes.student_events?.upserts).toEqual([]);
    expect(book.sync({ sinceRev: 1, tables: ['student_events'] }).changes.student_events?.deletes).toEqual(['sev_del']);
    expect(book.tombstoneRevs('student_events', ['sev_del']).get('sev_del')).toBe(2);
  });

  it('preFilter evita JSON.parse en filas descartadas e informa deletes en delta', () => {
    book.mutate([upsert('sev_1a', 0, { course_id: 'crs_1a' }), upsert('sev_2a', 0, { course_id: 'crs_2a' })], ADMIN);
    const t = env.schema.books.DB_LIBRO!.tables.student_events!;
    // Corrompe payload_0 de crs_2a: con preFilter solo para crs_1a no se parsea.
    env.sheets.poke(book.spreadsheetId, 'student_events', 3, t.col.payload_0! + 1, '{corrupto');
    const pre = (_tbl: string, col: (c: string) => unknown) => col('course_id') === 'crs_1a';
    const full = book.sync({ sinceRev: 0, tables: ['student_events'], preFilter: pre });
    expect(full.changes.student_events?.upserts.map((r) => r.id)).toEqual(['sev_1a']);
    // Si sev_1a cambia a crs_2a, el delta lo entrega como eliminado.
    book.mutate([upsert('sev_1a', 1, { course_id: 'crs_2a' })], ADMIN);
    const delta = book.sync({ sinceRev: 1, tables: ['student_events'], preFilter: pre });
    expect(delta.changes.student_events).toEqual({ upserts: [], deletes: ['sev_1a'] });
  });

  it('readByIds() sin índice lee solo la columna id y lo deja listo para lecturas puntuales siguientes', () => {
    book.mutate([upsert('sev_1', 0), upsert('sev_2', 0)], ADMIN);
    env.cache.evict((k) => k.includes(':idx'));
    env.sheets.resetCounters();
    expect(book.readByIds('student_events', ['sev_2']).get('sev_2')?.id).toBe('sev_2');
    expect(env.sheets.batchGetLog.flat()).not.toContain("'student_events'");
    env.sheets.resetCounters();
    expect(book.readByIds('student_events', ['sev_2']).get('sev_2')?.id).toBe('sev_2');
    expect(env.sheets.batchGetLog).toEqual([["'student_events'!A1:R1", "'student_events'!A3:R3"]]);
  });

  it('actualizaciones in-place avanzan mch:idxrev: sin reescribir el mapa mch:idx:', () => {
    book.mutate([upsert('sev_1', 0), upsert('sev_2', 0)], ADMIN);
    const idxKey = env.cache.keys().find((k) => k.includes(':idx:') && k.endsWith(':student_events'))!;
    const beforeHeader = env.cache.get(idxKey);
    const origPutAll = env.cache.putAll.bind(env.cache);
    const putAllKeys: string[] = [];
    env.cache.putAll = (entries, ttl) => {
      putAllKeys.push(...Object.keys(entries));
      return origPutAll(entries, ttl);
    };
    book.mutate([upsert('sev_1', 1, { summary: 'editado' })], ADMIN);
    expect(putAllKeys.filter((k) => k.includes(':idx:'))).toEqual([]);
    expect(env.cache.get(idxKey)).toBe(beforeHeader);
    const revKey = env.cache.keys().find((k) => k.includes(':idxrev:') && k.endsWith(':student_events'))!;
    expect(env.cache.get(revKey)).toBe('1:2');
  });

  it('soft-delete agrupa updated_at, updated_by y deleted_at en 1 rango contiguo (2 ValueRange totales)', () => {
    book.mutate([upsert('sev_1', 0)], ADMIN);
    const origUpdate = env.sheets.batchUpdate.bind(env.sheets);
    const ranges: string[] = [];
    env.sheets.batchUpdate = (id, data) => {
      ranges.push(...data.map((d) => d.range));
      return origUpdate(id, data);
    };
    book.mutate([{ table: 'student_events', op: 'delete', id: 'sev_1', expectedRev: 1 }], ADMIN);
    const tableRanges = ranges.filter((r) => r.startsWith("'student_events'!"));
    expect(tableRanges).toEqual(["'student_events'!B2:B2", "'student_events'!K2:M2"]);
  });
});

describe('caché y lecturas simultáneas (sync no toma el lock)', () => {
  const rows = (b: HeadlessBook, since = 0) => (b.sync({ sinceRev: since, tables: ['student_events'] }).changes.student_events?.upserts ?? []).map((r) => r.id).sort();

  it('una lectura que coincide con una escritura no deja `_meta` atrasado en la caché', () => {
    book.mutate([upsert('sev_1', 0)], ADMIN);
    // El lector parte con la escritura en curso y termina de leer `_meta` cuando ya se publicó la revisión 2.
    const batchUpdate = env.sheets.batchUpdate.bind(env.sheets);
    const put = env.cache.put.bind(env.cache);
    const late: (() => void)[] = [];
    env.sheets.batchUpdate = (id, data) => {
      env.cache.put = (k, v, ttl) => void (k.includes('meta') ? late.push(() => put(k, v, ttl)) : put(k, v, ttl));
      new HeadlessBook(book.book, book.spreadsheetId, env, env.schema.engine).getMeta();
      env.cache.put = put;
      return batchUpdate(id, data);
    };
    book.mutate([upsert('sev_2', 0)], ADMIN);
    for (const fn of late) fn();
    expect(book.getMeta().globalRev).toBe(2);
    expect(rows(book, 1)).toEqual(['sev_2']);
  });

  it('un índice atrasado que se guarda tarde no se da por vigente', () => {
    book.mutate([upsert('sev_1', 0)], ADMIN);
    const old = new Map(env.cache.keys().filter((k) => k.includes(':idx:')).map((k) => [k, env.cache.get(k)!]));
    book.mutate([upsert('sev_2', 0)], ADMIN);
    for (const [k, v] of old) env.cache.put(k, v, 600);
    expect(book.readByIds('student_events', ['sev_2']).get('sev_2')?.id).toBe('sev_2');
    expect(() => book.mutate([upsert('sev_2', 0)], ADMIN)).toThrow(ApiError); // no duplica la fila
  });
});
