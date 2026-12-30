import { beforeEach, describe, expect, it } from 'vitest';
import { coreService } from '../../backends/api-core/src/service';
import { libroService } from '../../backends/api-libro/src/service';
import { createRouter } from '../../backends/shared/router';
import { cliente, code, rev, sesion } from './apoyo';
import { bootstrapService, createSimEnv, TEST_SECRET, TEST_YEAR, type SimEnv } from './simulator';

let env: SimEnv;
let api: ReturnType<typeof cliente>;
let core: ReturnType<typeof cliente>;
const UTP = sesion('usr_utp', 'directivo_utp');
const DOC = sesion('usr_doc', 'docente', ['crs_1a']);
const OTRO = sesion('usr_otro', 'docente', ['crs_1a']);
const PARA = sesion('usr_para', 'paradocente');
const ENF = sesion('usr_enf', 'asistente_enfermeria');
const ADMIN = sesion('usr_admin', 'admin');
const dia = `${TEST_YEAR}-05-05`;
const base = { student_id: 'stu_1', course_id: 'crs_1a', date: dia };
const SALIDA = { ...base, area: 'inspectoria', kind: 'salida', status: 'abierto', details: { hora_salida: '11:30', motivo: 'Control médico', retira_nombre: 'Apoderada Uno', autorizado: true } };
const CERT = { ...base, area: 'utp', kind: 'certificado', details: { tipo: 'alumno_regular', finalidad: 'Asignación familiar', texto: 'Texto emitido' } };
const SPED = { course_id: 'crs_1a', date: dia, area: 'docente', kind: 'salida_pedagogica', status: 'solicitada', title: 'Museo', details: { destino: 'Museo', hora_salida: '09:00', hora_regreso: '13:00' } };

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_LIBRO');
  bootstrapService(env, 'API_CORE');
  api = cliente(env, 'API_LIBRO');
  core = cliente(env, 'API_CORE');
});

describe('retiros durante la jornada', () => {
  it('inspectoría los anota y corrige, y no recibe ningún otro registro', () => {
    expect(code(api.guardar(DOC, 'student_events', 'sev_a', 0, { ...base, area: 'docente', kind: 'anotacion', summary: 'Texto', details: {} }))).toBe('OK');
    const r = rev(api.guardar(PARA, 'student_events', 'sev_s', 0, SALIDA));
    expect(api.sync(PARA, 'student_events').filas.map((x) => x.id)).toEqual(['sev_s']);
    expect(api.sync(DOC, 'student_events').filas).toHaveLength(2);
    expect(code(api.guardar(sesion('usr_para2', 'paradocente'), 'student_events', 'sev_s', r, { ...SALIDA, details: { ...SALIDA.details, hora_regreso: '13:00' } }))).toBe('OK');
    expect(api.sync(PARA, 'student_events').filas[0]).toMatchObject({ author_id: 'usr_para', details: { hora_regreso: '13:00' } });
  });

  it('inspectoría no puede registrar otra cosa ni convertir un registro ajeno en retiro', () => {
    const r = rev(api.guardar(DOC, 'student_events', 'sev_a', 0, { ...base, area: 'docente', kind: 'anotacion', summary: 'Texto', details: {} }));
    expect(code(api.guardar(PARA, 'student_events', 'sev_b', 0, { ...base, area: 'inspectoria', kind: 'anotacion', summary: 'x' }))).toBe('FORBIDDEN');
    expect(code(api.guardar(PARA, 'student_events', 'sev_a', r, SALIDA))).toBe('FORBIDDEN');
  });

  it('docentes y enfermería no los registran; no se eliminan; el regreso es posterior', () => {
    expect(code(api.guardar(DOC, 'student_events', 'sev_s', 0, { ...SALIDA, area: 'docente' }))).toBe('FORBIDDEN');
    expect(code(api.guardar(ENF, 'student_events', 'sev_s', 0, SALIDA))).toBe('FORBIDDEN');
    expect(code(api.guardar(PARA, 'student_events', 'sev_s', 0, { ...SALIDA, details: { ...SALIDA.details, hora_regreso: '10:00' } }))).toBe('VALIDATION_ERROR');
    const r = rev(api.guardar(PARA, 'student_events', 'sev_s', 0, SALIDA));
    expect(code(api.eliminar(PARA, 'student_events', 'sev_s', r))).toBe('FORBIDDEN');
    expect(code(api.guardar(PARA, 'student_events', 'sev_s', r, { ...SALIDA, student_id: 'stu_2' }))).toBe('FORBIDDEN');
    expect(code(api.guardar(PARA, 'student_events', 'sev_s', r, { ...SALIDA, status: 'anulado' }))).toBe('OK');
  });
});

describe('certificados', () => {
  const id = `sev_crt_${TEST_YEAR}_0001`;
  it('los emite UTP, el folio no se repite y lo emitido no cambia', () => {
    expect(code(api.guardar(DOC, 'student_events', id, 0, { ...CERT, area: 'docente' }))).toBe('FORBIDDEN');
    expect(code(api.guardar(PARA, 'student_events', id, 0, { ...CERT, area: 'inspectoria' }))).toBe('FORBIDDEN');
    const r = rev(api.guardar(UTP, 'student_events', id, 0, CERT));
    expect(code(api.guardar(UTP, 'student_events', id, 0, { ...CERT, student_id: 'stu_2' }))).toBe('CONFLICT');
    expect(code(api.guardar(UTP, 'student_events', id, r, { ...CERT, student_id: 'stu_2', status: 'emitido' }))).toBe('FORBIDDEN');
    expect(code(api.guardar(UTP, 'student_events', id, r, { ...CERT, status: 'emitido', details: { ...CERT.details, texto: 'Otro' } }))).toBe('OK');
    expect(api.sync(UTP, 'student_events').filas[0]).toMatchObject({ details: { folio: `1/${TEST_YEAR}`, texto: 'Texto emitido' } });
    expect(code(api.guardar(UTP, 'student_events', id, r + 1, { ...CERT, status: 'anulado' }))).toBe('OK');
    expect(code(api.guardar(UTP, 'student_events', id, r + 2, { ...CERT, status: 'emitido' }))).toBe('VALIDATION_ERROR');
  });
  it('rechaza un folio de otro año o inventado', () => {
    for (const malo of [`sev_crt_${TEST_YEAR - 1}_0001`, `sev_crt_${TEST_YEAR}_0000`, 'sev_x']) expect(code(api.guardar(UTP, 'student_events', malo, 0, CERT))).toBe('VALIDATION_ERROR');
  });
});

describe('informes al hogar', () => {
  const INF = { ...base, area: 'docente', kind: 'informe_hogar', summary: 'Buen semestre', details: { periodo: 's1' } };
  it('uno por estudiante y semestre; lo corrige su autor o UTP', () => {
    const r = rev(api.guardar(DOC, 'student_events', 'sev_ih_1_s1', 0, INF));
    expect(code(api.guardar(OTRO, 'student_events', 'sev_ih_1_s1', r, INF))).toBe('FORBIDDEN');
    expect(code(api.guardar(UTP, 'student_events', 'sev_ih_1_s1', r, { ...INF, area: 'utp', status: 'listo' }))).toBe('OK');
    expect(code(api.guardar(DOC, 'student_events', 'sev_ih_2_s1', 0, INF))).toBe('VALIDATION_ERROR');
  });
});

describe('salidas pedagógicas', () => {
  const guardar = (u: typeof UTP, r: number, d: Record<string, unknown>) => api.guardar(u, 'course_events', 'cev_s', r, d);
  it('la pide el docente, la aprueba UTP y un cambio de fecha la devuelve a revisión', () => {
    expect(code(guardar(DOC, 0, { ...SPED, status: 'aprobada' }))).toBe('VALIDATION_ERROR');
    let r = rev(guardar(DOC, 0, SPED));
    expect(code(guardar(OTRO, r, SPED))).toBe('FORBIDDEN');
    r = rev(guardar(UTP, r, { ...SPED, area: 'utp', status: 'aprobada', aprobacion: { nota: 'Llevar botiquín', by: 'usr_falso' } }));
    expect(api.sync(DOC, 'course_events').filas[0]).toMatchObject({ status: 'aprobada', author_id: 'usr_doc', aprobacion: { by: 'usr_utp', nota: 'Llevar botiquín' } });
    // Marcar autorizaciones no cambia lo aprobado.
    r = rev(guardar(DOC, r, { ...SPED, status: 'aprobada', details: { ...SPED.details, autorizados: ['stu_1'] } }));
    expect(api.sync(DOC, 'course_events').filas[0]).toMatchObject({ status: 'aprobada', details: { autorizados: ['stu_1'] } });
    guardar(DOC, r, { ...SPED, status: 'aprobada', details: { ...SPED.details, destino: 'Otro lugar' } });
    expect(api.sync(DOC, 'course_events').filas[0]).toMatchObject({ status: 'solicitada', aprobacion: null });
  });
});

describe('datos del estudiante y noticias', () => {
  it('la restricción de retiro la lee inspectoría; un docente solo sabe que existe', () => {
    const datos = { nombres: 'Estudiante', course_id: 'crs_1a', status: 'activo', nombre_social: ' Alex ', retiro: { autorizados: [{ nombre: 'Tía', relacion: 'Tía' }], restriccion: 'Texto reservado' } };
    expect(code(core.guardar(UTP, 'students', 'stu_1', 0, datos))).toBe('OK');
    expect(core.sync(PARA, 'students').filas[0]).toMatchObject({ nombre_social: 'Alex', retiro: { restriccion: 'Texto reservado' } });
    const visto = core.sync(DOC, 'students').filas[0]!;
    expect(visto.retiro).toMatchObject({ hay_restriccion: true, autorizados: [{ nombre: 'Tía' }] });
    expect(JSON.stringify(visto)).not.toContain('reservado');
    expect(code(core.guardar(DOC, 'students', 'stu_1', 1, datos))).toBe('FORBIDDEN');
  });
  it('las noticias las publica UTP y piden fecha de término', () => {
    const n = { titulo: 'Acto', cuerpo: 'Viernes', hasta: dia };
    expect(code(core.guardar(DOC, 'libro_config', 'lcf_noticia_1', 0, n))).toBe('FORBIDDEN');
    expect(code(core.guardar(UTP, 'libro_config', 'lcf_noticia_1', 0, { titulo: 'Acto' }))).toBe('VALIDATION_ERROR');
    expect(code(core.guardar(UTP, 'libro_config', 'lcf_noticia_1', 0, n))).toBe('OK');
    expect(core.sync(PARA, 'libro_config').filas[0]).toMatchObject({ titulo: 'Acto', publicada_por: 'usr_utp' });
  });
});

describe('vista pública', () => {
  const no = () => {
    throw new Error('No se usa');
  };
  const get = (service: 'API_CORE' | 'API_LIBRO', params: Record<string, string>) =>
    createRouter({ service, version: 'p', schema: env.schema, deps: { ...env }, ...(service === 'API_LIBRO' ? libroService({ drive: no, http: no, mail: no }) : coreService({ tokenInfo: no, drive: no, mail: no })) }).handleGet(params) as { ok: boolean; data: Record<string, unknown> };
  it('entrega solo fecha, asignatura y tipo del curso pedido', () => {
    const ev = { date: dia, course_id: 'crs_1a', asignatura: 'matematica', tipo: 'prueba', titulo: 'Título interno', notas: 'Nota interna' };
    api.guardar(DOC, 'evaluations', 'evl_1', 0, ev);
    api.guardar(UTP, 'evaluations', 'evl_2', 0, { ...ev, course_id: 'crs_2a' });
    const r = get('API_LIBRO', { action: 'public.evaluaciones', curso: 'crs_1a' });
    expect(r.data).toEqual({ year: TEST_YEAR, curso: 'crs_1a', evaluaciones: [{ fecha: dia, asignatura: 'matematica', tipo: 'prueba' }] });
    expect(get('API_LIBRO', { action: 'public.evaluaciones', curso: 'crs_inventado' }).data.evaluaciones).toEqual([]);
    expect(get('API_LIBRO', { action: 'public.evaluaciones' }).ok).toBe(false);
  });
  it('los cursos públicos no llevan más que id y nombre', () => {
    core.guardar(ADMIN, 'courses', 'crs_1a', 0, { name: '1° A', jefe_id: 'usr_doc', status: 'activo' });
    expect(get('API_CORE', { action: 'public.cursos' }).data).toEqual({ cursos: [{ id: 'crs_1a', nombre: '1° A' }] });
  });
});
