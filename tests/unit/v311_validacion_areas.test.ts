/**
 * V3.1.1 · Validación funcional cruzada por área en el simulador headless (G3–G15).
 * Cubre flujos integrados sobre las configuraciones reales de `API_CORE`, `API_LIBRO` y `API_MATERIAL`
 * con datos 100% ficticios (0 PII, 0 secretos).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LEAVE_ATTACHMENTS_FOLDER_PROP } from '../../backends/api-core/src/gestion';
import { coreService } from '../../backends/api-core/src/service';
import { EVIDENCE_FOLDER_PROP } from '../../backends/api-libro/src/files';
import { libroService } from '../../backends/api-libro/src/service';
import { teacherRecordId } from '../../backends/api-libro/src/teacher_rules';
import { MATERIAL_FOLDERS } from '../../backends/api-material/src/actions';
import { materialService } from '../../backends/api-material/src/service';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiFailure, type ApiSuccess } from '../../backends/shared/router';
import { makeMinSessionVer } from '../../backends/shared/session_revocation';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo } from '../../backends/shared/types';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

const PDF_B64 = Buffer.from('%PDF-1.4\ndocumento-sintetico').toString('base64');
const CARPETA_PERMISOS = 'carpeta_permisos_v311';
const CARPETA_EVIDENCIAS = 'carpeta_evidencias_v311';
const CARPETA_MAT_ENTRADA = 'carpeta_mat_entrada_v311';
const CARPETA_MAT_BANCO = 'carpeta_mat_banco_v311';
const CARPETA_MAT_ARCHIVO = 'carpeta_mat_archivo_v311';
const CARPETA_MAT_CUARENTENA = 'carpeta_mat_cuarentena_v311';

let env: SimEnv;

const noUsado = () => {
  throw new Error('No se usa en esta prueba');
};

function makeGoogleVerifier(): GoogleTokenInfo {
  return {
    fetch(idToken: string) {
      const sub = idToken.split('.')[1] ?? idToken;
      return {
        aud: 'cli.example',
        iss: 'https://accounts.google.com',
        sub: `google_${sub}`,
        email: `${sub}@example.cl`,
        email_verified: true,
        hd: 'example.cl',
        name: `Persona ${sub}`,
        exp: Math.floor(env.clock.now() / 1000) + 3600,
      };
    },
  };
}

function sesion(sub: string, role: Role, courses: string[] = [], extra: string[] = [], opts: Partial<SessionInput> = {}): SessionInput {
  return {
    sub,
    email: `${sub}@example.cl`,
    role,
    perms: effectivePerms(role, extra, []),
    courses: courseScope(role, courses),
    replacesUserId: null,
    sessionVer: 0,
    ...opts,
  };
}

function makeRouters() {
  const minVer = makeMinSessionVer(env, env.schema);
  const core = createRouter({
    service: 'API_CORE',
    version: '0.19.0',
    schema: env.schema,
    deps: { ...env },
    minSessionVer: minVer,
    logger: { error: () => {}, warn: () => {} },
    ...coreService({ tokenInfo: makeGoogleVerifier, drive: () => env.drive, mail: noUsado }),
  });
  const libro = createRouter({
    service: 'API_LIBRO',
    version: '0.11.0',
    schema: env.schema,
    deps: { ...env },
    minSessionVer: minVer,
    logger: { error: () => {}, warn: () => {} },
    ...libroService({ drive: () => env.drive, http: noUsado, mail: noUsado }),
  });
  const material = createRouter({
    service: 'API_MATERIAL',
    version: '0.7.1',
    schema: env.schema,
    deps: { ...env },
    minSessionVer: minVer,
    logger: { error: () => {}, warn: () => {} },
    ...materialService({ drive: () => env.drive, http: noUsado }),
  });
  return { core, libro, material };
}

function tokenOf(u: SessionInput): string {
  return signJwt(u, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
}

function post(svc: 'core' | 'libro' | 'material', token: string, action: string, payload: Record<string, unknown> = {}) {
  return makeRouters()[svc].handlePost(JSON.stringify({ action, token, payload }));
}

function getPub(svc: 'core' | 'libro', params: Record<string, string>) {
  return makeRouters()[svc].handleGet(params);
}

const codeOf = (r: unknown) => (r as ApiFailure).error?.code ?? 'OK';

function syncRows(svc: 'core' | 'libro' | 'material', token: string, table: string, sinceRev = 0) {
  const res = post(svc, token, 'sync', { tables: [table], sinceRev });
  if (!res.ok) throw new Error(`${res.error.code}: ${res.error.message}`);
  const d = res.data as { rev: number; full: boolean; unchanged: boolean; changes: Record<string, { upserts: HeadlessRecord[]; deletes: string[] }> };
  return { rev: d.rev, full: d.full, unchanged: d.unchanged, upserts: d.changes[table]?.upserts ?? [], deletes: d.changes[table]?.deletes ?? [] };
}

function bookOf(key: 'DB_CORE' | 'DB_GESTION' | 'DB_LIBRO' | 'DB_MATERIAL'): HeadlessBook {
  const prop = key === 'DB_CORE' || key === 'DB_MATERIAL' ? `${key}_ID` : `${key}_${TEST_YEAR}_ID`;
  return new HeadlessBook(env.schema.books[key]!, env.props.get(prop)!, env, env.schema.engine);
}

const ADMIN = sesion('usr_admin', 'admin');
const ADMIN_PROT = sesion('usr_admin_prot', 'admin', [], ['libro.protocolos']);
const UTP = sesion('usr_utp', 'directivo_utp');
const CONV = sesion('usr_conv', 'convivencia');
const PIE = sesion('usr_pie', 'pie', ['crs_1a']);
const DOC_A = sesion('usr_doc_a', 'docente', ['crs_1a']);
const DOC_B = sesion('usr_doc_b', 'docente', ['crs_2a']);
const ENF = sesion('usr_enf', 'asistente_enfermeria');
const PARA = sesion('usr_para', 'paradocente');

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('GOOGLE_CLIENT_ID', 'cli.example');
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  env.props.set(LEAVE_ATTACHMENTS_FOLDER_PROP, CARPETA_PERMISOS);
  env.props.set(EVIDENCE_FOLDER_PROP, CARPETA_EVIDENCIAS);
  env.props.set(MATERIAL_FOLDERS.entrada, CARPETA_MAT_ENTRADA);
  env.props.set(MATERIAL_FOLDERS.banco, CARPETA_MAT_BANCO);
  env.props.set(MATERIAL_FOLDERS.archivo, CARPETA_MAT_ARCHIVO);
  env.props.set(MATERIAL_FOLDERS.cuarentena, CARPETA_MAT_CUARENTENA);

  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_LIBRO');
  bootstrapService(env, 'API_MATERIAL');

  bookOf('DB_CORE').mutate(
    [
      { table: 'users', op: 'upsert', id: 'usr_admin', expectedRev: 0, data: { email: 'usr_admin@example.cl', role: 'admin', status: 'active', nombres: 'Admin', apellidos: 'Uno', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_admin_prot', expectedRev: 0, data: { email: 'usr_admin_prot@example.cl', role: 'admin', status: 'active', nombres: 'Admin', apellidos: 'Prot', perms: ['libro.protocolos'], session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_utp', expectedRev: 0, data: { email: 'usr_utp@example.cl', role: 'directivo_utp', status: 'active', nombres: 'UTP', apellidos: 'Uno', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_conv', expectedRev: 0, data: { email: 'usr_conv@example.cl', role: 'convivencia', status: 'active', nombres: 'Convivencia', apellidos: 'Uno', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_pie', expectedRev: 0, data: { email: 'usr_pie@example.cl', role: 'pie', status: 'active', nombres: 'PIE', apellidos: 'Uno', assigned_courses: ['crs_1a'], session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_doc_a', expectedRev: 0, data: { email: 'usr_doc_a@example.cl', role: 'docente', status: 'active', nombres: 'Docente', apellidos: 'A', assigned_courses: ['crs_1a'], session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_doc_b', expectedRev: 0, data: { email: 'usr_doc_b@example.cl', role: 'docente', status: 'active', nombres: 'Docente', apellidos: 'B', assigned_courses: ['crs_2a'], session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_reemp', expectedRev: 0, data: { email: 'usr_reemp@example.cl', role: 'docente', status: 'active', nombres: 'Reemplazo', apellidos: 'Temp', assigned_courses: [], replaces_user_id: 'usr_doc_b', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_enf', expectedRev: 0, data: { email: 'usr_enf@example.cl', role: 'asistente_enfermeria', status: 'active', nombres: 'Enfermera', apellidos: 'Uno', session_ver: 0 } },
      { table: 'users', op: 'upsert', id: 'usr_para', expectedRev: 0, data: { email: 'usr_para@example.cl', role: 'paradocente', status: 'active', nombres: 'Paradocente', apellidos: 'Uno', session_ver: 0 } },
      { table: 'courses', op: 'upsert', id: 'crs_1a', expectedRev: 0, data: { anio: TEST_YEAR, ciclo: '1° Ciclo', orden: 1, status: 'activo', name: '1° Básico A', profesor_jefe_id: 'usr_doc_a' } },
      { table: 'courses', op: 'upsert', id: 'crs_2a', expectedRev: 0, data: { anio: TEST_YEAR, ciclo: '1° Ciclo', orden: 2, status: 'activo', name: '2° Básico A', profesor_jefe_id: 'usr_doc_b' } },
      { table: 'courses', op: 'upsert', id: 'crs_4a', expectedRev: 0, data: { anio: TEST_YEAR, ciclo: '1° Ciclo', orden: 4, status: 'activo', name: '4° Básico A' } },
      { table: 'courses', op: 'upsert', id: 'crs_4b', expectedRev: 0, data: { anio: TEST_YEAR, ciclo: '1° Ciclo', orden: 5, status: 'activo', name: '4° Básico B' } },
      { table: 'students', op: 'upsert', id: 'stu_1', expectedRev: 0, data: { course_id: 'crs_1a', status: 'activo', nombres: 'Est Legal Uno', apellido_paterno: 'Prueba', apellido_materno: 'Uno', rut: 'rut-ficticio-1', rut_norm: 'ficticio1' } },
      { table: 'students', op: 'upsert', id: 'stu_2', expectedRev: 0, data: { course_id: 'crs_2a', status: 'activo', nombres: 'Est Legal Dos', apellido_paterno: 'Prueba', apellido_materno: 'Dos', rut: 'rut-ficticio-2', rut_norm: 'ficticio2' } },
      { table: 'students', op: 'upsert', id: 'stu_4b', expectedRev: 0, data: { course_id: 'crs_4b', status: 'activo', nombres: 'Est Simce', apellido_paterno: 'Prueba', apellido_materno: 'Cuatro' } },
      { table: 'spaces', op: 'upsert', id: 'spc_lab', expectedRev: 0, data: { name: 'Laboratorio Ciencias', edificio: 'Matriz', reservable: true, orden: 1 } },
    ],
    { userId: 'usr_seed' },
  );
});

describe('G3 · Gestión: ausencias parcial/completa, coberturas, reservas solapadas y retiro manual del reemplazo', () => {
  it('flujo completo de permiso parcial con adjunto, cobertura y pérdida de acceso al retirar manualmente el reemplazo', () => {
    const utpTok = tokenOf(UTP);
    const docATok = tokenOf(DOC_A);
    const adminTok = tokenOf(ADMIN);
    const fechaLunes = `${TEST_YEAR}-06-15`; // lunes

    // Horario del docente ausente: un bloque de mañana y uno de tarde.
    const sched = post('core', utpTok, 'mutate', {
      ops: [
        { table: 'schedule_blocks', op: 'upsert', id: 'blk_am', expectedRev: 0, data: { user_id: 'usr_doc_a', day: 1, start: '08:00', end: '09:30', type: 'clase', course_id: 'crs_1a', subject: 'Lenguaje' } },
        { table: 'schedule_blocks', op: 'upsert', id: 'blk_pm', expectedRev: 0, data: { user_id: 'usr_doc_a', day: 1, start: '14:30', end: '16:00', type: 'clase', course_id: 'crs_1a', subject: 'Historia' } },
      ],
    });
    expect(sched.ok).toBe(true);

    // Candidatos para jornada mañana: solo blk_am (no blk_pm) y prioridad PIE > Convivencia > Docente.
    const cands = post('core', utpTok, 'coverage.candidates', { date: fechaLunes, userId: 'usr_doc_a', jornada: 'manana' }) as ApiSuccess;
    expect(cands.ok).toBe(true);
    const bloques = (cands.data as { blocks: { blockId: string; candidates: { userId: string; role: string }[] }[] }).blocks;
    expect(bloques.map((b) => b.blockId)).toEqual(['blk_am']);
    expect(bloques[0]!.candidates.slice(0, 2).map((c) => c.role)).toEqual(['pie', 'convivencia']);

    // Docente A sube guía adjunta y solicita permiso de jornada mañana.
    const up = post('core', docATok, 'leave.uploadAttachment', { name: 'guia-lunes.pdf', mimeType: 'application/pdf', dataBase64: PDF_B64 }) as ApiSuccess;
    expect(up.ok).toBe(true);
    const meta = up.data as { fileId: string; name: string; mimeType: string; size: number };

    const reqRes = post('core', docATok, 'mutate', {
      ops: [
        {
          table: 'leave_requests',
          op: 'upsert',
          id: 'req_am_1',
          expectedRev: 0,
          data: {
            user_id: 'usr_doc_a',
            kind: 'admin_medio',
            jornada: 'manana',
            date_from: fechaLunes,
            date_to: fechaLunes,
            status: 'pendiente',
            block_materials: [{ block_id: 'blk_am', date: fechaLunes, instructions: 'Guía página 12', attachments: [meta] }],
          },
        },
      ],
    }) as ApiSuccess;
    expect(reqRes.ok).toBe(true);

    // UTP no puede aprobar un bloque de tarde en una solicitud de mañana.
    const badResolve = post('core', utpTok, 'leave.resolve', {
      id: 'req_am_1',
      expectedRev: reqRes.rev,
      decision: 'aprobada',
      replacementMode: 'blocks',
      blockCoverages: [{ date: fechaLunes, block_id: 'blk_pm', start: '14:30', end: '16:00', user_id: 'usr_doc_b' }],
    });
    expect(codeOf(badResolve)).toBe('VALIDATION_ERROR');

    // UTP aprueba asignando la cobertura de blk_am a usr_doc_b (a quien reemplaza usr_reemp).
    const okResolve = post('core', utpTok, 'leave.resolve', {
      id: 'req_am_1',
      expectedRev: reqRes.rev,
      decision: 'aprobada',
      replacementMode: 'blocks',
      blockCoverages: [{ date: fechaLunes, block_id: 'blk_am', start: '08:00', end: '09:30', user_id: 'usr_doc_b' }],
    }) as ApiSuccess;
    expect(okResolve.ok).toBe(true);

    // Login real de usr_reemp (replaces_user_id: 'usr_doc_b'): hereda curso crs_2a y acceso al material del bloque.
    const loginActivo = post('core', '', 'auth.loginGoogle', { idToken: 'hdr.usr_reemp.sig' }) as ApiSuccess;
    expect(loginActivo.ok).toBe(true);
    const reempTokActivo = (loginActivo.data as { token: string; user: { courses: string[]; replacesUserId: string | null } }).token;
    expect((loginActivo.data as { user: { courses: string[]; replacesUserId: string | null } }).user).toMatchObject({ courses: ['crs_2a'], replacesUserId: 'usr_doc_b' });

    // Mientras el reemplazo está vigente: usr_reemp ve el material en sync(absences) y descarga el adjunto; PIE (no asignado) no.
    const absReemp = syncRows('core', reempTokActivo, 'absences').upserts[0]!;
    expect((absReemp.block_materials as unknown[]).length).toBe(1);
    expect(post('core', reempTokActivo, 'leave.getAttachment', { fileId: meta.fileId }).ok).toBe(true);
    expect(codeOf(post('core', tokenOf(PIE), 'leave.getAttachment', { fileId: meta.fileId }))).toBe('FORBIDDEN');

    // En API_LIBRO, usr_reemp hereda acceso al curso crs_2a, pero NO a registros reservados del titular.
    const privEv = post('libro', tokenOf(DOC_B), 'mutate', {
      ops: [
        { table: 'student_events', op: 'upsert', id: 'sev_priv_tit', expectedRev: 0, data: { student_id: 'stu_2', course_id: 'crs_2a', date: fechaLunes, area: 'docente', kind: 'entrevista', confidentiality: 'restricted', summary: 'Confidencial titular', details: {} } },
      ],
    });
    expect(privEv.ok).toBe(true);
    const vistoLibro = syncRows('libro', reempTokActivo, 'student_events').upserts[0]!;
    expect(vistoLibro).toMatchObject({ id: 'sev_priv_tit', restricted: true });
    expect(vistoLibro.summary).toBeUndefined();

    // CADUCIDAD DEL REEMPLAZO: admin retira replaces_user_id y sube session_ver.
    const reempRow = syncRows('core', adminTok, 'users').upserts.find((u) => u.id === 'usr_reemp')!;
    const finReemp = post('core', adminTok, 'mutate', {
      ops: [{ table: 'users', op: 'upsert', id: 'usr_reemp', expectedRev: reempRow.rev, data: { ...reempRow, replaces_user_id: '', session_ver: 1 } }],
    });
    expect(finReemp.ok).toBe(true);

    // 1) El JWT anterior queda revocado de inmediato en CORE y LIBRO.
    expect(codeOf(post('core', reempTokActivo, 'leave.getAttachment', { fileId: meta.fileId }))).toBe('AUTH_INVALID');
    expect(codeOf(post('libro', reempTokActivo, 'sync', { tables: ['student_events'], sinceRev: 0 }))).toBe('AUTH_INVALID');

    // 2) Al reingresar tras el vencimiento, pierde cursos del titular, material del permiso y descarga del adjunto.
    const loginVencido = post('core', '', 'auth.loginGoogle', { idToken: 'hdr.usr_reemp.sig' }) as ApiSuccess;
    const reempTokVencido = (loginVencido.data as { token: string; user: { courses: string[]; replacesUserId: string | null } }).token;
    expect((loginVencido.data as { user: { courses: string[]; replacesUserId: string | null } }).user).toMatchObject({ courses: [], replacesUserId: null });
    expect((syncRows('core', reempTokVencido, 'absences').upserts[0]!.block_materials as unknown[])).toEqual([]);
    expect(codeOf(post('core', reempTokVencido, 'leave.getAttachment', { fileId: meta.fileId }))).toBe('FORBIDDEN');
    expect(syncRows('libro', reempTokVencido, 'student_events').upserts).toEqual([]);

    // 3) Si UTP reasigna la cobertura del bloque a PIE, usr_doc_b también pierde el material y el adjunto.
    const absActual = syncRows('core', utpTok, 'absences').upserts[0]!;
    expect(post('core', tokenOf(DOC_B), 'leave.getAttachment', { fileId: meta.fileId }).ok).toBe(true);
    expect(
      post('core', utpTok, 'mutate', {
        ops: [
          {
            table: 'absences',
            op: 'upsert',
            id: absActual.id,
            expectedRev: absActual.rev,
            data: { ...absActual, block_coverages: [{ date: fechaLunes, block_id: 'blk_am', start: '08:00', end: '09:30', user_id: 'usr_pie' }] },
          },
        ],
      }).ok,
    ).toBe(true);
    expect(codeOf(post('core', tokenOf(DOC_B), 'leave.getAttachment', { fileId: meta.fileId }))).toBe('FORBIDDEN');
    expect(post('core', tokenOf(PIE), 'leave.getAttachment', { fileId: meta.fileId }).ok).toBe(true);
  });

  it('rechaza reservas solapadas secuenciales del mismo espacio con CONFLICT, y respeta expectedRev y soft-delete tombstone', () => {
    const docATok = tokenOf(DOC_A);
    const docBTok = tokenOf(DOC_B);
    const fecha = `${TEST_YEAR}-06-18`;

    const r1 = post('core', docATok, 'mutate', {
      ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_1', expectedRev: 0, data: { space_id: 'spc_lab', date: fecha, start: '09:00', end: '10:30', user_id: 'usr_doc_a', activity: 'Lab 1' } }],
    }) as ApiSuccess;
    expect(r1.ok).toBe(true);

    // Choque horario por otro usuario → 409 CONFLICT.
    const rClash = post('core', docBTok, 'mutate', {
      ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_2', expectedRev: 0, data: { space_id: 'spc_lab', date: fecha, start: '10:00', end: '11:30', user_id: 'usr_doc_b', activity: 'Lab 2' } }],
    });
    expect(codeOf(rClash)).toBe('CONFLICT');

    // Control optimista: expectedRev atrasado falla con CONFLICT.
    const rUpd = post('core', docATok, 'mutate', {
      ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_1', expectedRev: r1.rev, data: { space_id: 'spc_lab', date: fecha, start: '09:00', end: '10:15', user_id: 'usr_doc_a', activity: 'Lab 1 editado' } }],
    }) as ApiSuccess;
    expect(rUpd.ok).toBe(true);
    const rStale = post('core', tokenOf(UTP), 'mutate', {
      ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_1', expectedRev: r1.rev, data: { space_id: 'spc_lab', date: fecha, start: '09:00', end: '10:00', user_id: 'usr_doc_a' } }],
    });
    expect(codeOf(rStale)).toBe('CONFLICT');

    // Soft-delete (tombstone): se propaga en delta sync como deletes y libera el horario.
    const revBeforeDel = rUpd.rev!;
    const rDel = post('core', docATok, 'mutate', {
      ops: [{ table: 'space_bookings', op: 'delete', id: 'res_1', expectedRev: revBeforeDel }],
    });
    expect(rDel.ok).toBe(true);
    const delta = syncRows('core', docBTok, 'space_bookings', revBeforeDel);
    expect(delta.deletes).toEqual(['res_1']);
    expect(delta.upserts).toEqual([]);

    // Tras la baja lógica, el horario queda disponible para otro docente.
    const rLibre = post('core', docBTok, 'mutate', {
      ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_3', expectedRev: 0, data: { space_id: 'spc_lab', date: fecha, start: '09:00', end: '10:30', user_id: 'usr_doc_b', activity: 'Lab libre' } }],
    });
    expect(rLibre.ok).toBe(true);
  });
});

describe('G5, G9–G14 · Libro, privacidad de casos, salud, retiros, talleres y apuntes docentes', () => {
  it('casos reservados y sus evidencias: invisibilidad absoluta para perfiles excluidos en sync, delta y files.get', () => {
    const convTok = tokenOf(CONV);
    const docBTok = tokenOf(DOC_B);
    const casoId = `cas_${TEST_YEAR}_0001`;

    // Evento base previo para probar delta sync.
    const baseEv = post('libro', tokenOf(DOC_A), 'mutate', {
      ops: [{ table: 'student_events', op: 'upsert', id: 'sev_base', expectedRev: 0, data: { student_id: 'stu_1', course_id: 'crs_1a', date: `${TEST_YEAR}-05-02`, area: 'docente', kind: 'anotacion', summary: 'Registro normal', details: {} } }],
    }) as ApiSuccess;
    const revBase = baseEv.rev!;

    // Convivencia abre caso reservado compartido únicamente con usr_doc_b y sube acta adjunta.
    const cre = post('libro', convTok, 'mutate', {
      ops: [
        {
          table: 'cases',
          op: 'upsert',
          id: casoId,
          expectedRev: 0,
          data: { status: 'investigacion', date: `${TEST_YEAR}-05-04`, student_ids: ['stu_1', 'stu_2'], course_ids: ['crs_1a', 'crs_2a'], shared_with: ['usr_doc_b'], relato: 'Relato reservado sintético' },
        },
      ],
    }) as ApiSuccess;
    expect(cre.ok).toBe(true);

    const up = post('libro', convTok, 'files.upload', {
      id: 'ev_caso_01',
      scope_type: 'case',
      scope_id: casoId,
      title: 'Acta reservada',
      name: 'acta-caso.pdf',
      mimeType: 'application/pdf',
      dataBase64: PDF_B64,
    }) as ApiSuccess;
    expect(up.ok).toBe(true);

    // Convivencia, admin con libro.protocolos explícito y usr_doc_b (compartido) ven caso y descargan adjunto.
    for (const allowed of [CONV, ADMIN_PROT, DOC_B]) {
      const tok = tokenOf(allowed);
      expect(syncRows('libro', tok, 'cases').upserts.map((r) => r.id)).toEqual([casoId]);
      expect(syncRows('libro', tok, 'evidences').upserts.map((r) => r.id)).toEqual(['ev_caso_01']);
      expect(post('libro', tok, 'files.get', { id: 'ev_caso_01' }).ok).toBe(true);
    }

    // Perfiles excluidos (incluidos admin SIN libro.protocolos, UTP, docente del curso, PIE, enfermería, paradocente): cero rastro.
    for (const excluded of [ADMIN, UTP, DOC_A, PIE, ENF, PARA]) {
      const tok = tokenOf(excluded);
      expect(syncRows('libro', tok, 'cases').upserts).toEqual([]);
      const deltaCaso = syncRows('libro', tok, 'cases', revBase);
      expect([excluded.sub, deltaCaso.upserts, deltaCaso.deletes]).toEqual([excluded.sub, [], []]);
      if (excluded.role === 'paradocente') {
        expect(codeOf(post('libro', tok, 'sync', { tables: ['evidences'], sinceRev: 0 }))).toBe('FORBIDDEN');
      } else {
        expect(syncRows('libro', tok, 'evidences').upserts).toEqual([]);
        const deltaEv = syncRows('libro', tok, 'evidences', revBase);
        expect([excluded.sub, deltaEv.upserts, deltaEv.deletes]).toEqual([excluded.sub, [], []]);
      }
      expect(codeOf(post('libro', tok, 'files.get', { id: 'ev_caso_01' }))).toBe('FORBIDDEN');
    }

    // Al revocar acceso a usr_doc_b, solo usr_doc_b recibe tombstone; los excluidos siguen sin enterarse.
    const revAntesRevocar = (up as ApiSuccess).rev!;
    const revCaso = syncRows('libro', convTok, 'cases').upserts[0]!.rev;
    expect(
      post('libro', convTok, 'mutate', {
        ops: [
          {
            table: 'cases',
            op: 'upsert',
            id: casoId,
            expectedRev: revCaso,
            data: { status: 'seguimiento', date: `${TEST_YEAR}-05-04`, student_ids: ['stu_1', 'stu_2'], course_ids: ['crs_1a', 'crs_2a'], shared_with: [], relato: 'Relato reservado sintético' },
          },
        ],
      }).ok,
    ).toBe(true);

    expect(syncRows('libro', docBTok, 'cases', revAntesRevocar).deletes).toEqual([casoId]);
    expect(syncRows('libro', docBTok, 'evidences', revAntesRevocar).deletes).toEqual(['ev_caso_01']);
    expect(codeOf(post('libro', docBTok, 'files.get', { id: 'ev_caso_01' }))).toBe('FORBIDDEN');
    expect(syncRows('libro', tokenOf(DOC_A), 'cases', revAntesRevocar).deletes).toEqual([]);
    expect(syncRows('libro', tokenOf(UTP), 'cases', revAntesRevocar).deletes).toEqual([]);
  });

  it('asistencia, entrevistas reservadas con acuerdos heredados, retiros, ficha de salud y nombre social', () => {
    const paraTok = tokenOf(PARA);
    const docATok = tokenOf(DOC_A);
    const utpTok = tokenOf(UTP);
    const enfTok = tokenOf(ENF);
    const convTok = tokenOf(CONV);

    // 1) Asistencia: paradocente marca días y el servidor calcula totales; docente solo consulta.
    const attData = { course_id: 'crs_1a', student_id: 'stu_1', month: `${TEST_YEAR}-05`, days: { '04': { st: 'A' }, '05': { st: 'T' }, '06': { st: 'P' } } };
    expect(codeOf(post('libro', docATok, 'mutate', { ops: [{ table: 'attendance', op: 'upsert', id: `att_stu_1_${TEST_YEAR}05`, expectedRev: 0, data: attData }] }))).toBe('FORBIDDEN');
    const attOk = post('libro', paraTok, 'mutate', { ops: [{ table: 'attendance', op: 'upsert', id: `att_stu_1_${TEST_YEAR}05`, expectedRev: 0, data: attData }] });
    expect(attOk.ok).toBe(true);
    expect(syncRows('libro', docATok, 'attendance').upserts[0]!.totals).toMatchObject({ ausentes: 1, atrasos: 1, presentes: 2, registrados: 3 });

    // 2) Entrevista/protocolo reservado y acuerdo derivado: un docente excluido no recibe el acuerdo ni el texto.
    const prot = post('libro', convTok, 'mutate', {
      ops: [
        { table: 'student_events', op: 'upsert', id: 'sev_prot_1', expectedRev: 0, data: { student_id: 'stu_1', course_id: 'crs_1a', date: `${TEST_YEAR}-05-06`, area: 'convivencia', kind: 'protocolo', summary: 'Contenido reservado protocolo', details: {} } },
        { table: 'agreements', op: 'upsert', id: 'agr_prot_1', expectedRev: 0, data: { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', event_id: 'sev_prot_1', due_date: `${TEST_YEAR}-05-20`, responsible_id: 'usr_conv', status: 'pendiente', text: 'Seguimiento reservado' } },
      ],
    });
    expect(prot.ok).toBe(true);
    const evParaDoc = syncRows('libro', docATok, 'student_events').upserts.find((e) => e.id === 'sev_prot_1')!;
    expect(evParaDoc).toMatchObject({ restricted: true, confidentiality: 'restricted' });
    expect(evParaDoc.summary).toBeUndefined();
    expect(syncRows('libro', docATok, 'agreements').upserts).toEqual([]);
    expect(syncRows('libro', convTok, 'agreements').upserts.map((a) => a.id)).toEqual(['agr_prot_1']);

    // 3) Ficha de salud: enfermería completa; docente del curso y UTP solo «qué hacer»; docente Simce readCourses sin acceso.
    const salud = { student_id: 'stu_1', que_hacer: 'Aplicar protocolo de enfermería', condiciones: [{ tipo: 'alergia', detalle: 'Detalle clínico sintético' }], medicamentos: 'Medicamento sintético', observaciones: 'Obs clínica' };
    expect(post('core', enfTok, 'mutate', { ops: [{ table: 'student_health', op: 'upsert', id: 'shl_1', expectedRev: 0, data: salud }] }).ok).toBe(true);
    expect(post('core', enfTok, 'mutate', { ops: [{ table: 'student_health', op: 'upsert', id: 'shl_4b', expectedRev: 0, data: { ...salud, student_id: 'stu_4b' } }] }).ok).toBe(true);

    expect(syncRows('core', enfTok, 'student_health').upserts.find((h) => h.id === 'shl_1')).toMatchObject(salud);
    const saludDoc = syncRows('core', docATok, 'student_health').upserts.find((h) => h.id === 'shl_1')!;
    const saludUtp = syncRows('core', utpTok, 'student_health').upserts.find((h) => h.id === 'shl_1')!;
    for (const vista of [saludDoc, saludUtp]) {
      expect(vista).toMatchObject({ student_id: 'stu_1', que_hacer: 'Aplicar protocolo de enfermería' });
      expect(JSON.stringify(vista)).not.toMatch(/clínico|Medicamento sintético|Obs clínica/i);
    }
    // Docente de 4°A con readCourses=['crs_4b'] (nivel SIMCE) NO recibe student_health de 4°B.
    const doc4a = sesion('usr_doc_4a', 'docente', ['crs_4a'], [], { readCourses: ['crs_4b'] });
    expect(syncRows('core', tokenOf(doc4a), 'student_health').upserts).toEqual([]);
    expect(codeOf(post('core', paraTok, 'sync', { tables: ['student_health'], sinceRev: 0 }))).toBe('FORBIDDEN');

    // 4) Salidas durante jornada + restricción de retiro + nombre social preservado al importar.
    const stu1 = syncRows('core', utpTok, 'students').upserts.find((s) => s.id === 'stu_1')!;
    expect(
      post('core', utpTok, 'mutate', {
        ops: [
          {
            table: 'students',
            op: 'upsert',
            id: 'stu_1',
            expectedRev: stu1.rev,
            data: { ...stu1, nombre_social: 'Alex', retiro: { autorizados: [{ nombre: 'Tía Ficticia', relacion: 'Tía', telefono: '0000' }], restriccion: 'Restricción reservada judicial sintética' } },
          },
        ],
      }).ok,
    ).toBe(true);

    // Importación de nómina sin nombre_social ni retiro no borra esos campos (CORE_PRESERVE_FIELDS).
    const imp = post('core', tokenOf(ADMIN), 'admin.importBatch', {
      table: 'students',
      records: [{ id: 'stu_1', course_id: 'crs_1a', status: 'activo', nombres: 'Est Legal Uno', apellido_paterno: 'Prueba', apellido_materno: 'Uno' }],
    });
    expect(imp.ok).toBe(true);
    const stuPara = syncRows('core', paraTok, 'students').upserts.find((s) => s.id === 'stu_1')!;
    const stuDoc = syncRows('core', docATok, 'students').upserts.find((s) => s.id === 'stu_1')!;
    expect(stuPara).toMatchObject({ nombre_social: 'Alex', retiro: { restriccion: 'Restricción reservada judicial sintética' } });
    expect(stuDoc.retiro).toMatchObject({ hay_restriccion: true });
    expect(JSON.stringify(stuDoc)).not.toContain('judicial');

    // Inspectoría (paradocente) registra retiro y en student_events ve solo salidas (no protocolos ni anotaciones).
    const salida = post('libro', paraTok, 'mutate', {
      ops: [
        {
          table: 'student_events',
          op: 'upsert',
          id: 'sev_sal_1',
          expectedRev: 0,
          data: { student_id: 'stu_1', course_id: 'crs_1a', date: `${TEST_YEAR}-05-07`, area: 'inspectoria', kind: 'salida', status: 'abierto', details: { hora_salida: '11:15', motivo: 'Control dental', retira_nombre: 'Tía Ficticia', autorizado: true } },
        },
      ],
    });
    expect(salida.ok).toBe(true);
    expect(syncRows('libro', paraTok, 'student_events').upserts.map((e) => e.id)).toEqual(['sev_sal_1']);
  });

  it('talleres multi-curso, notas de apoyo, leccionario (privacidad y compartición con UTP) y adhesivas privadas', () => {
    const utpTok = tokenOf(UTP);
    const docATok = tokenOf(DOC_A);
    const docBTok = tokenOf(DOC_B);
    const adminTok = tokenOf(ADMIN);
    const dia = `${TEST_YEAR}-05-08`;

    // 1) Taller multi-curso: responsable (usr_doc_a, solo crs_1a) ve estudiantes de crs_1a y crs_2a y toma asistencia.
    const taller = {
      taller_id: 'mtx_robotica',
      status: 'abierto',
      titulo: 'Robótica',
      responsible_ids: ['usr_doc_a'],
      cupos: 2,
      estudiantes: [
        { student_id: 'stu_1', nombre: 'Prueba Uno Alex', curso: '1° A', desde: dia, hasta: '' },
        { student_id: 'stu_2', nombre: 'Prueba Dos Est', curso: '2° A', desde: dia, hasta: '' },
      ],
      sesiones: [],
    };
    const wCre = post('libro', utpTok, 'mutate', { ops: [{ table: 'workshops', op: 'upsert', id: 'wsh_robotica', expectedRev: 0, data: taller }] }) as ApiSuccess;
    expect(wCre.ok).toBe(true);
    expect(syncRows('libro', docATok, 'workshops').upserts[0]!.estudiantes).toHaveLength(2);
    expect(syncRows('libro', docBTok, 'workshops').upserts).toEqual([]);
    const wActual = syncRows('libro', docATok, 'workshops').upserts[0]!;
    expect(
      post('libro', docATok, 'mutate', {
        ops: [{ table: 'workshops', op: 'upsert', id: 'wsh_robotica', expectedRev: wActual.rev, data: { ...wActual, sesiones: [{ fecha: dia, ausentes: ['stu_2'], justificados: [], nota: 'Primera sesión' }] } }],
      }).ok,
    ).toBe(true);
    // Responsable no puede modificar cupos ni inscritos.
    expect(
      codeOf(
        post('libro', docATok, 'mutate', {
          ops: [{ table: 'workshops', op: 'upsert', id: 'wsh_robotica', expectedRev: wActual.rev + 1, data: { ...wActual, cupos: 10 } }],
        }),
      ),
    ).toBe('FORBIDDEN');

    // 2) Notas de apoyo y leccionario: privados por defecto, compartibles explícitamente con UTP (solo lectura).
    const notas = { kind: 'notas', course_id: 'crs_1a', asignatura: 'lenguaje', periodo: 's1', visibility: 'propio', columnas: [{ id: 'c1', titulo: 'Control 1' }], filas: { stu_1: { c1: 62 } } };
    const lecc = { kind: 'clases', course_id: 'crs_1a', asignatura: 'lenguaje', periodo: `${TEST_YEAR}-05`, visibility: 'propio', clases: [{ fecha: dia, bloque: '08:00', objetivo: 'Comprensión lectora', hecho: 'Guía 1', pendiente: '', oas: [] }] };
    const idNotas = teacherRecordId(notas, 'usr_doc_a');
    const idLecc = teacherRecordId(lecc, 'usr_doc_a');

    const trCre = post('libro', docATok, 'mutate', {
      ops: [
        { table: 'teacher_records', op: 'upsert', id: idNotas, expectedRev: 0, data: notas },
        { table: 'teacher_records', op: 'upsert', id: idLecc, expectedRev: 0, data: lecc },
        { table: 'teacher_records', op: 'upsert', id: 'trc_adh_1', expectedRev: 0, data: { kind: 'adhesiva', texto: 'Nota adhesiva privada', visibility: 'compartido', color: 'amarillo' } },
      ],
    }) as ApiSuccess;
    expect(trCre.ok).toBe(true);

    // Nadie más ve apuntes propios ni adhesivas (tampoco UTP, admin ni un reemplazante del autor).
    const reempDeA = sesion('usr_reemp_a', 'docente', ['crs_1a'], [], { replacesUserId: 'usr_doc_a' });
    for (const otro of [UTP, ADMIN, DOC_B, reempDeA]) {
      expect(syncRows('libro', tokenOf(otro), 'teacher_records').upserts).toEqual([]);
    }
    // Las adhesivas se fuerzan a 'propio' aunque el cliente pida 'compartido'.
    expect(syncRows('libro', docATok, 'teacher_records').upserts.find((r) => r.id === 'trc_adh_1')!.visibility).toBe('propio');

    // Al compartir explícitamente el leccionario, UTP y admin lo leen pero no lo editan; las notas propias y adhesivas siguen ocultas.
    const revLecc = syncRows('libro', docATok, 'teacher_records').upserts.find((r) => r.id === idLecc)!.rev;
    const comp = post('libro', docATok, 'mutate', {
      ops: [{ table: 'teacher_records', op: 'upsert', id: idLecc, expectedRev: revLecc, data: { ...lecc, visibility: 'compartido' } }],
    }) as ApiSuccess;
    expect(comp.ok).toBe(true);
    expect(syncRows('libro', utpTok, 'teacher_records').upserts.map((r) => r.id)).toEqual([idLecc]);
    expect(syncRows('libro', adminTok, 'teacher_records').upserts.map((r) => r.id)).toEqual([idLecc]);
    expect(syncRows('libro', tokenOf(reempDeA), 'teacher_records').upserts).toEqual([]);
    expect(codeOf(post('libro', utpTok, 'mutate', { ops: [{ table: 'teacher_records', op: 'upsert', id: idLecc, expectedRev: comp.rev, data: { ...lecc, visibility: 'compartido' } }] }))).toBe('FORBIDDEN');

    // Al dejar de compartir, UTP recibe tombstone en delta; los demás no reciben nada.
    const revComp = comp.rev!;
    expect(post('libro', docATok, 'mutate', { ops: [{ table: 'teacher_records', op: 'upsert', id: idLecc, expectedRev: revComp, data: { ...lecc, visibility: 'propio' } }] }).ok).toBe(true);
    expect(syncRows('libro', utpTok, 'teacher_records', revComp).deletes).toEqual([idLecc]);
    expect(syncRows('libro', docBTok, 'teacher_records', revComp).deletes).toEqual([]);
  });
});

describe('G6 · Material: Drive, cuarentena PII, carpeta de errores y continuidad de planificaciones', () => {
  it('subida docente, reubicación atómica, cuarentena PII aislada, revisión de errores UTP y planificaciones por autor', () => {
    const docATok = tokenOf(DOC_A);
    const docBTok = tokenOf(DOC_B);
    const utpTok = tokenOf(UTP);
    const adminTok = tokenOf(ADMIN);

    // 1) Docente A sube material a carpeta de entrada como 'pendiente': invisible para Docente B.
    const up = post('material', docATok, 'files.upload', {
      id: 'mat_guia_01',
      name: 'guia-fracciones.pdf',
      mimeType: 'application/pdf',
      dataBase64: PDF_B64,
      ciclo: '2° Ciclo',
      curso: '5-basico',
      asignatura: 'matematica',
      unidad: '1',
      kind: 'guia',
      oas: ['oa_5b_mat_07'],
      extracto: 'Extracto con dato sensible simulado',
    }) as ApiSuccess;
    expect(up.ok).toBe(true);
    expect(syncRows('material', docATok, 'materials').upserts.map((m) => m.id)).toEqual(['mat_guia_01']);
    expect(syncRows('material', docBTok, 'materials').upserts).toEqual([]);
    expect(codeOf(post('material', docBTok, 'files.get', { id: 'mat_guia_01' }))).toBe('FORBIDDEN');

    // 2) UTP publica en banco: ahora Docente B puede verlo y descargarlo.
    const rPub = post('material', utpTok, 'files.relocate', { id: 'mat_guia_01', expectedRev: up.rev, destino: 'banco' }) as ApiSuccess;
    expect(rPub.ok).toBe(true);
    expect(syncRows('material', docBTok, 'materials').upserts.map((m) => m.id)).toEqual(['mat_guia_01']);
    expect(post('material', docBTok, 'files.get', { id: 'mat_guia_01' }).ok).toBe(true);

    // 3) UTP envía a cuarentena PII: se crea pii_quarantine, nadie descarga desde cuarentena, UTP no ve extracto y solo admin con material.quarantine_admin puede sacarlo.
    const rQrn = post('material', utpTok, 'files.relocate', { id: 'mat_guia_01', expectedRev: rPub.rev, destino: 'cuarentena', reason: 'Posible nómina de curso' }) as ApiSuccess;
    expect(rQrn.ok).toBe(true);
    expect(syncRows('material', docBTok, 'materials').upserts).toEqual([]);
    expect(syncRows('material', utpTok, 'materials').upserts[0]!.extracto).toBeUndefined();
    expect(codeOf(post('material', utpTok, 'sync', { tables: ['pii_quarantine'], sinceRev: 0 }))).toBe('FORBIDDEN');
    expect(syncRows('material', adminTok, 'pii_quarantine').upserts).toMatchObject([{ id: 'qrn_guia_01', status: 'pendiente' }]);
    for (const u of [DOC_A, UTP, ADMIN]) {
      expect(codeOf(post('material', tokenOf(u), 'files.get', { id: 'mat_guia_01' }))).toBe('FORBIDDEN');
    }
    expect(codeOf(post('material', utpTok, 'files.relocate', { id: 'mat_guia_01', expectedRev: rQrn.rev, destino: 'archivo' }))).toBe('FORBIDDEN');
    const rOut = post('material', adminTok, 'files.relocate', { id: 'mat_guia_01', expectedRev: rQrn.rev, destino: 'archivo' }) as ApiSuccess;
    expect(rOut.ok).toBe(true);
    expect(syncRows('material', adminTok, 'pii_quarantine').upserts[0]!.status).toBe('resuelto');

    // 4) Carpeta de errores / revisión docente (`material_reviews`): solo UTP/admin leen y actualizan seguimiento preservando `highlighted`.
    const impRev = post('material', utpTok, 'admin.importBatch', {
      table: 'material_reviews',
      records: [
        {
          id: 'mrv_err_1',
          material_id: 'mat_guia_01',
          drive_id: 'drv_sim_original',
          name: 'guia-fracciones.pdf',
          anio: TEST_YEAR,
          ciclo: '2° Ciclo',
          curso: '5-basico',
          asignatura: 'matematica',
          teacher_ids: ['usr_doc_a'],
          severity: 'critico',
          categories: ['oa_incoherente'],
          findings: [{ categoria: 'oa_incoherente', severidad: 'critico', titulo: 'OA no coincide', evidencia: 'Ítem 2' }],
          highlighted: [{ teacher_id: 'usr_doc_a', drive_id: 'drv_carpeta_errores_01' }],
          follow_up: 'pendiente',
        },
      ],
    });
    expect(impRev.ok).toBe(true);
    expect(codeOf(post('material', docATok, 'sync', { tables: ['material_reviews'], sinceRev: 0 }))).toBe('FORBIDDEN');
    const revRow = syncRows('material', utpTok, 'material_reviews').upserts[0]!;
    const seg = post('material', utpTok, 'mutate', {
      ops: [{ table: 'material_reviews', op: 'upsert', id: 'mrv_err_1', expectedRev: revRow.rev, data: { ...revRow, follow_up: 'conversado', follow_note: 'Acordada corrección', severity: 'limpio' } }],
    });
    expect(seg.ok).toBe(true);
    // El servidor conserva hallazgos, severidad y copia destacada de la carpeta de errores.
    expect(syncRows('material', utpTok, 'material_reviews').upserts[0]).toMatchObject({
      severity: 'critico',
      follow_up: 'conversado',
      highlighted: [{ teacher_id: 'usr_doc_a', drive_id: 'drv_carpeta_errores_01' }],
    });

    // 5) Planificaciones: el autor y UTP editan; otro docente solo lee.
    const planOp = { table: 'unit_plannings', op: 'upsert', id: 'upl_1', expectedRev: 0, data: { anio: TEST_YEAR, curso: '5-basico', asignatura: 'matematica', unidad: '1', status: 'borrador', title: 'Unidad 1', oas: ['oa_5b_mat_07'], lessons: [] } };
    const pCre = post('material', docATok, 'mutate', { ops: [planOp] }) as ApiSuccess;
    expect(pCre.ok).toBe(true);
    expect(syncRows('material', docBTok, 'unit_plannings').upserts.map((p) => p.id)).toEqual(['upl_1']);
    expect(codeOf(post('material', docBTok, 'mutate', { ops: [{ ...planOp, expectedRev: pCre.rev, data: { ...planOp.data, title: 'Modificado ajeno' } }] }))).toBe('FORBIDDEN');
    expect(post('material', utpTok, 'mutate', { ops: [{ ...planOp, expectedRev: pCre.rev, data: { ...planOp.data, status: 'revisada' } }] }).ok).toBe(true);
  });
});

describe('G15 · Calendario familiar público y feed web sin sesión (cero filtración privada)', () => {
  it('public.cursos, public.evaluaciones y public.webFeed exponen solo campos públicos sanitizados sin token', () => {
    const utpTok = tokenOf(UTP);
    const docATok = tokenOf(DOC_A);
    const fecha = `${TEST_YEAR}-06-20`;

    // Evaluación con título, notas internas y autor: nada de eso puede salir en public.evaluaciones.
    expect(
      post('libro', docATok, 'mutate', {
        ops: [
          {
            table: 'evaluations',
            op: 'upsert',
            id: 'evl_pub_1',
            expectedRev: 0,
            data: {
              date: fecha,
              course_id: 'crs_1a',
              asignatura: 'matematica',
              tipo: 'prueba',
              titulo: 'Prueba con Est Legal Uno - link interno #/estudiantes/stu_1',
              notas: 'Observación confidencial interna para PIE',
            },
          },
        ],
      }).ok,
    ).toBe(true);

    // Eventos del calendario: uno público (web=true) y otro interno (web=false).
    expect(
      post('core', utpTok, 'mutate', {
        ops: [
          {
            table: 'calendar_events',
            op: 'upsert',
            id: 'cal_pub',
            expectedRev: 0,
            data: { date: fecha, time: '10:00', title: 'Acto institucional', section: 'COLEGIO', web: true, public_detail: 'Abierto a familias', detail_lines: ['Nota interna solo docentes'], space_id: 'spc_lab' },
          },
          {
            table: 'calendar_events',
            op: 'upsert',
            id: 'cal_priv',
            expectedRev: 0,
            data: { date: fecha, time: '15:00', title: 'Consejo reservado Est Legal Uno', section: 'COLEGIO', web: false, public_detail: 'No publicar' },
          },
        ],
      }).ok,
    ).toBe(true);

    // GET sin sesión: public.cursos devuelve solo id y nombre (sin profesor_jefe_id ni estado interno).
    const rCursos = getPub('core', { action: 'public.cursos' }) as ApiSuccess;
    expect(rCursos.ok).toBe(true);
    const cursos = (rCursos.data as { cursos: Record<string, unknown>[] }).cursos;
    expect(cursos.length).toBeGreaterThan(0);
    for (const c of cursos) expect(Object.keys(c).sort()).toEqual(['id', 'nombre']);
    expect(JSON.stringify(rCursos.data)).not.toContain('usr_doc_a');

    // GET sin sesión: public.evaluaciones devuelve estrictamente fecha, asignatura y tipo.
    const rEval = getPub('libro', { action: 'public.evaluaciones', curso: 'crs_1a' }) as ApiSuccess;
    expect(rEval.ok).toBe(true);
    const evals = (rEval.data as { evaluaciones: Record<string, unknown>[] }).evaluaciones;
    expect(evals).toEqual([{ fecha, asignatura: 'matematica', tipo: 'prueba' }]);
    const dumpEval = JSON.stringify(rEval.data);
    expect(dumpEval).not.toContain('Est Legal Uno');
    expect(dumpEval).not.toContain('#/estudiantes');
    expect(dumpEval).not.toContain('confidencial');
    expect(dumpEval).not.toContain('usr_doc_a');

    // GET sin sesión: public.webFeed solo incluye web=true y excluye detail_lines e internos.
    const rFeed = getPub('core', { action: 'public.webFeed' }) as ApiSuccess;
    expect(rFeed.ok).toBe(true);
    const feedEvents = (rFeed.data as { events: Record<string, unknown>[] }).events;
    expect(feedEvents.map((e) => e.id)).toEqual(['cal_pub']);
    expect(Object.keys(feedEvents[0]!).sort()).toEqual(['date', 'id', 'public_detail', 'section', 'time', 'title']);
    const dumpFeed = JSON.stringify(rFeed.data);
    expect(dumpFeed).not.toContain('Est Legal Uno');
    expect(dumpFeed).not.toContain('Nota interna solo docentes');
    expect(dumpFeed).not.toContain('cal_priv');
  });
});
