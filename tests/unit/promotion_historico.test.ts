/** Paso de curso sin falsear el histórico: matrículas nuevas, estudiantes sin curso de origen y deshacer. Datos ficticios. */
import { beforeEach, describe, expect, it } from 'vitest';
import { applyDecision, undoPromotion } from '../../backends/api-core/src/promotion';
import { coreService } from '../../backends/api-core/src/service';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms } from '../../backends/shared/rbac';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { bootstrapService, createSimEnv, FakeMail, TEST_SECRET, type SimEnv } from './simulator';

let env: SimEnv;
const ADMIN: SessionInput = { sub: 'usr_admin', email: 'usr_admin@example.cl', role: 'admin', perms: effectivePerms('admin', [], []), courses: courseScope('admin', []), replacesUserId: null, sessionVer: 0 };

function post(action: string, payload: Record<string, unknown>) {
  const cfg = coreService({ tokenInfo: () => ({ fetch: () => ({}) as never }), drive: () => env.drive, mail: () => new FakeMail() });
  const router = createRouter({ service: 'API_CORE', version: 'prueba', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...cfg });
  return router.handlePost(JSON.stringify({ action, token: signJwt(ADMIN, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload }));
}
const data = <T = Record<string, unknown>>(r: unknown) => (r as ApiSuccess).data as T;
const code = (r: unknown) => (r as { error?: { code: string } }).error?.code ?? 'OK';
const book = () => new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
const seed = (table: string, records: Record<string, unknown>[]) => book().mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
const stu = (id: string) => book().sync({ sinceRev: 0, tables: ['students'] }).changes.students!.upserts.find((s) => s.id === id)! as HeadlessRecord;

const CURSOS = [
  { id: 'crs_1a', name: '1° Básico A', orden: 1, status: 'activo' },
  { id: 'crs_2a', name: '2° Básico A', orden: 2, status: 'activo' },
  { id: 'crs_2b', name: '2° Básico B', orden: 3, status: 'activo' },
  { id: 'crs_otro', name: '3° Básico A', orden: 4, status: 'activo' },
];
const cursos = new Map(CURSOS.map((c) => [c.id, c as unknown as HeadlessRecord]));
const ficticio = (id: string, extra: Record<string, unknown>) => ({ id, rev: 1, status: 'activo', nombres: 'Estudiante Ficticio', ...extra }) as unknown as HeadlessRecord;
const HISTORIA = [{ anio: 2025, curso: 'crs_1a', curso_nombre: '1° Básico A', situacion: 'promovido' }];

describe('matrícula nueva', () => {
  it('no registra curso de origen ni historial', () => {
    const r = applyDecision(ficticio('stu_n', { course_id: 'crs_2a' }), { accion: 'nuevo' }, 2027, cursos);
    expect(r).toMatchObject({ course_id: 'crs_2a', promoted_year: 2027, paso_curso: { anio: 2027, desde: '', curso_actual: 'crs_2a', estado: 'activo', accion: 'nuevo' } });
    expect(r).not.toHaveProperty('historial_cursos');
  });

  it('deshacer devuelve el curso sin tocar el historial', () => {
    const antes = ficticio('stu_n', { course_id: 'crs_2a', historial_cursos: HISTORIA });
    const paso = applyDecision(antes, { accion: 'nuevo' }, 2027, cursos) as unknown as HeadlessRecord;
    expect(undoPromotion(paso, 2027)).toEqual(antes);
    const sinHistorial = ficticio('stu_s', { course_id: 'crs_2a' });
    expect(undoPromotion(applyDecision(sinHistorial, { accion: 'nuevo' }, 2027, cursos) as unknown as HeadlessRecord, 2027)).toEqual(sinHistorial);
  });

  it('deshace también los registros anteriores, que guardaban el curso en `desde`', () => {
    const historia = [...HISTORIA, { anio: 2026, curso: 'crs_2a', situacion: 'promovido' }];
    const legado = ficticio('stu_l', { course_id: 'crs_2b', promoted_year: 2027, paso_curso: { anio: 2027, desde: 'crs_2a', estado: 'activo', accion: 'nuevo' }, historial_cursos: historia });
    expect(undoPromotion(legado, 2027)).toMatchObject({ course_id: 'crs_2a', historial_cursos: historia });
  });

  it('deshace un nuevo sin curso aunque luego se le haya asignado curso', () => {
    const sinCurso = ficticio('stu_sc', { course_id: 'crs_2a', promoted_year: 2027, paso_curso: { anio: 2027, desde: '', curso_actual: '', estado: 'activo', accion: 'nuevo' } });
    expect(undoPromotion(sinCurso, 2027).course_id).toBe('');
  });
});

interface Preview {
  rev: number;
  total: number;
  pending: number;
  done: number;
  moves: { desde: string; accion: string; destino: string; n: number; previo?: boolean }[];
  result: { course: string; llegan: number; quedan: number }[];
}
const SIN_CURSO = {
  stu_sin_pasa: { accion: 'promueve', destino: 'crs_2a' },
  stu_sin_cambia: { accion: 'cambia', destino: 'crs_2b' },
  stu_sin_repite: { accion: 'repite', destino: 'crs_1a' },
  stu_sin_nuevo: { accion: 'nuevo' },
  stu_sin_retira: { accion: 'retira' },
  stu_sin_egresa: { accion: 'egresa' },
  stu_sin_duda: { accion: 'pendiente' },
};
const EXCEPCIONES = { ...SIN_CURSO, stu_repite: { accion: 'repite' }, stu_cambia: { accion: 'cambia', destino: 'crs_2b' }, stu_retira: { accion: 'retira' }, stu_egresa: { accion: 'egresa' } };
const pedido = (extra: Record<string, unknown> = {}) => ({ toYear: 2027, mapping: { crs_1a: 'crs_2a' }, exceptions: EXCEPCIONES, ...extra });
const preview = (p = pedido()) => data<Preview>(post('admin.promoteStudents', { ...p, dryRun: true }));
const run = (p = pedido()) => post('admin.promoteStudents', { ...p, expectedRev: preview(p).rev });
const corregir = (id: string, d: Record<string, unknown>) => post('admin.correctPromotion', { toYear: 2027, id, expectedRev: stu(id).rev, ...d });
/** Registro sin los sellos que pone el servidor. */
const limpio = ({ rev: _r, updated_at: _a, updated_by: _b, ...x }: HeadlessRecord) => x;
const en2026 = (id: string) => (stu(id).historial_cursos as { anio: number; curso: string; situacion: string }[] | undefined)?.filter((h) => h.anio === 2026);

describe('paso de curso con quienes no tienen curso de origen', () => {
  beforeEach(() => {
    env = createSimEnv();
    env.props.set('JWT_SECRET', TEST_SECRET);
    bootstrapService(env, 'API_CORE', 2026);
    bootstrapService(env, 'API_CORE', 2027);
    env.props.set('ACTIVE_YEAR', '2027');
    seed('courses', CURSOS);
    const s = (id: string, course_id: string, status = 'activo') => ({ id, course_id, status, nombres: 'Estudiante Ficticio' });
    seed('students', [
      s('stu_pasa', 'crs_1a'),
      s('stu_repite', 'crs_1a'),
      s('stu_cambia', 'crs_1a'),
      s('stu_retira', 'crs_1a'),
      s('stu_egresa', 'crs_1a'),
      ...Object.keys(SIN_CURSO).map((id) => s(id, '')),
      s('stu_sin_omitido', ''),
      s('stu_sin_exretirado', '', 'retirado'),
      s('stu_fuera', 'crs_otro'),
    ]);
  });

  it('la vista previa los cuenta sin tratar el curso vacío como un curso', () => {
    const p = preview();
    expect(p).toMatchObject({ total: 11, pending: 1, done: 0 });
    expect(p.moves.reduce((n, m) => n + m.n, 0)).toBe(p.total);
    expect(p.moves.filter((m) => m.desde === '').map((m) => [m.accion, m.destino, m.n])).toEqual([
      ['promueve', 'crs_2a', 1],
      ['cambia', 'crs_2b', 1],
      ['repite', 'crs_1a', 1],
      ['nuevo', '', 1],
      ['retira', '', 1],
      ['egresa', '', 1],
    ]);
    expect([...p.result].sort((a, b) => a.course.localeCompare(b.course))).toEqual([
      { course: 'crs_1a', llegan: 2, quedan: 0 },
      { course: 'crs_2a', llegan: 2, quedan: 0 },
      { course: 'crs_2b', llegan: 2, quedan: 0 },
      { course: 'crs_otro', llegan: 0, quedan: 1 },
    ]);
  });

  it('les aplica la decisión sin inventar historial y registra el de quienes sí cursaron', () => {
    expect(data(run())).toMatchObject({ promoted: 11, remaining: 0, pending: 1 });
    expect(stu('stu_sin_pasa')).toMatchObject({ course_id: 'crs_2a', paso_curso: { desde: '', accion: 'promueve' } });
    expect(stu('stu_sin_cambia').course_id).toBe('crs_2b');
    expect(stu('stu_sin_repite').course_id).toBe('crs_1a');
    expect(stu('stu_sin_nuevo')).toMatchObject({ course_id: '', promoted_year: 2027, paso_curso: { desde: '', curso_actual: '', accion: 'nuevo' } });
    expect(stu('stu_sin_retira')).toMatchObject({ course_id: '', status: 'retirado' });
    expect(stu('stu_sin_egresa')).toMatchObject({ course_id: '', status: 'egresado' });
    for (const id of Object.keys(SIN_CURSO)) expect(stu(id)).not.toHaveProperty('historial_cursos');
    for (const id of ['stu_sin_duda', 'stu_sin_omitido', 'stu_sin_exretirado', 'stu_fuera']) expect(stu(id).promoted_year).toBeUndefined();

    expect(stu('stu_pasa').course_id).toBe('crs_2a');
    expect(en2026('stu_pasa')).toMatchObject([{ curso: 'crs_1a', situacion: 'promovido' }]);
    expect(stu('stu_repite').course_id).toBe('crs_1a');
    expect(en2026('stu_repite')).toMatchObject([{ situacion: 'repitente' }]);
    expect(stu('stu_cambia').course_id).toBe('crs_2b');
    expect(en2026('stu_cambia')).toMatchObject([{ situacion: 'promovido' }]);
    expect(stu('stu_retira')).toMatchObject({ course_id: '', status: 'retirado' });
    expect(en2026('stu_retira')).toMatchObject([{ curso: 'crs_1a', situacion: 'retirado' }]);
    expect(stu('stu_egresa')).toMatchObject({ course_id: '', status: 'egresado' });
    expect(en2026('stu_egresa')).toMatchObject([{ situacion: 'egresado' }]);
  });

  it('no pasa dos veces a nadie', () => {
    run();
    const antes = ['stu_pasa', 'stu_sin_pasa', 'stu_sin_nuevo'].map(stu);
    expect(data(run())).toMatchObject({ promoted: 0, remaining: 0 });
    expect(['stu_pasa', 'stu_sin_pasa', 'stu_sin_nuevo'].map(stu)).toEqual(antes);
  });

  it('deshacer deja a cada uno como estaba, con o sin curso', () => {
    const ids = ['stu_pasa', 'stu_repite', 'stu_cambia', 'stu_retira', 'stu_egresa', ...Object.keys(SIN_CURSO).filter((id) => id !== 'stu_sin_duda')];
    const antes = new Map(ids.map((id) => [id, limpio(stu(id))]));
    run();
    for (const id of ids) {
      expect(code(corregir(id, { accion: 'pendiente' }))).toBe('OK');
      // Quien no tenía historial queda con la lista vacía al deshacer un paso real.
      const { historial_cursos: h, ...x } = limpio(stu(id));
      expect(x).toEqual(antes.get(id));
      expect(h ?? []).toEqual([]);
    }
  });

  it('rechaza un curso fuera del mapa, mover a un retirado y «repite» sin saber dónde', () => {
    const malo = (exceptions: Record<string, unknown>) => code(post('admin.promoteStudents', { ...pedido({ exceptions }), dryRun: true }));
    expect(malo({ stu_fuera: { accion: 'retira' } })).toBe('VALIDATION_ERROR');
    expect(malo({ stu_sin_exretirado: { accion: 'nuevo' } })).toBe('VALIDATION_ERROR');
    expect(malo({ stu_sin_exretirado: { accion: 'pendiente' } })).toBe('OK');
    expect(malo({ stu_sin_pasa: { accion: 'repite' } })).toBe('VALIDATION_ERROR');
    run();
    expect(code(corregir('stu_sin_pasa', { accion: 'repite' }))).toBe('VALIDATION_ERROR');
    expect(stu('stu_sin_pasa').course_id).toBe('crs_2a');
  });

  it('admite mapping vacío cuando hay excepciones sin curso y omite prematrículas sin excepción', () => {
    seed('students', [
      { id: 'stu_pre', course_id: 'crs_1a', status: 'prematricula', nombres: 'Estudiante Ficticio' },
    ]);
    const p = data<Preview>(post('admin.promoteStudents', { toYear: 2027, mapping: {}, exceptions: { stu_sin_pasa: { accion: 'cambia', destino: 'crs_2b' } }, dryRun: true }));
    expect(p.total).toBe(1);
    expect(p.moves).toEqual([{ desde: '', accion: 'cambia', destino: 'crs_2b', n: 1 }]);
    const res = post('admin.promoteStudents', { toYear: 2027, mapping: { crs_1a: 'crs_2a' }, expectedRev: data<Preview>(post('admin.promoteStudents', { toYear: 2027, mapping: { crs_1a: 'crs_2a' }, exceptions: {}, dryRun: true })).rev });
    expect(code(res)).toBe('OK');
    expect(stu('stu_pre')).toMatchObject({ status: 'prematricula', course_id: 'crs_1a' });
    expect(stu('stu_pre').promoted_year).toBeUndefined();
  });
});
