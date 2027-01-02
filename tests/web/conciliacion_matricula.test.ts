/**
 * Conciliación de matrícula anual (V3.1 R3A): decisiones por fila y aplicación por lotes contra `API_CORE` en el simulador.
 * Todo es inventado: RUN correlativos con dígito calculado y nombres de relleno.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { coreService } from '../../backends/api-core/src/service';
import type { Enrollment, EnrollmentBatchRequest, EnrollmentDetailResult, EnrollmentForm, EnrollmentListResult } from '../../backends/shared/enrollment';
import { signJwt, type SessionInput } from '../../backends/shared/jwt_auth';
import { courseScope, effectivePerms, type Role } from '../../backends/shared/rbac';
import { createRouter, type ApiFailure, type ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook } from '../../backends/shared/sheets_engine';
import { ApiError } from '../../apps/web/src/lib/api';
import { aplicarCambios, apartarProtegidos, compararMatricula, conMatriculaAnual, contenido, leerMatricula } from '../../apps/web/src/lib/libroCargas';
import { digitoVerificador, runFormato, type HojaLeida } from '../../apps/web/src/lib/libroPlanillas';
import { claveFila, previsualizarMatricula, type FilaAnual } from '../../apps/web/src/lib/matriculaAnual';
import { MemoryStore } from '../../apps/web/src/lib/store';
import type { Rec } from '../../apps/web/src/lib/sync';
import {
  aplicadasEn, aplicar, aprobableEnGrupo, aprobar, claveGuardada, estadoDe, fichasParaComparar, impedimento, ingresoDudoso, loteDe, matriculasDe, ponerAlDia, problemas, propias, propuestos, reporte, usadasPor,
  type Decisiones, type Eleccion, type Entorno, type Servidor,
} from '../../apps/web/src/modules/libro/areas/cargas/conciliacion';
import { crearGuardado } from '../../apps/web/src/modules/libro/areas/cargas/conciliacionGuardada';
import { bootstrapService, createSimEnv, TEST_SECRET, type SimEnv } from '../unit/simulator';

const ACTIVO = 2026;
const ANIO = 2027;
const conDv = (c: number) => `${c}${digitoVerificador(String(c))}`;
const run = (n: number) => conDv(5_000_000 + n);
const ipe = (n: number) => conDv(100_000_000 + n);
/** Nombre distinto por número, para no crear homónimos sin querer. */
const letras = (n: number) => String(n).split('').map((d) => 'abcdefghij'[Number(d)]).join('');
const nombres = (n: number) => ({ nombres: `Nombre${letras(n)}`, apellido_paterno: `Prueba${letras(n)}`, apellido_materno: `Caso${letras(n)}` });

const sesion = (sub: string, role: Role, extra: string[] = [], menos: string[] = []): SessionInput => ({ sub, email: `${sub}@example.cl`, role, perms: effectivePerms(role, extra, menos), courses: courseScope(role, []), replacesUserId: null, sessionVer: 0 });
const ADMIN = sesion('usr_admin', 'admin');
const SECRETARIA = sesion('usr_sec', 'paradocente');
const UTP = sesion('usr_utp', 'directivo_utp');

let env: SimEnv;
const noUsado = () => { throw new Error('no usado'); };
const libro = () => new HeadlessBook(env.schema.books.DB_CORE!, env.props.get('DB_CORE_ID')!, env, env.schema.engine);
const filasDe = (t: string) => libro().sync({ sinceRev: 0, tables: [t] }).changes[t]!.upserts;
const stu = (id: string) => filasDe('students').find((s) => s.id === id)!;
const sembrar = (table: string, records: Record<string, unknown>[]) => libro().mutate(records.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })), { userId: 'usr_semilla' });
const ficha = (n: number, x: Record<string, unknown> = {}) => ({ id: `stu_${n}`, rut: runFormato(run(n)), rut_norm: run(n), ...nombres(n), course_id: 'crs_1a', status: 'activo', ...x });

function post(u: SessionInput, action: string, payload: object) {
  const token = signJwt(u, { secret: TEST_SECRET, hmac: env.hmac, nowMs: env.clock.now() });
  return createRouter({
    service: 'API_CORE', version: 'prueba', schema: env.schema, deps: { ...env }, logger: { error: () => {}, warn: () => {} },
    ...coreService({ tokenInfo: () => ({ fetch: noUsado }), drive: () => env.drive, mail: noUsado }),
  }).handlePost(JSON.stringify({ action, token, payload }));
}
function pedir<T>(u: SessionInput, action: string, payload: object): T {
  const r = post(u, action, payload);
  if (!r.ok) throw new ApiError((r as ApiFailure).error.code, (r as ApiFailure).error.message);
  return (r as ApiSuccess).data as T;
}

const CAB = ['N° matrícula', 'Estado', 'RUN', 'Nombres', 'Apellido paterno', 'Apellido materno', 'Nivel 2027', 'Letra', 'Fecha envío', 'Fecha matrícula', 'Fecha ingreso', 'Fecha retiro', 'Fecha reincorporación', 'Dirección', 'Teléfono apoderado', 'Vive con', 'Alergias', 'Observaciones'] as const;
type Celdas = Partial<Record<(typeof CAB)[number], string>>;
const fila = (n: number, x: Celdas = {}) => {
  const s = nombres(n);
  const base: Celdas = { 'N° matrícula': String(100 + n), Estado: 'Matriculada', RUN: runFormato(run(n)), Nombres: s.nombres, 'Apellido paterno': s.apellido_paterno, 'Apellido materno': s.apellido_materno, 'Nivel 2027': '1° Básico', Letra: 'A', 'Fecha matrícula': '15/12/2026', ...x };
  return CAB.map((c) => base[c] ?? '');
};
const archivo = (rows: string[][], name = 'Fichas'): HojaLeida[] => [{ name, rows: [[...CAB], ...rows] }];

/** La pantalla sin React: lee el servidor, compara, guarda decisiones y aplica. */
class Mesa {
  decisiones: Decisiones = {};
  envios: EnrollmentBatchRequest[] = [];
  lote: string;
  e!: Entorno;
  filas: FilaAnual[] = [];
  hechas!: ReturnType<typeof aplicadasEn>;
  constructor(readonly hojas: HojaLeida[], readonly u: SessionInput = ADMIN) {
    this.lote = loteDe(hojas, ANIO);
    this.leer();
  }
  leer(elegidas: Record<string, string> = {}) {
    const lista = pedir<EnrollmentListResult>(this.u, 'enrollment.list', { anio: ANIO });
    const estudiantes = fichasParaComparar(lista.students, filasDe('students') as unknown as Rec[]);
    const cursos = filasDe('courses') as unknown as Rec[];
    this.hechas = aplicadasEn(lista.enrollments, this.lote);
    this.e = { anio: ANIO, lote: this.lote, puede: (p) => this.u.role === 'admin' || this.u.perms.includes(p), estudiantes: new Map(estudiantes.map((s) => [s.id, s])), ...matriculasDe(lista.enrollments) };
    const ver = (v?: Map<string, string>) => previsualizarMatricula(this.hojas, ANIO, estudiantes, lista.enrollments, cursos, v).filas;
    const vinculos = new Map<string, string>();
    for (const f of ver()) {
      const d = this.decisiones[claveGuardada(f)];
      const s = elegidas[String(f.fila)] ?? d?.pasos.find((p) => p.ok)?.ok?.student_id ?? (d?.student_id || propias(f, this.hechas)?.student_id);
      if (s) vinculos.set(claveFila(f), s);
    }
    this.filas = ver(vinculos);
  }
  f(n: number) { return this.filas.find((x) => x.fila === n)!; }
  d(n: number) { const d = this.decisiones[claveGuardada(this.f(n))]; return d && ponerAlDia(d, propias(this.f(n), this.hechas)?.movimientos); }
  estado(n: number) { return estadoDe(this.f(n), this.d(n), !!propias(this.f(n), this.hechas), this.e); }
  trabas(n: number, x: Eleccion) { return problemas(this.f(n), x, this.e, usadasPor(this.filas, this.decisiones, this.f(n))); }
  aprobar(n: number, x: Partial<Eleccion> = {}) {
    if (x.student_id) this.leer({ [String(n)]: x.student_id });
    const f = this.f(n);
    const y: Eleccion = { tipo: f.student_id ? 'vincular' : 'alta', student_id: f.student_id, campos: f.student_id ? propuestos(f, this.e) : [], fecha: '', ...x };
    expect(this.trabas(n, y)).toEqual([]);
    this.decisiones[claveGuardada(f)] = aprobar(f, y, this.e);
  }
  aprobarTodas() {
    for (const f of this.filas) {
      if (this.estado(f.fila) !== 'por_aprobar') continue;
      const x = aprobableEnGrupo(f, this.e, usadasPor(this.filas, this.decisiones, f));
      if (x) this.decisiones[claveGuardada(f)] = aprobar(f, x, this.e);
    }
  }
  /** `corte(n, enviar)`: qué pasa con el envío `n`; puede enviarlo y perder la respuesta. */
  async aplicar(corte?: (n: number, enviar: () => unknown) => void) {
    const servidor: Servidor = {
      lote: async (b) => {
        this.envios.push(structuredClone(b));
        corte?.(this.envios.length, () => post(this.u, 'enrollment.applyBatch', b));
        return pedir(this.u, 'enrollment.applyBatch', b);
      },
      detalle: async (id) => pedir<EnrollmentDetailResult>(this.u, 'enrollment.get', { id }),
    };
    const listas = this.filas.filter((f) => this.estado(f.fila) === 'lista').map((f) => ({ f, d: this.d(f.fila)! }));
    await aplicar(listas, this.e, servidor, (h) => { for (const { f, d } of h) this.decisiones[claveGuardada(f)] = d; });
    this.leer();
  }
}
const sinRed = () => { throw new ApiError('UPSTREAM_ERROR', 'Sin conexión'); };
const matriculas = () => filasDe('enrollments') as unknown as Enrollment[];
const formularios = () => filasDe('enrollment_forms') as unknown as EnrollmentForm[];

beforeEach(() => {
  env = createSimEnv();
  env.props.set('JWT_SECRET', TEST_SECRET);
  bootstrapService(env, 'API_CORE', ACTIVO);
  env.props.set('ACTIVE_YEAR', String(ACTIVO));
  sembrar('courses', [{ id: 'crs_1a', name: '1° Básico A', status: 'activo' }, { id: 'crs_1b', name: '1° Básico B', status: 'activo' }, { id: 'crs_2a', name: '2° Básico A', status: 'activo' }]);
});

describe('decisiones por fila', () => {
  it('filas repetidas en orden invertido dan la misma decisión y nunca se aprueban en grupo', () => {
    const a = fila(1, { 'N° matrícula': '5' });
    const b = fila(1, { 'N° matrícula': '9', Estado: 'Retirada', 'Fecha retiro': '20/12/2026' });
    const ver = (rows: string[][]) => {
      const m = new Mesa(archivo(rows));
      m.aprobarTodas();
      expect(m.decisiones).toEqual({});
      return new Map(m.filas.map((f) => [f.numero, [m.estado(f.fila), f.conflictos]]));
    };
    expect(ver([a, b])).toEqual(ver([b, a]));
    expect(ver([a, b]).get('5')![0]).toBe('revisar');
    // Una copia idéntica queda representada por la primera en cualquier orden.
    const igual = (rows: string[][]) => new Mesa(archivo(rows)).filas.map((f) => !!f.duplicadaDe);
    expect(igual([fila(1), fila(1)])).toEqual([false, true]);
  });

  it('al elegir una de las repetidas, la otra no puede aplicarse a la misma persona', () => {
    const m = new Mesa(archivo([fila(1, { 'N° matrícula': '5' }), fila(1, { 'N° matrícula': '9' })]));
    m.aprobar(2, { tipo: 'alta' });
    expect(m.trabas(3, { tipo: 'alta', student_id: '', campos: [], fecha: '' })).toEqual(['Otra fila del archivo ya crea a esta persona.']);
  });

  it('detiene homónimos, RUN inválidos, años mezclados y columnas contradictorias', () => {
    sembrar('students', [ficha(1)]);
    const mixto = { name: 'Otra', rows: [['Año', 'Estado', 'Estado de la matrícula', 'RUN', 'Nombres', 'Apellido paterno', 'Nivel'], ['2026', 'Matriculada', '', run(5), 'Nombrez', 'Pruebaz', '1° Básico'], ['2027', 'Matriculada', 'Retirada', run(6), 'Nombrey', 'Pruebay', '1° Básico']] };
    const m = new Mesa([...archivo([fila(1, { RUN: runFormato(run(40)) }), fila(3, { RUN: '5.000.003-X'.replace('X', digitoVerificador('5000003') === '1' ? '2' : '1') })]), mixto]);
    m.aprobarTodas();
    expect(m.decisiones).toEqual({});
    const de = (hoja: string, n: number) => m.filas.find((f) => f.hoja === hoja && f.fila === n)!;
    const estado = (f: FilaAnual) => estadoDe(f, undefined, false, m.e);
    expect([de('Fichas', 2).conflictos, estado(de('Fichas', 2)), de('Fichas', 2).candidatos]).toEqual([['homonimo'], 'revisar', ['stu_1']]);
    expect(estado(de('Fichas', 3))).toBe('revisar');
    expect(problemas(de('Fichas', 3), { tipo: 'alta', student_id: '', campos: [], fecha: '' }, m.e)[0]).toMatch(/RUN no es válido/);
    expect([estado(de('Otra', 2)), estado(de('Otra', 3))]).toEqual(['bloqueada', 'bloqueada']);
    for (const n of [2, 3]) expect(problemas(de('Otra', n), { tipo: 'vincular', student_id: 'stu_1', campos: [], fecha: '' }, m.e)[0]).toMatch(/Corrija el archivo u omita/);
  });

  it('vincula un identificador provisorio solo con decisión humana y conserva el identificador de la ficha', async () => {
    sembrar('students', [ficha(1)]);
    const m = new Mesa(archivo([fila(1, { RUN: ipe(7) })]));
    expect(m.estado(2)).toBe('revisar');
    m.aprobar(2, { tipo: 'vincular', student_id: 'stu_1' });
    expect(m.f(2).advertencias).toContain('run_distinto');
    await m.aplicar();
    expect(m.estado(2)).toBe('aplicada');
    expect(filasDe('students')).toHaveLength(1);
    expect(stu('stu_1').rut_norm).toBe(run(1));
  });

  it('exige el permiso de la acción de cada fila', () => {
    const m = new Mesa(archivo([fila(1), fila(2, { Estado: 'Enviada', 'Fecha envío': '01/12/2026', 'N° matrícula': '', 'Fecha matrícula': '' })]), sesion('usr_imp', 'directivo_utp', ['core.imports', 'core.enrollment_edit']));
    m.aprobarTodas();
    expect([m.estado(2), m.estado(3)]).toEqual(['por_aprobar', 'lista']);
    expect(m.trabas(2, { tipo: 'alta', student_id: '', campos: [], fecha: '' })[0]).toMatch(/no tiene permiso/);
  });

  it('no inventa la fecha que falta', () => {
    const m = new Mesa(archivo([fila(1, { 'Fecha matrícula': '' })]));
    const alta: Eleccion = { tipo: 'alta', student_id: '', campos: [], fecha: '' };
    expect(m.trabas(2, alta)[0]).toMatch(/no trae la fecha/);
    expect(m.trabas(2, { ...alta, fecha: '2027-01-05' })).toEqual([]);
  });
});

describe('aplicación por lotes', () => {
  it('un estado en curso no queda matriculado', async () => {
    const m = new Mesa(archivo([fila(1, { Estado: 'En proceso' }), fila(2, { Estado: 'Enviada', 'Fecha envío': '01/12/2026' }), fila(3)]));
    m.aprobarTodas();
    await m.aplicar();
    expect(matriculas().map((x) => x.status).sort()).toEqual(['enviada', 'matriculada', 'pendiente']);
    expect(matriculas().find((x) => x.status === 'enviada')).toMatchObject({ numero: '', fecha_envio: '2026-12-01' });
  });

  it('interrupción a mitad de lote: reintentar y reanudar sin datos locales da cero altas adicionales', async () => {
    const N = 120;
    const m = new Mesa(archivo(Array.from({ length: N }, (_, i) => fila(i + 1))));
    m.aprobarTodas();
    // El segundo lote llega al servidor, pero su respuesta se pierde; el tercero no sale.
    await expect(m.aplicar((n, enviar) => { if (n === 2) { enviar(); sinRed(); } })).rejects.toThrow('Sin conexión');
    expect(m.envios.map((x) => x.rows.length)).toEqual([50, 50]);
    expect(matriculas()).toHaveLength(100);

    // Otra persona corrige una ficha ya aplicada entre ambos intentos.
    const tocada = filasDe('students').find((s) => s.rut_norm === run(60))!;
    libro().mutate([{ table: 'students', op: 'upsert', id: tocada.id, expectedRev: tocada.rev, data: { ...contenido(tocada), comuna: 'Comuna Corregida' } }], { userId: 'usr_otro' });

    // Reintento inmediato, sin haber vuelto a leer el servidor: las mismas solicitudes.
    await m.aplicar();
    expect(m.envios[2]!.rows.map((r) => r.requestId)).toEqual(m.envios[1]!.rows.map((r) => r.requestId));
    expect(m.envios.every((x) => x.rows.length <= 50)).toBe(true);
    expect([matriculas().length, filasDe('students').length]).toEqual([N, N]);
    expect(stu(tocada.id).comuna).toBe('Comuna Corregida');
    expect(m.filas.every((f) => m.estado(f.fila) === 'aplicada')).toBe(true);
    expect(new Set(matriculas().map((x) => x.numero)).size).toBe(N);
    expect(matriculas().every((x) => x.movimientos.length === 1)).toBe(true);

    // Otro equipo, sin decisiones guardadas: el lote y la fila anotados en el servidor bastan para reconocerlo.
    const otro = new Mesa(m.hojas);
    expect(otro.filas.every((f) => otro.estado(f.fila) === 'aplicada')).toBe(true);
    otro.aprobarTodas();
    await otro.aplicar();
    expect(otro.envios).toEqual([]);
    expect(matriculas()).toHaveLength(N);
  });

  it('409 por corrección ajena: se ve en su fila, no detiene a las demás y no sobrescribe', async () => {
    sembrar('students', [ficha(1, { direccion: 'Calle Uno 1' }), ficha(2, { direccion: 'Calle Dos 2' })]);
    const m = new Mesa(archivo([fila(1, { Dirección: 'Calle Archivo 9' }), fila(2, { Dirección: 'Calle Archivo 8' })]));
    for (const n of [2, 3]) m.aprobar(n, { campos: ['direccion'] });
    const s = stu('stu_1');
    libro().mutate([{ table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data: { ...contenido(s), direccion: 'Calle Corregida 3' } }], { userId: 'usr_otro' });
    await m.aplicar();
    expect([m.estado(2), m.d(2)!.error?.code, m.estado(3)]).toEqual(['cambio', 'CONFLICT', 'aplicada']);
    expect([stu('stu_1').direccion, stu('stu_2').direccion]).toEqual(['Calle Corregida 3', 'Calle Archivo 8']);
    expect(matriculas()).toHaveLength(1);
    // Reintentar sin volver a aprobar no envía nada.
    await m.aplicar();
    expect(m.envios).toHaveLength(1);
    m.aprobar(2);
    await m.aplicar();
    expect([m.estado(2), stu('stu_1').direccion, matriculas().length]).toEqual(['aplicada', 'Calle Corregida 3', 2]);
  });

  it('si se cortó entre corregir y cambiar de curso, otro equipo no la da por aplicada', async () => {
    sembrar('students', [ficha(1)]);
    const m0 = new Mesa(archivo([fila(1)]));
    m0.aprobarTodas();
    await m0.aplicar();
    const hoja = archivo([fila(1, { Letra: 'B', Dirección: 'Calle Nueva 7' })]);
    const m = new Mesa(hoja);
    m.aprobar(2, { campos: ['direccion', 'course_id'] });
    const { pasos } = m.d(2)!;
    expect(pasos.map((p) => p.accion)).toEqual(['corregir', 'asignar']);
    await m.aplicar((n) => { if (n === 2) throw new Error('sin red'); }).catch(() => {});
    expect([stu('stu_1').direccion, matriculas()[0]!.course_id]).toEqual(['Calle Nueva 7', 'crs_1a']);
    expect(new Mesa(hoja).estado(2)).toBe('revisar');
  });

  it('una corrección ajena después de aprobar también se detecta al reanudar, antes de enviar', () => {
    sembrar('students', [ficha(1)]);
    const m = new Mesa(archivo([fila(1)]));
    m.aprobar(2);
    const s = stu('stu_1');
    libro().mutate([{ table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data: { ...contenido(s), comuna: 'Otra' } }], { userId: 'usr_otro' });
    m.leer();
    expect(m.estado(2)).toBe('cambio');
  });

  it('una celda vacía no borra: ni la fecha de ingreso histórica, ni contactos, ni datos de la matrícula', async () => {
    const contacto = { titular: { nombre: 'Persona Ficticia', telefono: '900000001', email: 'persona@example.cl' }, suplente: { nombre: 'Otra Ficticia' } };
    sembrar('students', [ficha(1, { direccion: 'Calle Uno 1', contacto, matricula: { fecha_ingreso: '2019-03-05', vive_con: 'Madre' } })]);
    const m = new Mesa(archivo([fila(1, { 'Teléfono apoderado': '900000002' })]));
    const vacios = m.f(2).diferencias.filter((x) => x.origen_vacio);
    expect(vacios.map((x) => x.campo)).toEqual(expect.arrayContaining(['direccion', 'matricula.fecha_ingreso', 'matricula.vive_con']));
    expect(vacios.every((x) => impedimento(x, m.f(2), undefined))).toBe(true);
    // Aunque alguien lograra marcarlas todas, lo vacío no viaja.
    m.aprobar(2, { campos: m.f(2).diferencias.map((x) => x.campo) });
    await m.aplicar();
    const enviado = m.envios[0]!.rows[0]!;
    expect(enviado).not.toHaveProperty('fecha_ingreso');
    const { origen: _o, ...cuerpo } = enviado;
    expect(JSON.stringify(cuerpo)).not.toMatch(/:""|:null/);
    expect(stu('stu_1')).toMatchObject({ direccion: 'Calle Uno 1', matricula: { fecha_ingreso: '2019-03-05' }, contacto: { titular: { nombre: 'Persona Ficticia', telefono: '900000002', email: 'persona@example.cl' }, suplente: { nombre: 'Otra Ficticia' } } });
    expect(formularios()[0]!.datos).toMatchObject({ vive_con: 'Madre', apoderado_titular: { telefono: '900000002', correo: 'persona@example.cl' } });

    // Segundo archivo sobre la matrícula ya creada, con más celdas vacías.
    const m2 = new Mesa(archivo([fila(1, { Letra: 'B', 'Nivel 2027': '1° Básico', 'N° matrícula': '', 'Fecha matrícula': '' })]));
    m2.aprobar(2, { campos: ['course_id'] });
    await m2.aplicar();
    expect(matriculas()[0]).toMatchObject({ course_id: 'crs_1b', numero: '101', fecha_matricula: '2026-12-15' });
    expect(stu('stu_1').matricula).toMatchObject({ fecha_ingreso: '2019-03-05' });
  });

  it('un ingreso del año nuevo en quien ya tiene curso no se aprueba en grupo: sigue siendo de su curso anterior', async () => {
    sembrar('students', [ficha(1), ficha(2, { matricula: { fecha_ingreso: '2020-03-01' } }), ficha(3), ficha(4)]);
    const sube = { 'Nivel 2027': '2° Básico', 'Fecha ingreso': '03/03/2027' };
    const mesa = new Mesa(archivo([fila(1, sube), fila(2, sube), fila(3, { ...sube, 'Fecha ingreso': '' }), fila(4, sube)]));
    expect([2, 3, 4, 5].map((n) => ingresoDudoso(mesa.f(n), mesa.e))).toEqual([true, true, false, true]);
    // A una la marca una persona: es la única que entra como nueva, y la activación lo avisa.
    mesa.aprobar(5, { campos: ['matricula.fecha_ingreso'] });
    mesa.aprobarTodas();
    await mesa.aplicar();
    expect([2, 3, 4, 5].map((n) => mesa.estado(n))).toEqual(Array(4).fill('aplicada'));
    env.props.set('ACTIVE_YEAR', String(ANIO));
    expect(pedir(ADMIN, 'enrollment.activateYear', { anio: ANIO, dryRun: true })).toMatchObject({ activated: 4, porConfirmar: [], nuevosConCurso: ['stu_4'] });
    pedir(ADMIN, 'enrollment.activateYear', { anio: ANIO });
    for (const id of ['stu_1', 'stu_2', 'stu_3']) expect(stu(id), id).toMatchObject({ course_id: 'crs_2a', paso_curso: { desde: 'crs_1a', accion: 'promueve' }, historial_cursos: [{ anio: ACTIVO, curso: 'crs_1a', situacion: 'promovido' }] });
    expect(stu('stu_4')).toMatchObject({ paso_curso: { accion: 'nuevo' } });
  });

  it.each([
    ['reincorporación', 'retirar', { 'Fecha retiro': '10/04/2027', 'Fecha reincorporación': '20/05/2027' }],
    ['sigue retirado', 'retirar', { Estado: 'Retirada', 'Fecha retiro': '10/04/2027' }],
    ['anulada', 'anular', {}],
  ] as const)('ingreso del año nuevo tras retirar o anular en el año activo (%s): tampoco se marca solo', async (_, accion, cambio) => {
    sembrar('students', [ficha(1)]);
    const sube: Celdas = { 'Nivel 2027': '2° Básico', 'Fecha ingreso': '03/03/2027' };
    const m0 = new Mesa(archivo([fila(1, sube)]));
    m0.aprobarTodas();
    await m0.aplicar();
    env.props.set('ACTIVE_YEAR', String(ANIO));
    pedir(ADMIN, 'enrollment.activateYear', { anio: ANIO });
    const m = matriculas()[0]!;
    pedir(ADMIN, 'enrollment.save', { requestId: 'sale-1', accion, anio: ANIO, id: m.id, student_id: 'stu_1', expectedRev: m.rev, expectedStudentRev: stu('stu_1').rev, motivo: 'Motivo', ...(accion === 'retirar' ? { fecha: '2027-04-10' } : {}) });
    expect(stu('stu_1').course_id).toBe('');
    const mesa = new Mesa(archivo([fila(1, { ...sube, ...cambio })]));
    expect(ingresoDudoso(mesa.f(2), mesa.e)).toBe(true);
    expect(propuestos(mesa.f(2), mesa.e).filter((c) => c.endsWith('fecha_ingreso'))).toEqual([]);
    if (!('Estado' in cambio)) {
      mesa.aprobar(2);
      await mesa.aplicar();
      expect(stu('stu_1')).toMatchObject({ status: 'activo', course_id: 'crs_2a' });
    }
    expect(stu('stu_1')).toMatchObject({ paso_curso: { desde: 'crs_1a', accion: 'promueve' }, historial_cursos: [{ anio: ACTIVO, curso: 'crs_1a', situacion: 'promovido' }] });
  });

  it('una matrícula anulada después no figura aplicada y se puede volver a aprobar', async () => {
    sembrar('students', [ficha(1)]);
    const mesa = new Mesa(archivo([fila(1)]));
    mesa.aprobarTodas();
    await mesa.aplicar();
    const m = matriculas()[0]!;
    pedir(ADMIN, 'enrollment.save', { requestId: 'anula-1', accion: 'anular', anio: ANIO, id: m.id, student_id: 'stu_1', expectedRev: m.rev, expectedStudentRev: stu('stu_1').rev, motivo: 'Error' });
    mesa.leer();
    expect(mesa.estado(2)).toBe('revisar');
    mesa.decisiones = {};
    mesa.leer();
    expect(mesa.estado(2)).toBe('revisar');
    mesa.aprobarTodas();
    expect(mesa.decisiones).toEqual({});
    mesa.aprobar(2);
    expect(mesa.estado(2)).toBe('lista');
    await mesa.aplicar();
    expect(mesa.estado(2)).toBe('aplicada');
    expect(matriculas().filter((x) => x.status === 'matriculada')).toHaveLength(1);
  });

  it('corregir datos y cambiar de curso son dos pasos que se reanudan tras un corte', async () => {
    const m0 = new Mesa(archivo([fila(1, { 'Vive con': 'Madre' })]));
    m0.aprobarTodas();
    await m0.aplicar();
    const m = new Mesa(archivo([fila(1, { Letra: 'B', Dirección: 'Calle Nueva 4' })]));
    m.aprobar(2, { campos: ['direccion', 'course_id'] });
    expect(m.d(2)!.pasos.map((p) => p.accion)).toEqual(['corregir', 'asignar']);
    await expect(m.aplicar((n) => { if (n === 2) sinRed(); })).rejects.toThrow();
    m.leer();
    expect(m.estado(2)).toBe('lista');
    await m.aplicar();
    expect(m.estado(2)).toBe('aplicada');
    expect(matriculas()).toHaveLength(1);
    expect(matriculas()[0]!.movimientos.map((x) => x.accion)).toEqual(['formalizar', 'corregir', 'asignar']);
    expect(matriculas()[0]!.course_id).toBe('crs_1b');
    // La versión nueva de la declaración conserva lo que el segundo archivo no traía.
    expect(formularios().sort((a, b) => a.version - b.version).at(-1)!.datos).toMatchObject({ vive_con: 'Madre', domicilio: { direccion: 'Calle Nueva 4' } });
  });

  it('retira y reincorpora solo con aprobación individual', async () => {
    const m0 = new Mesa(archivo([fila(1)]));
    m0.aprobarTodas();
    await m0.aplicar();
    const m = new Mesa(archivo([fila(1, { Estado: 'Retirada', 'Fecha retiro': '20/12/2026' })]));
    m.aprobarTodas();
    expect(m.decisiones).toEqual({});
    m.aprobar(2);
    await m.aplicar();
    expect(matriculas()[0]).toMatchObject({ status: 'retirada', fecha_retiro: '2026-12-20' });
    const r = new Mesa(archivo([fila(1, { 'Fecha retiro': '20/12/2026', 'Fecha reincorporación': '28/12/2026' })]));
    r.aprobar(2);
    await r.aplicar();
    expect(matriculas()[0]).toMatchObject({ status: 'matriculada', numero: '101', fecha_reincorporacion: '2026-12-28' });
  });

  it('completa una prematrícula ya registrada sin crear otra', async () => {
    const m0 = new Mesa(archivo([fila(1, { Estado: 'Enviada', 'Fecha envío': '01/12/2026', 'N° matrícula': '', 'Fecha matrícula': '' })]));
    m0.aprobarTodas();
    await m0.aplicar();
    const m = new Mesa(archivo([fila(1)]));
    expect(m.f(2).resultado).toBe('actualizacion');
    m.aprobarTodas();
    await m.aplicar();
    expect(matriculas()).toHaveLength(1);
    expect(matriculas()[0]).toMatchObject({ status: 'matriculada', numero: '101', fecha_envio: '2026-12-01' });
    expect(filasDe('students')[0]).toMatchObject({ status: 'prematricula' });
  });
});

describe('salud, reporte y avance guardado', () => {
  it('los datos de salud no salen del archivo: ni a la solicitud, ni a la declaración, ni al reporte, ni al equipo', async () => {
    const m = new Mesa(archivo([fila(1, { Dirección: 'Calle Ficticia 1', Alergias: 'ClinicoFicticio', Observaciones: 'NotaFicticia' })]));
    m.aprobarTodas();
    await m.aplicar();
    const csv = reporte(m.filas.map((f) => ({ f, d: m.d(f.fila), estado: m.estado(f.fila), hechos: [] })), m.lote);
    for (const x of [m.envios, matriculas(), formularios(), filasDe('students'), filasDe('student_health'), m.decisiones, csv]) expect(JSON.stringify(x)).not.toMatch(/ClinicoFicticio|NotaFicticia|alergias/i);
    expect(csv).toContain('Enfermería: el archivo trae datos de salud');
    expect(formularios()).toHaveLength(1);
  });

  it('el reporte traza cada fila, neutraliza fórmulas y no repite identidades', async () => {
    const m = new Mesa(archivo([fila(1, { Dirección: 'Calle Ficticia 1' }), fila(1, { Dirección: 'Calle Ficticia 1' }), fila(2, { Estado: '=CMD()' })], '  =HYPERLINK("x")'));
    m.aprobarTodas();
    await m.aplicar();
    const csv = reporte(m.filas.map((f) => ({ f, d: m.d(f.fila), estado: m.estado(f.fila), hechos: propias(f, m.hechas)?.movimientos ?? [] })), m.lote);
    const lineas = csv.trim().split('\r\n');
    expect(lineas).toHaveLength(4);
    expect(lineas[1]).toMatch(/Aplicada;Ficha nueva;Se formaliza;matriculada;101;enr_/);
    expect(lineas[2]).toContain('No se incorpora');
    expect(lineas[3]).toContain(";'=CMD();Corregir en el archivo");
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).not.toMatch(/;=|;"=/);
    for (const x of [nombres(1).nombres, run(1), 'Calle Ficticia']) expect(csv).not.toContain(x);
  });

  it('lo guardado para reanudar no identifica a nadie, es por usuario y se borra al salir', async () => {
    const kv = new MemoryStore();
    const salidas: (() => void)[] = [];
    const g = crearGuardado(() => kv, (fn) => salidas.push(fn));
    const m = new Mesa(archivo([fila(1, { Dirección: 'Calle Ficticia 1' })], 'Hoja de Nombreb'));
    m.aprobarTodas();
    await g.guardar('usr_admin', m.lote, ANIO, m.decisiones, g.sesion());
    const crudo = JSON.stringify(await kv.get('conciliacion-matricula'));
    for (const x of [run(1), runFormato(run(1)), nombres(1).nombres, 'Ficticia', 'Nombreb']) expect(crudo).not.toContain(x);
    const nueva = crearGuardado(() => kv, () => {});
    expect((await nueva.lotes('usr_admin'))[m.lote]!.decisiones).toEqual(m.decisiones);
    expect(await crearGuardado(() => kv, () => {}).lotes('usr_otro')).toEqual({});

    const mia = g.sesion();
    salidas.forEach((fn) => fn());
    await g.guardar('usr_admin', m.lote, ANIO, m.decisiones, mia);
    expect(kv.size).toBe(0);
  });

  it('el lote y las solicitudes dependen del contenido, no del momento', () => {
    const hojas = archivo([fila(1)]);
    expect(loteDe(structuredClone(hojas), ANIO)).toBe(loteDe(hojas, ANIO));
    expect(loteDe(hojas, ANIO + 1)).not.toBe(loteDe(hojas, ANIO));
    const ids = [1, 2].map(() => { const m = new Mesa(hojas); m.aprobar(2); return m.d(2)!.pasos[0]!.requestId; });
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).toMatch(/^[a-zA-Z0-9_-]{1,80}$/);
  });
});

describe('carga antigua de datos de matrícula', () => {
  it('aparta la fecha de ingreso de quien tiene matrícula anual y el resto del lote se guarda', () => {
    sembrar('students', [ficha(1, { matricula: { fecha_ingreso: '2020-03-01' } }), ficha(2), ficha(3, { matricula: { enrollment_id: 'enr_x', fecha_ingreso: '2021-03-01' } })]);
    pedir(SECRETARIA, 'enrollment.save', { requestId: 'previa-1', expectedRev: 0, expectedStudentRev: stu('stu_1').rev, anio: ACTIVO, accion: 'guardar', student_id: 'stu_1', nivel: '1° Básico' });
    const hojas = [{ name: 'x', rows: [['RUN', 'Nombres', 'Apellido paterno', 'Dirección', 'Fecha de ingreso'], ...[1, 2, 3].map((n) => [run(n), nombres(n).nombres, nombres(n).apellido_paterno, `Calle ${letras(n)}`, '2022-03-01'])] }];
    const students = filasDe('students') as unknown as Rec[];
    const c = compararMatricula(leerMatricula(hojas, []).filas, students);
    const ops = (cambios: typeof c.cambios) => cambios.map((x) => ({ table: 'students', op: 'upsert', id: x.s.id, expectedRev: x.s.rev, data: aplicarCambios(contenido(x.s), x.cambios) }));
    expect((post(UTP, 'mutate', { ops: ops(c.cambios) }) as ApiFailure).error.code).toBe('FORBIDDEN');

    const a = apartarProtegidos(c, conMatriculaAnual(students, filasDe('enrollments') as unknown as Rec[], ACTIVO));
    expect(a.apartados.map((x) => [x.s.id, x.cambios.map((k) => k.ruta)])).toEqual([['stu_1', ['matricula.fecha_ingreso']], ['stu_3', ['matricula.fecha_ingreso']]]);
    expect(post(UTP, 'mutate', { ops: ops(a.cambios) }).ok).toBe(true);
    expect([1, 2, 3].map((n) => [stu(`stu_${n}`).direccion, (stu(`stu_${n}`).matricula as Record<string, unknown>).fecha_ingreso])).toEqual([['Calle b', '2020-03-01'], ['Calle c', '2022-03-01'], ['Calle d', '2021-03-01']]);
    // Si no se puede saber quién tiene matrícula anual, se aparta a todos.
    expect(conMatriculaAnual(students, null, ACTIVO).size).toBe(3);
  });
});
