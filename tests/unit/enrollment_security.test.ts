/**
 * Seguridad, permisos de Inspectoría y protección de datos para matrícula anual (docs/15c §3 y §5).
 * Todos los datos de prueba son 100% ficticios (sin PII ni RUTs reales).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { coreAuthActions } from '../../backends/api-core/src/auth';
import { healthAuthorize, healthVisible } from '../../backends/api-core/src/health_rules';
import { coreAuthorize, corePreFilter, coreRecordFilter } from '../../backends/api-core/src/policy';
import { coreService } from '../../backends/api-core/src/service';
import { caseVisible } from '../../backends/api-libro/src/case_rules';
import { canApprovePlan, planAuthorize, preparePlan } from '../../backends/api-libro/src/plan_rules';
import { libroService } from '../../backends/api-libro/src/service';
import { ENROLLMENT_PERMS } from '../../backends/shared/enrollment';
import { signJwt, type SessionClaims, type SessionInput } from '../../backends/shared/jwt_auth';
import { ALL_PERMS, courseScope, effectivePerms, isRole, ROLE_AREAS, ROLE_PERMS, roleAreas, ROLES, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiFailure, type ApiSuccess } from '../../backends/shared/router';
import { makeMinSessionVer } from '../../backends/shared/session_revocation';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo } from '../../backends/shared/types';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;

const noGoogle: GoogleTokenInfo = {
  fetch() {
    throw new Error('no usado');
  },
};

const noUsado = () => {
  throw new Error('no usado');
};

function makeSession(
  sub: string,
  role: Role,
  opts: { courses?: string[]; readCourses?: string[]; extra?: string[]; revoked?: string[]; sessionVer?: number; replacesUserId?: string | null } = {},
): SessionInput {
  return {
    sub,
    email: `${sub}@example.cl`,
    role,
    perms: effectivePerms(role, opts.extra ?? [], opts.revoked ?? []),
    courses: courseScope(role, opts.courses ?? []),
    ...(opts.readCourses ? { readCourses: opts.readCourses } : {}),
    replacesUserId: opts.replacesUserId ?? null,
    sessionVer: opts.sessionVer ?? 0,
  };
}

function asClaims(s: SessionInput): SessionClaims {
  return { ...s, iss: 'mch-plataforma', iat: 0, exp: 3600 };
}

function coreRouter(opts: { withPreFilter?: boolean; withRevocation?: boolean } = {}) {
  const cfg = coreService({ tokenInfo: () => noGoogle, drive: () => env.drive, mail: noUsado });
  const { preFilter, ...rest } = cfg;
  return createRouter({
    service: 'API_CORE',
    version: '0.20.0',
    schema: env.schema,
    deps: { ...env },
    logger: { error: () => {}, warn: () => {} },
    ...rest,
    ...(opts.withPreFilter !== false ? { preFilter } : {}),
    ...(opts.withRevocation ? { minSessionVer: makeMinSessionVer(env, env.schema) } : {}),
  });
}

function libroRouter() {
  const cfg = libroService({ drive: () => env.drive, http: noUsado, mail: noUsado });
  return createRouter({
    service: 'API_LIBRO',
    version: '0.20.0',
    schema: env.schema,
    deps: { ...env },
    logger: { error: () => {}, warn: () => {} },
    ...cfg,
  });
}

function tokenOf(user: SessionInput): string {
  return signJwt(user, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
}

function postCore(user: SessionInput, action: string, payload: Record<string, unknown>, opts?: { withPreFilter?: boolean; withRevocation?: boolean }) {
  return coreRouter(opts).handlePost(JSON.stringify({ action, token: tokenOf(user), payload }));
}

function postLibro(user: SessionInput, action: string, payload: Record<string, unknown>) {
  return libroRouter().handlePost(JSON.stringify({ action, token: tokenOf(user), payload }));
}

const code = (r: unknown) => (r as ApiFailure).error?.code ?? 'OK';

function syncRows(user: SessionInput, table: string, sinceRev = 0, opts?: { withPreFilter?: boolean }): { rev: number; upserts: HeadlessRecord[]; deletes: string[] } {
  const res = postCore(user, 'sync', { tables: [table], sinceRev }, opts) as ApiSuccess;
  expect(res.ok).toBe(true);
  const data = res.data as { rev: number; changes: Record<string, { upserts: HeadlessRecord[]; deletes: string[] }> };
  return {
    rev: data.rev,
    upserts: data.changes[table]?.upserts ?? [],
    deletes: data.changes[table]?.deletes ?? [],
  };
}

function coreBook(): HeadlessBook {
  return new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
}

function libroBook(): HeadlessBook {
  return new HeadlessBook(env.schema.books.DB_LIBRO!, env.props.get('DB_LIBRO_2026_ID')!, env, env.schema.engine);
}

function seedCore(table: string, id: string, data: Record<string, unknown>) {
  return coreBook().mutate([{ table, op: 'upsert', id, expectedRev: 0, data }], { userId: 'usr_semilla' }).rev;
}

function seedLibro(table: string, id: string, data: Record<string, unknown>) {
  return libroBook().mutate([{ table, op: 'upsert', id, expectedRev: 0, data }], { userId: 'usr_semilla' }).rev;
}

const ADMIN = makeSession('usr_admin', 'admin');
const SECRETARIA = makeSession('usr_sec', 'secretaria');
const UTP = makeSession('usr_utp', 'directivo_utp');
const DOC_1A = makeSession('usr_doc1', 'docente', { courses: ['crs_1a'] });
const DOC_2A = makeSession('usr_doc2', 'docente', { courses: ['crs_2a'] });
const DOC_SIMCE = makeSession('usr_simce', 'docente', { courses: ['crs_1a'], readCourses: ['crs_2a'] });
const PIE_1A = makeSession('usr_pie', 'pie', { courses: ['crs_1a'] });
const CONV = makeSession('usr_conv', 'convivencia');
const PARA = makeSession('usr_para', 'paradocente');
const ENF = makeSession('usr_enf', 'asistente_enfermeria');

const MOVIMIENTO_DEMO = [
  {
    accion: 'formalizar',
    fecha: '2026-12-14',
    actor: 'usr_sec',
    motivo: 'Dato interno de secretaria',
    requestId: 'req-demo-001',
    resultado: { id: 'enr_mat_1a', student_id: 'stu_1', rev: 1, studentRev: 1, numero: '2027-001', status: 'matriculada' },
  },
];

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  env.props.set('GOOGLE_CLIENT_ID', 'cliente-prueba.apps.googleusercontent.com');
  env.props.set('ALLOWED_DOMAIN', 'example.cl');
  bootstrapService(env, 'API_CORE');
  bootstrapService(env, 'API_LIBRO');
});

describe('RBAC · permisos de matrícula y rol secretaria', () => {
  it('incluye los 6 permisos ENROLLMENT_PERMS en ALL_PERMS y el rol secretaria con alcance mínimo', () => {
    for (const perm of ENROLLMENT_PERMS) expect(ALL_PERMS).toContain(perm);
    expect(ROLES).toContain('secretaria');
    expect(isRole('secretaria')).toBe(true);
    expect(courseScope('secretaria', [])).toEqual(['*']);
    expect(ROLE_AREAS.secretaria).toEqual([]);
    expect(roleAreas('secretaria')).toEqual([]);

    // Decisión del colegio (02-01-2027): Inspectoría modifica la matrícula; Secretaría solo consulta e imprime.
    expect(ROLE_PERMS.secretaria).toEqual(['core.enrollment_read', 'core.enrollment_export']);
    expect(ROLE_PERMS.paradocente).toEqual(['core.enrollment_read', 'core.enrollment_edit', 'core.enrollment_formalize', 'core.enrollment_export', 'libro.attendance_edit']);
    for (const prohibido of [
      'core.enrollment_edit',
      'core.enrollment_formalize',
      'core.enrollment_cancel',
      'core.enrollment_identity',
      'core.imports',
      'libro.protocolos',
      'libro.edit_fichas',
      'libro.view_fichas',
      'libro.create_events',
      'libro.course_events',
      'libro.attendance_edit',
      'libro.quick_only',
      'core.admin',
      'core.users',
      'core.year_close',
      'material.plan_edit',
      'material.relocate',
    ]) {
      expect(ROLE_PERMS.secretaria).not.toContain(prohibido);
    }
  });

  it('admin recibe todos los permisos de matrícula; directivo_utp solo lectura por defecto', () => {
    for (const perm of ENROLLMENT_PERMS) expect(ROLE_PERMS.admin).toContain(perm);
    expect(ROLE_PERMS.admin).not.toContain('libro.protocolos');
    expect(ROLE_PERMS.admin).not.toContain('libro.quick_only');

    expect(ROLE_PERMS.directivo_utp).toContain('core.enrollment_read');
    for (const escritura of ['core.enrollment_edit', 'core.enrollment_formalize', 'core.enrollment_cancel', 'core.enrollment_identity', 'core.enrollment_export']) {
      expect(ROLE_PERMS.directivo_utp).not.toContain(escritura);
    }
  });
});

describe('matriz de perfiles y revocación por session_ver', () => {
  beforeEach(() => {
    seedCore('students', 'stu_1', {
      course_id: 'crs_1a',
      status: 'activo',
      rut: 'rut-ficticio-01',
      rut_norm: 'ficticio01',
      rutes_anteriores: ['IPE-2025-0001'],
      nombres: 'Estudiante Uno',
      direccion: 'Calle Demo 10',
      ficha_matricula: { apoderado: 'Persona Demo' },
      retiro: { autorizados: [{ nombre: 'Persona Demo', relacion: 'Madre', telefono: '' }], restriccion: 'Restriccion reservada' },
    });
    seedCore('students', 'stu_2', {
      course_id: 'crs_2a',
      status: 'activo',
      rut: 'rut-ficticio-02',
      rut_norm: 'ficticio02',
      nombres: 'Estudiante Dos',
    });
    seedCore('student_health', 'shl_1', {
      student_id: 'stu_1',
      que_hacer: 'Avisar a enfermería.',
      condiciones: [{ tipo: 'alergia', detalle: 'Condición ficticia' }],
      medicamentos: 'Medicamento ficticio',
      observaciones: 'Observación clínica ficticia',
    });
    seedCore('enrollments', 'enr_mat_1a', { student_id: 'stu_1', anio: 2027, numero: '2027-001', nivel: '1° Medio', course_id: 'crs_1a', status: 'matriculada', movimientos: MOVIMIENTO_DEMO });
    seedCore('enrollments', 'enr_mat_2a', { student_id: 'stu_2', anio: 2027, numero: '2027-002', nivel: '2° Medio', course_id: 'crs_2a', status: 'matriculada', movimientos: MOVIMIENTO_DEMO });
    seedCore('enrollments', 'enr_sin_curso', { student_id: 'stu_3', anio: 2027, numero: '2027-003', nivel: '1° Medio', course_id: '', status: 'matriculada', movimientos: MOVIMIENTO_DEMO });
    seedCore('enrollments', 'enr_pend', { student_id: 'stu_4', anio: 2027, numero: '', nivel: '1° Medio', course_id: 'crs_1a', status: 'pendiente', movimientos: MOVIMIENTO_DEMO });
    seedCore('enrollments', 'enr_borr', { student_id: 'stu_5', anio: 2027, numero: '', nivel: '1° Medio', course_id: 'crs_1a', status: 'borrador', movimientos: MOVIMIENTO_DEMO });
    seedCore('enrollments', 'enr_env', { student_id: 'stu_6', anio: 2027, numero: '', nivel: '1° Medio', course_id: 'crs_1a', status: 'enviada', movimientos: MOVIMIENTO_DEMO });
    seedCore('enrollments', 'enr_ret', { student_id: 'stu_7', anio: 2027, numero: '2027-004', nivel: '1° Medio', course_id: 'crs_1a', status: 'retirada', movimientos: MOVIMIENTO_DEMO });
    seedCore('enrollments', 'enr_anu', { student_id: 'stu_8', anio: 2027, numero: '2027-005', nivel: '1° Medio', course_id: 'crs_1a', status: 'anulada', movimientos: MOVIMIENTO_DEMO });
    seedCore('enrollment_forms', 'enf_1', {
      enrollment_id: 'enr_mat_1a',
      student_id: 'stu_1',
      anio: 2027,
      version: 1,
      datos: { apoderado_titular: { nombre: 'Apoderado Ficticio' } },
      aceptaciones: ['reglamento_interno_2027'],
      documentos: ['drv_demo_01'],
    });
  });

  it('matriz de lectura permitida vs denegada en enrollments, enrollment_forms, students y student_health', () => {
    const matriz: {
      nombre: string;
      u: SessionInput;
      enrollments: 'full' | 'roster' | 'denied';
      expectedIds?: string[];
      forms: 'OK' | 'FORBIDDEN';
      students: 'OK' | 'FORBIDDEN';
      health: 'OK' | 'FORBIDDEN';
    }[] = [
      { nombre: 'admin', u: ADMIN, enrollments: 'full', expectedIds: ['enr_mat_1a', 'enr_mat_2a', 'enr_sin_curso', 'enr_pend', 'enr_borr', 'enr_env', 'enr_ret', 'enr_anu'], forms: 'OK', students: 'OK', health: 'OK' },
      { nombre: 'secretaria', u: SECRETARIA, enrollments: 'full', expectedIds: ['enr_mat_1a', 'enr_mat_2a', 'enr_sin_curso', 'enr_pend', 'enr_borr', 'enr_env', 'enr_ret', 'enr_anu'], forms: 'OK', students: 'FORBIDDEN', health: 'FORBIDDEN' },
      { nombre: 'directivo_utp', u: UTP, enrollments: 'full', expectedIds: ['enr_mat_1a', 'enr_mat_2a', 'enr_sin_curso', 'enr_pend', 'enr_borr', 'enr_env', 'enr_ret', 'enr_anu'], forms: 'OK', students: 'OK', health: 'OK' },
      { nombre: 'docente', u: DOC_1A, enrollments: 'denied', forms: 'FORBIDDEN', students: 'OK', health: 'OK' },
      { nombre: 'docente_simce', u: DOC_SIMCE, enrollments: 'denied', forms: 'FORBIDDEN', students: 'OK', health: 'OK' },
      { nombre: 'pie', u: PIE_1A, enrollments: 'denied', forms: 'FORBIDDEN', students: 'OK', health: 'OK' },
      { nombre: 'convivencia', u: CONV, enrollments: 'denied', forms: 'FORBIDDEN', students: 'OK', health: 'OK' },
      { nombre: 'paradocente', u: PARA, enrollments: 'full', expectedIds: ['enr_mat_1a', 'enr_mat_2a', 'enr_sin_curso', 'enr_pend', 'enr_borr', 'enr_env', 'enr_ret', 'enr_anu'], forms: 'OK', students: 'OK', health: 'FORBIDDEN' },
      { nombre: 'asistente_enfermeria', u: ENF, enrollments: 'denied', forms: 'FORBIDDEN', students: 'OK', health: 'OK' },
    ];

    for (const caso of matriz) {
      const enrRes = postCore(caso.u, 'sync', { tables: ['enrollments'] });
      if (caso.enrollments === 'denied') {
        expect([caso.nombre, code(enrRes)]).toEqual([caso.nombre, 'FORBIDDEN']);
      } else {
        expect([caso.nombre, enrRes.ok]).toEqual([caso.nombre, true]);
        const filas = syncRows(caso.u, 'enrollments').upserts;
        expect([caso.nombre, filas.map((r) => r.id).sort()]).toEqual([caso.nombre, [...caso.expectedIds!].sort()]);
        if (caso.enrollments === 'roster') {
          for (const f of filas) {
            expect(f).not.toHaveProperty('movimientos');
            expect(f.status).toBe('matriculada');
            expect(String(f.course_id).trim()).not.toBe('');
          }
        } else {
          expect(filas.find((r) => r.id === 'enr_mat_1a')).toHaveProperty('movimientos');
        }
      }
      expect([caso.nombre, 'forms', code(postCore(caso.u, 'sync', { tables: ['enrollment_forms'] }))]).toEqual([caso.nombre, 'forms', caso.forms]);
      expect([caso.nombre, 'students', code(postCore(caso.u, 'sync', { tables: ['students'] }))]).toEqual([caso.nombre, 'students', caso.students]);
      expect([caso.nombre, 'health', code(postCore(caso.u, 'sync', { tables: ['student_health'] }))]).toEqual([caso.nombre, 'health', caso.health]);
    }
  });

  it('preFilter y recordFilter coinciden exactamente, docentes no ven matrículas 2028 y students emite deletes al cambiar curso o retirar (P1-5)', () => {
    seedCore('enrollments', 'enr_2028_1a', { student_id: 'stu_1', anio: 2028, numero: '2028-001', nivel: '1° Medio', course_id: 'crs_1a', status: 'matriculada', movimientos: MOVIMIENTO_DEMO });
    seedCore('courses', 'crs_1a', { name: '1° Medio A', status: 'activo' });
    seedCore('courses', 'crs_2a', { name: '2° Medio A', status: 'activo' });
    env.props.set('ACTIVE_YEAR', '2027');

    const usuarios = [ADMIN, SECRETARIA, UTP, DOC_1A, DOC_2A, DOC_SIMCE, PIE_1A, CONV, PARA, ENF];
    for (const u of usuarios) {
      for (const table of ['enrollments', 'enrollment_forms']) {
        const conPre = postCore(u, 'sync', { tables: [table], sinceRev: 0 }, { withPreFilter: true });
        const sinPre = postCore(u, 'sync', { tables: [table], sinceRev: 0 }, { withPreFilter: false });
        expect([u.sub, table, conPre]).toEqual([u.sub, table, sinPre]);
      }
    }
    for (const doc of [DOC_1A, DOC_2A, DOC_SIMCE, PIE_1A, CONV, ENF]) {
      expect(code(postCore(doc, 'sync', { tables: ['enrollments'], sinceRev: 0 }))).toBe('FORBIDDEN');
    }

    // Revocación en students al cambiar de curso y al retirar mediante enrollment.save.
    const inicial1A = syncRows(DOC_1A, 'students');
    expect(inicial1A.upserts.map((r) => r.id)).toEqual(['stu_1']);
    const curEnr = coreBook().sync({ sinceRev: 0, tables: ['enrollments'] }).changes.enrollments!.upserts.find((r) => r.id === 'enr_mat_1a')!;
    const curStu = coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts.find((r) => r.id === 'stu_1')!;

    expect(
      code(
        postCore(PARA, 'enrollment.save', {
          requestId: 'sec-asignar-2a',
          id: 'enr_mat_1a',
          student_id: 'stu_1',
          expectedRev: curEnr.rev,
          expectedStudentRev: curStu.rev,
          anio: 2027,
          accion: 'asignar',
          course_id: 'crs_2a',
        }),
      ),
    ).toBe('OK');

    const delta1A = syncRows(DOC_1A, 'students', inicial1A.rev);
    expect(delta1A.upserts).toEqual([]);
    expect(delta1A.deletes).toContain('stu_1');

    const delta2A = syncRows(DOC_2A, 'students', inicial1A.rev);
    expect(delta2A.upserts.map((r) => r.id)).toContain('stu_1');

    const curEnr2 = coreBook().sync({ sinceRev: 0, tables: ['enrollments'] }).changes.enrollments!.upserts.find((r) => r.id === 'enr_mat_1a')!;
    const curStu2 = coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts.find((r) => r.id === 'stu_1')!;
    expect(
      code(
        postCore(PARA, 'enrollment.save', {
          requestId: 'sec-retirar-stu1',
          id: 'enr_mat_1a',
          student_id: 'stu_1',
          expectedRev: curEnr2.rev,
          expectedStudentRev: curStu2.rev,
          anio: 2027,
          accion: 'retirar',
          fecha: '2027-05-05',
          motivo: 'Traslado ficticio',
        }),
      ),
    ).toBe('OK');

    const retiro2A = syncRows(DOC_2A, 'students', delta2A.rev);
    expect(retiro2A.upserts).toEqual([]);
    expect(retiro2A.deletes).toContain('stu_1');
  });

  it('un docente con core.enrollment_read extra no recibe campos sensibles ni restricción de retiro al sincronizar students', () => {
    const docConLectura = makeSession('usr_doc_enr', 'docente', { courses: ['crs_1a'], extra: ['core.enrollment_read'] });
    const [stu] = syncRows(docConLectura, 'students').upserts;
    expect(stu).toBeDefined();
    expect(stu).not.toHaveProperty('rut');
    expect(stu).not.toHaveProperty('rut_norm');
    expect(stu).not.toHaveProperty('rutes_anteriores');
    expect(stu).not.toHaveProperty('direccion');
    expect(stu).not.toHaveProperty('ficha_matricula');
    expect(stu!.retiro).toMatchObject({ hay_restriccion: true });
    expect(JSON.stringify(stu)).not.toContain('Restriccion reservada');
  });

  it('reemplazo revocado con session_ver pierde acceso inmediato a enrollments, enrollment_forms y auth.refresh', () => {
    seedCore('users', 'usr_admin', { email: 'usr_admin@example.cl', role: 'admin', status: 'active', session_ver: 0 });
    seedCore('users', 'usr_sec_titular', { email: 'titular.sec@example.cl', role: 'secretaria', status: 'active', session_ver: 0 });
    seedCore('users', 'usr_sec_reemp', {
      email: 'usr_sec_reemp@example.cl',
      role: 'secretaria',
      status: 'active',
      replaces_user_id: 'usr_sec_titular',
      session_ver: 0,
    });

    const reemplazo = makeSession('usr_sec_reemp', 'secretaria', { replacesUserId: 'usr_sec_titular', sessionVer: 0 });
    expect(code(postCore(reemplazo, 'sync', { tables: ['enrollments'] }, { withRevocation: true }))).toBe('OK');
    expect(code(postCore(reemplazo, 'sync', { tables: ['enrollment_forms'] }, { withRevocation: true }))).toBe('OK');

    // Administración revoca la sesión subiendo session_ver del reemplazo.
    const rec = coreBook().sync({ sinceRev: 0, tables: ['users'] }).changes.users!.upserts.find((u) => u.id === 'usr_sec_reemp')!;
    expect(
      code(
        postCore(
          ADMIN,
          'mutate',
          { ops: [{ table: 'users', op: 'upsert', id: 'usr_sec_reemp', expectedRev: rec.rev, data: { ...rec, session_ver: 1 } }] },
          { withRevocation: true },
        ),
      ),
    ).toBe('OK');

    expect(code(postCore(reemplazo, 'sync', { tables: ['enrollments'] }, { withRevocation: true }))).toBe('AUTH_INVALID');
    expect(code(postCore(reemplazo, 'sync', { tables: ['enrollment_forms'] }, { withRevocation: true }))).toBe('AUTH_INVALID');

    // auth.refresh también rechaza el token revocado.
    const authRouter = createRouter({
      service: 'API_CORE',
      version: '0.20.0',
      schema: env.schema,
      servedBooks: ['DB_CORE', 'DB_GESTION'],
      deps: { ...env },
      authorize: coreAuthorize,
      preFilter: corePreFilter,
      recordFilter: coreRecordFilter,
      actions: coreAuthActions(() => noGoogle),
      logger: { error: () => {}, warn: () => {} },
    });
    const refreshRes = authRouter.handlePost(JSON.stringify({ action: 'auth.refresh', token: tokenOf(reemplazo), payload: {} }));
    expect(code(refreshRes)).toBe('AUTH_INVALID');
  });
});

describe('bloqueo absoluto de mutate y admin.importBatch sobre matrícula', () => {
  it('bloquea mutate (upsert y delete) en enrollments y enrollment_forms incluso para admin y secretaria', () => {
    const enrRev = seedCore('enrollments', 'enr_1', { student_id: 'stu_1', anio: 2027, status: 'borrador', course_id: '' });
    const enfRev = seedCore('enrollment_forms', 'enf_1', { enrollment_id: 'enr_1', student_id: 'stu_1', anio: 2027, version: 1, datos: {} });
    const superImportador = makeSession('usr_imp', 'directivo_utp', { extra: ['core.imports', ...ENROLLMENT_PERMS] });

    for (const u of [ADMIN, SECRETARIA, UTP, DOC_1A, superImportador]) {
      expect(code(postCore(u, 'mutate', { ops: [{ table: 'enrollments', op: 'upsert', id: 'enr_2', expectedRev: 0, data: { student_id: 'stu_2', anio: 2027, status: 'borrador', course_id: '' } }] }))).toBe('FORBIDDEN');
      expect(code(postCore(u, 'mutate', { ops: [{ table: 'enrollments', op: 'delete', id: 'enr_1', expectedRev: enrRev }] }))).toBe('FORBIDDEN');
      expect(code(postCore(u, 'mutate', { ops: [{ table: 'enrollment_forms', op: 'upsert', id: 'enf_2', expectedRev: 0, data: { enrollment_id: 'enr_1', student_id: 'stu_1', anio: 2027, version: 2, datos: {} } }] }))).toBe('FORBIDDEN');
      expect(code(postCore(u, 'mutate', { ops: [{ table: 'enrollment_forms', op: 'delete', id: 'enf_1', expectedRev: enfRev }] }))).toBe('FORBIDDEN');
    }
  });

  it('bloquea admin.importBatch y admin.completeBatch sobre enrollments y enrollment_forms incluso para admin y secretaria', () => {
    for (const u of [ADMIN, SECRETARIA]) {
      expect(
        code(
          postCore(u, 'admin.importBatch', {
            table: 'enrollments',
            records: [{ id: 'enr_imp_1', student_id: 'stu_1', anio: 2027, status: 'matriculada', course_id: 'crs_1a' }],
          }),
        ),
      ).toBe('VALIDATION_ERROR');
      expect(
        code(
          postCore(u, 'admin.importBatch', {
            table: 'enrollment_forms',
            records: [{ id: 'enf_imp_1', enrollment_id: 'enr_imp_1', student_id: 'stu_1', anio: 2027, version: 1, datos: {} }],
          }),
        ),
      ).toBe('VALIDATION_ERROR');
      expect(
        code(
          postCore(u, 'admin.completeBatch', {
            table: 'enrollments',
            items: [{ id: 'enr_imp_1', rev: 1, add: { nivel: '1° Medio' } }],
          }),
        ),
      ).toBe('VALIDATION_ERROR');
      expect(
        code(
          postCore(u, 'admin.completeBatch', {
            table: 'enrollment_forms',
            items: [{ id: 'enf_imp_1', rev: 1, add: { datos: {} } }],
          }),
        ),
      ).toBe('VALIDATION_ERROR');
    }
    expect(coreBook().sync({ sinceRev: 0, tables: ['enrollments', 'enrollment_forms'] }).changes).toMatchObject({
      enrollments: { upserts: [] },
      enrollment_forms: { upserts: [] },
    });
  });
});

describe('protección de campos derivados en students frente a mutate genérico', () => {
  const BASE_STUDENT = {
    course_id: 'crs_1a',
    status: 'activo',
    nombres: 'Camila Demo',
    rut: 'rut-ficticio-01',
    rut_norm: 'ficticio01',
    rutes_anteriores: ['IPE-2025-0001'],
    promoted_year: 2026,
    paso_curso: { anio: 2026, desde: 'crs_8ba', curso_actual: 'crs_1a', estado: 'activo', accion: 'promueve' },
    historial_cursos: [{ anio: 2025, course_id: 'crs_8ba' }],
    ficha_matricula: { apoderado: 'Apoderado Ficticio' },
    matricula: { numero: '2026-001', anio: 2026, status: 'matriculada' },
  };

  beforeEach(() => {
    seedCore('students', 'stu_1', BASE_STUDENT);
  });

  it('libro.edit_fichas sin core.imports/admin no puede alterar ni vaciar campos derivados en students', () => {
    const editorDoc = makeSession('usr_ed', 'docente', { courses: ['crs_1a'], extra: ['libro.edit_fichas'] });
    const revActual = () => coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts[0]!.rev;

    const intentosProhibidos: [string, Record<string, unknown>][] = [
      ['promoted_year', { promoted_year: 2027 }],
      ['promoted_year vacío', { promoted_year: null }],
      ['paso_curso', { paso_curso: { anio: 2027, desde: 'crs_1a', curso_actual: 'crs_2a' } }],
      ['historial_cursos', { historial_cursos: [{ anio: 2025, course_id: 'crs_otro' }] }],
      ['historial_cursos vacío', { historial_cursos: [] }],
      ['ficha_matricula', { ficha_matricula: { apoderado: 'Alterado' } }],
      ['matricula', { matricula: { numero: '2026-999', anio: 2026, status: 'matriculada' } }],
      ['rut', { rut: 'rut-ficticio-99' }],
      ['rut vacío', { rut: '' }],
      ['rut_norm', { rut_norm: 'ficticio99' }],
      ['rutes_anteriores', { rutes_anteriores: ['IPE-2025-0001', 'IPE-2026-9999'] }],
    ];

    for (const u of [UTP, editorDoc]) {
      for (const [nombre, cambio] of intentosProhibidos) {
        const res = postCore(u, 'mutate', {
          ops: [{ table: 'students', op: 'upsert', id: 'stu_1', expectedRev: revActual(), data: { ...BASE_STUDENT, ...cambio } }],
        });
        expect([u.sub, nombre, code(res)]).toEqual([u.sub, nombre, 'FORBIDDEN']);
      }
      // Tampoco puede fijar rut/promoted_year al crear un estudiante nuevo por mutate genérico.
      expect(
        code(
          postCore(u, 'mutate', {
            ops: [{ table: 'students', op: 'upsert', id: 'stu_nuevo', expectedRev: 0, data: { course_id: 'crs_1a', status: 'activo', rut: 'rut-ficticio-88' } }],
          }),
        ),
      ).toBe('FORBIDDEN');
    }
  });

  it('libro.edit_fichas sigue pudiendo editar contacto, nombre_social y retiro preservando campos derivados en disco', () => {
    const rev1 = coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts[0]!.rev;
    // Edición parcial sin reenviar los campos derivados: corePrepareOps los preserva automáticamente.
    expect(
      code(
        postCore(UTP, 'mutate', {
          ops: [
            {
              table: 'students',
              op: 'upsert',
              id: 'stu_1',
              expectedRev: rev1,
              data: {
                course_id: 'crs_1a',
                status: 'activo',
                nombres: 'Camila Demo',
                nombre_social: ' Cami ',
                contacto: { telefono: '+56900000099' },
                retiro: { autorizados: [{ nombre: 'Persona Autorizada', relacion: 'Madre', telefono: '+56900000011' }], restriccion: 'Nota vigente' },
              },
            },
          ],
        }),
      ),
    ).toBe('OK');

    const guardado = coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts[0]!;
    expect(guardado).toMatchObject({
      nombre_social: 'Cami',
      contacto: { telefono: '+56900000099' },
      rut: 'rut-ficticio-01',
      rut_norm: 'ficticio01',
      rutes_anteriores: ['IPE-2025-0001'],
      promoted_year: 2026,
      paso_curso: BASE_STUDENT.paso_curso,
      historial_cursos: BASE_STUDENT.historial_cursos,
      ficha_matricula: BASE_STUDENT.ficha_matricula,
      matricula: BASE_STUDENT.matricula,
    });
  });

  it('con matrícula gestionada bloquea course_id, status, subclaves derivadas y delete; mantiene compatibilidad de cargas en no gestionados (P1-3, P1-4)', () => {
    // Estudiante con matrícula gestionada (enrollments / matricula.enrollment_id).
    seedCore('students', 'stu_gest', {
      ...BASE_STUDENT,
      matricula: { enrollment_id: 'enr_g1', anio: 2027, numero: '2027-010', estado: 'Matriculado', vive_con: 'Madre', fecha_ingreso: '2027-03-03' },
    });
    seedCore('enrollments', 'enr_g1', { student_id: 'stu_gest', anio: 2027, numero: '2027-010', nivel: '1° Medio', course_id: 'crs_1a', status: 'matriculada', movimientos: [] });
    // Estudiante legado sin matrícula gestionada (compatible con SinCurso.tsx y cargas/Matricula.tsx).
    seedCore('students', 'stu_leg', {
      course_id: '',
      status: 'activo',
      nombres: 'Legado Demo',
      matricula: { estado: 'Matriculado', vive_con: 'Ambos' },
    });
    seedCore('students', 'stu_leg_ok', {
      course_id: 'crs_1a',
      status: 'activo',
      nombres: 'Legado Curso',
      matricula: { estado: 'Matriculado', vive_con: 'Padre' },
    });
    env.props.set('ACTIVE_YEAR', '2027');

    const getStu = (id: string) => coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts.find((s) => s.id === id)!;
    const gest = () => getStu('stu_gest');
    const sinSis = (r: HeadlessRecord) => {
      const { id: _i, rev: _r, updated_at: _a, updated_by: _b, deleted_at: _d, schema_v: _v, ...rest } = r;
      return rest;
    };

    for (const [nombre, cambio] of [
      ['course_id', { course_id: 'crs_2a' }],
      ['status', { status: 'retirado' }],
      ['matricula.estado', { matricula: { ...(gest().matricula as Record<string, unknown>), estado: 'Retirado' } }],
      ['matricula.fecha_ingreso', { matricula: { ...(gest().matricula as Record<string, unknown>), fecha_ingreso: '2027-04-01' } }],
      ['matricula.fecha_retiro', { matricula: { ...(gest().matricula as Record<string, unknown>), fecha_retiro: '2027-05-01' } }],
      ['matricula.enrollment_id', { matricula: { ...(gest().matricula as Record<string, unknown>), enrollment_id: 'enr_otra' } }],
    ] as [string, Record<string, unknown>][]) {
      const cur = gest();
      expect([nombre, code(postCore(UTP, 'mutate', { ops: [{ table: 'students', op: 'upsert', id: 'stu_gest', expectedRev: cur.rev, data: { ...sinSis(cur), ...cambio } }] }))]).toEqual([nombre, 'FORBIDDEN']);
    }
    expect(code(postCore(UTP, 'mutate', { ops: [{ table: 'students', op: 'delete', id: 'stu_gest', expectedRev: gest().rev }] }))).toBe('FORBIDDEN');

    // Edición permitida (vive_con + contacto) en gestionado: OK y preserva subclaves derivadas.
    const gestActual = gest();
    expect(
      code(
        postCore(UTP, 'mutate', {
          ops: [
            {
              table: 'students',
              op: 'upsert',
              id: 'stu_gest',
              expectedRev: gestActual.rev,
              data: {
                ...sinSis(gestActual),
                matricula: { ...(gestActual.matricula as Record<string, unknown>), vive_con: 'Ambos' },
                contacto: { titular: { telefono: '+56900000055' } },
              },
            },
          ],
        }),
      ),
    ).toBe('OK');
    expect(gest().matricula).toMatchObject({ enrollment_id: 'enr_g1', numero: '2027-010', estado: 'Matriculado', vive_con: 'Ambos', fecha_ingreso: '2027-03-03' });

    // En estudiante legado sin enrollment_id: retiro y edición de vive_con / fecha_ingreso siguen funcionando.
    const leg = getStu('stu_leg');
    expect(
      code(
        postCore(UTP, 'mutate', {
          ops: [
            {
              table: 'students',
              op: 'upsert',
              id: 'stu_leg',
              expectedRev: leg.rev,
              data: { ...sinSis(leg), status: 'retirado', matricula: { ...(leg.matricula as Record<string, unknown>), estado: 'Retirado', fecha_retiro: '2027-05-05', motivo_retiro: 'Cambio de ciudad' } },
            },
          ],
        }),
      ),
    ).toBe('OK');
    expect(getStu('stu_leg')).toMatchObject({ status: 'retirado', matricula: { estado: 'Retirado', motivo_retiro: 'Cambio de ciudad' } });

    const legOk = getStu('stu_leg_ok');
    expect(
      code(
        postCore(UTP, 'mutate', {
          ops: [
            {
              table: 'students',
              op: 'upsert',
              id: 'stu_leg_ok',
              expectedRev: legOk.rev,
              data: { ...sinSis(legOk), matricula: { ...(legOk.matricula as Record<string, unknown>), vive_con: 'Madre', fecha_ingreso: '2027-03-02' } },
            },
          ],
        }),
      ),
    ).toBe('OK');
    expect(getStu('stu_leg_ok').matricula).toMatchObject({ vive_con: 'Madre', fecha_ingreso: '2027-03-02' });
  });

  it('policy falla cerrado ante error al leer enrollments y protege prematrículas y fichas con matrícula 2028 (P2-2, P2-3)', () => {
    seedCore('students', 'stu_pre28', { course_id: '', status: 'prematricula', nombres: 'Premat 2028' });
    seedCore('students', 'stu_act28', { course_id: 'crs_1a', status: 'activo', nombres: 'Activo con 2028' });
    seedCore('enrollments', 'enr_fut_1', { student_id: 'stu_pre28', anio: 2028, numero: '2028-001', nivel: '1° Medio', course_id: 'crs_1a', status: 'matriculada', movimientos: [] });
    seedCore('enrollments', 'enr_fut_2', { student_id: 'stu_act28', anio: 2028, numero: '2028-002', nivel: '2° Medio', course_id: 'crs_2a', status: 'matriculada', movimientos: [] });
    env.props.set('ACTIVE_YEAR', '2027');

    const getStu = (id: string) => coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts.find((s) => s.id === id)!;
    const sinSis = (r: HeadlessRecord) => {
      const { id: _i, rev: _r, updated_at: _a, updated_by: _b, deleted_at: _d, schema_v: _v, ...rest } = r;
      return rest;
    };

    // UTP no puede activar ni borrar una prematrícula ni borrar una ficha con matrícula 2028.
    const pre = getStu('stu_pre28');
    expect(code(postCore(UTP, 'mutate', { ops: [{ table: 'students', op: 'upsert', id: 'stu_pre28', expectedRev: pre.rev, data: { ...sinSis(pre), status: 'activo', course_id: 'crs_1a' } }] }))).toBe('FORBIDDEN');
    expect(code(postCore(UTP, 'mutate', { ops: [{ table: 'students', op: 'delete', id: 'stu_pre28', expectedRev: pre.rev }] }))).toBe('FORBIDDEN');
    const act = getStu('stu_act28');
    expect(code(postCore(UTP, 'mutate', { ops: [{ table: 'students', op: 'delete', id: 'stu_act28', expectedRev: act.rev }] }))).toBe('FORBIDDEN');

    // Error real al leer enrollments (no missingTables): debe fallar cerrado (nunca OK).
    const orig = env.sheets.batchGet.bind(env.sheets);
    env.sheets.batchGet = ((id: string, ranges: string[]) => {
      if (ranges.some((r) => r.includes('enrollments'))) throw new Error('Falla transitoria de Sheets');
      return orig(id, ranges);
    }) as typeof env.sheets.batchGet;
    try {
      const res = postCore(UTP, 'mutate', { ops: [{ table: 'students', op: 'upsert', id: 'stu_act28', expectedRev: act.rev, data: { ...sinSis(act), course_id: 'crs_2a' } }] });
      expect(code(res)).not.toBe('OK');
    } finally {
      env.sheets.batchGet = orig;
    }
  });

  it('secretaria no puede mutar students directamente; core.imports y admin sí', () => {
    const rev1 = coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts[0]!.rev;
    expect(code(postCore(SECRETARIA, 'mutate', { ops: [{ table: 'students', op: 'upsert', id: 'stu_1', expectedRev: rev1, data: { ...BASE_STUDENT, nombres: 'Cambio' } }] }))).toBe('FORBIDDEN');
    expect(code(postCore(SECRETARIA, 'mutate', { ops: [{ table: 'students', op: 'delete', id: 'stu_1', expectedRev: rev1 }] }))).toBe('FORBIDDEN');

    const importador = makeSession('usr_imp', 'docente', { courses: ['crs_1a'], extra: ['core.imports'] });
    expect(code(postCore(importador, 'mutate', { ops: [{ table: 'students', op: 'upsert', id: 'stu_1', expectedRev: rev1, data: { ...BASE_STUDENT, promoted_year: 2027 } }] }))).toBe('OK');
  });
});

describe('aislamiento de secretaria frente a salud clínica, casos, planes pedagógicos e importaciones', () => {
  beforeEach(() => {
    seedCore('students', 'stu_1', { course_id: 'crs_1a', status: 'activo', nombres: 'Estudiante Demo' });
    seedCore('student_health', 'shl_1', {
      student_id: 'stu_1',
      que_hacer: 'Protocolo de enfermería.',
      condiciones: [{ tipo: 'alergia', detalle: 'Dato clínico ficticio' }],
      medicamentos: 'Dato clínico ficticio',
      observaciones: 'Dato clínico ficticio',
    });
    seedLibro('cases', 'cas_2026_0001', {
      date: '2026-04-10',
      status: 'recepcion',
      author_id: 'usr_conv',
      course_ids: ['crs_1a'],
      student_ids: ['stu_1'],
      shared_with: [],
      acceso_previo: [],
      relato: 'Relato reservado ficticio',
    });
    seedLibro('plans', 'pln_1', {
      scope_type: 'student',
      scope_id: 'stu_1',
      course_id: 'crs_1a',
      type: 'dec67',
      area: 'utp',
      status: 'borrador',
      confidentiality: 'area',
      author_id: 'usr_utp',
    });
  });

  it('secretaria queda vedada completamente en student_health (lectura y escritura)', () => {
    expect(code(postCore(SECRETARIA, 'sync', { tables: ['student_health'] }))).toBe('FORBIDDEN');
    expect(
      code(
        postCore(SECRETARIA, 'mutate', {
          ops: [{ table: 'student_health', op: 'upsert', id: 'shl_1', expectedRev: 1, data: { student_id: 'stu_1', que_hacer: 'Cambio', condiciones: [], medicamentos: '', centro: '', observaciones: '', confirmada_el: '' } }],
        }),
      ),
    ).toBe('FORBIDDEN');

    const secClaims = asClaims(SECRETARIA);
    const studentsMap = new Map(coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts.map((r) => [r.id, r]));
    const healthRec = coreBook().sync({ sinceRev: 0, tables: ['student_health'] }).changes.student_health!.upserts[0]!;
    expect(healthVisible(secClaims, healthRec, () => studentsMap)).toBeNull();
    expect(
      healthAuthorize(
        secClaims,
        { table: 'student_health', op: 'upsert', id: 'shl_1', expectedRev: healthRec.rev, data: { student_id: 'stu_1' } },
        { action: 'mutate', book: env.schema.books.DB_CORE!, tables: ['student_health'], current: () => studentsMap, currentByIds: () => studentsMap },
      ),
    ).toBe(false);
  });

  it('secretaria queda vedada en cases (API_LIBRO) y no recibe rastro en caseVisible', () => {
    expect(code(postLibro(SECRETARIA, 'sync', { tables: ['cases'] }))).toBe('FORBIDDEN');
    expect(
      code(
        postLibro(SECRETARIA, 'mutate', {
          ops: [{ table: 'cases', op: 'upsert', id: 'cas_2026_0002', expectedRev: 0, data: { date: '2026-04-12', status: 'recepcion', course_ids: ['crs_1a'], student_ids: ['stu_1'] } }],
        }),
      ),
    ).toBe('FORBIDDEN');
    const caso = libroBook().sync({ sinceRev: 0, tables: ['cases'] }).changes.cases!.upserts[0]!;
    expect(caseVisible(asClaims(SECRETARIA), caso)).toBeUndefined();
  });

  it('secretaria y cualquier usuario con solo core.enrollment_* no pueden crear, editar ni aprobar planes pedagógicos', () => {
    const soloMatricula = asClaims(makeSession('usr_enr_all', 'secretaria', { extra: [...ENROLLMENT_PERMS] }));
    for (const claims of [asClaims(SECRETARIA), soloMatricula]) {
      expect(canApprovePlan(claims)).toBe(false);
      for (const area of ['utp', 'pie', 'convivencia', 'docente', 'direccion', '']) {
        expect(planAuthorize(claims, undefined, 'upsert', { area, type: 'otro', status: 'borrador' })).toBe(false);
        expect(planAuthorize(claims, { area, type: 'otro', status: 'borrador', actions: [], participantes: [] }, 'delete', {})).toBe(false);
      }
      const prepared = preparePlan(claims, { type: 'otro', area: 'utp', status: 'vigente', approval: { status: 'aprobado', by: claims.sub } }, undefined);
      expect(prepared.approval).toBeUndefined();
    }

    expect(code(postLibro(SECRETARIA, 'sync', { tables: ['plans'] }))).toBe('FORBIDDEN');
    expect(
      code(
        postLibro(SECRETARIA, 'mutate', {
          ops: [{ table: 'plans', op: 'upsert', id: 'pln_2', expectedRev: 0, data: { scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', type: 'dec67', area: 'utp', status: 'vigente', approval: { status: 'aprobado' } } }],
        }),
      ),
    ).toBe('FORBIDDEN');
  });

  it('secretaria es denegada en admin.importBatch, admin.backup y admin.closeYear', () => {
    expect(code(postCore(SECRETARIA, 'admin.importBatch', { table: 'students', records: [{ id: 'stu_9', nombres: 'Demo' }] }))).toBe('FORBIDDEN');
    expect(code(postCore(SECRETARIA, 'admin.backup', {}))).toBe('FORBIDDEN');
    expect(code(postCore(SECRETARIA, 'admin.closeYear', { year: 2026, confirm: 'CERRAR 2026' }))).toBe('FORBIDDEN');
  });
});
