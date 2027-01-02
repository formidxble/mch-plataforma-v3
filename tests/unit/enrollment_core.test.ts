/** Matrícula anual en API_CORE (docs/15c): acciones, concurrencia, lotes, activación del año y permisos. Datos ficticios. */
import { beforeEach, describe, expect, it } from 'vitest';
import { normalizarRun } from '../../backends/api-core/src/enrollment_actions';
import {
  ENROLLMENT_ACTION_PERM,
  ENROLLMENT_ACTIONS,
  ENROLLMENT_PERMS,
  integraNomina,
  type Enrollment,
  type EnrollmentActivateYearResult,
  type EnrollmentBatchResult,
  type EnrollmentDetailResult,
  type EnrollmentForm,
  type EnrollmentListResult,
  type EnrollmentResult,
} from '../../backends/shared/enrollment';
import type { SessionInput } from '../../backends/shared/jwt_auth';
import type { ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { cliente, code, sesion } from './apoyo';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

const ACTIVO = 2027;
const SIGUIENTE = 2028;

let env: SimEnv;
let n = 0;

const con = (...perms: string[]): SessionInput => ({ ...sesion('usr_secretaria', 'paradocente'), perms });
const ADMIN = sesion('usr_admin', 'admin');
const SECRETARIA = con(...ENROLLMENT_PERMS, 'core.imports');

const book = () => new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
const filas = (table: string): HeadlessRecord[] => book().sync({ sinceRev: 0, tables: [table] }).changes[table]!.upserts;
const sembrar = (table: string, records: Record<string, unknown>[]) => book().mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
const stu = (id: string) => filas('students').find((s) => s.id === id)!;
const enr = (id: string) => filas('enrollments').find((e) => e.id === id)! as unknown as Enrollment;
const revGlobal = () => book().getMeta(true).globalRev;
const auditoria = () => env.sheets.dump(env.props.get('DB_AUDIT_2026_ID')!, 'audit_log').slice(1).map((r) => r.map(String).join(' | '));

const post = (action: string, payload: Record<string, unknown>, u: SessionInput = SECRETARIA) => cliente(env, 'API_CORE').post(u, action, payload);
const data = <T>(r: unknown): T => {
  if (code(r) !== 'OK') throw new Error(JSON.stringify(r));
  return (r as ApiSuccess).data as T;
};
const error = (r: unknown) => (r as { error: { code: string; message: string; details?: Record<string, unknown> } }).error;

const persona = (i: number, extra: Record<string, unknown> = {}) => ({ rut: `rut-ficticio-${String(i).padStart(2, '0')}`, nombres: `Nombre ${i}`, apellido_paterno: 'Inventada', ...extra });
/** Alta de un estudiante nuevo; por defecto, formalizada con curso en el año activo. */
const alta = (i: number, extra: Record<string, unknown> = {}) => ({
  requestId: `alta-${i}-${++n}`,
  expectedRev: 0,
  expectedStudentRev: 0,
  anio: ACTIVO,
  accion: 'formalizar',
  nivel: '1° Básico',
  course_id: 'crs_1a',
  fecha: '2027-01-05',
  student: persona(i),
  ...extra,
});
/** Acción sobre una matrícula existente, con las revisiones vigentes. */
const sobre = (id: string, accion: string, extra: Record<string, unknown> = {}) => {
  const e = enr(id);
  return { requestId: `${accion}-${++n}`, id, student_id: e.student_id, expectedRev: e.rev, expectedStudentRev: stu(e.student_id).rev, anio: e.anio, accion, ...extra };
};
/** Alta de este año para un estudiante que ya tiene ficha. */
const deExistente = (id: string, extra: Record<string, unknown> = {}) => {
  const { student: _s, ...resto } = alta(0);
  return { ...resto, student_id: id, expectedStudentRev: stu(id).rev, ...extra };
};
const guardar = (payload: Record<string, unknown>, u?: SessionInput) => data<EnrollmentResult>(post('enrollment.save', payload, u));
const falla = (payload: Record<string, unknown>, u?: SessionInput) => code(post('enrollment.save', payload, u));
const lote = (rows: unknown[], u?: SessionInput, nombre = 'lote-ficticio-01') => post('enrollment.applyBatch', { lote: nombre, rows }, u);

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE', 2026);
  bootstrapService(env, 'API_CORE', ACTIVO);
  env.props.set('ACTIVE_YEAR', String(ACTIVO));
  sembrar('courses', [
    { id: 'crs_1a', name: '1° Básico A', status: 'activo' },
    { id: 'crs_1b', name: '1° Básico B', status: 'activo' },
    { id: 'crs_2a', name: '2° Básico A', status: 'activo' },
    { id: 'crs_viejo', name: 'Curso cerrado', status: 'inactivo' },
  ]);
  sembrar('students', [
    {
      id: 'stu_antiguo',
      rut: 'rut-ficticio-90',
      rut_norm: 'ficticio90',
      rutes_anteriores: ['IPE-2025-0090'],
      nombres: 'Antigua',
      apellido_paterno: 'Inventada',
      course_id: 'crs_1a',
      status: 'activo',
      nombre_social: 'Anto',
      retiro: { autorizados: [], restriccion: 'Texto reservado ficticio' },
      ficha_matricula: { salud: 'Dato reservado ficticio' },
      matricula: { estado: 'Matriculado', vive_con: 'Ambos' },
      contacto: { titular: { nombre: 'Persona Ficticia', telefono: '+56900000001' }, suplente: { nombre: 'Otra Persona' } },
      historial_cursos: [{ anio: 2025, curso: 'crs_k', situacion: 'promovido' }],
    },
    { id: 'stu_otro', rut: 'rut-ficticio-91', rut_norm: 'ficticio91', nombres: 'Otro', apellido_paterno: 'Inventado', course_id: 'crs_1a', status: 'activo' },
  ]);
});

describe('enrollment.save · acciones', () => {
  it('recorre el ciclo completo de una matrícula nueva en el año activo', () => {
    const a = guardar({ ...alta(1, { accion: 'registrar_pendiente', nivel: undefined, course_id: undefined, fecha: undefined }) });
    expect(a).toMatchObject({ status: 'pendiente', numero: '' });
    const ficha = () => stu(a.student_id);
    expect(ficha()).toMatchObject({ rut: 'rut-ficticio-01', rut_norm: 'FICTICIO01', course_id: '', status: 'prematricula' });
    expect(ficha()).not.toHaveProperty('promoted_year');

    expect(guardar(sobre(a.id, 'guardar', { nivel: '1° Básico', course_id: 'crs_1a', student: { comuna: 'Comuna Ficticia' } })).status).toBe('borrador');
    expect(ficha()).toMatchObject({ status: 'prematricula', course_id: '', comuna: 'Comuna Ficticia' });
    expect(guardar(sobre(a.id, 'enviar', { fecha: '2027-01-04' })).status).toBe('enviada');
    expect(guardar(sobre(a.id, 'corregir', { procedencia: 'Escuela Ficticia' })).status).toBe('enviada');
    const f = guardar(sobre(a.id, 'formalizar', { fecha_matricula: '2027-01-05', fecha_ingreso: '2027-03-03' }));
    expect(f).toMatchObject({ id: a.id, student_id: a.student_id, status: 'matriculada', numero: '2027-001' });
    expect(enr(a.id)).toMatchObject({ fecha_envio: '2027-01-04', fecha_matricula: '2027-01-05', fecha_ingreso: '2027-03-03', procedencia: 'Escuela Ficticia', course_id: 'crs_1a' });
    expect(ficha()).toMatchObject({
      course_id: 'crs_1a',
      status: 'activo',
      promoted_year: ACTIVO,
      paso_curso: { anio: ACTIVO, desde: '', curso_actual: 'crs_1a', estado: 'activo', accion: 'nuevo' },
      matricula: { enrollment_id: a.id, anio: ACTIVO, numero: '2027-001', estado: 'Matriculado', fecha_ingreso: '2027-03-03' },
    });
    expect(f.rev).toBe(enr(a.id).rev);
    expect(f.studentRev).toBe(ficha().rev);

    expect(guardar(sobre(a.id, 'corregir', { student: { nombres: 'Nombre Corregido' } })).status).toBe('matriculada');
    guardar(sobre(a.id, 'asignar', { course_id: 'crs_1b' }));
    expect(ficha()).toMatchObject({ nombres: 'Nombre Corregido', course_id: 'crs_1b', paso_curso: { desde: '', curso_actual: 'crs_1b' } });
    expect(integraNomina(enr(a.id), ACTIVO)).toBe(true);

    expect(guardar(sobre(a.id, 'retirar', { fecha: '2027-05-10', motivo: 'Traslado de establecimiento' }))).toMatchObject({ status: 'retirada', numero: '2027-001' });
    expect(ficha()).toMatchObject({ course_id: '', status: 'retirado', promoted_year: ACTIVO, matricula: { estado: 'Retirado', fecha_retiro: '2027-05-10' } });
    expect(integraNomina(enr(a.id), ACTIVO)).toBe(false);
    expect(guardar(sobre(a.id, 'reincorporar', { fecha_reincorporacion: '2027-06-01' }))).toMatchObject({ status: 'matriculada', numero: '2027-001' });
    expect(ficha()).toMatchObject({ course_id: 'crs_1b', status: 'activo', matricula: { estado: 'Matriculado', fecha_reincorporacion: '2027-06-01' } });
    expect(ficha().matricula).not.toHaveProperty('fecha_retiro');

    guardar(sobre(a.id, 'corregir_run', { motivo: 'Llegó el definitivo', student: { rut: 'rut-ficticio-77' } }));
    expect(ficha()).toMatchObject({ rut: 'rut-ficticio-77', rut_norm: 'FICTICIO77', rutes_anteriores: ['rut-ficticio-01'], course_id: 'crs_1b' });

    expect(guardar(sobre(a.id, 'anular', { motivo: 'Registro erróneo' })).status).toBe('anulada');
    expect(ficha()).toMatchObject({ course_id: '', status: 'retirado' });
    const final = enr(a.id);
    expect(final.movimientos.map((m) => m.accion)).toEqual(['registrar_pendiente', 'guardar', 'enviar', 'corregir', 'formalizar', 'corregir', 'asignar', 'retirar', 'reincorporar', 'corregir_run', 'anular']);
    expect(final.movimientos[7]).toMatchObject({ fecha: '2027-05-10', actor: 'usr_secretaria', motivo: 'Traslado de establecimiento', anterior: { status: 'matriculada', course_id: 'crs_1b', numero: '2027-001' }, resultado: { status: 'retirada' } });
    expect(final.movimientos[0]).not.toHaveProperty('anterior');
  });

  it('un borrador del año activo no entra a la nómina ni altera a quien ya tiene curso', () => {
    const nuevo = guardar(alta(1, { accion: 'guardar' }));
    expect(stu(nuevo.student_id)).toMatchObject({ course_id: '', status: 'prematricula' });
    const antes = stu('stu_antiguo');
    const b = guardar(deExistente('stu_antiguo', { accion: 'guardar', course_id: 'crs_2a' }));
    guardar(sobre(b.id, 'anular', { motivo: 'Duda resuelta' }));
    expect(stu('stu_antiguo')).toEqual(antes);
  });

  it('formalizar sin curso deja la matrícula por distribuir y asignar completa la nómina', () => {
    const a = guardar(alta(1, { course_id: '' }));
    expect(stu(a.student_id)).toMatchObject({ course_id: '', status: 'activo', paso_curso: { curso_actual: '' } });
    expect(integraNomina(enr(a.id), ACTIVO)).toBe(false);
    guardar(sobre(a.id, 'asignar', { course_id: 'crs_1b' }));
    expect(stu(a.student_id)).toMatchObject({ course_id: 'crs_1b', paso_curso: { curso_actual: 'crs_1b', accion: 'nuevo' } });
  });

  it('un estudiante con ficha conserva historial, RUN anteriores, nombre social, retiro y paso de curso', () => {
    const antes = stu('stu_antiguo');
    guardar(deExistente('stu_antiguo', { student: { contacto: { titular: { telefono: '+56900000002' } } } }));
    const s = stu('stu_antiguo');
    for (const k of ['historial_cursos', 'rutes_anteriores', 'nombre_social', 'retiro', 'ficha_matricula', 'promoted_year', 'paso_curso', 'rut', 'rut_norm']) expect(s[k]).toEqual(antes[k]);
    expect(s).toMatchObject({ course_id: 'crs_1a', status: 'activo', matricula: { numero: '2027-001', vive_con: 'Ambos' } });
    expect(s.contacto).toEqual({ titular: { nombre: 'Persona Ficticia', telefono: '+56900000002' }, suplente: { nombre: 'Otra Persona' } });
  });

  it('contacto: null o vacío eliminan claves y subobjetos vacíos, mientras las omitidas se preservan (P0-1)', () => {
    sembrar('students', [
      {
        id: 'stu_contacto',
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
    const altaRes = guardar(deExistente('stu_contacto', { course_id: 'crs_1a' }));
    // Actualización parcial (applyBatch): omitir suplente no lo borra.
    guardar(sobre(altaRes.id, 'corregir', { student: { contacto: { titular: { telefono: '+56900000010' } } } }));
    expect(stu('stu_contacto').contacto).toMatchObject({
      titular: { nombre: 'Titular Antiguo', email: 'antiguo@example.cl', telefono: '+56900000010' },
      suplente: { nombre: 'Suplente Quitado' },
    });
    // Borrado explícito con null / '': elimina email, run, telefono2, suplente (vacío) y emergencia2.
    guardar(
      sobre(altaRes.id, 'corregir', {
        student: {
          contacto: {
            titular: { nombre: 'Titular Nuevo', telefono: '+56900000099', run: null, telefono2: '', email: null },
            suplente: null,
            emergencia2: { nombre: null, parentesco: null, telefono: '' },
          },
        },
      }),
    );
    expect(stu('stu_contacto').contacto).toEqual({
      titular: { nombre: 'Titular Nuevo', telefono: '+56900000099' },
      emergencia: { nombre: 'Emerg Uno', parentesco: 'Tía', telefono: '+56900000004' },
      otro: 'se conserva',
    });
  });

  it('rechaza transiciones fuera del contrato, y anulada es terminal', () => {
    for (const accion of ['corregir', 'asignar', 'retirar', 'reincorporar', 'anular', 'corregir_run']) {
      expect(falla(alta(1, { accion, motivo: 'x', student_id: 'stu_otro', expectedStudentRev: stu('stu_otro').rev, student: undefined }))).toBe('VALIDATION_ERROR');
    }
    const a = guardar(alta(1));
    expect(falla(sobre(a.id, 'formalizar', { fecha: '2027-01-06' }))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(a.id, 'reincorporar', { fecha: '2027-01-06' }))).toBe('VALIDATION_ERROR');
    guardar(sobre(a.id, 'retirar', { fecha: '2027-01-07' }));
    expect(falla(sobre(a.id, 'formalizar', { fecha: '2027-01-08' }))).toBe('VALIDATION_ERROR');
    guardar(sobre(a.id, 'anular', { motivo: 'Error' }));
    const rev = revGlobal();
    for (const accion of ENROLLMENT_ACTIONS) expect(falla(sobre(a.id, accion, { motivo: 'x', fecha: '2027-01-09', course_id: 'crs_1a', student: { rut: 'rut-ficticio-55' } }))).toBe('VALIDATION_ERROR');
    expect(revGlobal()).toBe(rev);
  });
});

describe('enrollment.save · validaciones', () => {
  it('exige los campos de cada acción', () => {
    for (const mala of [
      { requestId: '' },
      { requestId: 'con espacio' },
      { requestId: 'x'.repeat(81) },
      { accion: 'promover' },
      { accion: 'constructor' },
      { expectedRev: undefined },
      { expectedStudentRev: -1 },
      { nivel: '' },
      { fecha: undefined },
      { fecha: '2027-02-30' },
      { fecha_ingreso: '03-03-2027' },
      { course_id: 'crs_nada' },
      { course_id: 'crs_viejo' },
      { student: undefined },
      { student: { rut: 'rut-ficticio-01', nombres: 'Sin Apellido' } },
      { student: { nombres: 'Sin Run', apellido_paterno: 'Inventada' } },
      { student: persona(1, { course_id: 'crs_1a' }) },
      { student: persona(1, { promoted_year: 2027 }) },
      { student: persona(1, { fecha_nacimiento: '2019-13-01' }) },
      { form: { datos: 'texto', aceptaciones: [], documentos: [] } },
      { form: { datos: { foto: 'data:image/png;base64,AAAA' }, aceptaciones: [], documentos: [] } },
      { form: { datos: {}, aceptaciones: [], documentos: ['https://example.cl/archivo'] } },
      { student_id: 'stu_nadie' },
      { id: 'enr_nada' },
    ]) {
      expect([mala, falla(alta(1, mala))]).toEqual([mala, 'VALIDATION_ERROR']);
    }
    const a = guardar(alta(1));
    expect(falla(sobre(a.id, 'asignar'))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(a.id, 'retirar'))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(a.id, 'anular'))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(a.id, 'corregir_run', { student: { rut: 'rut-ficticio-02' } }))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(a.id, 'corregir_run', { motivo: 'x' }))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(a.id, 'corregir', { student_id: 'stu_otro' }))).toBe('VALIDATION_ERROR');
  });

  it('solo escribe en el año activo y el siguiente', () => {
    expect(falla(alta(1, { anio: ACTIVO - 1 }))).toBe('READONLY_ARCHIVE');
    expect(falla(alta(1, { anio: SIGUIENTE + 1 }))).toBe('VALIDATION_ERROR');
    expect(falla(alta(1, { anio: '2027' }))).toBe('VALIDATION_ERROR');
    expect(falla(alta(1, { anio: SIGUIENTE }))).toBe('OK');
  });

  it('rechaza una fecha ambigua y acepta la misma en ambos campos', () => {
    expect(falla(alta(1, { fecha: '2027-01-05', fecha_matricula: '2027-01-06' }))).toBe('VALIDATION_ERROR');
    const a = guardar(alta(1, { fecha: '2027-01-05', fecha_matricula: '2027-01-05' }));
    expect(falla(sobre(a.id, 'retirar', { fecha: '2027-02-01', fecha_retiro: '2027-02-02' }))).toBe('VALIDATION_ERROR');
    guardar(sobre(a.id, 'retirar', { fecha_retiro: '2027-02-02' }));
    expect(enr(a.id)).toMatchObject({ fecha_retiro: '2027-02-02' });
    expect(enr(a.id).movimientos[1]!.fecha).toBe('2027-02-02');
    expect(falla(sobre(a.id, 'reincorporar', { fecha: '2027-03-01', fecha_reincorporacion: '2027-03-02' }))).toBe('VALIDATION_ERROR');
  });

  it('cada acción solo cambia lo suyo: RUN, número, curso y fechas de otra etapa', () => {
    const b = guardar(alta(2, { accion: 'guardar' }));
    for (const accion of ['guardar', 'enviar', 'corregir']) expect(falla(sobre(b.id, accion, { student: { rut: 'rut-ficticio-88' } }))).toBe('VALIDATION_ERROR');
    expect(falla(deExistente('stu_antiguo', { accion: 'registrar_pendiente', student: { rut: 'rut-ficticio-88' } }))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(b.id, 'formalizar', { fecha: '2027-01-05', student: { rut: 'rut-ficticio-88' } }))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(b.id, 'guardar', { numero: '2027-050' }))).toBe('VALIDATION_ERROR');

    const a = guardar(alta(1));
    for (const extra of [
      { numero: '2027-099' },
      { course_id: 'crs_1b' },
      { course_id: '' },
      { student: { rut: 'rut-ficticio-88' } },
      { student: { nombres: '' } },
      { fecha_retiro: '2027-04-01' },
      { fecha_matricula: '' },
      { nivel: '' },
    ]) expect([extra, falla(sobre(a.id, 'corregir', extra))]).toEqual([extra, 'VALIDATION_ERROR']);
    expect(falla(sobre(a.id, 'asignar', { course_id: 'crs_1b', numero: '2027-099' }))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(a.id, 'retirar', { fecha: '2027-04-01', student: { nombres: 'Otro' } }))).toBe('VALIDATION_ERROR');
    expect(falla(sobre(a.id, 'corregir_run', { motivo: 'x', student: { rut: 'rut-ficticio-88', nombres: 'Otro' } }))).toBe('VALIDATION_ERROR');
    expect(enr(a.id)).toMatchObject({ numero: '2027-001', course_id: 'crs_1a' });
    // Reenviar lo mismo no es un cambio, aunque el RUN venga escrito de otra forma.
    expect(falla(sobre(a.id, 'corregir', { numero: '2027-001', course_id: 'crs_1a', fecha_matricula: '2027-01-08', student: persona(1, { rut: 'RUT FICTICIO 01' }) }))).toBe('OK');
    expect(enr(a.id).fecha_matricula).toBe('2027-01-08');
    expect(stu(a.student_id).rut).toBe('rut-ficticio-01');
  });

  it('el RUN es único contra los vigentes y los anteriores', () => {
    expect(normalizarRun('rut-ficticio-01')).toBe(normalizarRun('ficticio01'));
    expect(normalizarRun('IPE-2027-0001')).toBe('20270001');
    const r = post('enrollment.save', alta(90));
    expect(error(r)).toMatchObject({ code: 'VALIDATION_ERROR', details: { studentId: 'stu_antiguo' } });
    expect(falla(alta(1, { student: persona(1, { rut: 'IPE-2025-0090' }) }))).toBe('VALIDATION_ERROR');
    const a = guardar(alta(1, { student: persona(1, { rut: 'IPE-2027-0001' }) }));
    for (const rut of ['rut-ficticio-91', 'IPE-2025-0090', 'IPE-2027-0001']) expect(falla(sobre(a.id, 'corregir_run', { motivo: 'x', student: { rut } }))).toBe('VALIDATION_ERROR');
    guardar(sobre(a.id, 'corregir_run', { motivo: 'Definitivo', student: { rut: 'rut-ficticio-01' } }));
    expect(stu(a.student_id).rutes_anteriores).toEqual(['IPE-2027-0001']);
    expect(falla(alta(2, { student: persona(2, { rut: 'IPE-2027-0001' }) }))).toBe('VALIDATION_ERROR');
    // Volver al anterior no lo deja repetido.
    guardar(sobre(a.id, 'corregir_run', { motivo: 'Se revierte', student: { rut: 'IPE-2027-0001' } }));
    expect(stu(a.student_id)).toMatchObject({ rut: 'IPE-2027-0001', rutes_anteriores: ['rut-ficticio-01'] });
  });
});

describe('enrollment.save · idempotencia, revisiones y correlativo', () => {
  it('repetir un requestId devuelve lo guardado sin escribir ni avanzar el correlativo', () => {
    const p = alta(1);
    const uno = guardar(p);
    const asignar = sobre(uno.id, 'asignar', { course_id: 'crs_1b' });
    const dos = guardar(asignar);
    const rev = revGlobal();
    const bitacora = auditoria().length;
    expect(guardar(p)).toEqual(uno);
    expect(guardar(asignar)).toEqual(dos);
    expect(revGlobal()).toBe(rev);
    expect(auditoria()).toHaveLength(bitacora);
    expect(filas('enrollments')).toHaveLength(1);
    expect(enr(uno.id).movimientos).toHaveLength(2);
    expect(guardar(alta(2)).numero).toBe('2027-002');
    // El mismo requestId en otra operación no se confunde con un reintento.
    expect(falla(sobre(uno.id, 'retirar', { requestId: p.requestId, fecha: '2027-04-01' }))).toBe('VALIDATION_ERROR');
  });

  it('responde 409 con las revisiones del servidor si cambió la matrícula o la ficha', () => {
    const a = guardar(alta(1));
    const viejo = sobre(a.id, 'asignar', { course_id: 'crs_1b' });
    guardar(sobre(a.id, 'corregir', { procedencia: 'Escuela Ficticia' }));
    const r = post('enrollment.save', viejo);
    expect(error(r)).toMatchObject({ code: 'CONFLICT', details: { id: a.id, serverRev: enr(a.id).rev, studentId: a.student_id, serverStudentRev: stu(a.student_id).rev } });
    const ficha = sobre(a.id, 'asignar', { course_id: 'crs_1b' });
    const s = stu(a.student_id);
    book().mutate([{ table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data: { ...s, nombre_social: 'Otro' } }], { userId: 'usr_otro' });
    expect(falla(ficha)).toBe('CONFLICT');
    expect(falla({ ...ficha, expectedStudentRev: stu(a.student_id).rev })).toBe('OK');
    expect(falla(alta(3, { expectedRev: 4 }))).toBe('CONFLICT');
    expect(falla(deExistente('stu_otro', { expectedStudentRev: 0 }))).toBe('CONFLICT');
  });

  it('una sola matrícula vigente por estudiante y año; anulada permite otra', () => {
    const a = guardar(deExistente('stu_otro', { accion: 'guardar' }));
    expect(error(post('enrollment.save', deExistente('stu_otro')))).toMatchObject({ code: 'CONFLICT', details: { id: a.id, serverRev: a.rev } });
    expect(falla(deExistente('stu_otro', { anio: SIGUIENTE }))).toBe('OK');
    guardar(sobre(a.id, 'anular', { motivo: 'Error' }));
    expect(guardar(deExistente('stu_otro')).id).not.toBe(a.id);
  });

  it('el número es único en el año; el de una anulada solo se reutiliza expresamente', () => {
    const a = guardar(alta(1, { numero: '2027-007' }));
    expect(falla(alta(2, { numero: '2027-007' }))).toBe('VALIDATION_ERROR');
    expect(falla(alta(2, { numero: ' 2027-7 ' }))).toBe('VALIDATION_ERROR');
    expect(guardar(alta(2)).numero).toBe('2027-008');
    expect(guardar(alta(3, { anio: SIGUIENTE })).numero).toBe('2028-001');
    guardar(sobre(a.id, 'retirar', { fecha: '2027-03-01' }));
    expect(falla(alta(4, { numero: '2027-007' }))).toBe('VALIDATION_ERROR');
    guardar(sobre(a.id, 'anular', { motivo: 'Error' }));
    expect(guardar(alta(4)).numero).toBe('2027-009');
    expect(guardar(alta(5, { numero: '2027-007' })).numero).toBe('2027-007');
  });

  it('lee y escribe bajo un solo bloqueo: ocupado responde RATE_LIMIT y no escribe', () => {
    env.lock.acquisitions = 0;
    guardar(alta(1));
    expect(env.lock.acquisitions).toBe(1);
    const rev = revGlobal();
    env.lock.holdExternally();
    expect(falla(alta(2))).toBe('RATE_LIMIT');
    env.lock.holdExternally(false);
    expect(revGlobal()).toBe(rev);
  });

  it('dos funcionarios que preparan el alta a la vez reciben números distintos', () => {
    const [p, q] = [alta(1), alta(2)];
    // La segunda solicitud llega justo antes de que la primera tome el bloqueo.
    const original = env.lock.withLock.bind(env.lock);
    let intercalada: EnrollmentResult | undefined;
    env.lock.withLock = ((ms: number, fn: () => unknown) => {
      env.lock.withLock = original;
      intercalada = guardar(q);
      return original(ms, fn);
    }) as typeof env.lock.withLock;
    const r = guardar(p);
    expect([intercalada!.numero, r.numero]).toEqual(['2027-001', '2027-002']);
    expect(filas('enrollments').map((e) => e.numero).sort()).toEqual(['2027-001', '2027-002']);
  });
});

describe('declaraciones', () => {
  const form = (domicilio: string) => ({ datos: { domicilio, apoderado: { nombre: 'Persona Ficticia', correo: 'persona@example.cl' } }, aceptaciones: ['reglamento_2027'], documentos: ['drv_ficticio_01'] });

  it('agrega una versión solo si trae contenido distinto y nunca modifica las anteriores', () => {
    const a = guardar(alta(1, { accion: 'guardar', form: form('Calle Uno') }));
    const v1 = filas('enrollment_forms')[0];
    expect(v1).toMatchObject({ enrollment_id: a.id, student_id: a.student_id, anio: ACTIVO, version: 1, rev: a.rev });
    guardar(sobre(a.id, 'guardar', { form: { documentos: ['drv_ficticio_01'], aceptaciones: ['reglamento_2027'], datos: { apoderado: { correo: 'persona@example.cl', nombre: 'Persona Ficticia' }, domicilio: 'Calle Uno' } } }));
    guardar(sobre(a.id, 'guardar', { form: { datos: {}, aceptaciones: [], documentos: [] } }));
    expect(filas('enrollment_forms')).toHaveLength(1);
    guardar(sobre(a.id, 'enviar', { form: form('Calle Dos') }));
    guardar(sobre(a.id, 'corregir', { form: form('Calle Tres') }));
    guardar(alta(2, { form: form('Calle Ajena') }));
    expect(filas('enrollment_forms')[0]).toEqual(v1);
    const d = data<EnrollmentDetailResult>(post('enrollment.get', { id: a.id }));
    expect(d.forms.map((f: EnrollmentForm) => [f.version, f.datos.domicilio])).toEqual([[1, 'Calle Uno'], [2, 'Calle Dos'], [3, 'Calle Tres']]);
    expect(d.enrollment.movimientos[4]).toMatchObject({ anterior: { version: 2 } });
    expect(falla(sobre(a.id, 'anular', { motivo: 'x', form: form('Otra') }))).toBe('VALIDATION_ERROR');
  });
});

describe('año siguiente y activación', () => {
  const activarAnio = (extra: Record<string, unknown> = {}, u: SessionInput = ADMIN) => post('enrollment.activateYear', { anio: SIGUIENTE, ...extra }, u);

  it('matricular para el año siguiente no altera el año activo', () => {
    const antes = stu('stu_antiguo');
    const a = guardar(deExistente('stu_antiguo', { anio: SIGUIENTE, course_id: 'crs_2a' }));
    expect(a).toMatchObject({ numero: '2028-001', studentRev: antes.rev });
    expect(stu('stu_antiguo')).toEqual(antes);
    guardar(sobre(a.id, 'asignar', { course_id: 'crs_1b' }));
    guardar(sobre(a.id, 'retirar', { fecha: '2027-12-20' }));
    guardar(sobre(a.id, 'anular', { motivo: 'x' }));
    expect(stu('stu_antiguo')).toEqual(antes);
    const nuevo = guardar(alta(1, { anio: SIGUIENTE }));
    expect(stu(nuevo.student_id)).toMatchObject({ course_id: '', status: 'prematricula' });
    expect(stu(nuevo.student_id)).not.toHaveProperty('promoted_year');
    // Corregir el contacto sí actualiza la ficha, sin tocar curso, estado ni matrícula.
    const c = guardar(deExistente('stu_otro', { anio: SIGUIENTE, student: { comuna: 'Comuna Ficticia' } }));
    expect(c.studentRev).toBe(c.rev);
    expect(stu('stu_otro')).toMatchObject({ comuna: 'Comuna Ficticia', course_id: 'crs_1a', status: 'activo' });
    expect(stu('stu_otro')).not.toHaveProperty('matricula');
  });

  it('activa prematrículas y estudiantes existentes una sola vez', () => {
    sembrar('students', [{ id: 'stu_repite', rut: 'rut-ficticio-92', nombres: 'Repite', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'activo' }]);
    const nuevo = guardar(alta(1, { anio: SIGUIENTE }));
    guardar(deExistente('stu_antiguo', { anio: SIGUIENTE, course_id: 'crs_2a' }));
    guardar(deExistente('stu_repite', { anio: SIGUIENTE, course_id: 'crs_1a' }));
    guardar(deExistente('stu_otro', { anio: SIGUIENTE, accion: 'guardar', course_id: 'crs_2a' }));
    const sinCurso = guardar(alta(2, { anio: SIGUIENTE, course_id: '' }));
    expect(code(activarAnio())).toBe('VALIDATION_ERROR');
    env.props.set('ACTIVE_YEAR', String(SIGUIENTE));
    expect(code(activarAnio({ anio: ACTIVO }))).toBe('READONLY_ARCHIVE');

    const rev = revGlobal();
    expect(data(activarAnio({ dryRun: true }))).toEqual({ anio: SIGUIENTE, activated: 3, retirados: [], alreadyActive: 0, skipped: 2, porConfirmar: ['stu_repite'], distintos: [], nuevosConCurso: [], rev });
    expect(revGlobal()).toBe(rev);
    expect(data(activarAnio())).toMatchObject({ activated: 3, alreadyActive: 0, skipped: 2 });
    // Sin prueba de que cursó ese nivel, solo la confirmación expresa anota «repitente».
    expect(stu('stu_repite')).not.toHaveProperty('historial_cursos');
    expect(code(activarAnio({ repiten: 'stu_repite' }))).toBe('VALIDATION_ERROR');
    expect(data(activarAnio({ repiten: ['stu_repite'] }))).toMatchObject({ activated: 1, alreadyActive: 2, porConfirmar: [] });
    expect(stu(nuevo.student_id)).toMatchObject({ course_id: 'crs_1a', status: 'activo', promoted_year: SIGUIENTE, paso_curso: { anio: SIGUIENTE, desde: '', curso_actual: 'crs_1a', estado: 'activo', accion: 'nuevo' }, matricula: { numero: '2028-001' } });
    expect(stu(nuevo.student_id)).not.toHaveProperty('historial_cursos');
    expect(stu('stu_antiguo')).toMatchObject({ course_id: 'crs_2a', promoted_year: SIGUIENTE, nombre_social: 'Anto', paso_curso: { anio: SIGUIENTE, desde: 'crs_1a', estado: 'activo', accion: 'promueve' } });
    expect(stu('stu_antiguo').historial_cursos).toEqual([{ anio: 2025, curso: 'crs_k', situacion: 'promovido' }, { anio: ACTIVO, curso: 'crs_1a', curso_nombre: '1° Básico A', situacion: 'promovido' }]);
    expect(stu('stu_repite')).toMatchObject({ paso_curso: { desde: 'crs_1a', accion: 'repite' }, historial_cursos: [{ anio: ACTIVO, situacion: 'repitente' }] });
    expect(stu('stu_otro')).not.toHaveProperty('promoted_year');
    expect(stu(sinCurso.student_id).status).toBe('prematricula');

    const fin = revGlobal();
    expect(data<EnrollmentActivateYearResult>(activarAnio())).toEqual({ anio: SIGUIENTE, activated: 0, retirados: [], alreadyActive: 3, skipped: 2, porConfirmar: [], distintos: [], nuevosConCurso: [], rev: fin });
    expect(revGlobal()).toBe(fin);
    // Al asignar curso después, entra como estudiante nuevo.
    guardar(sobre(sinCurso.id, 'asignar', { course_id: 'crs_1b' }));
    expect(stu(sinCurso.student_id)).toMatchObject({ status: 'activo', promoted_year: SIGUIENTE, paso_curso: { accion: 'nuevo', curso_actual: 'crs_1b' } });
  });

  it('quien retiró su matrícula antes de comenzar el año no vuelve con el paso de curso y sale al activar', () => {
    const a = guardar(deExistente('stu_antiguo', { anio: SIGUIENTE, course_id: 'crs_2a' }));
    guardar(sobre(a.id, 'retirar', { fecha: '2027-12-20' }));
    env.props.set('ACTIVE_YEAR', String(SIGUIENTE));
    expect(data(post('admin.promoteStudents', { toYear: SIGUIENTE, mapping: { crs_1a: 'crs_2a' }, dryRun: true }, ADMIN))).toMatchObject({ total: 1, matriculados: 1 });
    expect(data(activarAnio({ dryRun: true }))).toMatchObject({ activated: 0, retirados: ['stu_antiguo'] });
    expect(stu('stu_antiguo').status).toBe('activo');
    expect(data(activarAnio())).toMatchObject({ activated: 0, retirados: ['stu_antiguo'] });
    // Terminó 2027 en su curso: sale de 2028 sin que su historial diga que se retiró ese año.
    expect(stu('stu_antiguo')).toMatchObject({ course_id: '', status: 'retirado', nombre_social: 'Anto', matricula: { enrollment_id: a.id, estado: 'Retirado', fecha_retiro: '2027-12-20' } });
    expect((stu('stu_antiguo').historial_cursos as unknown[])[1]).toMatchObject({ anio: ACTIVO, curso: 'crs_1a', situacion: 'promovido' });
    const rev = revGlobal();
    expect(data(activarAnio())).toMatchObject({ activated: 0, retirados: [], skipped: 1 });
    expect(revGlobal()).toBe(rev);
  });

  it('confirmar que repite deja de valer si su matrícula cambió de nivel después de revisar', () => {
    const a = guardar(deExistente('stu_otro', { anio: SIGUIENTE, course_id: 'crs_1b' }));
    env.props.set('ACTIVE_YEAR', String(SIGUIENTE));
    expect(data(activarAnio({ dryRun: true }))).toMatchObject({ porConfirmar: ['stu_otro'] });
    guardar(sobre(a.id, 'asignar', { course_id: 'crs_2a', nivel: '2° Básico' }));
    expect(code(activarAnio({ repiten: ['stu_otro'] }))).toBe('CONFLICT');
    expect(stu('stu_otro')).not.toHaveProperty('historial_cursos');
  });

  it('no repite un año ya anotado en el historial', () => {
    const s = stu('stu_antiguo');
    const historial = [{ anio: ACTIVO, curso: 'crs_1a', curso_nombre: 'Nombre de entonces', situacion: 'promovido' }];
    book().mutate([{ table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data: { ...s, historial_cursos: historial } }], { userId: 'usr_x' });
    guardar(deExistente('stu_antiguo', { anio: SIGUIENTE, course_id: 'crs_2a' }));
    env.props.set('ACTIVE_YEAR', String(SIGUIENTE));
    data(activarAnio());
    expect(stu('stu_antiguo').historial_cursos).toEqual(historial);
  });

  it('formalizado con el año ya activo y sin paso de curso: activar completa su historial sin inventar repitentes', () => {
    sembrar('students', [{ id: 'stu_listo', rut: 'rut-ficticio-93', nombres: 'Lista', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'activo', promoted_year: ACTIVO }]);
    const mListo = guardar(deExistente('stu_listo', { course_id: 'crs_1a' }));
    expect(mListo.status).toBe('matriculada');
    guardar(deExistente('stu_antiguo', { course_id: 'crs_2a' }));
    guardar(deExistente('stu_otro', { course_id: 'crs_1a' }));
    expect(stu('stu_antiguo')).toMatchObject({ course_id: 'crs_2a', matricula: { curso_previo: 'crs_1a' } });
    expect(stu('stu_antiguo')).not.toHaveProperty('promoted_year');
    expect(stu('stu_otro')).toMatchObject({ course_id: 'crs_1a', matricula: { curso_previo: 'crs_1a', curso_previo_dudoso: true } });
    expect(stu('stu_antiguo').matricula).not.toHaveProperty('curso_previo_dudoso');
    expect(data(activarAnio({ anio: ACTIVO }))).toMatchObject({ activated: 1, alreadyActive: 2 });
    expect(stu('stu_antiguo')).toMatchObject({ course_id: 'crs_2a', promoted_year: ACTIVO, paso_curso: { desde: 'crs_1a', accion: 'promueve' } });
    expect(stu('stu_antiguo').matricula).not.toHaveProperty('curso_previo');
    expect((stu('stu_antiguo').historial_cursos as { anio: number }[]).map((h) => h.anio)).toEqual([2025, 2026]);
    // Quien ya estaba en ese curso sin evidencia de 2026 no se cuenta como repitente.
    expect(stu('stu_otro')).not.toHaveProperty('promoted_year');
    expect(stu('stu_otro')).not.toHaveProperty('historial_cursos');
    expect(data(activarAnio({ anio: ACTIVO }))).toMatchObject({ activated: 0, alreadyActive: 3 });
  });

  it('conserva curso_previo en las cuatro secuencias críticas antes de activar el año (P1-1)', () => {
    // 1. Formalizar sin curso → corregir → asignar a otro curso → activateYear.
    sembrar('students', [
      { id: 'stu_s1', rut: 'rut-ficticio-81', nombres: 'Sec1', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'activo' },
      { id: 'stu_s2', rut: 'rut-ficticio-82', nombres: 'Sec2', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'activo', promoted_year: 2026 },
      { id: 'stu_s3', rut: 'rut-ficticio-83', nombres: 'Sec3', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'activo' },
      { id: 'stu_s4', rut: 'rut-ficticio-84', nombres: 'Sec4', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'activo' },
    ]);
    const m1 = guardar(deExistente('stu_s1', { course_id: '' }));
    guardar(sobre(m1.id, 'corregir', { procedencia: 'Escuela Demo' }));
    guardar(sobre(m1.id, 'asignar', { course_id: 'crs_2a' }));
    expect(stu('stu_s1').matricula).toMatchObject({ curso_previo: 'crs_1a' });

    // 2. Formalizar en el mismo curso con evidencia de 2026 → corregir (repitente) → activateYear.
    const m2 = guardar(deExistente('stu_s2', { course_id: 'crs_1a' }));
    guardar(sobre(m2.id, 'corregir', { procedencia: 'Mismo Colegio' }));
    expect(stu('stu_s2')).toMatchObject({ promoted_year: 2026, matricula: { curso_previo: 'crs_1a' } });

    // 3. Formalizar y retirar antes de activateYear → no desaparece del historial 2026.
    const m3 = guardar(deExistente('stu_s3', { course_id: 'crs_2a' }));
    guardar(sobre(m3.id, 'retirar', { fecha: '2027-04-10', motivo: 'Traslado' }));
    expect(stu('stu_s3')).toMatchObject({ course_id: '', status: 'retirado', matricula: { curso_previo: 'crs_1a' } });
    expect(stu('stu_s3').historial_cursos).toEqual([{ anio: 2026, curso: 'crs_1a', curso_nombre: '1° Básico A', situacion: 'promovido' }]);

    // 4. Formalizar → anular → volver a formalizar → activateYear actualiza el historial.
    const m4 = guardar(deExistente('stu_s4', { course_id: 'crs_2a' }));
    guardar(sobre(m4.id, 'anular', { motivo: 'Error de ficha' }));
    expect(stu('stu_s4')).toMatchObject({ course_id: '', status: 'retirado', matricula: { curso_previo: 'crs_1a' } });
    expect(stu('stu_s4').historial_cursos).toEqual([{ anio: 2026, curso: 'crs_1a', curso_nombre: '1° Básico A', situacion: 'retirado' }]);
    guardar(deExistente('stu_s4', { course_id: 'crs_1b' }));
    expect(stu('stu_s4')).toMatchObject({ course_id: 'crs_1b', status: 'activo', matricula: { curso_previo: 'crs_1a' } });

    expect(data(activarAnio({ anio: ACTIVO }))).toMatchObject({ activated: 2, alreadyActive: 1, skipped: 2, porConfirmar: ['stu_s4'] });
    // La anotación «retirado» era de la matrícula anulada: no queda ni sirve de prueba.
    expect(stu('stu_s4')).not.toHaveProperty('promoted_year');
    expect(stu('stu_s4').historial_cursos ?? []).toEqual([]);
    expect(data(activarAnio({ anio: ACTIVO, repiten: ['stu_s4'] }))).toMatchObject({ activated: 1, porConfirmar: [] });
    expect(stu('stu_s1')).toMatchObject({ promoted_year: ACTIVO, paso_curso: { desde: 'crs_1a', accion: 'promueve' }, historial_cursos: [{ anio: 2026, curso: 'crs_1a', situacion: 'promovido' }] });
    expect(stu('stu_s2')).toMatchObject({ promoted_year: ACTIVO, paso_curso: { desde: 'crs_1a', accion: 'repite' }, historial_cursos: [{ anio: 2026, curso: 'crs_1a', situacion: 'repitente' }] });
    // Termina en el paralelo del mismo nivel y alguien confirmó que repite.
    expect(stu('stu_s4')).toMatchObject({ promoted_year: ACTIVO, paso_curso: { desde: 'crs_1a', accion: 'repite' }, historial_cursos: [{ anio: 2026, curso: 'crs_1a', situacion: 'repitente' }] });
  });

  it('no inventa historial sin año anterior ni para ingresos del mismo año o mismo curso sin evidencia (P1-A)', () => {
    // Casos 1–3: año activo 2026 sin DB_GESTION_2025_ID.
    env.props.set('ACTIVE_YEAR', '2026');
    sembrar('students', [
      { id: 'stu_26_ret', rut: 'rut-ficticio-51', nombres: 'Ret26', apellido_paterno: 'SinPrev', course_id: 'crs_1a', status: 'activo' },
      { id: 'stu_26_cmb', rut: 'rut-ficticio-52', nombres: 'Cmb26', apellido_paterno: 'SinPrev', course_id: 'crs_1a', status: 'activo' },
      { id: 'stu_26_anu', rut: 'rut-ficticio-53', nombres: 'Anu26', apellido_paterno: 'SinPrev', course_id: 'crs_1a', status: 'activo' },
    ]);
    const r26 = guardar(deExistente('stu_26_ret', { anio: 2026, course_id: 'crs_1a', fecha: '2026-03-10' }));
    guardar(sobre(r26.id, 'retirar', { fecha: '2026-06-15', motivo: 'Traslado' }));
    expect(stu('stu_26_ret')).not.toHaveProperty('historial_cursos');
    expect(stu('stu_26_ret').matricula).not.toHaveProperty('curso_previo');

    const c26 = guardar(deExistente('stu_26_cmb', { anio: 2026, course_id: 'crs_1a', fecha: '2026-03-10' }));
    guardar(sobre(c26.id, 'asignar', { course_id: 'crs_1b' }));
    guardar(sobre(c26.id, 'retirar', { fecha: '2026-06-20', motivo: 'Traslado' }));
    expect(stu('stu_26_cmb')).not.toHaveProperty('historial_cursos');
    expect(stu('stu_26_cmb').matricula).not.toHaveProperty('curso_previo');

    const a26 = guardar(deExistente('stu_26_anu', { anio: 2026, course_id: 'crs_1a', fecha: '2026-03-10' }));
    guardar(sobre(a26.id, 'anular', { motivo: 'Error' }));
    expect(stu('stu_26_anu')).not.toHaveProperty('historial_cursos');
    expect(stu('stu_26_anu').matricula).not.toHaveProperty('curso_previo');

    // Casos 4–5: año activo 2027 CON DB_GESTION_2026_ID e ingreso 2027 cargado por nómina.
    env.props.set('ACTIVE_YEAR', String(ACTIVO));
    sembrar('students', [
      { id: 'stu_ing27_ret', rut: 'rut-ficticio-54', nombres: 'IngRet', apellido_paterno: 'Nomina', course_id: 'crs_1a', status: 'activo', matricula: { fecha_ingreso: '2027-03-03' } },
      { id: 'stu_ing27_act', rut: 'rut-ficticio-55', nombres: 'IngAct', apellido_paterno: 'Nomina', course_id: 'crs_1a', status: 'activo', matricula: { fecha_ingreso: '2027-03-03' } },
    ]);
    const iRet = guardar(deExistente('stu_ing27_ret', { course_id: 'crs_1a' }));
    expect(stu('stu_ing27_ret')).toMatchObject({ promoted_year: ACTIVO, paso_curso: { accion: 'nuevo', desde: '', curso_actual: 'crs_1a' } });
    guardar(sobre(iRet.id, 'retirar', { fecha: '2027-06-10', motivo: 'Traslado' }));
    expect(stu('stu_ing27_ret')).not.toHaveProperty('historial_cursos');

    guardar(deExistente('stu_ing27_act', { course_id: 'crs_1a' }));
    data(activarAnio({ anio: ACTIVO }));
    expect(stu('stu_ing27_act')).toMatchObject({ promoted_year: ACTIVO, paso_curso: { accion: 'nuevo', desde: '', curso_actual: 'crs_1a' } });
    expect(stu('stu_ing27_act')).not.toHaveProperty('historial_cursos');
  });

  it('conserva fecha_ingreso histórica en continuidad (P1-B), preserva retiro de enero (P2-1) y estado retirado 2026 (Gemini P2-3)', () => {
    sembrar('students', [
      { id: 'stu_cont', rut: 'rut-ficticio-56', nombres: 'Cont', apellido_paterno: 'Historica', course_id: 'crs_1a', status: 'activo', matricula: { estado: 'Matriculado', fecha_ingreso: '2019-03-05' } },
      { id: 'stu_ret_ene', rut: 'rut-ficticio-57', nombres: 'RetEne', apellido_paterno: 'Transicion', course_id: 'crs_1a', status: 'retirado', matricula: { estado: 'Retirado', fecha_retiro: '2027-01-10' } },
      { id: 'stu_ret_26', rut: 'rut-ficticio-58', nombres: 'Ret26', apellido_paterno: 'Previo', course_id: 'crs_1a', status: 'retirado', matricula: { estado: 'Retirado', fecha_retiro: '2026-08-10' } },
    ]);
    const mc = guardar(deExistente('stu_cont', { course_id: 'crs_2a' }));
    expect(stu('stu_cont').matricula).toMatchObject({ fecha_ingreso: '2019-03-05' });
    guardar(sobre(mc.id, 'corregir', { procedencia: 'Continuidad' }));
    expect(stu('stu_cont').matricula).toMatchObject({ fecha_ingreso: '2019-03-05' });

    guardar(deExistente('stu_ret_ene', { course_id: 'crs_2a' }));
    expect(stu('stu_ret_ene').matricula).toMatchObject({ curso_previo: 'crs_1a' });

    guardar(deExistente('stu_ret_26', { course_id: 'crs_2a' }));
    expect(stu('stu_ret_26').matricula).toMatchObject({ curso_previo: 'crs_1a', origen: { status: 'retirado', course_id: 'crs_1a' } });

    data(activarAnio({ anio: ACTIVO }));
    expect(stu('stu_cont').matricula).toMatchObject({ fecha_ingreso: '2019-03-05' });
    expect(stu('stu_ret_ene')).toMatchObject({ promoted_year: ACTIVO, paso_curso: { desde: 'crs_1a', accion: 'promueve' }, historial_cursos: [{ anio: 2026, curso: 'crs_1a', situacion: 'promovido' }] });
    expect(stu('stu_ret_26')).toMatchObject({ promoted_year: ACTIVO, historial_cursos: [{ anio: 2026, curso: 'crs_1a', situacion: 'retirado' }] });

    // Limpiar explícitamente fecha_ingreso sí la borra.
    guardar(sobre(mc.id, 'corregir', { fecha_ingreso: '' }));
    expect(stu('stu_cont').matricula).not.toHaveProperty('fecha_ingreso');
  });

  it('un historial o ingreso antiguo no prueba el año anterior, y manda la fecha de ingreso de la matrícula', () => {
    const base = (id: string, n: number, extra: object = {}) => ({ id, rut: `rut-ficticio-${n}`, nombres: id, apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'activo', ...extra });
    const viejo = [{ anio: 2024, curso: 'crs_1a', curso_nombre: '1° Básico A', situacion: 'retirado' }];
    sembrar('students', [
      base('stu_h1', 21, { historial_cursos: viejo, matricula: { fecha_ingreso: '2027-03-03' } }),
      base('stu_h2', 22, { historial_cursos: viejo, matricula: { fecha_ingreso: '2027-03-03' } }),
      base('stu_h3', 23, { status: 'retirado', matricula: { fecha_ingreso: '2027-01-04', fecha_retiro: '2027-02-10' } }),
      ...['ret', 'anu', 'act', 'cor'].map((x, i) => base(`stu_m_${x}`, 24 + i)),
      base('stu_2019', 28, { matricula: { fecha_ingreso: '2019-03-05' } }),
      base('stu_reinc', 29),
      base('stu_rep', 30, { promoted_year: 2026 }),
    ]);
    const previos = (id: string) => ((stu(id).historial_cursos ?? []) as { anio: number }[]).filter((h) => h.anio === 2026);

    const h1 = guardar(deExistente('stu_h1', { course_id: 'crs_1a' }));
    guardar(sobre(h1.id, 'retirar', { fecha: '2027-06-10', motivo: 'Traslado' }));
    guardar(deExistente('stu_h2', { course_id: 'crs_1a' }));
    guardar(deExistente('stu_h3', { course_id: 'crs_1a' }));

    // La fecha viene solo en la matrícula y después cambia de paralelo.
    const conFecha = (id: string) => {
      const m = guardar(deExistente(id, { course_id: 'crs_1a', fecha_ingreso: '2027-03-03' }));
      guardar(sobre(m.id, 'asignar', { course_id: 'crs_1b' }));
      return m.id;
    };
    guardar(sobre(conFecha('stu_m_ret'), 'retirar', { fecha: '2027-06-10', motivo: 'Traslado' }));
    guardar(sobre(conFecha('stu_m_anu'), 'anular', { motivo: 'Error' }));
    conFecha('stu_m_act');
    // La fecha se corrige después de formalizar y cambiar de paralelo.
    const cor = guardar(deExistente('stu_m_cor', { course_id: 'crs_1a' }));
    guardar(sobre(cor.id, 'asignar', { course_id: 'crs_1b' }));
    guardar(sobre(cor.id, 'corregir', { fecha_ingreso: '2027-03-03' }));

    guardar(deExistente('stu_2019', { course_id: 'crs_1b' }));
    const re = guardar(deExistente('stu_reinc', { course_id: 'crs_1a' }));
    guardar(sobre(re.id, 'retirar', { fecha: '2027-01-20', motivo: 'Traslado' }));
    guardar(sobre(re.id, 'reincorporar', { fecha: '2027-01-25', course_id: 'crs_1a' }));
    expect(stu('stu_reinc').matricula).toMatchObject({ origen: { evidencia: false, fecha_retiro: '' } });
    guardar(deExistente('stu_rep', { course_id: 'crs_1b' }));

    const r = data<{ porConfirmar: string[] }>(activarAnio({ anio: ACTIVO }));
    expect([...r.porConfirmar].sort()).toEqual(['stu_2019', 'stu_reinc']);
    for (const id of ['stu_h1', 'stu_h2', 'stu_h3', 'stu_m_ret', 'stu_m_anu', 'stu_m_act', 'stu_m_cor', 'stu_2019', 'stu_reinc']) expect(previos(id), id).toEqual([]);
    for (const id of ['stu_h2', 'stu_h3', 'stu_m_act', 'stu_m_cor']) expect(stu(id).paso_curso, id).toMatchObject({ accion: 'nuevo', desde: '' });
    // Con evidencia, pasar al paralelo del mismo nivel es repetir.
    expect(stu('stu_rep')).toMatchObject({ course_id: 'crs_1b', paso_curso: { accion: 'repite', desde: 'crs_1a' } });
    expect(previos('stu_rep')).toMatchObject([{ curso: 'crs_1a', situacion: 'repitente' }]);
    expect(data(activarAnio({ anio: ACTIVO }))).toMatchObject({ activated: 0, porConfirmar: r.porConfirmar });
  });

  it('corregir la fecha de ingreso recalcula el paso desde la ficha original, en ambos sentidos', () => {
    sembrar('courses', [
      { id: 'crs_raro1', name: '1ºA', status: 'activo' },
      { id: 'crs_raro2', name: '1B', status: 'activo' },
    ]);
    const ids = ['a2019', 'borra', 'anula', 'ret', 'anuret', 'tarde', 'misma', 'raro'];
    sembrar('students', ids.map((x, i) => ({ id: `stu_f_${x}`, rut: `rut-ficticio-${31 + i}`, nombres: x, apellido_paterno: 'Inventada', course_id: x === 'raro' ? 'crs_raro1' : 'crs_1a', status: 'activo' })));
    const previos = (x: string) => ((stu(`stu_f_${x}`).historial_cursos ?? []) as { anio: number }[]).filter((h) => h.anio === 2026);
    const con = (x: string, fecha?: string, curso = 'crs_2a') => guardar(deExistente(`stu_f_${x}`, { course_id: curso, ...(fecha === undefined ? {} : { fecha_ingreso: fecha }) })).id;
    const fecha = (id: string, fecha_ingreso: string) => guardar(sobre(id, 'corregir', { fecha_ingreso }));
    const promovido = [{ anio: 2026, curso: 'crs_1a', situacion: 'promovido' }];

    // De 2027 (por error) a 2019, a vacía, y anulando para volver a formalizar.
    fecha(con('a2019', '2027-03-03'), '2019-03-05');
    fecha(con('borra', '2027-03-03'), '');
    guardar(sobre(con('anula', '2027-03-03'), 'anular', { motivo: 'Error' }));
    con('anula', '2019-03-05');
    // De sin fecha a 2027: después de retirar, después de anular y después de activar.
    const ret = con('ret');
    guardar(sobre(ret, 'retirar', { fecha: '2027-06-10', motivo: 'Traslado' }));
    expect(previos('ret')).toMatchObject(promovido);
    fecha(ret, '2027-03-03');
    guardar(sobre(con('anuret'), 'anular', { motivo: 'Error' }));
    con('anuret', '2027-03-03');
    const tarde = con('tarde');
    con('misma', '2027-03-03', 'crs_1b');
    con('raro', undefined, 'crs_raro2');

    expect(data(activarAnio({ anio: ACTIVO }))).toMatchObject({ porConfirmar: ['stu_f_raro'] });
    for (const x of ['a2019', 'borra', 'anula']) {
      expect(previos(x), x).toMatchObject(promovido);
      expect(stu(`stu_f_${x}`), x).toMatchObject({ course_id: 'crs_2a', status: 'activo', paso_curso: { accion: 'promueve', desde: 'crs_1a' } });
    }
    expect(previos('tarde')).toMatchObject(promovido);
    fecha(tarde, '2027-03-03');
    expect(stu('stu_f_tarde')).toMatchObject({ course_id: 'crs_2a', paso_curso: { accion: 'nuevo', curso_actual: 'crs_2a' } });
    for (const x of ['ret', 'anuret', 'tarde', 'misma', 'raro']) expect(previos(x), x).toEqual([]);
    expect(stu('stu_f_ret')).toMatchObject({ course_id: '', status: 'retirado' });

    expect(code(activarAnio({ anio: ACTIVO, repiten: ['stu_no_existe'] }))).toBe('VALIDATION_ERROR');
    expect(data(activarAnio({ anio: ACTIVO }))).toMatchObject({ activated: 0 });
    // El paso de curso no puede devolver a la nómina a quien tiene la matrícula retirada.
    const r = stu('stu_f_ret');
    expect(code(post('admin.correctPromotion', { toYear: ACTIVO, id: r.id, expectedRev: r.rev, accion: 'repite', destino: 'crs_1a' }, ADMIN))).toBe('VALIDATION_ERROR');
  });

  it('el paso de curso y la nómina conviven con la matrícula sin perder ni inventar el curso anterior', () => {
    const ids = ['sige', 'deshace', 'cambia', 'repite', 'pend', 'persona', 'enero', 'viejo', 'sinorigen'];
    sembrar('students', ids.map((x, i) => ({ id: `stu_g_${x}`, rut: `rut-ficticio-${141 + i}`, nombres: x, apellido_paterno: 'Inventada', course_id: x === 'sinorigen' ? '' : 'crs_1a', status: 'activo', ...(x === 'viejo' ? { promoted_year: 2025, paso_curso: { anio: 2025, accion: 'promueve' } } : {}) })));
    const g = (x: string) => stu(`stu_g_${x}`);
    const previos = (x: string) => ((g(x).historial_cursos ?? []) as { anio: number; curso: string; situacion: string }[]).filter((h) => h.anio === 2026).map((h) => `${h.curso} ${h.situacion}`);
    const editar = (x: string, cambios: object) => book().mutate([{ table: 'students', op: 'upsert', id: g(x).id, expectedRev: g(x).rev, data: { ...g(x), ...cambios } }], { userId: 'usr_x' });
    const con = (x: string, extra: object = {}) => guardar(deExistente(`stu_g_${x}`, { course_id: 'crs_2a', ...extra })).id;
    const utp = (x: string, decision: object) => data(post('admin.correctPromotion', { toYear: ACTIVO, id: g(x).id, expectedRev: g(x).rev, ...decision }, ADMIN));
    const activa = (extra = {}) => data<EnrollmentActivateYearResult>(activarAnio({ anio: ACTIVO, ...extra }));

    // La fecha que carga después la nómina se conserva.
    const sige = con('sige');
    editar('sige', { matricula: { ...(g('sige').matricula as object), fecha_ingreso: '2019-03-05' } });
    guardar(sobre(sige, 'corregir', { student: { comuna: 'Comuna Ficticia' } }));
    expect(g('sige').matricula).toMatchObject({ fecha_ingreso: '2019-03-05' });

    // UTP había pasado a 2° A, Inspectoría matricula y después UTP deshace: el curso anterior sigue siendo 1° A.
    editar('deshace', { course_id: 'crs_2a', promoted_year: ACTIVO, paso_curso: { anio: ACTIVO, desde: 'crs_1a', estado: 'activo', accion: 'promueve' }, historial_cursos: [{ anio: 2026, curso: 'crs_1a', situacion: 'promovido' }] });
    con('deshace');
    const rechaza = (x: string, decision: object) => expect(code(post('admin.correctPromotion', { toYear: ACTIVO, id: g(x).id, expectedRev: g(x).rev, ...decision }, ADMIN)), JSON.stringify(decision)).toBe('VALIDATION_ERROR');
    // Con matrícula vigente, el paso de curso no mueve, retira ni deshace: solo decide cómo terminó 2026.
    for (const d of [{ accion: 'pendiente' }, { accion: 'retira' }, { accion: 'egresa' }, { accion: 'cambia', destino: 'crs_1b' }, { accion: 'repite' }]) rechaza('deshace', d);
    // UTP lo marcó «nuevo» por error antes de la matrícula: también se puede corregir.
    sembrar('students', [{ id: 'stu_g_antes', rut: 'rut-ficticio-156', nombres: 'Antes', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'activo', promoted_year: ACTIVO, paso_curso: { anio: ACTIVO, desde: '', curso_actual: 'crs_1a', estado: 'activo', accion: 'nuevo' } }]);
    con('antes');
    expect(previos('antes')).toEqual([]);
    utp('antes', { accion: 'cambia', destino: 'crs_2a' });
    expect(previos('antes')).toEqual(['crs_1a promovido']);
    expect(g('antes')).toMatchObject({ course_id: 'crs_2a', status: 'activo' });
    // «Nuevo» por error y de vuelta: no pierde 1° A.
    for (let i = 0; i < 2; i++) {
      utp('deshace', { accion: 'nuevo' });
      expect(previos('deshace')).toEqual([]);
      utp('deshace', { accion: 'promueve', destino: 'crs_2a' });
      expect(previos('deshace')).toEqual(['crs_1a promovido']);
    }

    // Ingreso 2027 por error y UTP decide en el paso de curso: parte de 1° A, no de 2° A.
    const nuevo = { fecha_ingreso: '2027-03-03' };
    const cambia = con('cambia', nuevo);
    utp('cambia', { accion: 'cambia', destino: 'crs_2a' });
    guardar(sobre(cambia, 'corregir', { fecha_ingreso: '2019-03-05' }));
    const repite = con('repite', nuevo);
    guardar(sobre(repite, 'asignar', { course_id: 'crs_1b', nivel: '1° Básico' }));
    rechaza('repite', { accion: 'cambia', destino: 'crs_1b' });
    utp('repite', { accion: 'repite', destino: 'crs_1b' });
    editar('repite', { course_id: 'crs_2a' });
    con('pend', nuevo);
    utp('pend', { accion: 'nuevo' });
    expect(g('pend')).toMatchObject({ course_id: 'crs_2a', paso_curso: { accion: 'nuevo', curso_actual: 'crs_2a' } });
    con('sinorigen', nuevo);
    rechaza('sinorigen', { accion: 'cambia', destino: 'crs_2a' });
    // Alta nueva y reingreso de 2024: siguen activos y sin 2026 inventado.
    const alta1 = guardar(alta(7, { course_id: 'crs_2a' })).student_id;
    sembrar('students', [{ id: 'stu_g_2024', rut: 'rut-ficticio-155', nombres: 'Vuelve', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'retirado', matricula: { fecha_retiro: '2024-06-15' } }]);
    con('2024');
    for (const id of [alta1, 'stu_g_2024']) {
      const x = id.replace('stu_g_', '');
      const r0 = stu(id);
      expect(code(post('admin.correctPromotion', { toYear: ACTIVO, id, expectedRev: r0.rev, accion: 'cambia', destino: 'crs_2a' }, ADMIN)), x).toBe('VALIDATION_ERROR');
      expect(stu(id), x).toMatchObject({ status: 'activo', course_id: 'crs_2a', paso_curso: { accion: 'nuevo' } });
      expect(stu(id), x).not.toHaveProperty('historial_cursos');
    }

    // Lo que anotó otra persona no se borra, y sirve de prueba.
    const persona = con('persona', { course_id: 'crs_1a' });
    editar('persona', { historial_cursos: [{ anio: 2026, curso: 'crs_1a', situacion: 'repitente' }] });
    guardar(sobre(persona, 'anular', { motivo: 'Error' }));
    con('persona', { course_id: 'crs_1a' });

    // Retiro de enero ya anotado y reincorporación en el mismo nivel: vuelve a quedar por confirmar.
    const enero = con('enero');
    guardar(sobre(enero, 'retirar', { fecha: '2027-01-20', motivo: 'Traslado' }));
    expect(previos('enero')).toEqual(['crs_1a promovido']);
    guardar(sobre(enero, 'reincorporar', { fecha: '2027-01-25' }));
    guardar(sobre(enero, 'asignar', { course_id: 'crs_1b', nivel: '1° Básico' }));
    expect(previos('enero')).toEqual([]);

    // El paso de un año más antiguo se repone.
    const viejo = con('viejo', { course_id: 'crs_1b', ...nuevo });
    guardar(sobre(viejo, 'corregir', { fecha_ingreso: '2019-03-05' }));
    expect(g('viejo')).toMatchObject({ promoted_year: 2025, paso_curso: { anio: 2025 } });

    const r = activa();
    expect([...r.porConfirmar].sort()).toEqual(['stu_g_enero', 'stu_g_viejo']);
    expect(r.distintos).toEqual(['stu_g_repite']);
    expect(previos('deshace')).toEqual(['crs_1a promovido']);
    expect(g('deshace')).toMatchObject({ course_id: 'crs_2a', promoted_year: ACTIVO });
    expect(previos('cambia')).toEqual(['crs_1a promovido']);
    expect(previos('repite')).toEqual(['crs_1a repitente']);
    expect(g('repite')).toMatchObject({ course_id: 'crs_2a', paso_curso: { accion: 'repite' } });
    expect(previos('persona')).toEqual(['crs_1a repitente']);
    for (const x of ['pend', 'enero', 'viejo', 'sinorigen']) expect(previos(x), x).toEqual([]);
    expect(activa()).toMatchObject({ activated: 0, distintos: ['stu_g_repite'] });
    // Inspectoría resuelve la diferencia.
    const e = book().sync({ sinceRev: 0, tables: ['enrollments'] }).changes.enrollments!.upserts.find((x) => x.student_id === 'stu_g_repite')!;
    guardar(sobre(e.id, 'asignar', { course_id: 'crs_1b', nivel: '1° Básico' }));
    expect(activa()).toMatchObject({ activated: 0, distintos: [] });
    expect(previos('repite')).toEqual(['crs_1a repitente']);
  });

  it('trata como nuevo al estudiante que reingresa tras un retiro antiguo sin inventar historial (P1-2)', () => {
    sembrar('students', [
      { id: 'stu_reing_27', rut: 'rut-ficticio-85', nombres: 'Reing27', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'retirado', matricula: { estado: 'Retirado', fecha_retiro: '2024-06-15' } },
      { id: 'stu_reing_28', rut: 'rut-ficticio-86', nombres: 'Reing28', apellido_paterno: 'Inventada', course_id: 'crs_1a', status: 'retirado', matricula: { estado: 'Retirado', fecha_retiro: '2024-08-20' } },
    ]);
    guardar(deExistente('stu_reing_27', { course_id: 'crs_2a' }));
    expect(stu('stu_reing_27')).toMatchObject({
      course_id: 'crs_2a',
      status: 'activo',
      promoted_year: ACTIVO,
      paso_curso: { anio: ACTIVO, desde: '', curso_actual: 'crs_2a', estado: 'activo', accion: 'nuevo' },
    });
    expect(stu('stu_reing_27')).not.toHaveProperty('historial_cursos');

    guardar(deExistente('stu_reing_28', { anio: SIGUIENTE, course_id: 'crs_2a' }));
    env.props.set('ACTIVE_YEAR', String(SIGUIENTE));
    data(activarAnio({ anio: SIGUIENTE }));
    expect(stu('stu_reing_28')).toMatchObject({
      course_id: 'crs_2a',
      status: 'activo',
      promoted_year: SIGUIENTE,
      paso_curso: { anio: SIGUIENTE, desde: '', curso_actual: 'crs_2a', estado: 'activo', accion: 'nuevo' },
    });
    expect(stu('stu_reing_28')).not.toHaveProperty('historial_cursos');
  });

  it('limpiar fecha_ingreso con corregir la elimina de enrollments y de students.matricula (P1-7) y expone nombre_social (P2-1)', () => {
    const a = guardar(deExistente('stu_antiguo', { fecha_ingreso: '2027-03-03' }));
    expect(enr(a.id).fecha_ingreso).toBe('2027-03-03');
    expect(stu('stu_antiguo').matricula).toMatchObject({ fecha_ingreso: '2027-03-03' });
    guardar(sobre(a.id, 'corregir', { fecha_ingreso: '' }));
    expect(enr(a.id).fecha_ingreso ?? '').toBe('');
    expect(stu('stu_antiguo').matricula).not.toHaveProperty('fecha_ingreso');

    const lista = data<EnrollmentListResult>(post('enrollment.list', { anio: ACTIVO }));
    expect(lista.students.find((s) => s.id === 'stu_antiguo')?.nombre_social).toBe('Anto');
    const detalle = data<EnrollmentDetailResult>(post('enrollment.get', { id: a.id }));
    expect(detalle.student.nombre_social).toBe('Anto');
  });

  it('la matrícula formalizada manda sobre el paso de curso automático', () => {
    guardar(deExistente('stu_antiguo', { anio: SIGUIENTE, course_id: 'crs_1b' }));
    guardar(deExistente('stu_otro', { anio: SIGUIENTE, accion: 'guardar', course_id: 'crs_1b' }));
    env.props.set('ACTIVE_YEAR', String(SIGUIENTE));
    const p = { toYear: SIGUIENTE, mapping: { crs_1a: 'crs_2a' }, exceptions: { stu_antiguo: { accion: 'retira' } } };
    const vista = data<{ rev: number; total: number }>(post('admin.promoteStudents', { ...p, dryRun: true }, ADMIN));
    expect(vista).toMatchObject({ total: 1, matriculados: 1, done: 0 });
    expect(data(post('admin.promoteStudents', { ...p, expectedRev: vista.rev }, ADMIN))).toMatchObject({ promoted: 1 });
    expect(stu('stu_otro').course_id).toBe('crs_2a');
    expect(stu('stu_antiguo')).toMatchObject({ course_id: 'crs_1a', status: 'activo' });
    data(activarAnio());
    expect(stu('stu_antiguo').course_id).toBe('crs_1b');
  });

  it('el paso de curso sigue funcionando sin la pestaña enrollments', () => {
    const id = env.props.get('DB_CORE_ID')!;
    const meta = env.sheets.dump(id, '_meta');
    env.sheets.poke(id, '_meta', meta.findIndex((r) => r[0] === 'table_rev:enrollments') + 1, 1, 'otra_clave');
    env.cache.clear();
    expect(data(post('admin.promoteStudents', { toYear: ACTIVO, mapping: { crs_1a: 'crs_2a' }, dryRun: true }, ADMIN))).toMatchObject({ total: 2, matriculados: 0 });
  });
});

describe('enrollment.applyBatch', () => {
  const origen = (fila: number) => ({ lote: 'lote-ficticio-01', hoja: 'Fichas', fila, estadoOriginal: 'Matriculada' });

  it('limita el lote a 50 filas', () => {
    expect(code(lote([]))).toBe('VALIDATION_ERROR');
    expect(code(lote(Array.from({ length: 51 }, (_, i) => alta(100 + i))))).toBe('VALIDATION_ERROR');
    expect(code(post('enrollment.applyBatch', { rows: [alta(1)] }))).toBe('VALIDATION_ERROR');
    const r = data<EnrollmentBatchResult>(lote(Array.from({ length: 50 }, (_, i) => alta(100 + i, { origen: origen(i) }))));
    expect(r).toMatchObject({ applied: 50, failed: 0 });
    expect(new Set(filas('enrollments').map((e) => e.numero)).size).toBe(50);
    expect(revGlobal()).toBe(r.results[0]!.ok ? r.results[0]!.result.rev : -1);
  });

  it('aísla las filas que fallan y se puede reenviar completo', () => {
    const rows = [
      alta(1, { origen: origen(2) }),
      deExistente('stu_antiguo', { expectedStudentRev: 999 }),
      alta(1),
      null,
      alta(2, { numero: '2027-001' }),
      deExistente('stu_otro'),
    ];
    const r = data<EnrollmentBatchResult>(lote(rows));
    expect(r).toMatchObject({ lote: 'lote-ficticio-01', applied: 2, failed: 4 });
    expect(r.results.map((x) => [x.index, x.ok ? x.result.numero : x.error.code])).toEqual([
      [0, '2027-001'],
      [1, 'CONFLICT'],
      [2, 'VALIDATION_ERROR'],
      [3, 'VALIDATION_ERROR'],
      [4, 'VALIDATION_ERROR'],
      [5, '2027-002'],
    ]);
    expect(r.results[1]).toMatchObject({ ok: false, requestId: (rows[1] as { requestId: string }).requestId, error: { details: { studentId: 'stu_antiguo', serverStudentRev: stu('stu_antiguo').rev } } });
    expect(stu('stu_antiguo')).not.toMatchObject({ matricula: { anio: ACTIVO } });
    expect(filas('enrollments')).toHaveLength(2);
    expect(filas('enrollments')[0]!.movimientos).toMatchObject([{ origen: origen(2) }]);

    const rev = revGlobal();
    const otra = data<EnrollmentBatchResult>(lote(rows));
    expect(otra.results[0]).toEqual(r.results[0]);
    expect(otra.results[5]).toEqual(r.results[5]);
    expect(otra.applied).toBe(2);
    expect(revGlobal()).toBe(rev);
  });

  it('la misma solicitud dos veces en un lote se aplica una vez', () => {
    const p = alta(1);
    const r = data<EnrollmentBatchResult>(lote([p, p]));
    expect(r.applied).toBe(2);
    expect(filas('enrollments')).toHaveLength(1);
    expect(filas('students')).toHaveLength(3);
  });

  it('exige core.imports y, por fila, el permiso de su acción', () => {
    expect(code(lote([alta(1)], con(...ENROLLMENT_PERMS)))).toBe('FORBIDDEN');
    const r = data<EnrollmentBatchResult>(lote([alta(1), alta(2, { accion: 'guardar' })], con('core.imports', 'core.enrollment_edit')));
    expect(r.results.map((x) => (x.ok ? 'OK' : x.error.code))).toEqual(['FORBIDDEN', 'OK']);
  });
});

describe('fallas de escritura', () => {
  /** Falla la n-ésima vez que se agregan filas. */
  const cortarAlta = (enesima: number) => {
    const original = env.sheets.append.bind(env.sheets);
    let i = 0;
    env.sheets.append = ((...a: Parameters<typeof original>) => {
      if (++i === enesima) throw new Error('Corte simulado');
      return original(...a);
    }) as typeof original;
    return () => void (env.sheets.append = original);
  };
  const form = { datos: { domicilio: 'Calle Ficticia' }, aceptaciones: [], documentos: [] };
  const limpio = () => {
    expect(filas('enrollments')).toEqual([]);
    expect(filas('enrollment_forms')).toEqual([]);
    expect(filas('students').map((s) => s.id).sort()).toEqual(['stu_antiguo', 'stu_otro']);
  };

  it.each([1, 2, 3])('si se corta al agregar la tabla %i no queda nada visible y el reintento funciona', (enesima) => {
    const p = alta(1, { form });
    const restaurar = cortarAlta(enesima);
    expect(falla(p)).toBe('INTERNAL_ERROR');
    restaurar();
    limpio();
    expect(guardar(p)).toMatchObject({ status: 'matriculada', numero: '2027-001' });
    expect(filas('enrollments')).toHaveLength(1);
    expect(filas('enrollment_forms')).toHaveLength(1);
    expect(filas('students')).toHaveLength(3);
  });

  it('si falla la confirmación, el estudiante existente queda igual y la matrícula no aparece', () => {
    const antes = stu('stu_antiguo');
    const p = deExistente('stu_antiguo', { course_id: 'crs_1b', form });
    env.sheets.failNext('batchUpdate');
    expect(falla(p)).toBe('INTERNAL_ERROR');
    limpio();
    expect(stu('stu_antiguo')).toEqual(antes);
    expect(falla(p)).toBe('OK');
  });

  it('si además se corta la ejecución, lo huérfano no se muestra y la siguiente matrícula lo retira', () => {
    const p = alta(1, { form });
    env.sheets.failNext('batchUpdate');
    env.sheets.failNext('batchUpdate'); // tampoco alcanza a limpiar
    expect(falla(p)).toBe('INTERNAL_ERROR');
    const vista = () => data<EnrollmentListResult>(post('enrollment.list', { anio: ACTIVO }));
    expect(vista().enrollments).toEqual([]);
    expect(vista().students.map((s) => s.id).sort()).toEqual(['stu_antiguo', 'stu_otro']);
    expect(data(post('admin.promoteStudents', { toYear: ACTIVO, mapping: { crs_1b: 'crs_2a' }, dryRun: true }, ADMIN))).toMatchObject({ matriculados: 0 });
    const huerfana = filas('enrollments')[0]!.id;
    expect(code(post('enrollment.get', { id: huerfana }))).toBe('VALIDATION_ERROR');
    // Otro módulo escribe estudiantes entre medio y avanza la revisión de esa tabla.
    const s = stu('stu_otro');
    book().mutate([{ table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data: { ...s, comuna: 'X' } }], { userId: 'usr_x' });
    expect(vista().students.map((x) => x.id).sort()).toEqual(['stu_antiguo', 'stu_otro']);

    const r = guardar(p);
    expect(r).toMatchObject({ numero: '2027-001' });
    expect(filas('enrollments').map((e) => e.id)).toEqual([r.id]);
    expect(filas('students').map((x) => x.id).sort()).toEqual(['stu_antiguo', 'stu_otro', r.student_id].sort());
    expect(filas('enrollment_forms')).toHaveLength(1);
    expect(stu('stu_otro').comuna).toBe('X');
  });

  it('si la respuesta se pierde después de confirmar, el reintento devuelve lo guardado', () => {
    const p = alta(1);
    const original = env.sheets.batchUpdate.bind(env.sheets);
    env.sheets.batchUpdate = ((...a: Parameters<typeof original>) => {
      env.sheets.batchUpdate = original;
      original(...a);
      throw new Error('Tiempo de espera agotado');
    }) as typeof original;
    expect(falla(p)).toBe('INTERNAL_ERROR');
    const rev = revGlobal();
    expect(guardar(p)).toMatchObject({ numero: '2027-001', rev });
    expect(revGlobal()).toBe(rev);
  });

  it('un lote cortado no deja filas a medias y se reanuda completo', () => {
    const rows = [alta(1), alta(2), deExistente('stu_otro', { course_id: 'crs_1b' })];
    const restaurar = cortarAlta(2);
    expect(code(lote(rows))).toBe('INTERNAL_ERROR');
    restaurar();
    limpio();
    expect(stu('stu_otro').course_id).toBe('crs_1a');
    expect(data(lote(rows))).toMatchObject({ applied: 3, failed: 0 });
  });
});

describe('consulta, permisos y bitácora', () => {
  it('lista el año con todas las identidades y sin datos reservados del Libro', () => {
    const a = guardar(alta(1));
    guardar(alta(2, { anio: SIGUIENTE }));
    const r = data<EnrollmentListResult>(post('enrollment.list', { anio: ACTIVO }, con('core.enrollment_read')));
    expect(r.enrollments.map((e) => e.id)).toEqual([a.id]);
    expect(r.students).toHaveLength(4);
    const antiguo = r.students.find((s) => s.id === 'stu_antiguo')!;
    expect(antiguo).toMatchObject({ rut: 'rut-ficticio-90', rutes_anteriores: ['IPE-2025-0090'], course_id: 'crs_1a', rev: stu('stu_antiguo').rev });
    for (const k of ['retiro', 'ficha_matricula', 'historial_cursos']) expect(antiguo).not.toHaveProperty(k);
    expect(data<EnrollmentListResult>(post('enrollment.list', { anio: 2026 })).enrollments).toEqual([]);
    expect(code(post('enrollment.list', {}))).toBe('VALIDATION_ERROR');
    const d = data<EnrollmentDetailResult>(post('enrollment.get', { id: a.id }));
    expect(d).toMatchObject({ enrollment: { id: a.id }, forms: [], student: { id: a.student_id } });
    expect(code(post('enrollment.get', { id: 'enr_nada' }))).toBe('VALIDATION_ERROR');
  });

  it('cada acción exige su permiso', () => {
    const a = guardar(alta(1));
    const sinNada = con('libro.edit_fichas', 'core.imports');
    for (const accion of ENROLLMENT_ACTIONS) {
      const payload = { ...sobre(a.id, accion), motivo: 'x', fecha: '2027-05-01' };
      const permiso = ENROLLMENT_ACTION_PERM[accion];
      expect([accion, falla(payload, sinNada)]).toEqual([accion, 'FORBIDDEN']);
      expect([accion, falla(payload, con(...ENROLLMENT_PERMS.filter((p) => p !== permiso)))]).toEqual([accion, 'FORBIDDEN']);
      // Con solo su permiso pasa el control (puede fallar después por estado o campos).
      expect([accion, falla({ ...payload, requestId: `solo-${accion}` }, con(permiso))]).not.toEqual([accion, 'FORBIDDEN']);
    }
    expect(falla(alta(2), con('core.enrollment_formalize'))).toBe('OK');
    expect(falla(alta(3), ADMIN)).toBe('OK');
    expect(code(post('enrollment.list', { anio: ACTIVO }, con('core.enrollment_edit')))).toBe('FORBIDDEN');
    expect(code(post('enrollment.get', { id: a.id }, sinNada))).toBe('FORBIDDEN');
    // Activar el año es de Administración: ni Inspectoría ni Secretaría, tampoco para simular.
    for (const u of [con(...ENROLLMENT_PERMS), sesion('usr_insp', 'paradocente'), sesion('usr_sec', 'secretaria')]) for (const dryRun of [true, false]) expect(code(post('enrollment.activateYear', { anio: ACTIVO, dryRun }, u))).toBe('FORBIDDEN');
    // Secretaría consulta, pero no ejecuta ninguna acción.
    const SEC = sesion('usr_sec', 'secretaria');
    expect(code(post('enrollment.get', { id: a.id }, SEC))).toBe('OK');
    for (const accion of ENROLLMENT_ACTIONS) expect([accion, falla({ ...sobre(a.id, accion), motivo: 'x', fecha: '2027-05-01' }, SEC)]).toEqual([accion, 'FORBIDDEN']);
    for (const u of [con('core.year_close'), ADMIN]) expect(code(post('enrollment.activateYear', { anio: ACTIVO }, u))).toBe('OK');
    expect(falla(alta(4), sesion('usr_doc', 'docente', ['crs_1a']))).toBe('FORBIDDEN');
  });

  it('anota cada escritura y cada lote, sin datos personales', () => {
    const a = guardar(alta(1));
    guardar(sobre(a.id, 'anular', { motivo: 'Motivo reservado ficticio' }));
    data(lote([alta(2), alta(2)]));
    guardar(alta(3, { anio: SIGUIENTE }));
    env.props.set('ACTIVE_YEAR', String(SIGUIENTE));
    data(post('enrollment.activateYear', { anio: SIGUIENTE }, ADMIN));
    const log = auditoria();
    expect(log.filter((l) => l.includes('enrollment.save'))).toHaveLength(3);
    expect(log.some((l) => l.includes('accion=anular') && l.includes('matriculada>anulada') && l.includes(a.id) && l.includes('usr_secretaria'))).toBe(true);
    expect(log.filter((l) => l.includes('enrollment.applyBatch'))).toHaveLength(2);
    expect(log.some((l) => l.includes('lote=lote-ficticio-01 filas=2 guardadas=1 repetidas=0 fallidas=1'))).toBe(true);
    expect(log.some((l) => l.includes('enrollment.activateYear') && l.includes('activados=1'))).toBe(true);
    expect(log.join('\n')).not.toMatch(/rut-|Nombre|Inventad|reservado/);
  });
});
