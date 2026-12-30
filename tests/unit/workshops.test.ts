import { beforeEach, describe, expect, it } from 'vitest';
import { cliente, code, rev, sesion } from './apoyo';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
let api: ReturnType<typeof cliente>;
const UTP = sesion('usr_utp', 'directivo_utp');
const RESP = sesion('usr_resp', 'docente', ['crs_1a']);
const DOC = sesion('usr_doc', 'docente', ['crs_1a', 'crs_2a']);
const dia = `${TEST_YEAR}-04-07`;
const TALLER = {
  taller_id: 'mtx_ajedrez',
  status: 'abierto',
  titulo: 'Ajedrez',
  responsible_ids: ['usr_resp'],
  cupos: 2,
  estudiantes: [
    { student_id: 'stu_1', nombre: 'Estudiante Uno', curso: '1° A', desde: dia, hasta: '' },
    { student_id: 'stu_9', nombre: 'Estudiante Nueve', curso: '5° B', desde: dia, hasta: '' },
  ],
  sesiones: [],
};
const guardar = (u: typeof UTP, expectedRev: number, data: Record<string, unknown>, id = 'wsh_ajedrez') => api.guardar(u, 'workshops', id, expectedRev, data);

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_LIBRO');
  api = cliente(env, 'API_LIBRO');
});

describe('talleres', () => {
  it('UTP inscribe; el responsable ve a todos, también de cursos que no tiene; el resto no lo recibe', () => {
    expect(code(guardar(RESP, 0, TALLER))).toBe('FORBIDDEN');
    expect(code(guardar(UTP, 0, TALLER))).toBe('OK');
    expect(api.sync(RESP, 'workshops').filas[0]!.estudiantes).toHaveLength(2);
    expect(api.sync(DOC, 'workshops').filas).toEqual([]);
  });

  it('el responsable solo pasa asistencia', () => {
    const r = rev(guardar(UTP, 0, TALLER));
    const actual = api.sync(RESP, 'workshops').filas[0]!;
    const sesiones = [{ fecha: dia, ausentes: ['stu_9'], justificados: [], nota: '' }];
    expect(code(guardar(RESP, r, { ...actual, sesiones, responsible_ids: ['usr_resp', 'usr_doc'] }))).toBe('FORBIDDEN');
    expect(code(guardar(RESP, r, { ...actual, sesiones, estudiantes: [] }))).toBe('FORBIDDEN');
    expect(code(guardar(DOC, r, { ...actual, sesiones }))).toBe('FORBIDDEN');
    expect(code(guardar(RESP, r, { ...actual, sesiones }))).toBe('OK');
    expect(api.sync(UTP, 'workshops').filas[0]).toMatchObject({ sesiones, author_id: 'usr_utp' });
    expect(code(api.eliminar(UTP, 'workshops', 'wsh_ajedrez', r + 1))).toBe('FORBIDDEN');
  });

  it('respeta cupos, inscritos y fechas del año', () => {
    const e = TALLER.estudiantes;
    const s = (x: Record<string, unknown>) => ({ ...TALLER, sesiones: [{ fecha: dia, ...x }] });
    expect(code(guardar(UTP, 0, { ...TALLER, estudiantes: [...e, { ...e[0]!, student_id: 'stu_3' }] }))).toBe('VALIDATION_ERROR');
    expect(code(guardar(UTP, 0, { ...TALLER, estudiantes: [e[0], e[0]] }))).toBe('VALIDATION_ERROR');
    expect(code(guardar(UTP, 0, s({ ausentes: ['stu_7'] })))).toBe('VALIDATION_ERROR');
    expect(code(guardar(UTP, 0, s({ ausentes: ['stu_1'], justificados: ['stu_1'] })))).toBe('VALIDATION_ERROR');
    expect(code(guardar(UTP, 0, s({ fecha: `${TEST_YEAR + 1}-04-07` })))).toBe('VALIDATION_ERROR');
    expect(code(guardar(UTP, 0, TALLER, 'wsh_otro'))).toBe('VALIDATION_ERROR');
    // Quien se retiró libera su cupo.
    expect(code(guardar(UTP, 0, { ...TALLER, estudiantes: [e[0], { ...e[1]!, hasta: dia }, { ...e[0]!, student_id: 'stu_3' }] }))).toBe('OK');
  });
});
