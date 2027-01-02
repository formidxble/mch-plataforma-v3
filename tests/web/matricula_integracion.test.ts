/**
 * Pruebas cruzadas interfaz ↔ servidor de matrícula anual (V3.1 Ronda 2).
 * Ejercitan `armarSolicitud` (Inspectoría), `libroCargas.ts` (UTP) y las vistas históricas de Libro directamente contra `API_CORE`.
 * Datos 100 % ficticios (sin PII ni RUTs reales).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { coreService } from '../../backends/api-core/src/service';
import type { EnrollmentDetailResult, EnrollmentListResult, EnrollmentResult } from '../../backends/shared/enrollment';
import type { SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiFailure, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import type { GoogleTokenInfo } from '../../backends/shared/types';
import { correosDe } from '../../apps/web/src/lib/avisosFamilias';
import { aplicarCambios, contenido, retirar } from '../../apps/web/src/lib/libroCargas';
import { estudiantesDelCurso } from '../../apps/web/src/lib/libroConsejo';
import { autorizadosDe } from '../../apps/web/src/lib/libroRetiros';
import { estudiantesDe } from '../../apps/web/src/lib/libroTraspaso';
import type { Rec } from '../../apps/web/src/lib/sync';
import { armarSolicitud, fichaDesde, filasPanel, personaVacia, SIN_FILTROS, type FichaForm } from '../../apps/web/src/modules/secretaria/matricula';
import { signJwt } from '../../backends/shared/jwt_auth';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from '../unit/simulator';

const ACTIVO = 2027;
const SIGUIENTE = 2028;

const noGoogle: GoogleTokenInfo = {
  fetch() {
    throw new Error('no usado');
  },
};
const noUsado = () => {
  throw new Error('no usado');
};

function session(sub: string, role: Role, courses: string[] = []): SessionInput {
  return {
    sub,
    email: `${sub}@example.cl`,
    role,
    perms: effectivePerms(role, [], []),
    courses: courseScope(role, courses),
    replacesUserId: null,
    sessionVer: 0,
  };
}

const SECRETARIA = session('usr_sec', 'paradocente');
const ADMIN = session('usr_admin', 'admin');
const UTP = session('usr_utp', 'directivo_utp');

let env: SimEnv;
let reqN = 0;

function coreBook() {
  return new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
}

function post(u: SessionInput, action: string, payload: Record<string, unknown>) {
  const token = signJwt(u, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return createRouter({
    service: 'API_CORE',
    version: '0.20.0',
    schema: env.schema,
    deps: { ...env },
    logger: { error: () => {}, warn: () => {} },
    ...coreService({ tokenInfo: () => noGoogle, drive: () => env.drive, mail: noUsado }),
  }).handlePost(JSON.stringify({ action, token, payload }));
}

const code = (r: unknown): string => (r as ApiFailure).error?.code ?? 'OK';
const data = <T>(r: unknown): T => {
  if (code(r) !== 'OK') throw new Error(JSON.stringify(r));
  return (r as ApiSuccess).data as T;
};
const stu = (id: string): HeadlessRecord => coreBook().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts.find((s) => s.id === id)!;
const sembrar = (table: string, records: Record<string, unknown>[]) =>
  coreBook().mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE', 2026);
  bootstrapService(env, 'API_CORE', ACTIVO);
  env.props.set('ACTIVE_YEAR', String(ACTIVO));
  sembrar('courses', [
    { id: 'crs_1a', name: '1° Básico A', status: 'activo' },
    { id: 'crs_2a', name: '2° Básico A', status: 'activo' },
  ]);
});

describe('integración Inspectoría ↔ API_CORE', () => {
  it('al cambiar titular, vaciar suplente y quitar emergencia2 en armarSolicitud, enrollment.save los borra de students.contacto (P0-1)', () => {
    sembrar('students', [
      {
        id: 'stu_p0',
        rut: 'rut-ficticio-70',
        rut_norm: 'ficticio70',
        nombres: 'Sofía',
        apellido_paterno: 'Prueba',
        course_id: 'crs_1a',
        status: 'activo',
        contacto: {
          titular: { nombre: 'Titular Antiguo', run: 'rut-apo-ant', telefono: '+56900000001', telefono2: '+56900000002', email: 'antiguo@example.cl' },
          suplente: { nombre: 'Suplente Quitado', telefono: '+56900000003' },
          emergencia: { nombre: 'Emerg Uno', parentesco: 'Tía', telefono: '+56900000004' },
          emergencia2: { nombre: 'Emerg Dos', parentesco: 'Abuelo', telefono: '+56900000005' },
          otro: 'se conserva',
        },
      },
    ]);
    const alta = data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', {
        requestId: `alta-p0-${++reqN}`,
        expectedRev: 0,
        expectedStudentRev: stu('stu_p0').rev,
        anio: ACTIVO,
        accion: 'formalizar',
        nivel: '1° Básico',
        course_id: 'crs_1a',
        fecha: '2027-01-05',
        student_id: 'stu_p0',
      }),
    );

    const detalle = data<EnrollmentDetailResult>(post(SECRETARIA, 'enrollment.get', { id: alta.id }));
    const base = fichaDesde(detalle.student, detalle.enrollment, detalle.forms.at(-1));
    const ficha: FichaForm = {
      ...base,
      titular: { ...personaVacia(), nombre: 'Titular Nuevo', telefono: '+56900000099' },
      suplente: personaVacia(),
      emergencias: [base.emergencias[0]!],
    };
    const req = armarSolicitud({
      accion: 'corregir',
      anio: ACTIVO,
      matricula: detalle.enrollment,
      student: detalle.student,
      ficha,
      base,
      formPrevio: detalle.forms.at(-1),
    });
    data<EnrollmentResult>(post(SECRETARIA, 'enrollment.save', { ...req, requestId: `cruce-p0-${++reqN}` }));

    const actualizado = stu('stu_p0');
    expect(actualizado.contacto).toEqual({
      titular: { nombre: 'Titular Nuevo', telefono: '+56900000099' },
      emergencia: { nombre: 'Emerg Uno', parentesco: 'Tía', telefono: '+56900000004' },
      otro: 'se conserva',
    });
    // Efecto real en Libro: ni el correo antiguo ni el suplente eliminado siguen vigentes.
    expect(correosDe(actualizado as unknown as Rec, true)).toEqual([]);
    expect(autorizadosDe(actualizado as unknown as Rec).map((a) => a.nombre)).not.toContain('Suplente Quitado');
  });

  it('retiro previo a activateYear conserva historial 2026 y reingreso antiguo aparece en «Nuevos» sin aparecer en 2026 (P1-1, P1-2)', () => {
    sembrar('students', [
      { id: 'stu_ret27', rut: 'rut-ficticio-83', rut_norm: 'ficticio83', nombres: 'Ret27', apellido_paterno: 'Prueba', course_id: 'crs_1a', status: 'activo' },
      { id: 'stu_reing', rut: 'rut-ficticio-85', rut_norm: 'ficticio85', nombres: 'Reing', apellido_paterno: 'Prueba', course_id: 'crs_1a', status: 'retirado', matricula: { estado: 'Retirado', fecha_retiro: '2024-06-15' } },
      { id: 'stu_reing28', rut: 'rut-ficticio-86', rut_norm: 'ficticio86', nombres: 'Reing28', apellido_paterno: 'Prueba', course_id: 'crs_1a', status: 'retirado', matricula: { estado: 'Retirado', fecha_retiro: '2024-08-20' } },
    ]);

    const mRet = data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', {
        requestId: `ret-alta-${++reqN}`,
        expectedRev: 0,
        expectedStudentRev: stu('stu_ret27').rev,
        anio: ACTIVO,
        accion: 'formalizar',
        nivel: '2° Básico',
        course_id: 'crs_2a',
        fecha: '2027-01-05',
        student_id: 'stu_ret27',
      }),
    );
    data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', {
        requestId: `ret-baja-${++reqN}`,
        id: mRet.id,
        student_id: 'stu_ret27',
        expectedRev: mRet.rev,
        expectedStudentRev: mRet.studentRev,
        anio: ACTIVO,
        accion: 'retirar',
        fecha: '2027-04-10',
        motivo: 'Traslado ficticio',
      }),
    );
    expect(estudiantesDe([stu('stu_ret27') as unknown as Rec], 'crs_1a', 2026, ACTIVO).map((x) => x.id)).toEqual(['stu_ret27']);
    expect(estudiantesDelCurso([stu('stu_ret27') as unknown as Rec], 'crs_1a', 2026, ACTIVO).map((x) => x.id)).toEqual(['stu_ret27']);

    data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', {
        requestId: `reing-27-${++reqN}`,
        expectedRev: 0,
        expectedStudentRev: stu('stu_reing').rev,
        anio: ACTIVO,
        accion: 'formalizar',
        nivel: '2° Básico',
        course_id: 'crs_2a',
        fecha: '2027-01-05',
        student_id: 'stu_reing',
      }),
    );
    const lista27 = data<EnrollmentListResult>(post(SECRETARIA, 'enrollment.list', { anio: ACTIVO }));
    expect(filasPanel(lista27, { ...SIN_FILTROS, nuevos: true }, ACTIVO).map((f) => f.student.id)).toContain('stu_reing');
    expect(estudiantesDe([stu('stu_reing') as unknown as Rec], 'crs_1a', 2026, ACTIVO)).toEqual([]);
    expect(estudiantesDelCurso([stu('stu_reing') as unknown as Rec], 'crs_1a', 2026, ACTIVO)).toEqual([]);
    expect(estudiantesDe([stu('stu_reing') as unknown as Rec], 'crs_2a', 2026, ACTIVO)).toEqual([]);
    expect(estudiantesDelCurso([stu('stu_reing') as unknown as Rec], 'crs_2a', 2026, ACTIVO)).toEqual([]);

    data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', {
        requestId: `reing-28-${++reqN}`,
        expectedRev: 0,
        expectedStudentRev: stu('stu_reing28').rev,
        anio: SIGUIENTE,
        accion: 'formalizar',
        nivel: '2° Básico',
        course_id: 'crs_2a',
        fecha: '2027-12-10',
        student_id: 'stu_reing28',
      }),
    );
    env.props.set('ACTIVE_YEAR', String(SIGUIENTE));
    data(post(ADMIN, 'enrollment.activateYear', { anio: SIGUIENTE }));
    expect(estudiantesDe([stu('stu_reing28') as unknown as Rec], 'crs_1a', 2027, SIGUIENTE)).toEqual([]);
    expect(estudiantesDelCurso([stu('stu_reing28') as unknown as Rec], 'crs_1a', 2027, SIGUIENTE)).toEqual([]);
  });

  it('ingreso 2027 cargado por nómina tras formalizar y retirar no aparece en 2026 (P1-A) y borrar clave legada correo vacía correosDe (Gemini P2-2)', () => {
    sembrar('students', [
      { id: 'stu_nom27', rut: 'rut-ficticio-54', rut_norm: 'ficticio54', nombres: 'Nom', apellido_paterno: 'Ingreso', course_id: 'crs_1a', status: 'activo', matricula: { fecha_ingreso: '2027-03-03' } },
      { id: 'stu_leg_mail', rut: 'rut-ficticio-55', rut_norm: 'ficticio55', nombres: 'Mail', apellido_paterno: 'Legado', course_id: 'crs_1a', status: 'activo', contacto: { titular: { nombre: 'Titular Legado', correo: 'legado@example.cl', telefono: '+56900000001' } } },
    ]);
    const mNom = data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', {
        requestId: `nom-alta-${++reqN}`,
        expectedRev: 0,
        expectedStudentRev: stu('stu_nom27').rev,
        anio: ACTIVO,
        accion: 'formalizar',
        nivel: '1° Básico',
        course_id: 'crs_1a',
        fecha: '2027-03-05',
        student_id: 'stu_nom27',
      }),
    );
    data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', {
        requestId: `nom-ret-${++reqN}`,
        id: mNom.id,
        student_id: 'stu_nom27',
        expectedRev: mNom.rev,
        expectedStudentRev: mNom.studentRev,
        anio: ACTIVO,
        accion: 'retirar',
        fecha: '2027-06-10',
        motivo: 'Traslado ficticio',
      }),
    );
    expect(estudiantesDe([stu('stu_nom27') as unknown as Rec], 'crs_1a', 2026, ACTIVO)).toEqual([]);
    expect(estudiantesDelCurso([stu('stu_nom27') as unknown as Rec], 'crs_1a', 2026, ACTIVO)).toEqual([]);

    const mMail = data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', {
        requestId: `mail-alta-${++reqN}`,
        expectedRev: 0,
        expectedStudentRev: stu('stu_leg_mail').rev,
        anio: ACTIVO,
        accion: 'formalizar',
        nivel: '1° Básico',
        course_id: 'crs_1a',
        fecha: '2027-01-05',
        student_id: 'stu_leg_mail',
      }),
    );
    const det = data<EnrollmentDetailResult>(post(SECRETARIA, 'enrollment.get', { id: mMail.id }));
    const base = fichaDesde(det.student, det.enrollment, det.forms.at(-1));
    const ficha = { ...base, titular: { ...base.titular, correo: '' } };
    const req = armarSolicitud({ accion: 'corregir', anio: ACTIVO, matricula: det.enrollment, student: det.student, ficha, base, formPrevio: det.forms.at(-1) });
    data<EnrollmentResult>(post(SECRETARIA, 'enrollment.save', { ...req, requestId: `mail-del-${++reqN}` }));
    expect(correosDe(stu('stu_leg_mail') as unknown as Rec, true)).toEqual([]);
  });

  it('muestra la fecha de ingreso histórica en la ficha y permite borrarla expresamente', () => {
    sembrar('students', [
      { id: 'stu_hist', rut: 'rut-ficticio-59', rut_norm: 'ficticio59', nombres: 'Hist', apellido_paterno: 'Continuidad', course_id: 'crs_1a', status: 'activo', matricula: { fecha_ingreso: '2019-03-05' } },
    ]);
    const m = data<EnrollmentResult>(
      post(SECRETARIA, 'enrollment.save', { requestId: `hist-alta-${++reqN}`, expectedRev: 0, expectedStudentRev: stu('stu_hist').rev, anio: ACTIVO, accion: 'formalizar', nivel: '1° Básico', course_id: 'crs_1a', fecha: '2027-01-05', student_id: 'stu_hist' }),
    );
    const det = data<EnrollmentDetailResult>(post(SECRETARIA, 'enrollment.get', { id: m.id }));
    const base = fichaDesde(det.student, det.enrollment, det.forms.at(-1));
    expect(base.fecha_ingreso).toBe('2019-03-05');
    const req = armarSolicitud({ accion: 'corregir', anio: ACTIVO, matricula: det.enrollment, student: det.student, ficha: { ...base, fecha_ingreso: '' }, base, formPrevio: det.forms.at(-1) });
    data<EnrollmentResult>(post(SECRETARIA, 'enrollment.save', { ...req, requestId: `hist-borra-${++reqN}` }));
    expect(stu('stu_hist').matricula).not.toHaveProperty('fecha_ingreso');
    const otra = data<EnrollmentDetailResult>(post(SECRETARIA, 'enrollment.get', { id: m.id }));
    expect(fichaDesde(otra.student, otra.enrollment, otra.forms.at(-1)).fecha_ingreso).toBe('');
  });
});

describe('integración libroCargas.ts ↔ policy.ts (UTP sin core.imports)', () => {
  it('mantiene compatibilidad de SinCurso.tsx y cargas/Matricula.tsx en no gestionados y bloquea retiro en gestionados (P1-4)', () => {
    sembrar('students', [
      { id: 'stu_leg_ret', course_id: '', status: 'activo', nombres: 'Legado SinCurso', matricula: { estado: 'Matriculado', vive_con: 'Ambos' } },
      { id: 'stu_leg_mat', course_id: 'crs_1a', status: 'activo', nombres: 'Legado Datos', matricula: { estado: 'Matriculado', vive_con: 'Padre' } },
      { id: 'stu_gest', course_id: 'crs_1a', status: 'activo', nombres: 'Gestionado', rut: 'rut-ficticio-99', rut_norm: 'ficticio99', matricula: { enrollment_id: 'enr_g1', anio: ACTIVO, numero: '2027-010', estado: 'Matriculado', vive_con: 'Madre', fecha_ingreso: '2027-03-03' } },
    ]);
    sembrar('enrollments', [
      { id: 'enr_g1', student_id: 'stu_gest', anio: ACTIVO, numero: '2027-010', nivel: '1° Básico', course_id: 'crs_1a', status: 'matriculada', movimientos: [] },
    ]);

    const legRet = stu('stu_leg_ret');
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'students', op: 'upsert', id: 'stu_leg_ret', expectedRev: legRet.rev, data: retirar(legRet as unknown as Rec, '2027-05-05', 'Cambio de ciudad') }] }))).toBe('OK');

    const legMat = stu('stu_leg_mat');
    expect(
      code(
        post(UTP, 'mutate', {
          ops: [
            {
              table: 'students',
              op: 'upsert',
              id: 'stu_leg_mat',
              expectedRev: legMat.rev,
              data: aplicarCambios(contenido(legMat), [
                { ruta: 'matricula.vive_con', antes: 'Padre', despues: 'Madre' },
                { ruta: 'matricula.fecha_ingreso', antes: '', despues: '2027-03-02' },
              ]),
            },
          ],
        }),
      ),
    ).toBe('OK');
    expect(stu('stu_leg_mat').matricula).toMatchObject({ vive_con: 'Madre', fecha_ingreso: '2027-03-02' });

    const gest = stu('stu_gest');
    expect(code(post(UTP, 'mutate', { ops: [{ table: 'students', op: 'upsert', id: 'stu_gest', expectedRev: gest.rev, data: retirar(gest as unknown as Rec, '2027-05-05', 'No permitido') }] }))).toBe('FORBIDDEN');
    expect(
      code(
        post(UTP, 'mutate', {
          ops: [
            {
              table: 'students',
              op: 'upsert',
              id: 'stu_gest',
              expectedRev: gest.rev,
              data: aplicarCambios(contenido(gest), [
                { ruta: 'matricula.vive_con', antes: 'Madre', despues: 'Ambos' },
                { ruta: 'contacto.titular.telefono', antes: '', despues: '+56900000055' },
              ]),
            },
          ],
        }),
      ),
    ).toBe('OK');
    expect(stu('stu_gest').matricula).toMatchObject({ enrollment_id: 'enr_g1', numero: '2027-010', estado: 'Matriculado', vive_con: 'Ambos', fecha_ingreso: '2027-03-03' });
  });
});
