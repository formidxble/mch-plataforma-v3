import { beforeEach, describe, expect, it } from 'vitest';
import { teacherRecordId } from '../../backends/api-libro/src/teacher_rules';
import { cliente, code, rev, sesion } from './apoyo';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
let api: ReturnType<typeof cliente>;
const DOC = sesion('usr_doc', 'docente', ['crs_1a']);
const COLEGA = sesion('usr_colega', 'docente', ['crs_1a']);
const REEMPLAZO = { ...sesion('usr_reemplazo', 'docente', ['crs_1a']), replacesUserId: 'usr_doc' };
const UTP = sesion('usr_utp', 'directivo_utp');
const ADMIN = sesion('usr_admin', 'admin');
const CONV = sesion('usr_conv', 'convivencia');
const PARA = sesion('usr_para', 'paradocente');
const OTROS = [COLEGA, REEMPLAZO, UTP, ADMIN, CONV, PARA];

const NOTAS = { kind: 'notas', course_id: 'crs_1a', asignatura: 'mat', periodo: 's1', columnas: [{ id: 'c1', titulo: 'Prueba 1' }], filas: { stu_1: { c1: 45 }, stu_2: { c1: 'NA' } } };
const ID = teacherRecordId(NOTAS, 'usr_doc');
const nota = (u = DOC, expectedRev = 0, data: Record<string, unknown> = NOTAS, id = ID) => api.guardar(u, 'teacher_records', id, expectedRev, data);

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_LIBRO');
  api = cliente(env, 'API_LIBRO');
});

describe('apuntes del docente: quién los ve', () => {
  it('lo privado solo lo recibe su autor; para los demás no hay rastro, tampoco al actualizar', () => {
    const antes = rev(api.guardar(DOC, 'course_events', 'cev_1', 0, { course_id: 'crs_1a', date: `${TEST_YEAR}-03-02`, area: 'docente', kind: 'reunion_lineal', title: 'x', summary: 'x' }));
    expect(code(nota())).toBe('OK');
    expect(api.sync(DOC, 'teacher_records').filas).toHaveLength(1);
    for (const u of OTROS) {
      expect([u.sub, api.sync(u, 'teacher_records').filas]).toEqual([u.sub, []]);
      const delta = api.sync(u, 'teacher_records', antes);
      expect([u.sub, delta.full, delta.filas, delta.eliminados]).toEqual([u.sub, false, [], []]);
    }
  });

  it('nadie más lo edita ni lo elimina, ni siquiera administración', () => {
    const r = rev(nota());
    for (const u of OTROS) {
      expect([u.sub, code(nota(u, r))]).toEqual([u.sub, 'FORBIDDEN']);
      expect([u.sub, code(api.eliminar(u, 'teacher_records', ID, r))]).toEqual([u.sub, 'FORBIDDEN']);
    }
  });

  it('al compartirlo lo leen UTP y administración, sin editarlo; al dejar de compartirlo, desaparece de su copia', () => {
    const r1 = rev(nota(DOC, 0, { ...NOTAS, visibility: 'compartido' }));
    for (const u of [UTP, ADMIN]) {
      expect(api.sync(u, 'teacher_records').filas).toMatchObject([{ id: ID, author_id: 'usr_doc' }]);
      expect(code(nota(u, r1))).toBe('FORBIDDEN');
    }
    for (const u of [COLEGA, REEMPLAZO, CONV, PARA]) expect(api.sync(u, 'teacher_records').filas).toEqual([]);
    expect(code(nota(DOC, r1, { ...NOTAS, visibility: 'propio' }))).toBe('OK');
    expect(api.sync(UTP, 'teacher_records').filas).toEqual([]);
    expect(api.sync(UTP, 'teacher_records', r1).eliminados).toEqual([ID]);
    expect(api.sync(COLEGA, 'teacher_records', r1).eliminados).toEqual([]);
  });

  it('las adhesivas nunca se comparten y las usa también quien no registra en cursos', () => {
    const adh = { kind: 'adhesiva', texto: 'Llamar a imprenta', visibility: 'compartido', course_id: 'crs_1a' };
    const r = rev(api.guardar(PARA, 'teacher_records', 'trc_a1', 0, adh));
    expect(api.sync(PARA, 'teacher_records').filas).toMatchObject([{ visibility: 'propio', course_id: '' }]);
    for (const u of [UTP, ADMIN, DOC]) expect(api.sync(u, 'teacher_records').filas).toEqual([]);
    expect(code(nota(PARA, 0, NOTAS, teacherRecordId(NOTAS, 'usr_para')))).toBe('FORBIDDEN');
    expect(code(api.eliminar(PARA, 'teacher_records', 'trc_a1', r))).toBe('OK');
  });
});

describe('apuntes del docente: qué se guarda', () => {
  it('solo en sus cursos, una planilla por curso, asignatura y período, y sellada con su autor', () => {
    const ajeno = { ...NOTAS, course_id: 'crs_2a' };
    expect(code(nota(DOC, 0, ajeno, teacherRecordId(ajeno, 'usr_doc')))).toBe('FORBIDDEN');
    expect(code(nota(DOC, 0, NOTAS, 'trc_otra'))).toBe('VALIDATION_ERROR');
    expect(code(nota(DOC, 0, NOTAS, teacherRecordId(NOTAS, 'usr_colega')))).toBe('VALIDATION_ERROR');
    expect(code(nota(DOC, 0, { ...NOTAS, author_id: 'usr_colega', compartido_el: 'x' }))).toBe('OK');
    expect(api.sync(DOC, 'teacher_records').filas[0]).toMatchObject({ author_id: 'usr_doc', visibility: 'propio', filas: { stu_1: { c1: 45 }, stu_2: { c1: 'NA' } } });
    expect(api.sync(DOC, 'teacher_records').filas[0]!.compartido_el).toBeUndefined();
    expect(code(nota())).toBe('CONFLICT');
    // Eliminada no podría volver a crearse: se vacía.
    expect(code(api.eliminar(DOC, 'teacher_records', ID, 1))).toBe('FORBIDDEN');
  });

  it('rechaza notas fuera de 1,0 a 7,0 y en columnas que no existen; lo vacío no se guarda', () => {
    for (const v of [9, 71, 4.5, '45']) expect(code(nota(DOC, 0, { ...NOTAS, filas: { stu_1: { c1: v } } }))).toBe('VALIDATION_ERROR');
    expect(code(nota(DOC, 0, { ...NOTAS, filas: { stu_1: { c9: 45 } } }))).toBe('VALIDATION_ERROR');
    expect(code(nota(DOC, 0, { ...NOTAS, filas: { stu_1: { c1: '' }, stu_2: { c1: 70 } } }))).toBe('OK');
    expect(api.sync(DOC, 'teacher_records').filas[0]!.filas).toEqual({ stu_2: { c1: 70 } });
  });

  it('el leccionario va por mes del año del libro, sin dos anotaciones de la misma clase', () => {
    const mes = (periodo: string, clases: unknown[]) => {
      const d = { kind: 'clases', course_id: 'crs_1a', asignatura: 'mat', periodo, clases };
      return api.guardar(DOC, 'teacher_records', teacherRecordId(d, 'usr_doc'), 0, d);
    };
    const dia = `${TEST_YEAR}-03-10`;
    expect(code(mes(`${TEST_YEAR + 1}-03`, []))).toBe('VALIDATION_ERROR');
    expect(code(mes(`${TEST_YEAR}-04`, [{ fecha: dia }]))).toBe('VALIDATION_ERROR');
    expect(code(mes(`${TEST_YEAR}-03`, [{ fecha: dia, bloque: '1' }, { fecha: dia, bloque: '1' }]))).toBe('VALIDATION_ERROR');
    expect(code(mes(`${TEST_YEAR}-03`, [{ fecha: dia, bloque: '1', objetivo: 'Sumar' }, { fecha: dia, bloque: '2' }]))).toBe('OK');
  });

  it('en el plano nadie comparte puesto ni aparece dos veces', () => {
    const plano = (puestos: unknown[]) => {
      const d = { kind: 'plano', course_id: 'crs_1a', periodo: 'general', filas: 2, columnas: 2, puestos };
      return code(api.guardar(DOC, 'teacher_records', teacherRecordId(d, 'usr_doc'), 0, d));
    };
    const p = (fila: number, columna: number, student_id: string) => ({ fila, columna, student_id });
    expect(plano([p(1, 1, 'stu_1'), p(1, 1, 'stu_2')])).toBe('VALIDATION_ERROR');
    expect(plano([p(1, 1, 'stu_1'), p(1, 2, 'stu_1')])).toBe('VALIDATION_ERROR');
    expect(plano([p(3, 1, 'stu_1')])).toBe('VALIDATION_ERROR');
    expect(plano([p(1, 1, 'stu_1'), p(1, 2, 'stu_2')])).toBe('OK');
  });
});
