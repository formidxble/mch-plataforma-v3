/** El filtro por columnas y el de acuerdos solo ahorran lectura: cada persona recibe exactamente lo mismo que sin ellos. */
import { describe, expect, it, vi } from 'vitest';
import { coreService } from '../../backends/api-core/src/service';
import { libroService } from '../../backends/api-libro/src/service';
import { materialService } from '../../backends/api-material/src/service';
import { createGasApp } from '../../backends/shared/gas_app';
import { signJwt } from '../../backends/shared/jwt_auth';
import type { Role } from '../../backends/shared/rbac';
import { createRouter, type RouterConfig } from '../../backends/shared/router';
import { dataTables, type ServiceName } from '../../backends/shared/schema';
import { sesion } from './apoyo';
import { bootstrapService, createSimEnv, openBook, TEST_SECRET } from './simulator';

vi.mock('../../backends/shared/gas_adapters', () => ({ gasSheetsApi: () => ({}), gasCache: () => ({}), gasLock: () => ({}), gasProps: () => ({ get: () => null }), gasHmac: () => [], gasDrive: () => ({}), systemClock: { now: () => 0 } }));
vi.mock('../../backends/shared/router', async (original) => {
  const real = await original<typeof import('../../backends/shared/router')>();
  return { ...real, createRouter: vi.fn(real.createRouter) };
});

const no = () => {
  throw new Error('No se usa en esta prueba');
};
const servicios = {
  API_CORE: () => coreService({ tokenInfo: no, drive: no, mail: no }),
  API_LIBRO: () => libroService({ drive: no, http: no, mail: no }),
  API_MATERIAL: () => materialService({ drive: no, http: no }),
};
type Fila = [libro: string, tabla: string, id: string, data: Record<string, unknown>];

const personas = [
  sesion('usr_a', 'docente', ['crs_1a']),
  sesion('usr_b', 'docente', ['crs_2a']),
  sesion('usr_prot', 'docente', ['crs_1a'], ['libro.protocolos']),
  sesion('usr_sin', 'docente', []),
  ...(['admin', 'directivo_utp', 'convivencia', 'asistente_enfermeria', 'paradocente'] as Role[]).map((r) => sesion(`usr_${r}`, r)),
];

const cursos = ['crs_1a', 'crs_2a', ''];
const FILAS: Record<ServiceName, Fila[]> = {
  API_CORE: [
    ...cursos.flatMap((c, i): Fila[] => [
      ['DB_CORE', 'students', `stu_${i}`, { nombres: 'Estudiante', rut: 'inventado', course_id: c, status: 'activo' }],
      ['DB_CORE', 'student_health', `shl_${i}`, { student_id: `stu_${i}`, que_hacer: 'Avisar', medicamentos: 'inventado' }],
    ]),
    ['DB_CORE', 'plan_tasks', 'plt_1', { codigo: '36', title: 'x' }],
    ['DB_CORE', 'plan_tasks', 'plt_2', { codigo: '10', title: 'x' }],
    ['DB_GESTION', 'leave_requests', 'req_1', { user_id: 'usr_a', status: 'pendiente' }],
    ['DB_GESTION', 'leave_requests', 'req_2', { user_id: 'usr_b', status: 'pendiente' }],
  ],
  API_LIBRO: [
    ...cursos.flatMap((c, i): Fila[] => [
      ...['normal', 'area', 'restricted'].flatMap((confidentiality, j): Fila[] => [
        ['DB_LIBRO', 'student_events', `sev_${i}${j}`, { student_id: `stu_${i}`, course_id: c, area: 'convivencia', kind: 'anotacion', confidentiality, author_id: 'usr_otro' }],
        // Acuerdos del propio curso cuyo registro de origen es de otro.
        ...cursos.map((c2, k): Fila => ['DB_LIBRO', 'agreements', `agr_${i}${j}${k}`, { event_id: `sev_${i}${j}`, course_id: c2, scope_type: 'student', responsible_id: k === 1 ? 'usr_a' : 'usr_otro' }]),
      ]),
      ['DB_LIBRO', 'student_events', `sev_s${i}`, { student_id: `stu_${i}`, course_id: c, area: 'inspectoria', kind: 'salida', confidentiality: 'normal' }],
      ...['course_events', 'attendance', 'grades', 'evaluations', 'results'].map((t): Fila => ['DB_LIBRO', t, '', { course_id: c, student_id: `stu_${i}`, kind: 'x' }]),
      ['DB_LIBRO', 'cases', `cas_2026_000${i}`, { course_ids: [c], shared_with: i ? ['usr_b'] : [], acceso_previo: i ? ['usr_a', 'usr_b'] : [], relato: 'inventado' }],
      ['DB_LIBRO', 'evidences', `ev_c${i}`, { scope_type: 'case', scope_id: `cas_2026_000${i}`, confidentiality: 'restricted' }],
      ['DB_LIBRO', 'evidences', `ev_n${i}`, { scope_type: 'student', scope_id: `stu_${i}`, course_id: c, confidentiality: 'normal' }],
    ]),
    ['DB_LIBRO', 'evidences', 'ev_p', { scope_type: 'por_asignar', kind: 'certificado', confidentiality: 'area' }],
  ],
  API_MATERIAL: [
    ...['usr_a', 'usr_b'].flatMap((author_id, i): Fila[] => [
      ['DB_MATERIAL', 'copy_requests', `cpy_${i}`, { author_id, status: 'pendiente' }],
      ...['pendiente', 'aprobado', 'cuarentena'].map((status): Fila => ['DB_MATERIAL', 'materials', `mat_${i}${status}`, { author_id, status, extracto: 'inventado' }]),
    ]),
    ['DB_MATERIAL', 'plan_history', 'plh_1', { estado: 'vacia', faltas: ['x'] }],
    ['DB_MATERIAL', 'plan_history', 'plh_2', { estado: 'completa', faltas: ['x'] }],
  ],
};

describe('filtros previos de `sync`', () => {
  it.each(Object.keys(servicios) as ServiceName[])('%s entrega lo mismo con y sin ellos, en carga completa y parcial', (service) => {
    const env = createSimEnv();
    env.props.set('JWT_SECRET', TEST_SECRET);
    bootstrapService(env, service);
    const cfg = servicios[service]() as Partial<RouterConfig> & { servedBooks: string[] };
    expect(cfg.preFilter).toBeTypeOf('function');
    const { preFilter: _p, syncFilter: _s, ...directo } = cfg;
    const pedir = (conf: typeof directo, u: (typeof personas)[number], tables: string[], sinceRev: number) =>
      createRouter({ service, version: 'prueba', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...conf }).handlePost(
        JSON.stringify({ action: 'sync', token: signJwt(u, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() }), payload: { tables, sinceRev } }),
      );
    let n = 0;
    for (const [libro, table, id, data] of FILAS[service]) {
      const prefijo = env.schema.books[libro]!.tables[table]!.idPrefix;
      openBook(env, libro, service).mutate([{ table, op: 'upsert', id: id || `${prefijo}${++n}`, expectedRev: 0, data }], { userId: 'usr_x' });
    }
    let recibidas = 0;
    for (const u of personas)
      for (const libro of cfg.servedBooks) {
        const tablas = dataTables(env.schema.books[libro]!).map((t) => t.name);
        const grupos = [...tablas.map((t) => [t]), ...(libro === 'DB_LIBRO' ? [['student_events', 'agreements'], ['agreements', 'evidences', 'cases']] : [])];
        for (const g of grupos)
          for (const since of [0, 1, 5]) {
            const con = pedir(cfg, u, g, since);
            expect([u.sub, g, since, con]).toEqual([u.sub, g, since, pedir(directo, u, g, since)]);
            if (con.ok) recibidas += JSON.stringify(con.data).split('"rev"').length - 2;
          }
      }
    expect(recibidas).toBeGreaterThan(20);
  });

  it.each(Object.keys(servicios) as ServiceName[])('%s: lo que define el servicio llega completo a Apps Script', (service) => {
    const cfg = servicios[service]();
    vi.mocked(createRouter).mockClear();
    vi.stubGlobal('ContentService', { MimeType: { JSON: 'json' }, createTextOutput: () => ({ setMimeType: () => ({}) }) });
    createGasApp({ service, version: 'prueba', ...cfg }).doGet({ parameter: {} });
    vi.unstubAllGlobals();
    expect(Object.keys(vi.mocked(createRouter).mock.calls[0]![0])).toEqual(expect.arrayContaining(Object.keys(cfg)));
  });
});
