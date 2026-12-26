import { beforeEach, describe, expect, it } from 'vitest';
import { coreAuthActions } from '../../backends/api-core/src/auth';
import { coreGestionActions, LEAVE_ATTACHMENTS_FOLDER_PROP } from '../../backends/api-core/src/gestion';
import { coreAuthorize, corePrepareOps, coreRecordFilter } from '../../backends/api-core/src/policy';
import { signJwt } from '../../backends/shared/jwt_auth';
import { createRouter, type ApiFailure, type ApiSuccess } from '../../backends/shared/router';
import { makeMinSessionVer } from '../../backends/shared/session_revocation';
import { HeadlessBook } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo } from '../../backends/shared/types';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

const FOLDER_ID = 'carpeta_permisos_test01';
const PDF_B64 = Buffer.from('%PDF-1.4\nprueba').toString('base64');

let env: SimEnv;
const noGoogle: GoogleTokenInfo = {
  fetch() {
    throw new Error('no usado');
  },
};

function makeRouter() {
  return createRouter({
    service: 'API_CORE',
    version: '0.11.0',
    schema: env.schema,
    servedBooks: ['DB_CORE', 'DB_GESTION'],
    deps: { ...env },
    minSessionVer: makeMinSessionVer(env, env.schema),
    authorize: coreAuthorize,
    recordFilter: coreRecordFilter,
    prepareOps: corePrepareOps,
    actions: { ...coreAuthActions(() => noGoogle), ...coreGestionActions(() => env.drive) },
    logger: { error: () => {}, warn: () => {} },
  });
}

function tokenFor(sub: string, role: string, perms: string[], sessionVer = 0, replacesUserId: string | null = null) {
  return signJwt({ sub, email: `${sub}@example.cl`, role, perms, courses: role === 'admin' ? ['*'] : ['crs_1a'], replacesUserId, sessionVer }, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
}

function post(action: string, payload: Record<string, unknown>, token: string) {
  return makeRouter().handlePost(JSON.stringify({ action, payload, token }));
}

function coreBook() {
  return new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
}

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('GOOGLE_CLIENT_ID', 'cli.example');
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  env.props.set(LEAVE_ATTACHMENTS_FOLDER_PROP, FOLDER_ID);
  bootstrapService(env, 'API_CORE');
  coreBook().mutate(
    [
      { table: 'users', op: 'upsert', id: 'usr_admin', expectedRev: 0, data: { email: 'usr_admin@example.cl', role: 'admin', status: 'active', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_utp', expectedRev: 0, data: { email: 'usr_utp@example.cl', role: 'directivo_utp', status: 'active', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_doc', expectedRev: 0, data: { email: 'usr_doc@example.cl', role: 'docente', status: 'active', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_cov', expectedRev: 0, data: { email: 'usr_cov@example.cl', role: 'docente', status: 'active', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_other', expectedRev: 0, data: { email: 'usr_other@example.cl', role: 'docente', status: 'active', session_ver: 0 } },
    ],
    { userId: 'usr_seed' },
  );
});

describe('revocación inmediata de JWT (minSessionVer)', () => {
  it('rechaza un JWT al instante tras subir session_ver o desactivar la cuenta', () => {
    const adminTok = tokenFor('usr_admin', 'admin', ['core.admin']);
    const docTok = tokenFor('usr_doc', 'docente', ['libro.view_fichas'], 0);
    expect(post('sync', { tables: ['courses'], sinceRev: 0 }, docTok).ok).toBe(true);

    const docRec = coreBook().sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts.find((u) => u.id === 'usr_doc')!;
    const bumped = post('mutate', { ops: [{ table: 'users', op: 'upsert', id: 'usr_doc', expectedRev: docRec.rev, data: { ...docRec, session_ver: 1 } }] }, adminTok);
    expect(bumped.ok).toBe(true);

    const denied = post('sync', { tables: ['courses'], sinceRev: 0 }, docTok) as ApiFailure;
    expect(denied.ok).toBe(false);
    expect(denied.error.code).toBe('AUTH_INVALID');

    const freshDocTok = tokenFor('usr_doc', 'docente', ['libro.view_fichas'], 1);
    expect(post('sync', { tables: ['courses'], sinceRev: 0 }, freshDocTok).ok).toBe(true);

    // Desactivar cuenta invalida incluso la nueva versión (reutilizando la misma instancia del router).
    const reused = makeRouter();
    const callReused = (action: string, payload: Record<string, unknown>, token: string) => reused.handlePost(JSON.stringify({ action, payload, token }));
    expect(callReused('sync', { tables: ['courses'], sinceRev: 0 }, freshDocTok).ok).toBe(true);
    const docRec2 = coreBook().sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts.find((u) => u.id === 'usr_doc')!;
    callReused('mutate', { ops: [{ table: 'users', op: 'upsert', id: 'usr_doc', expectedRev: docRec2.rev, data: { ...docRec2, status: 'inactive' } }] }, adminTok);
    const inactive = callReused('sync', { tables: ['courses'], sinceRev: 0 }, freshDocTok) as ApiFailure;
    expect(inactive.ok).toBe(false);
    expect(inactive.error.code).toBe('AUTH_INVALID');
  });
});

describe('solapamiento horario de space_bookings en servidor', () => {
  it('rechaza con CONFLICT una reserva superpuesta y permite horarios contiguos o mover la misma reserva', () => {
    const docTok = tokenFor('usr_doc', 'docente', []);
    const otherTok = tokenFor('usr_other', 'docente', []);

    const r1 = post('mutate', { ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_1', expectedRev: 0, data: { space_id: 'spc_lab', date: '2027-04-10', start: '08:00', end: '09:30', user_id: 'usr_doc' } }] }, docTok);
    expect(r1.ok).toBe(true);

    // Misma sala y tramo solapado → 409 CONFLICT.
    const clash = post('mutate', { ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_2', expectedRev: 0, data: { space_id: 'spc_lab', date: '2027-04-10', start: '09:00', end: '10:30', user_id: 'usr_other' } }] }, otherTok) as ApiFailure;
    expect(clash.ok).toBe(false);
    expect(clash.error.code).toBe('CONFLICT');

    // Horario contiguo exacto (09:30–11:00) → permitido.
    const okNext = post('mutate', { ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_3', expectedRev: 0, data: { space_id: 'spc_lab', date: '2027-04-10', start: '09:30', end: '11:00', user_id: 'usr_other' } }] }, otherTok);
    expect(okNext.ok).toBe(true);

    // Editar la propia reserva dentro de su mismo tramo → permitido.
    const rev1 = (r1 as ApiSuccess).rev!;
    const okEdit = post('mutate', { ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_1', expectedRev: rev1, data: { space_id: 'spc_lab', date: '2027-04-10', start: '08:15', end: '09:30', user_id: 'usr_doc' } }] }, docTok);
    expect(okEdit.ok).toBe(true);
  });
});

describe('readByIds quirúrgico en HeadlessBook', () => {
  it('lee encabezado y solo las filas solicitadas cuando el índice cacheado está vigente', () => {
    const book = coreBook();
    // Poblar índice en caché haciendo un mutate adicional.
    const before = env.sheets.calls.batchGet;
    const found = book.readByIds('users', ['usr_doc']);
    expect(found.size).toBe(1);
    expect(found.get('usr_doc')?.email).toBe('usr_doc@example.cl');
    expect(env.sheets.calls.batchGet).toBeGreaterThan(before);
    // Solicitud vacía no llama a Sheets.
    const callsNow = env.sheets.calls.batchGet;
    expect(book.readByIds('users', []).size).toBe(0);
    expect(env.sheets.calls.batchGet).toBe(callsNow);
  });
});

describe('adjuntos de permisos docentes (leave.uploadAttachment / leave.getAttachment)', () => {
  it('permite descarga a solicitante, UTP y reemplazante asignado; bloquea a un tercero', () => {
    const docTok = tokenFor('usr_doc', 'docente', []);
    const utpTok = tokenFor('usr_utp', 'directivo_utp', ['core.gestion_edit']);
    const covTok = tokenFor('usr_cov', 'docente', []);
    const otherTok = tokenFor('usr_other', 'docente', []);

    const up = post('leave.uploadAttachment', { name: 'guia.pdf', mimeType: 'application/pdf', dataBase64: PDF_B64 }, docTok) as ApiSuccess;
    expect(up.ok).toBe(true);
    const meta = up.data as { fileId: string; name: string; mimeType: string; size: number };

    // Mientras no esté referenciado por ninguna solicitud o ausencia, nadie puede descargarlo.
    expect(post('leave.getAttachment', { fileId: meta.fileId }, otherTok).ok).toBe(false);

    // Crear solicitud con el adjunto en bloque blk_1.
    const reqRes = post(
      'mutate',
      {
        ops: [
          {
            table: 'leave_requests',
            op: 'upsert',
            id: 'req_1',
            expectedRev: 0,
            data: {
              user_id: 'usr_doc',
              kind: 'administrativo',
              date_from: '2027-05-03',
              date_to: '2027-05-03',
              status: 'pendiente',
              block_materials: [{ block_id: 'blk_1', text: 'Resolver guía', url: '', attachments: [meta] }],
            },
          },
        ],
      },
      docTok,
    ) as ApiSuccess;
    expect(reqRes.ok).toBe(true);

    // Solicitante y UTP pueden descargar; reemplazante aún no asignado y tercero, no.
    expect(post('leave.getAttachment', { fileId: meta.fileId }, docTok).ok).toBe(true);
    expect(post('leave.getAttachment', { fileId: meta.fileId }, utpTok).ok).toBe(true);
    expect((post('leave.getAttachment', { fileId: meta.fileId }, covTok) as ApiFailure).error.code).toBe('FORBIDDEN');
    expect((post('leave.getAttachment', { fileId: meta.fileId }, otherTok) as ApiFailure).error.code).toBe('FORBIDDEN');

    // UTP aprueba y asigna a usr_cov para cubrir blk_1 → se propagan attachments y usr_cov ahora sí descarga.
    const resolved = post(
      'leave.resolve',
      {
        id: 'req_1',
        expectedRev: reqRes.rev,
        decision: 'aprobada',
        replacementMode: 'blocks',
        blockCoverages: [{ date: '2027-05-03', block_id: 'blk_1', start: '08:00', end: '09:30', user_id: 'usr_cov' }],
      },
      utpTok,
    ) as ApiSuccess;
    expect(resolved.ok).toBe(true);

    const covDownload = post('leave.getAttachment', { fileId: meta.fileId }, covTok) as ApiSuccess;
    expect(covDownload.ok).toBe(true);
    expect((covDownload.data as { name: string }).name).toBe('guia.pdf');
    expect((post('leave.getAttachment', { fileId: meta.fileId }, otherTok) as ApiFailure).error.code).toBe('FORBIDDEN');
  });

  it('autoriza descarga a reemplazo full_period y a reemplazo asignado después en Hoy, pero rechaza otro bloque o tercero', () => {
    const docTok = tokenFor('usr_doc', 'docente', []);
    const utpTok = tokenFor('usr_utp', 'directivo_utp', ['core.gestion_edit']);
    const covTok = tokenFor('usr_cov', 'docente', []);
    const otherTok = tokenFor('usr_other', 'docente', []);

    const up = post('leave.uploadAttachment', { name: 'pauta.pdf', mimeType: 'application/pdf', dataBase64: PDF_B64 }, docTok) as ApiSuccess;
    const meta = up.data as { fileId: string; name: string; mimeType: string; size: number };

    // Caso 1: reemplazo full_period (block_coverages vacío, block_materials preservado en absences).
    const reqFull = post(
      'mutate',
      {
        ops: [
          {
            table: 'leave_requests',
            op: 'upsert',
            id: 'req_full',
            expectedRev: 0,
            data: {
              user_id: 'usr_doc',
              kind: 'administrativo',
              date_from: '2027-05-04',
              date_to: '2027-05-04',
              status: 'pendiente',
              block_materials: [{ block_id: 'blk_a', text: 'Guía A', url: '', attachments: [meta] }],
            },
          },
        ],
      },
      docTok,
    ) as ApiSuccess;
    const fullRev = (reqFull.data as { results: { rev: number }[] }).results[0]!.rev;
    expect(
      post(
        'leave.resolve',
        { id: 'req_full', expectedRev: fullRev, decision: 'aprobada', replacementMode: 'full_period', replacementUserId: 'usr_cov' },
        utpTok,
      ).ok,
    ).toBe(true);
    expect(post('leave.getAttachment', { fileId: meta.fileId }, covTok).ok).toBe(true);
    expect((post('leave.getAttachment', { fileId: meta.fileId }, otherTok) as ApiFailure).error.code).toBe('FORBIDDEN');

    // Caso 2: solicitud aprobada sin coberturas y luego UTP asigna bloques desde Hoy.
    const up2 = post('leave.uploadAttachment', { name: 'taller.pdf', mimeType: 'application/pdf', dataBase64: PDF_B64 }, docTok) as ApiSuccess;
    const meta2 = up2.data as { fileId: string; name: string; mimeType: string; size: number };
    const reqLate = post(
      'mutate',
      {
        ops: [
          {
            table: 'leave_requests',
            op: 'upsert',
            id: 'req_late',
            expectedRev: 0,
            data: {
              user_id: 'usr_doc',
              kind: 'administrativo',
              date_from: '2027-05-05',
              date_to: '2027-05-05',
              status: 'pendiente',
              block_materials: [{ block_id: 'blk_x', text: 'Taller X', url: '', attachments: [meta2] }],
            },
          },
        ],
      },
      docTok,
    ) as ApiSuccess;
    const lateRev = (reqLate.data as { results: { rev: number }[] }).results[0]!.rev;
    const resLate = post(
      'leave.resolve',
      { id: 'req_late', expectedRev: lateRev, decision: 'aprobada', replacementMode: 'blocks', blockCoverages: [] },
      utpTok,
    ) as ApiSuccess;
    expect(resLate.ok).toBe(true);
    const absRec = (resLate.data as { results: { table: string; record: Record<string, unknown> }[] }).results.find((r) => r.table === 'absences')!.record;
    // Ningún reemplazante aún → ambos rechazados.
    expect((post('leave.getAttachment', { fileId: meta2.fileId }, covTok) as ApiFailure).error.code).toBe('FORBIDDEN');
    expect((post('leave.getAttachment', { fileId: meta2.fileId }, otherTok) as ApiFailure).error.code).toBe('FORBIDDEN');
    // UTP asigna desde Hoy: usr_other cubre otro bloque (blk_y), usr_cov cubre blk_x (sin copiar material en coverage).
    const assigned = post(
      'mutate',
      {
        ops: [
          {
            table: 'absences',
            op: 'upsert',
            id: absRec.id,
            expectedRev: absRec.rev,
            data: {
              ...absRec,
              block_coverages: [
                { date: '2027-05-05', block_id: 'blk_y', start: '10:00', end: '11:30', user_id: 'usr_other' },
                { date: '2027-05-05', block_id: 'blk_x', start: '08:00', end: '09:30', user_id: 'usr_cov' },
              ],
            },
          },
        ],
      },
      utpTok,
    );
    expect(assigned.ok).toBe(true);
    expect(post('leave.getAttachment', { fileId: meta2.fileId }, covTok).ok).toBe(true);
    expect((post('leave.getAttachment', { fileId: meta2.fileId }, otherTok) as ApiFailure).error.code).toBe('FORBIDDEN');
  });
});
