import { beforeEach, describe, expect, it } from 'vitest';
import { cliente, code, rev, sesion } from './apoyo';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
let api: ReturnType<typeof cliente>;
const CONV = sesion('usr_conv', 'convivencia');
const DOC = sesion('usr_doc', 'docente', ['crs_1a']);
const INVITADO = sesion('usr_inv', 'docente', ['crs_2a']);
const UTP = sesion('usr_utp', 'directivo_utp');
const ADMIN = sesion('usr_admin', 'admin');
const ADMIN_PROT = sesion('usr_admin2', 'admin', [], ['libro.protocolos']);
/** Docente con `libro.protocolos` solo para su curso. */
const ACOTADO = sesion('usr_acotado', 'docente', ['crs_1a'], ['libro.protocolos']);
const ENF = sesion('usr_enf', 'asistente_enfermeria');
const PARA = sesion('usr_para', 'paradocente');

const ID = `cas_${TEST_YEAR}_0001`;
const CASO = { status: 'recepcion', date: `${TEST_YEAR}-05-05`, student_ids: ['stu_1', 'stu_2'], course_ids: ['crs_1a', 'crs_2a'], shared_with: ['usr_inv'], relato: 'Texto inventado' };
const guardar = (u: Parameters<typeof api.guardar>[0], expectedRev = 0, data: Record<string, unknown> = CASO, id = ID) => api.guardar(u, 'cases', id, expectedRev, data);

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_LIBRO');
  api = cliente(env, 'API_LIBRO');
});

describe('casos de convivencia', () => {
  it('lo reciben Convivencia y las personas del caso; a los demás no les llega ni que existe', () => {
    const antes = rev(guardar(CONV, 0, { ...CASO, shared_with: [] }, `cas_${TEST_YEAR}_0009`));
    expect(code(guardar(CONV))).toBe('OK');
    for (const u of [CONV, ADMIN_PROT]) expect(api.sync(u, 'cases').filas).toHaveLength(2);
    const visto = api.sync(INVITADO, 'cases').filas;
    expect(visto).toMatchObject([{ id: ID, relato: 'Texto inventado' }]);
    expect(visto[0]!.acceso_previo).toBeUndefined();
    for (const u of [DOC, UTP, ADMIN, ENF, PARA]) {
      expect([u.sub, api.sync(u, 'cases').filas]).toEqual([u.sub, []]);
      const delta = api.sync(u, 'cases', antes);
      expect([u.sub, delta.full, delta.filas, delta.eliminados]).toEqual([u.sub, false, [], []]);
    }
  });

  it('solo lo escribe quien tiene libro.protocolos; las personas del caso lo leen', () => {
    const r = rev(guardar(CONV));
    for (const u of [DOC, INVITADO, UTP, ADMIN, ENF, PARA]) {
      expect([u.sub, code(guardar(u, r))]).toEqual([u.sub, 'FORBIDDEN']);
      expect([u.sub, code(guardar(u, 0, CASO, `cas_${TEST_YEAR}_0002`))]).toEqual([u.sub, 'FORBIDDEN']);
    }
    // No se elimina: se anula, para no repetir el número.
    expect(code(api.eliminar(CONV, 'cases', ID, r))).toBe('FORBIDDEN');
    expect(code(guardar(CONV, r, { ...CASO, status: 'anulado' }))).toBe('OK');
  });

  it('con cursos asignados, solo los casos en que todos los cursos son suyos', () => {
    guardar(CONV);
    const propio = { ...CASO, course_ids: ['crs_1a'], shared_with: [] };
    expect(code(guardar(ACOTADO, 0, propio, `cas_${TEST_YEAR}_0002`))).toBe('OK');
    expect(code(guardar(ACOTADO, 0, CASO, `cas_${TEST_YEAR}_0003`))).toBe('FORBIDDEN');
    expect(code(guardar(ACOTADO, 0, { ...propio, course_ids: [] }, `cas_${TEST_YEAR}_0003`))).toBe('FORBIDDEN');
    expect(api.sync(ACOTADO, 'cases').filas.map((r) => r.id)).toEqual([`cas_${TEST_YEAR}_0002`]);
    // No puede tomar un caso ajeno cambiándole los cursos.
    expect(code(guardar(ACOTADO, 1, propio))).toBe('FORBIDDEN');
    // Un número ya usado se informa como choque, para tomar el siguiente.
    expect(code(guardar(ACOTADO, 0, propio))).toBe('CONFLICT');
  });

  it('a quien se le quita el acceso se le retira de su copia local', () => {
    const r = rev(guardar(CONV));
    expect(code(guardar(CONV, r, { ...CASO, shared_with: [], acceso_previo: [] }))).toBe('OK');
    expect(api.sync(INVITADO, 'cases', r)).toMatchObject({ filas: [], eliminados: [ID] });
    expect(api.sync(DOC, 'cases', r)).toMatchObject({ filas: [], eliminados: [] });
  });

  it('el responsable queda con acceso; el autor lo sella el servidor; número y etapa se validan', () => {
    expect(code(guardar(CONV, 0, { ...CASO, responsible_id: 'usr_doc', author_id: 'usr_falso' }))).toBe('OK');
    expect(api.sync(DOC, 'cases').filas).toMatchObject([{ author_id: 'usr_conv', shared_with: ['usr_inv', 'usr_doc'] }]);
    for (const id of ['cas_1', `cas_${TEST_YEAR + 1}_0001`]) expect(code(guardar(CONV, 0, CASO, id))).toBe('VALIDATION_ERROR');
    expect(code(guardar(CONV, 0, { ...CASO, status: 'otro' }, `cas_${TEST_YEAR}_0002`))).toBe('VALIDATION_ERROR');
    expect(code(guardar(CONV, 0, { ...CASO, date: '2026-02-31' }, `cas_${TEST_YEAR}_0002`))).toBe('VALIDATION_ERROR');
  });
});
