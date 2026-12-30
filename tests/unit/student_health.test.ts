import { beforeEach, describe, expect, it } from 'vitest';
import { cliente, code, rev, sesion } from './apoyo';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;
let api: ReturnType<typeof cliente>;
const ENF = sesion('usr_enf', 'asistente_enfermeria');
const UTP = sesion('usr_utp', 'directivo_utp');
const ADMIN = sesion('usr_admin', 'admin');
const DOC_A = sesion('usr_a', 'docente', ['crs_1a']);
const DOC_B = sesion('usr_b', 'docente', ['crs_2a']);
const PARA = sesion('usr_para', 'paradocente');
const FICHA = { student_id: 'stu_1', que_hacer: 'Avisar a enfermería y no dejar sola a la persona.', condiciones: [{ tipo: 'alergia', detalle: 'Dato inventado' }], medicamentos: 'Dato inventado', observaciones: 'Dato inventado' };
const guardar = (u: typeof ENF, expectedRev = 0, data: Record<string, unknown> = FICHA, id = 'shl_1') => api.guardar(u, 'student_health', id, expectedRev, data);
const curso = (course_id: string, r: number) => rev(api.guardar(ADMIN, 'students', 'stu_1', r, { nombres: 'Estudiante', course_id, status: 'activo' }));

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE');
  api = cliente(env, 'API_CORE');
  curso('crs_1a', 0);
});

describe('ficha de salud', () => {
  it('enfermería la ve completa; docentes del curso, UTP y administración, solo «qué hacer»', () => {
    expect(code(guardar(ENF))).toBe('OK');
    expect(api.sync(ENF, 'student_health').filas).toMatchObject([FICHA]);
    for (const u of [DOC_A, UTP, ADMIN]) {
      const [r] = api.sync(u, 'student_health').filas;
      expect(r).toMatchObject({ student_id: 'stu_1', que_hacer: FICHA.que_hacer });
      expect(JSON.stringify(r)).not.toContain('inventado');
    }
    expect(api.sync(DOC_B, 'student_health').filas).toEqual([]);
    expect(code(api.post(PARA, 'sync', { tables: ['student_health'] }))).toBe('FORBIDDEN');
  });

  it('sin «qué hacer», quien no es de enfermería no recibe nada', () => {
    guardar(ENF, 0, { ...FICHA, que_hacer: '' });
    for (const u of [DOC_A, UTP, ADMIN]) expect(api.sync(u, 'student_health').filas).toEqual([]);
  });

  it('al cambiar de curso, la recibe el curso nuevo y la pierde el anterior sin volver a guardarla', () => {
    const r = rev(guardar(ENF));
    curso('crs_2a', 1);
    // Actualización parcial desde `r`: se entrega completa y reemplaza la copia local.
    expect(api.sync(DOC_B, 'student_health', r)).toMatchObject({ full: true, filas: [{ id: 'shl_1' }] });
    expect(api.sync(DOC_A, 'student_health', r)).toMatchObject({ full: true, filas: [] });
    // Sin cambios no se relee nada.
    const ahora = api.sync(DOC_B, 'student_health').rev;
    expect(api.sync(DOC_B, 'student_health', ahora)).toMatchObject({ full: false, filas: [] });
  });

  it('solo enfermería la escribe, una por estudiante que exista', () => {
    for (const u of [DOC_A, UTP, ADMIN, PARA]) expect([u.sub, code(guardar(u))]).toEqual([u.sub, 'FORBIDDEN']);
    expect(code(guardar(ENF, 0, FICHA, 'shl_2'))).toBe('VALIDATION_ERROR');
    expect(code(guardar(ENF, 0, { ...FICHA, student_id: 'stu_9' }, 'shl_9'))).toBe('FORBIDDEN');
    expect(code(guardar(ENF, 0, { ...FICHA, condiciones: [{ tipo: 'otro tipo', detalle: 'x' }] }))).toBe('VALIDATION_ERROR');
    const r = rev(guardar(ENF));
    expect(code(api.eliminar(ENF, 'student_health', 'shl_1', r))).toBe('FORBIDDEN');
  });
});
