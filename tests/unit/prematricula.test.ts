/** Prematrícula familiar (V3.2, docs/15g) y coexistencia 2027–2028 en API_CORE. Datos 100 % ficticios. */
import { beforeEach, describe, expect, it } from 'vitest';
import { libroService } from '../../backends/api-libro/src/service';
import { coreService } from '../../backends/api-core/src/service';
import { MAX_FALLOS, MAX_FALLOS_VENTANA, MAX_USOS_VENTANA } from '../../backends/api-core/src/prematricula_actions';
import { ENROLLMENT_PERMS, type Enrollment, type EnrollmentActivateYearResult, type EnrollmentForm, type EnrollmentListResult, type EnrollmentResult } from '../../backends/shared/enrollment';
import type { SessionInput } from '../../backends/shared/jwt_auth';
import { anioPrematricula, normalizarCodigo, PREMATRICULA_PROP, type DatosFamilia, type DeclaracionFamiliar, type ResultadoFamilia, type ResumenInvitacion, type VistaFamilia } from '../../backends/shared/prematricula';
import { createRouter, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook, type HeadlessRecord } from '../../backends/shared/sheets_engine';
import { cliente, code, sesion } from './apoyo';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from './simulator';

const ACTIVO = 2027;
const ANIO = 2028;
const DIA = 86_400_000;
const SECRETARIA: SessionInput = { ...sesion('usr_secretaria', 'paradocente'), perms: [...ENROLLMENT_PERMS] };
const ADMIN = sesion('usr_admin', 'admin');
const DOCENTE = sesion('usr_docente', 'docente', ['crs_1a']);

let env: SimEnv;
let n = 0;

const book = () => new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
const filas = (t: string): HeadlessRecord[] => book().sync({ sinceRev: 0, tables: [t] }).changes[t]!.upserts;
const sembrar = (t: string, rs: Record<string, unknown>[]) => book().mutate(rs.map((r) => ({ table: t, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
const stu = (id: string) => filas('students').find((s) => s.id === id)!;
const enrDe = (studentId: string, anio = ANIO) => filas('enrollments').find((e) => e.student_id === studentId && e.anio === anio && e.status !== 'anulada') as unknown as Enrollment | undefined;
const post = (action: string, payload: Record<string, unknown> = {}, u: SessionInput = SECRETARIA) => cliente(env, 'API_CORE').post(u, action, payload);
const data = <T>(r: unknown): T => {
  if (code(r) !== 'OK') throw new Error(JSON.stringify(r));
  return (r as ApiSuccess).data as T;
};
const error = (r: unknown) => (r as { error: { code: string; message: string; details?: Record<string, unknown> } }).error;
const auditoria = () => JSON.stringify(env.sheets.dump(env.props.get(`DB_AUDIT_2026_ID`)!, 'audit_log'));
/** Todo lo guardado en las hojas y propiedades (menos el secreto), como texto. */
const todoLoGuardado = () => JSON.stringify([...env.sheets.books.values()].map((b) => b.sheets.map((s) => s.cells))) + JSON.stringify([...env.cache.store]);

/** Como el navegador de una familia: sin sesión. */
const familia = (action: string, payload: Record<string, unknown>, token?: string) => {
  const cfg = coreService({ tokenInfo: () => ({ fetch: () => ({}) }) as never, drive: () => env.drive, mail: () => ({}) as never });
  return createRouter({ service: 'API_CORE', version: 'p', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...cfg }).handlePost(JSON.stringify({ action, ...(token ? { token } : {}), payload }));
};
const abrir = (codigo: string) => data<VistaFamilia>(familia('family.open', { codigo }));
const invitar = (studentId: string, extra: Record<string, unknown> = {}) => data<{ id: string; codigo: string; vence: number }>(post('enrollment.inviteCreate', { student_id: studentId, anio: ANIO, anterior: '', ...extra }));
const invitaciones = () => data<ResumenInvitacion[]>(post('enrollment.inviteList', { anio: ANIO }));
const invitacionDe = (studentId: string) => invitaciones().find((i) => i.student_id === studentId)!;

const DATOS: DatosFamilia = {
  domicilio: { direccion: 'Pasaje Inventado 123', comuna: 'Comuna Ficticia' },
  apoderado_titular: { nombre: 'Persona Declarada', parentesco: 'Madre', telefono: '+56900000077', correo: 'familia@example.com' },
  contactos_emergencia: [{ nombre: 'Tía Ficticia', parentesco: 'Tía', telefono: '+56900000078' }],
};
const COMPROMISOS = [`reglamento_interno_${ANIO}`, `compromiso_apoderado_${ANIO}`];
const envio = (codigo: string, expectedRev: number, extra: Record<string, unknown> = {}) => ({ codigo, requestId: `fam-${++n}`, expectedRev, datos: DATOS, aceptaciones: COMPROMISOS, ...extra });
const enviar = (codigo: string, expectedRev = 0) => data<ResultadoFamilia>(familia('family.submit', envio(codigo, expectedRev)));
const revisar = (studentId: string, decision: string, extra: Record<string, unknown> = {}) => {
  const d = invitacionDe(studentId).declaracion!;
  return post('enrollment.declarationReview', { id: d.id, requestId: `rev-${++n}`, expectedRev: d.rev, decision, expectedEnrollmentRev: enrDe(studentId)?.rev ?? 0, expectedStudentRev: stu(studentId).rev, ...extra });
};

const solicitud = (studentId: string, accion: string, extra: Record<string, unknown> = {}, anio = ANIO) => {
  const m = enrDe(studentId, anio);
  return { requestId: `mat-${++n}`, accion, anio, student_id: studentId, expectedRev: m?.rev ?? 0, expectedStudentRev: stu(studentId).rev, ...(m ? { id: m.id } : {}), ...extra };
};
const guardar = (p: Record<string, unknown>) => data<EnrollmentResult>(post('enrollment.save', p));

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE', 2026);
  bootstrapService(env, 'API_CORE', ACTIVO);
  env.props.set('ACTIVE_YEAR', String(ACTIVO));
  env.props.set(PREMATRICULA_PROP, String(ANIO));
  sembrar('courses', [
    { id: 'crs_1a', name: '1° Básico A', status: 'activo' },
    { id: 'crs_2a', name: '2° Básico A', status: 'activo' },
    { id: 'crs_2b', name: '2° Básico B', status: 'activo' },
  ]);
  sembrar('students', [
    {
      id: 'stu_uno', rut: 'rut-ficticio-01', rut_norm: 'ficticio01', nombres: 'Camila Antonia', apellido_paterno: 'Rojas', nombre_social: 'Reservado Social', course_id: 'crs_1a', status: 'activo',
      direccion: 'Calle Vigente 1', contacto: { titular: { nombre: 'Titular Vigente', telefono: '+56900000001' } }, retiro: { restriccion: 'Nota interna ficticia' }, ficha_matricula: { salud: 'Dato clínico ficticio' },
    },
    { id: 'stu_dos', rut: 'rut-ficticio-02', rut_norm: 'ficticio02', nombres: 'Matías', apellido_paterno: 'Soto', course_id: 'crs_1a', status: 'activo' },
  ]);
});

describe('apagada por defecto', () => {
  const FAMILIA = ['family.status', 'family.open', 'family.save', 'family.submit'];
  const PERSONAL = ['enrollment.inviteList', 'enrollment.inviteCreate', 'enrollment.inviteRevoke', 'enrollment.declarationGet', 'enrollment.declarationReview'];

  it('sin la propiedad, o con un valor que no es un año matriculable, todo responde lo mismo y no lee nada', () => {
    const { codigo } = invitar('stu_uno');
    for (const valor of [null, '', 'true', 'si', '1', '2026', '2029', '2028 ', '2028,2029']) {
      if (valor === null) env.props.map.delete(PREMATRICULA_PROP);
      else env.props.set(PREMATRICULA_PROP, valor);
      for (const a of FAMILIA) {
        const conocido = familia(a, envio(codigo, 0));
        expect(code(conocido)).toBe('FORBIDDEN');
        expect(familia(a, envio('otro-codigo', 0))).toEqual(conocido);
      }
      for (const a of PERSONAL) expect(code(post(a, { anio: ANIO, student_id: 'stu_uno', anterior: '' }, ADMIN))).toBe('FORBIDDEN');
      expect(data<EnrollmentListResult>(post('enrollment.list', { anio: ANIO }))).not.toHaveProperty('prematricula');
    }
    env.props.map.delete(PREMATRICULA_PROP);
    env.sheets.resetCounters();
    familia('family.open', { codigo });
    expect(env.sheets.calls.batchGet + env.sheets.calls.append + env.sheets.calls.batchUpdate).toBe(0);
  });

  it('solo admite el año activo o el siguiente, escrito exacto', () => {
    expect([null, '', '2026', '2027', '2028', '2029', '02028', 'x'].map((v) => anioPrematricula(v, 2027))).toEqual([null, null, null, 2027, 2028, null, null, null]);
    expect(data<EnrollmentListResult>(post('enrollment.list', { anio: ANIO })).prematricula).toBe(true);
    expect(data<EnrollmentListResult>(post('enrollment.list', { anio: ACTIVO }))).not.toHaveProperty('prematricula');
  });

  it('apagarla corta el acceso sin perder lo escrito', () => {
    const { codigo } = invitar('stu_uno');
    data(familia('family.save', envio(codigo, 0)));
    env.props.map.delete(PREMATRICULA_PROP);
    expect(code(familia('family.open', { codigo }))).toBe('FORBIDDEN');
    env.props.set(PREMATRICULA_PROP, String(ANIO));
    expect(abrir(codigo).datos).toEqual(DATOS);
  });

  it('sin fuente aleatoria segura no crea invitaciones', () => {
    const cfg = coreService({ tokenInfo: () => ({}) as never, drive: () => env.drive, mail: () => ({}) as never });
    expect(() => cfg.actions['enrollment.inviteCreate']).not.toThrow();
    const r = createRouter({ service: 'API_CORE', version: 'p', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...cfg }).invoke('enrollment.inviteCreate', { student_id: 'stu_uno', anio: ANIO, anterior: '' }, { ...SECRETARIA, iss: '', iat: 0, exp: 0 });
    expect(code(r)).toBe('INTERNAL_ERROR');
    expect(filas('enrollment_invites')).toEqual([]);
  });
});

describe('código de invitación', () => {
  it('se entrega una vez y no queda en hojas, caché ni bitácora', () => {
    const { codigo } = invitar('stu_uno');
    expect(codigo).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){4}[0-9A-HJKMNP-TV-Z]{5}$/);
    const limpio = normalizarCodigo(codigo)!;
    abrir(codigo);
    data(familia('family.save', envio(codigo, 0)));
    familia('family.open', { codigo: limpio.slice(0, 24) + (limpio[24] === '0' ? '1' : '0') });
    const guardado = todoLoGuardado();
    for (const s of [codigo, limpio, limpio.slice(0, 5) + '-', limpio.slice(5)]) expect(guardado).not.toContain(s);
    expect(JSON.stringify(invitaciones())).not.toMatch(/hash|localizador|hilo/);
    const otro = invitar('stu_dos').codigo;
    expect(otro).not.toBe(codigo);
  });

  it('acepta minúsculas, espacios y confusiones habituales', () => {
    const { codigo } = invitar('stu_uno');
    expect(abrir(` ${codigo.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l')} `).anio).toBe(ANIO);
    expect([undefined, 5, '', 'ABC', 'U'.repeat(25), 'A'.repeat(500)].map(normalizarCodigo)).toEqual([null, null, null, null, null, null]);
  });

  it('desconocido, vencido, revocado, reemplazado y de otro año dan exactamente el mismo error', () => {
    const esperado = familia('family.open', { codigo: '0'.repeat(25) });
    expect(code(esperado)).toBe('AUTH_INVALID');

    const a = invitar('stu_uno');
    data(post('enrollment.inviteRevoke', { id: a.id, expectedRev: invitacionDe('stu_uno').rev }));
    const b = invitar('stu_dos', { dias: 1 });
    const c = invitar('stu_dos', { anterior: b.id, dias: 1 });
    expect(familia('family.open', { codigo: a.codigo })).toEqual(esperado);
    expect(familia('family.open', { codigo: b.codigo })).toEqual(esperado);
    expect(abrir(c.codigo).estudiante).toBe('Matías S.');
    env.clock.advance(DIA);
    for (const x of ['family.open', 'family.save', 'family.submit']) expect(familia(x, envio(c.codigo, 0))).toEqual(esperado);
    expect(invitacionDe('stu_dos').estado).toBe('vencida');
    expect(filas('enrollment_declarations')).toEqual([]);

    const d = invitar('stu_uno', { anterior: a.id });
    env.props.set(PREMATRICULA_PROP, String(ACTIVO));
    expect(familia('family.open', { codigo: d.codigo })).toEqual(esperado);
  });

  it('revocada durante la espera del turno, no alcanza a escribir', () => {
    const { codigo, id } = invitar('stu_uno');
    const original = env.lock.withLock.bind(env.lock);
    env.lock.withLock = (ms, fn) => {
      env.lock.withLock = original;
      data(post('enrollment.inviteRevoke', { id, expectedRev: 1 }));
      return original(ms, fn);
    };
    expect(code(familia('family.submit', envio(codigo, 0)))).toBe('AUTH_INVALID');
    expect(filas('enrollment_declarations')).toEqual([]);
  });

  it('bloquea la invitación tras varios códigos errados y lo anota; uno correcto antes no reinicia la cuenta', () => {
    const { codigo } = invitar('stu_uno');
    const c = normalizarCodigo(codigo)!;
    const errado = c.slice(0, 24) + (c[24] === 'A' ? 'B' : 'A');
    for (let i = 0; i < MAX_FALLOS - 1; i++) expect(code(familia('family.open', { codigo: errado }))).toBe('AUTH_INVALID');
    expect(abrir(codigo).estado).toBe('nueva');
    expect(code(familia('family.open', { codigo: errado }))).toBe('AUTH_INVALID');
    expect(code(familia('family.open', { codigo }))).toBe('AUTH_INVALID');
    expect(invitacionDe('stu_uno').estado).toBe('bloqueada');
    expect(auditoria()).toContain('bloqueada_por_intentos');
    expect(auditoria()).not.toContain(errado);
  });

  it('frena los códigos al azar y el exceso de solicitudes, sin dejar fuera a las demás familias', () => {
    const uno = invitar('stu_uno').codigo;
    const dos = invitar('stu_dos').codigo;
    for (let i = 0; i < MAX_FALLOS_VENTANA; i++) expect(code(familia('family.open', { codigo: 'nada' }))).toBe('AUTH_INVALID');
    const antes = auditoria().length;
    expect(code(familia('family.open', { codigo: 'nada' }))).toBe('RATE_LIMIT');
    expect(auditoria().length).toBe(antes);
    for (let i = 0; i < MAX_USOS_VENTANA; i++) abrir(uno);
    expect(code(familia('family.open', { codigo: uno }))).toBe('RATE_LIMIT');
    expect(abrir(dos).anio).toBe(ANIO);
    env.clock.advance(10 * 60_000);
    expect(abrir(uno).anio).toBe(ANIO);
  });

  it('no es una sesión: no sirve en ninguna otra acción, y una sesión no abre una declaración', () => {
    const { codigo } = invitar('stu_uno');
    const cfg = coreService({ tokenInfo: () => ({}) as never, drive: () => env.drive, mail: () => ({}) as never });
    const privadas = Object.entries(cfg.actions).filter(([, a]) => !a.public).map(([k]) => k);
    expect(privadas.length).toBeGreaterThan(20);
    for (const a of [...privadas, 'sync', 'mutate', 'admin.diagnostico']) {
      expect(code(familia(a, { codigo, tables: ['students'], anio: ANIO }))).toBe('AUTH_REQUIRED');
      expect(code(familia(a, { codigo, tables: ['students'], anio: ANIO }, codigo))).toBe('AUTH_INVALID');
    }
    const libro = createRouter({ service: 'API_LIBRO', version: 'p', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} }, ...libroService({ drive: () => env.drive, http: () => ({}) as never, mail: () => ({}) as never }) });
    expect(code(libro.handlePost(JSON.stringify({ action: 'sync', token: codigo, payload: { tables: ['attendance'] } })))).toBe('AUTH_INVALID');
    expect(code(post('family.open', {}, ADMIN))).toBe('AUTH_INVALID');
    expect(Object.entries(cfg.actions).filter(([, a]) => a.public).map(([k]) => k).sort()).toEqual(['auth.bootstrap', 'auth.loginGoogle', 'family.open', 'family.save', 'family.status', 'family.submit']);
  });
});

describe('declaración de la familia', () => {
  it('ve solo lo suyo: nada interno, clínico, del padrón ni de otra familia', () => {
    const uno = invitar('stu_uno').codigo;
    const dos = invitar('stu_dos').codigo;
    enviar(uno);
    const vista = abrir(dos);
    expect(vista).toEqual({ anio: ANIO, estudiante: 'Matías S.', vence: expect.any(Number), estado: 'nueva', editable: true, rev: 0, datos: {}, aceptaciones: [] });
    const propia = JSON.stringify(abrir(uno));
    for (const x of ['rut', 'ficticio01', 'Reservado Social', 'Titular Vigente', 'Calle Vigente', 'Nota interna', 'clínico', 'crs_', 'stu_', 'inv_', 'edc_', 'usr_', 'Rojas', 'nivel', 'numero']) expect(propia).not.toContain(x);
  });

  it('no escribe matrícula ni ficha, y no admite campos ajenos al formulario', () => {
    const { codigo } = invitar('stu_uno');
    const antes = [filas('students'), filas('enrollments'), filas('enrollment_forms')];
    for (const datos of [{ salud: 'x' }, { course_id: 'crs_2a' }, { numero: '1' }, { rut: 'rut-ficticio-02' }, { documentos_recibidos: ['x'] }, { madre: { diagnostico: 'x' } }, { domicilio: [] }, { contactos_emergencia: Array(6).fill({ nombre: 'x' }) }, { vive_con: 'x'.repeat(121) }, JSON.parse('{"__proto__":{"a":1}}') as object]) {
      expect(code(familia('family.save', envio(codigo, 0, { datos })))).toBe('VALIDATION_ERROR');
    }
    expect(code(familia('family.save', envio(codigo, 0, { aceptaciones: ['otro'] })))).toBe('VALIDATION_ERROR');
    // Las claves que no son del contrato se ignoran: nunca eligen estudiante, año ni estado.
    data(familia('family.save', envio(codigo, 0, { student_id: 'stu_dos', anio: 2027, accion: 'formalizar', hilo: 'x', status: 'aceptada' })));
    enviar(codigo, abrir(codigo).rev);
    expect([filas('students'), filas('enrollments'), filas('enrollment_forms')]).toEqual(antes);
    expect(filas('enrollment_declarations')).toMatchObject([{ student_id: 'stu_uno', anio: ANIO, status: 'enviada' }]);
  });

  it('guarda por partes, exige lo mínimo para enviar y después solo se mira', () => {
    const { codigo } = invitar('stu_uno');
    const r = data<ResultadoFamilia>(familia('family.save', envio(codigo, 0, { datos: { vive_con: '  Ambos  ', madre: { nombre: ' ' } }, aceptaciones: [] })));
    expect(abrir(codigo)).toMatchObject({ estado: 'borrador', rev: r.rev, datos: { vive_con: 'Ambos' } });
    const falta = familia('family.submit', envio(codigo, r.rev, { datos: {}, aceptaciones: [] }));
    expect(code(falta)).toBe('VALIDATION_ERROR');
    expect(error(falta).details?.falta).toHaveLength(8);
    const e = enviar(codigo, r.rev);
    expect(abrir(codigo)).toMatchObject({ estado: 'enviada', editable: false, rev: e.rev, datos: DATOS });
    expect(code(familia('family.save', envio(codigo, e.rev)))).toBe('VALIDATION_ERROR');
  });

  it('repetir la solicitud devuelve lo guardado; otro dispositivo desactualizado recibe 409', () => {
    const { codigo } = invitar('stu_uno');
    const p = envio(codigo, 0);
    const a = data<ResultadoFamilia>(familia('family.save', p));
    const antes = filas('enrollment_declarations');
    expect(data(familia('family.save', p))).toEqual(a);
    expect(filas('enrollment_declarations')).toEqual(antes);
    expect(code(familia('family.save', { ...p, datos: { vive_con: 'Otra' } }))).toBe('VALIDATION_ERROR');
    expect(code(familia('family.submit', p))).toBe('VALIDATION_ERROR');
    const c = familia('family.save', envio(codigo, 0));
    expect(error(c)).toMatchObject({ code: 'CONFLICT', details: { serverRev: a.rev } });
    const s = envio(codigo, a.rev);
    const enviada = data<ResultadoFamilia>(familia('family.submit', s));
    expect(data(familia('family.submit', s))).toEqual(enviada);
    expect(code(familia('family.save', envio(codigo, a.rev)))).toBe('CONFLICT');
  });

  it('una escritura cortada no deja una versión a medias', () => {
    const { codigo } = invitar('stu_uno');
    const p = envio(codigo, 0);
    const original = env.sheets.batchUpdate.bind(env.sheets);
    env.sheets.batchUpdate = () => {
      throw new Error('corte');
    };
    expect(code(familia('family.save', p))).toBe('INTERNAL_ERROR');
    env.sheets.batchUpdate = original;
    expect(abrir(codigo)).toMatchObject({ estado: 'nueva', rev: 0 });
    data(familia('family.save', p));
    expect(filas('enrollment_declarations')).toHaveLength(1);
    expect(abrir(codigo).datos).toEqual(DATOS);
  });

  it('si Inspectoría ya formalizó en persona, la declaración queda cerrada', () => {
    const { codigo } = invitar('stu_uno');
    guardar(solicitud('stu_uno', 'formalizar', { nivel: '2° Básico', fecha: '2027-11-10' }));
    expect(abrir(codigo).editable).toBe(false);
    expect(code(familia('family.submit', envio(codigo, 0)))).toBe('VALIDATION_ERROR');
    expect(code(post('enrollment.inviteCreate', { student_id: 'stu_uno', anio: ANIO, anterior: invitacionDe('stu_uno').id }))).toBe('VALIDATION_ERROR');
  });
});

describe('Inspectoría', () => {
  it('cada operación exige su permiso', () => {
    const { codigo, id } = invitar('stu_uno');
    enviar(codigo);
    const d = invitacionDe('stu_uno').declaracion!;
    const lectura: SessionInput = { ...SECRETARIA, perms: ['core.enrollment_read'] };
    const casos: [string, Record<string, unknown>, boolean][] = [
      ['enrollment.inviteList', { anio: ANIO }, true],
      ['enrollment.declarationGet', { id: d.id }, true],
      ['enrollment.inviteCreate', { student_id: 'stu_dos', anio: ANIO, anterior: '' }, false],
      ['enrollment.inviteRevoke', { id, expectedRev: 1 }, false],
      ['enrollment.declarationReview', { id: d.id, requestId: 'x', expectedRev: d.rev, decision: 'devolver', mensaje: 'x' }, false],
    ];
    for (const [a, p, puedeLeer] of casos) {
      expect(code(post(a, p, DOCENTE))).toBe('FORBIDDEN');
      expect(code(post(a, p, lectura))).toBe(puedeLeer ? 'OK' : 'FORBIDDEN');
      expect(code(familia(a, p))).toBe('AUTH_REQUIRED');
    }
  });

  it('ni sync, ni mutate, ni importación alcanzan las tablas de prematrícula, tampoco para admin', () => {
    const { codigo } = invitar('stu_uno');
    enviar(codigo);
    for (const u of [ADMIN, SECRETARIA, DOCENTE]) {
      for (const t of ['enrollment_invites', 'enrollment_declarations']) {
        const id = filas(t)[0]!.id;
        expect(code(post('sync', { tables: [t], sinceRev: 0 }, u))).toBe('FORBIDDEN');
        expect(code(post('sync', { tables: ['courses', t], sinceRev: 1 }, u))).toBe('FORBIDDEN');
        expect(code(post('mutate', { ops: [{ table: t, op: 'delete', id, expectedRev: filas(t)[0]!.rev }] }, u))).toBe('FORBIDDEN');
        expect(code(post('admin.importBatch', { table: t, records: [{ id }] }, u))).toBe('VALIDATION_ERROR');
      }
      for (const t of ['students', 'courses', 'users']) expect(JSON.stringify(post('sync', { tables: [t] }, u))).not.toContain('Persona Declarada');
    }
  });

  it('dos personas no se pisan la invitación: la segunda debe ver la primera', () => {
    const a = invitar('stu_uno');
    const r = post('enrollment.inviteCreate', { student_id: 'stu_uno', anio: ANIO, anterior: '' });
    expect(error(r)).toMatchObject({ code: 'CONFLICT', details: { id: a.id } });
    expect(abrir(a.codigo).anio).toBe(ANIO);
    for (const extra of [{ dias: 0 }, { dias: 46 }, { anio: ACTIVO }, { student_id: 'stu_nadie' }]) expect(code(post('enrollment.inviteCreate', { student_id: 'stu_dos', anio: ANIO, anterior: '', ...extra }))).toBe('VALIDATION_ERROR');
  });

  it('otra persona apoderada parte de cero; la misma persona continúa lo suyo', () => {
    const a = invitar('stu_uno');
    data(familia('family.save', envio(a.codigo, 0)));
    const b = invitar('stu_uno', { anterior: a.id, continuar: true });
    expect(abrir(b.codigo)).toMatchObject({ estado: 'borrador', datos: DATOS });
    const c = invitar('stu_uno', { anterior: b.id });
    expect(abrir(c.codigo)).toMatchObject({ estado: 'nueva', rev: 0, datos: {} });
    enviar(c.codigo);
    expect(code(post('enrollment.inviteCreate', { student_id: 'stu_uno', anio: ANIO, anterior: c.id }))).toBe('VALIDATION_ERROR');
  });

  it('revocar conserva lo enviado y repetirlo no es un error', () => {
    const { codigo, id } = invitar('stu_uno');
    enviar(codigo);
    const { rev } = invitacionDe('stu_uno');
    data(post('enrollment.inviteRevoke', { id, expectedRev: rev }));
    data(post('enrollment.inviteRevoke', { id, expectedRev: rev }));
    expect(code(familia('family.open', { codigo }))).toBe('AUTH_INVALID');
    expect(invitacionDe('stu_uno')).toMatchObject({ estado: 'revocada', declaracion: { estado: 'enviada' } });
    expect(code(revisar('stu_uno', 'aceptar'))).toBe('OK');
  });

  it('el borrador es solo de la familia: Inspectoría lo sabe en curso, pero no lo lee', () => {
    const { codigo } = invitar('stu_uno');
    data(familia('family.save', envio(codigo, 0)));
    const d = invitacionDe('stu_uno').declaracion!;
    expect(d.estado).toBe('borrador');
    expect(data<DeclaracionFamiliar[]>(post('enrollment.declarationGet', { id: d.id }))).toEqual([]);
    expect(code(revisar('stu_uno', 'aceptar'))).toBe('VALIDATION_ERROR');
  });

  it('devolver con mensaje abre una versión nueva y conserva la enviada; aceptar la lleva a la matrícula sin formalizar', () => {
    const { codigo } = invitar('stu_uno');
    enviar(codigo);
    expect(code(revisar('stu_uno', 'devolver'))).toBe('VALIDATION_ERROR');
    data(revisar('stu_uno', 'devolver', { mensaje: 'Falta el segundo teléfono.' }));
    const vista = abrir(codigo);
    expect(vista).toMatchObject({ estado: 'devuelta', editable: true, mensaje: 'Falta el segundo teléfono.', datos: DATOS });
    const corregidos = { ...DATOS, apoderado_titular: { ...DATOS.apoderado_titular, telefono2: '+56900000079' } };
    // Guardar un avance y volver otro día no pierde lo que pidió Inspectoría; al enviar, deja de mostrarse.
    data(familia('family.save', envio(codigo, vista.rev, { datos: corregidos })));
    expect(abrir(codigo)).toMatchObject({ estado: 'borrador', mensaje: 'Falta el segundo teléfono.' });
    expect(invitacionDe('stu_uno').declaracion).toMatchObject({ estado: 'borrador', mensaje: 'Falta el segundo teléfono.' });
    data(familia('family.submit', envio(codigo, abrir(codigo).rev, { datos: corregidos })));
    expect(abrir(codigo)).not.toHaveProperty('mensaje');

    const antes = stu('stu_uno');
    const conflicto = revisar('stu_uno', 'aceptar', { expectedStudentRev: antes.rev - 1 });
    expect(code(conflicto)).toBe('CONFLICT');
    const d = invitacionDe('stu_uno').declaracion!;
    const p = { id: d.id, requestId: 'rev-unica', expectedRev: d.rev, decision: 'aceptar', expectedEnrollmentRev: 0, expectedStudentRev: antes.rev };
    const r = data(post('enrollment.declarationReview', p));
    expect(data(post('enrollment.declarationReview', p))).toEqual(r);

    expect(stu('stu_uno')).toEqual(antes);
    expect(enrDe('stu_uno')).toMatchObject({ status: 'enviada', numero: '', course_id: '', anio: ANIO });
    expect(filas('enrollment_forms') as unknown as EnrollmentForm[]).toMatchObject([{ version: 1, datos: corregidos, aceptaciones: COMPROMISOS }]);
    const versiones = data<DeclaracionFamiliar[]>(post('enrollment.declarationGet', { id: d.id }));
    expect(versiones.map((x) => [x.version, x.estado, x.revisiones.map((y) => y.decision)])).toEqual([[1, 'devuelta', ['devolver']], [2, 'aceptada', ['aceptar']]]);
    expect(versiones[0]!.datos).toEqual(DATOS);
    expect(abrir(codigo)).toMatchObject({ estado: 'aceptada', editable: false });
    expect(auditoria()).not.toMatch(/Persona Declarada|segundo teléfono|Pasaje/);
  });

  it('reabrir una aceptada y volver a aceptar agrega otra versión y respeta lo que anotó Inspectoría', () => {
    const { codigo } = invitar('stu_uno');
    enviar(codigo);
    data(revisar('stu_uno', 'aceptar'));
    const form = filas('enrollment_forms')[0] as unknown as EnrollmentForm;
    guardar(solicitud('stu_uno', 'corregir', { form: { datos: { ...form.datos, documentos_recibidos: ['certificado_nacimiento'] }, aceptaciones: form.aceptaciones, documentos: ['drv_ficticio'] } }));
    data(revisar('stu_uno', 'devolver', { mensaje: 'Actualice la dirección.' }));
    const datos = { ...DATOS, domicilio: { direccion: 'Otra Calle 9', comuna: 'Comuna Ficticia' } };
    data(familia('family.submit', envio(codigo, abrir(codigo).rev, { datos })));
    data(revisar('stu_uno', 'aceptar'));
    const ultimo = (filas('enrollment_forms') as unknown as EnrollmentForm[]).sort((a, b) => b.version - a.version)[0]!;
    expect(ultimo).toMatchObject({ version: 3, documentos: ['drv_ficticio'], datos: { ...datos, documentos_recibidos: ['certificado_nacimiento'] } });
    expect(enrDe('stu_uno')?.status).toBe('enviada');
  });

  it('un fallo al aceptar no deja matrícula ni declaración a medias', () => {
    const { codigo } = invitar('stu_uno');
    enviar(codigo);
    const original = env.sheets.batchUpdate.bind(env.sheets);
    env.sheets.batchUpdate = () => {
      throw new Error('corte');
    };
    expect(code(revisar('stu_uno', 'aceptar'))).toBe('INTERNAL_ERROR');
    env.sheets.batchUpdate = original;
    expect(data<EnrollmentListResult>(post('enrollment.list', { anio: ANIO })).enrollments).toEqual([]);
    expect(invitacionDe('stu_uno').declaracion?.estado).toBe('enviada');
    const d = invitacionDe('stu_uno').declaracion!;
    data(post('enrollment.declarationReview', { id: d.id, requestId: 'otra-vez', expectedRev: d.rev, decision: 'aceptar', expectedEnrollmentRev: 0, expectedStudentRev: stu('stu_uno').rev }));
    expect(data<EnrollmentListResult>(post('enrollment.list', { anio: ANIO })).enrollments).toHaveLength(1);
  });
});

describe('ciclo 2027–2028', () => {
  it('preparar y formalizar 2028 no mueve 2027, que sigue operando, y activar 2028 lleva a cada uno a su curso', () => {
    // Nuevo solo para 2028, y alguien matriculado en 2027 por V3.
    const nuevo = guardar({ requestId: 'nuevo-28', accion: 'formalizar', anio: ANIO, expectedRev: 0, expectedStudentRev: 0, nivel: '1° Básico', course_id: 'crs_1a', fecha: '2027-11-02', student: { rut: 'rut-ficticio-50', nombres: 'Nueva', apellido_paterno: 'Ficticia' } });
    const en27 = guardar({ requestId: 'en-27', accion: 'formalizar', anio: ACTIVO, expectedRev: 0, expectedStudentRev: 0, nivel: '1° Básico', course_id: 'crs_1a', fecha: '2027-03-04', student: { rut: 'rut-ficticio-51', nombres: 'Sigue', apellido_paterno: 'Ficticia' } });
    const nomina = () => cliente(env, 'API_CORE').sync(DOCENTE, 'students').filas.map((s) => [s.id, s.course_id, s.status]).sort();
    const antes = nomina();
    expect(antes.map((x) => x[0]).sort()).toEqual(['stu_dos', 'stu_uno', en27.student_id].sort());
    const fichas = filas('students');

    // Uno por prematrícula familiar; los demás, en persona.
    const { codigo } = invitar('stu_uno');
    enviar(codigo);
    data(revisar('stu_uno', 'aceptar'));
    guardar(solicitud('stu_uno', 'formalizar', { nivel: '2° Básico', course_id: 'crs_2a', fecha: '2027-11-10' }));
    guardar(solicitud('stu_dos', 'formalizar', { nivel: '1° Básico', course_id: 'crs_1a', fecha: '2027-11-10' }));
    guardar(solicitud(en27.student_id, 'formalizar', { nivel: '2° Básico', fecha: '2027-11-11' }));
    guardar(solicitud(en27.student_id, 'asignar', { course_id: 'crs_2b' }));
    expect(filas('students')).toEqual(fichas);
    expect(nomina()).toEqual(antes);
    expect(new Set((filas('enrollments') as unknown as Enrollment[]).filter((e) => e.anio === ANIO).map((e) => e.numero)).size).toBe(4);

    // 2027 sigue: un retiro y una reincorporación no alteran la matrícula 2028.
    const de28 = enrDe(en27.student_id);
    guardar(solicitud(en27.student_id, 'retirar', { fecha: '2027-11-20' }, ACTIVO));
    expect(nomina().map((x) => x[0])).not.toContain(en27.student_id);
    guardar(solicitud(en27.student_id, 'reincorporar', { fecha: '2027-11-25' }, ACTIVO));
    expect(nomina()).toEqual(antes);
    expect(enrDe(en27.student_id)).toEqual(de28);
    expect(code(post('enrollment.activateYear', { anio: ANIO }))).toBe('VALIDATION_ERROR');

    // Cambio de año.
    bootstrapService(env, 'API_CORE', ANIO);
    env.props.set('ACTIVE_YEAR', String(ANIO));
    expect(data<EnrollmentActivateYearResult>(post('enrollment.activateYear', { anio: ANIO, dryRun: true }))).toMatchObject({ activated: 4, skipped: 0, porConfirmar: ['stu_dos'] });
    expect(data<EnrollmentActivateYearResult>(post('enrollment.activateYear', { anio: ANIO }))).toMatchObject({ activated: 4 });
    expect(data<EnrollmentActivateYearResult>(post('enrollment.activateYear', { anio: ANIO }))).toMatchObject({ activated: 0, alreadyActive: 4 });
    // Mismo nivel sin constancia de 2027: no se anota como repitente hasta que una persona lo confirma.
    expect(stu('stu_dos')).not.toHaveProperty('historial_cursos');
    data(post('enrollment.activateYear', { anio: ANIO, repiten: ['stu_dos'] }));
    expect(stu('stu_uno')).toMatchObject({ course_id: 'crs_2a', status: 'activo', historial_cursos: [{ anio: ACTIVO, curso: 'crs_1a', situacion: 'promovido' }], contacto: { titular: { nombre: 'Titular Vigente' } } });
    expect(stu('stu_dos')).toMatchObject({ course_id: 'crs_1a', historial_cursos: [{ anio: ACTIVO, curso: 'crs_1a', situacion: 'repitente' }] });
    expect(stu(en27.student_id)).toMatchObject({ course_id: 'crs_2b', historial_cursos: [{ anio: ACTIVO, curso: 'crs_1a', situacion: 'promovido' }] });
    expect(stu(nuevo.student_id)).toMatchObject({ course_id: 'crs_1a', status: 'activo', paso_curso: { accion: 'nuevo', desde: '' } });
    expect(stu(nuevo.student_id)).not.toHaveProperty('historial_cursos');
    // Con 2028 activo, la declaración sigue cerrada y no se cuela a la ficha.
    expect(abrir(codigo)).toMatchObject({ estado: 'aceptada', editable: false });
  });
});

describe('aprovisionamiento', () => {
  it('`bootstrap` agrega las pestañas a un libro anterior; antes de eso la matrícula sigue funcionando', () => {
    const id = env.props.get('DB_CORE_ID')!;
    const raw = env.sheets.books.get(id)!;
    const nuevas = ['enrollment_invites', 'enrollment_declarations'];
    raw.sheets = raw.sheets.filter((s) => !nuevas.includes(s.title));
    const meta = raw.sheets.find((s) => s.title === '_meta')!;
    meta.cells = meta.cells.filter((r) => !nuevas.some((t) => r?.[0] === `table_rev:${t}`));
    meta.rowCount = meta.cells.length;
    env.cache.clear();
    expect(guardar(solicitud('stu_uno', 'guardar', { nivel: '2° Básico' })).status).toBe('borrador');
    expect(bootstrapService(env, 'API_CORE', ACTIVO).find((r) => r.book === 'DB_CORE')).toMatchObject({ addedSheets: nuevas, drift: [], metaKeysAdded: nuevas.map((t) => `table_rev:${t}`) });
    expect(abrir(invitar('stu_uno').codigo).anio).toBe(ANIO);
  });
});
