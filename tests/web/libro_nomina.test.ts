/**
 * Nómina anual en Libro (V3.1 Ronda 3B): API_CORE y API_LIBRO reales sobre el simulador, cada uno con su caché, y el
 * criterio de listas de la interfaz. Datos 100 % ficticios.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { opsTodosPresentes } from '../../apps/web/src/lib/libroAsistencia';
import { estudiantesDelCurso } from '../../apps/web/src/lib/libroConsejo';
import { opsAsistencia } from '../../apps/web/src/lib/libroRegistro';
import { sinReportes } from '../../apps/web/src/lib/libroSinReportes';
import { cursosDeOrigen, estudiantesDe } from '../../apps/web/src/lib/libroTraspaso';
import { cursoDelAnio, cursoEnAnio, enNomina, fueraDeNomina, vigenteDesde } from '../../apps/web/src/lib/pasoCurso';
import type { Rec } from '../../apps/web/src/lib/sync';
import type { EnrollmentResult } from '../../backends/shared/enrollment';
import type { SessionInput } from '../../backends/shared/jwt_auth';
import type { ApiSuccess } from '../../backends/shared/router';
import { HeadlessBook } from '../../backends/shared/sheets_engine';
import { cliente, code, rev, sesion } from '../unit/apoyo';
import { bootstrapService, createServiceEnvs, type SimEnv } from '../unit/simulator';

const ANIO = 2027;
const SEC = sesion('usr_sec', 'secretaria');
const INSP = sesion('usr_insp', 'paradocente');
const UTP = sesion('usr_utp', 'directivo_utp');
const ADMIN = sesion('usr_admin', 'admin');
const DOC_A = sesion('usr_doc_a', 'docente', ['crs_1a']);
const DOC_B = sesion('usr_doc_b', 'docente', ['crs_1b']);
/** Reemplazante: `auth` ya le entregó en el JWT los cursos del titular de 1° A. */
const REEMPLAZO: SessionInput = { ...sesion('usr_reem', 'docente', ['crs_1a']), replacesUserId: 'usr_doc_a' };

let envs: Record<'API_CORE' | 'API_LIBRO' | 'API_MATERIAL', SimEnv>;
let core: ReturnType<typeof cliente>;
let libro: ReturnType<typeof cliente>;
let n = 0;

const sembrar = (table: string, filas: Record<string, unknown>[]) =>
  new HeadlessBook(envs.API_CORE.schema.books.DB_CORE!, envs.API_CORE.props.get('DB_CORE_ID')!, envs.API_CORE, envs.API_CORE.schema.engine).mutate(
    filas.map((r) => ({ table, op: 'upsert' as const, id: r.id as string, expectedRev: 0, data: r })),
    { userId: 'usr_semilla' },
  );
const fichas = (u: SessionInput = UTP) => core.sync(u, 'students').filas as unknown as Rec[];
const ficha = (id: string) => fichas().find((s) => s.id === id)!;
const lista = (curso: string, year = ANIO, u: SessionInput = UTP, activo = ANIO) => estudiantesDelCurso(fichas(u), curso, year, activo).map((s) => s.id).sort();
const matricula = (accion: string, extra: Record<string, unknown>, previa?: EnrollmentResult): EnrollmentResult => {
  const student = extra.student_id as string | undefined;
  const r = core.post(INSP, 'enrollment.save', {
    requestId: `nomina-${++n}`,
    anio: ANIO,
    accion,
    expectedRev: previa?.rev ?? 0,
    ...(previa ? { id: previa.id } : {}),
    expectedStudentRev: student ? (previa?.studentRev ?? ficha(student).rev) : 0,
    ...extra,
  });
  if (code(r) !== 'OK') throw new Error(JSON.stringify(r));
  return (r as ApiSuccess).data as EnrollmentResult;
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const evento = (student_id: string, course_id: string, extra: Record<string, unknown> = {}) => ({ student_id, course_id, date: '2027-05-10', area: 'docente', kind: 'anotacion', summary: 'Registro ficticio', details: { polaridad: 'positiva' }, ...extra });

beforeEach(() => {
  envs = createServiceEnvs(ANIO, Date.parse('2027-05-10T10:00:00-04:00'));
  for (const s of ['API_CORE', 'API_LIBRO'] as const) {
    bootstrapService(envs[s], s, ANIO - 1);
    envs[s].props.set('ACTIVE_YEAR', String(ANIO));
  }
  envs.API_LIBRO.props.set('DB_CORE_ID', envs.API_CORE.props.get('DB_CORE_ID')!);
  envs.API_LIBRO.props.set('LIBRO_EVIDENCIAS_FOLDER_ID', 'carpeta_ficticia_0001');
  core = cliente(envs.API_CORE, 'API_CORE');
  libro = cliente(envs.API_LIBRO, 'API_LIBRO', { nomina: true });
  sembrar('courses', [
    { id: 'crs_1a', name: '1° Básico A', status: 'activo' },
    { id: 'crs_1b', name: '1° Básico B', status: 'activo' },
    { id: 'crs_2a', name: '2° Básico A', status: 'activo' },
  ]);
  sembrar('students', [
    { id: 'stu_ana', rut: 'rut-ficticio-01', rut_norm: 'ficticio01', nombres: 'Ana', apellido_paterno: 'Ficticia', course_id: 'crs_1a', status: 'activo' },
    { id: 'stu_beto', rut: 'rut-ficticio-02', rut_norm: 'ficticio02', nombres: 'Beto', apellido_paterno: 'Ficticio', course_id: 'crs_1b', status: 'activo' },
  ]);
});

describe('criterio común de nómina', () => {
  const rec = (d: Record<string, unknown>): Rec => ({ id: 'stu_x', rev: 1, course_id: 'crs_1a', status: 'activo', ...d });
  it.each([
    ['con curso y sin marcas (datos heredados)', {}, ''],
    ['matrícula del año', { matricula: { anio: 2027 } }, ''],
    ['paso de curso del año', { promoted_year: 2027, matricula: { anio: 2026 } }, ''],
    ['sin letra', { course_id: '', matricula: { anio: 2027 } }, 'Sin curso'],
    ['prematrícula', { course_id: '', status: 'prematricula' }, 'Prematrícula'],
    ['retirado', { course_id: '', status: 'retirado' }, 'Retirado'],
    ['retirado que conserva el curso', { status: 'retirado' }, 'Retirado'],
    ['egresado', { course_id: '', status: 'egresado' }, 'Egresado'],
    ['continuidad sin confirmar', { promoted_year: 2026 }, 'Matrícula por confirmar'],
  ])('%s', (_, d, motivo) => {
    const s = rec(d);
    expect(fueraDeNomina(s, 2027)).toBe(motivo);
    expect(enNomina(s, 2027)).toBe(motivo === '');
    expect(estudiantesDelCurso([s], 'crs_1a', 2027, 2027)).toHaveLength(motivo ? 0 : 1);
  });

  it('formalizado en el año activo antes de activar el año: en el anterior sigue en su curso de entonces', () => {
    const s = rec({ course_id: 'crs_2a', matricula: { anio: 2027, curso_previo: 'crs_1a' } });
    expect([cursoEnAnio(s, 2026, 2027), cursoEnAnio(s, 2027, 2027), cursoEnAnio(s, 2025, 2027)]).toEqual(['crs_1a', 'crs_2a', '']);
    expect(cursoDelAnio(s, 2026, 2027, new Map(), [])).toBe('crs_1a');
    for (const f of [estudiantesDe, estudiantesDelCurso]) expect([f([s], 'crs_1a', 2026, 2027).length, f([s], 'crs_2a', 2026, 2027).length]).toEqual([1, 0]);
    expect(cursosDeOrigen([s], 'crs_2a', 2026, new Map()).map((o) => o.courseId)).toEqual(['crs_1a']);
    // Sin prueba de 2026, el curso previo es solo un candidato: no lo pone en esa nómina ni como procedencia.
    const dudoso = rec({ course_id: 'crs_1b', matricula: { anio: 2027, curso_previo: 'crs_1a', curso_previo_dudoso: true } });
    expect([cursoEnAnio(dudoso, 2026, 2027), cursoEnAnio(dudoso, 2027, 2027)]).toEqual(['', 'crs_1b']);
    expect(estudiantesDelCurso([dudoso], 'crs_1a', 2026, 2027)).toEqual([]);
    expect(cursosDeOrigen([dudoso], 'crs_1b', 2026, new Map()).filter((o) => o.courseId === 'crs_1a')).toEqual([]);
    // Quien ya se había retirado en 2026 no terminó ese año en el curso.
    expect(estudiantesDelCurso([rec({ course_id: 'crs_2a', matricula: { anio: 2027, curso_previo: 'crs_1a', origen: { anio: 2027, status: 'retirado', fecha_retiro: '2026-08-01' } } })], 'crs_1a', 2026, 2027)).toEqual([]);
    const historial_cursos = [{ anio: 2026, curso: 'crs_1a', situacion: 'retirado' }];
    const con = (x: object) => estudiantesDelCurso([rec({ course_id: 'crs_2a', promoted_year: 2027, historial_cursos, ...x })], 'crs_1a', 2026, 2027).length;
    expect(con({ paso_curso: { anio: 2027, desde: 'crs_1a', estado: 'retirado', accion: 'retira' } })).toBe(0);
    // Terminó 2026 y no continúa, o se fue en enero: sí lo cursó completo.
    expect(con({ paso_curso: { anio: 2027, desde: 'crs_1a', estado: 'activo', accion: 'retira' } })).toBe(1);
    expect(con({ matricula: { anio: 2027, origen: { anio: 2027, status: 'retirado', fecha_retiro: '2027-01-10' } } })).toBe(1);
    // Pasó de curso antes de matricularse: la fecha que vale es la de entonces, no la que dejó (o borró) la matrícula.
    const pasado = (fecha: string, matricula = {}) => con({ paso_curso: { anio: 2027, desde: 'crs_1a', estado: 'retirado', accion: 'retira' }, matricula: { anio: 2027, ...matricula, origen: { anio: 2027, status: 'retirado', fecha_retiro: fecha, pasado: true } } });
    expect([pasado('2027-01-10'), pasado('2026-08-01', { fecha_retiro: '2027-04-10' })]).toEqual([1, 0]);
    // Una persona corrigió cómo terminó: manda sobre la ficha de antes.
    expect(con({ historial_cursos: [{ anio: 2026, curso: 'crs_1a', situacion: 'promovido' }], matricula: { anio: 2027, origen: { anio: 2027, status: 'retirado', fecha_retiro: '2026-08-01' } } })).toBe(1);
  });
});

describe('cambio de paralelo', () => {
  it('el docente anterior (y su reemplazo) pierde el acceso vigente, el nuevo ve una sola inscripción y el historial conserva el curso de origen', () => {
    const alta = matricula('formalizar', { student_id: 'stu_ana', nivel: '1° Básico', course_id: 'crs_1a', fecha: '2027-03-01' });
    for (const [i, u] of [DOC_A, REEMPLAZO].entries()) expect(code(libro.guardar(u, 'student_events', `sev_antes${i}`, 0, evento('stu_ana', 'crs_1a')))).toBe('OK');
    const acuerdo = { scope_type: 'student', scope_id: 'stu_ana', course_id: 'crs_1a', event_id: 'sev_antes0', text: 'Acuerdo ficticio', status: 'pendiente', due_date: '2027-06-01' };
    const ag = libro.guardar(DOC_A, 'agreements', 'agr_ana', 0, acuerdo);
    expect(code(ag)).toBe('OK');
    const revCore = core.sync(DOC_A, 'students').rev;

    matricula('asignar', { student_id: 'stu_ana', course_id: 'crs_1b', motivo: 'Cambio de paralelo ficticio' }, alta);

    // CORE retira la ficha a quienes la tenían y la entrega una vez al curso nuevo.
    for (const u of [DOC_A, REEMPLAZO]) expect(core.sync(u, 'students', revCore).eliminados).toContain('stu_ana');
    expect(lista('crs_1a')).toEqual([]);
    expect(lista('crs_1b', ANIO, DOC_B)).toEqual(['stu_ana', 'stu_beto']);
    expect(code(core.post(DOC_B, 'sync', { tables: ['enrollments'], sinceRev: 0 }))).toBe('FORBIDDEN');

    // API_LIBRO no acepta registros nuevos con el curso anterior, en ninguna tabla de estudiantes ni como adjunto.
    for (const u of [DOC_A, REEMPLAZO]) {
      expect(code(libro.guardar(u, 'student_events', 'sev_despues', 0, evento('stu_ana', 'crs_1a')))).toBe('FORBIDDEN');
      expect(code(libro.guardar(u, 'agreements', 'agr_despues', 0, { ...acuerdo, event_id: '' }))).toBe('FORBIDDEN');
      expect(code(libro.guardar(u, 'evidences', 'ev_despues', 0, { student_ids: ['stu_ana'], scope_type: 'student', scope_id: 'stu_ana', course_id: 'crs_1a', kind: 'otro', title: 'Ficticio' }))).toBe('FORBIDDEN');
      expect(code(libro.post(u, 'files.upload', { id: 'ev_archivo', student_id: 'stu_ana', course_id: 'crs_1a', kind: 'otro', title: 'Ficticio', name: 'nota.pdf', mimeType: 'application/pdf', dataBase64: Buffer.from('%PDF-1.4 ficticio').toString('base64') }))).toBe('FORBIDDEN');
    }
    expect(code(libro.guardar(DOC_B, 'student_events', 'sev_nuevo', 0, evento('stu_ana', 'crs_1b')))).toBe('OK');
    const propio = libro.guardar(DOC_B, 'student_events', 'sev_beto', 0, evento('stu_beto', 'crs_1b'));
    expect(code(propio)).toBe('OK');

    // Lo registrado antes sigue en 1° A: su autor lo ve y cierra su acuerdo; 1° B solo ve lo suyo; UTP, todo.
    const ids = (u: SessionInput, t = 'student_events') => libro.sync(u, t).filas.map((r) => `${r.id}@${r.course_id}`).sort();
    expect(ids(DOC_A)).toEqual(['sev_antes0@crs_1a', 'sev_antes1@crs_1a']);
    expect(ids(DOC_B)).toEqual(['sev_beto@crs_1b', 'sev_nuevo@crs_1b']);
    expect(ids(UTP)).toHaveLength(4);
    expect(code(libro.guardar(DOC_A, 'agreements', 'agr_ana', rev(ag), { ...acuerdo, status: 'cumplido' }))).toBe('OK');
    // Pero no puede pasar un registro suyo de otro estudiante a quien ya no tiene.
    sembrar('students', [{ id: 'stu_caro', nombres: 'Caro', apellido_paterno: 'Ficticia', course_id: 'crs_1a', status: 'activo' }]);
    const deCaro = libro.guardar(DOC_A, 'student_events', 'sev_caro', 0, evento('stu_caro', 'crs_1a'));
    expect(code(deCaro)).toBe('OK');
    expect(code(libro.guardar(DOC_A, 'student_events', 'sev_caro', rev(deCaro), evento('stu_ana', 'crs_1a')))).toBe('FORBIDDEN');
  });

  it('sin DB_CORE_ID no se comprueba, y si DB_CORE no responde el guardado se rechaza', () => {
    const id = envs.API_LIBRO.props.get('DB_CORE_ID')!;
    envs.API_LIBRO.props.set('DB_CORE_ID', 'libro_que_no_existe');
    expect(code(libro.guardar(DOC_A, 'student_events', 'sev_1', 0, evento('stu_ana', 'crs_1a')))).toBe('UPSTREAM_ERROR');
    envs.API_LIBRO.props.set('DB_CORE_ID', '');
    expect(code(libro.guardar(DOC_A, 'student_events', 'sev_1', 0, evento('stu_beto', 'crs_1a')))).toBe('OK');
    envs.API_LIBRO.props.set('DB_CORE_ID', id);
    expect(code(libro.guardar(DOC_A, 'student_events', 'sev_2', 0, evento('stu_beto', 'crs_1a')))).toBe('FORBIDDEN');
    expect(code(libro.guardar(DOC_A, 'student_events', 'sev_3', 0, evento('stu_inexistente', 'crs_1a')))).toBe('FORBIDDEN');
  });

  it('la asistencia del mes del cambio continúa en el mismo registro, sin choque', () => {
    const alta = matricula('formalizar', { student_id: 'stu_ana', nivel: '1° Básico', course_id: 'crs_1a', fecha: '2027-03-01' });
    const marcar = (fecha: string) => {
      const regs = libro.sync(UTP, 'attendance').filas as unknown as Rec[];
      return libro.post(UTP, 'mutate', { ops: opsAsistencia(regs, fecha, [{ id: 'stu_ana', courseId: str(ficha('stu_ana').course_id) }], 'A') });
    };
    expect(code(marcar('2027-05-04'))).toBe('OK');
    matricula('asignar', { student_id: 'stu_ana', course_id: 'crs_1b', motivo: 'Cambio ficticio' }, alta);
    expect(code(marcar('2027-05-06'))).toBe('OK');
    const filas = libro.sync(UTP, 'attendance').filas;
    expect(filas).toHaveLength(1);
    expect(Object.keys(filas[0]!.days as object).sort()).toEqual(['04', '06']);
  });
});

describe('altas, prematrículas y retiros', () => {
  it('un alta nueva de 2027 aparece una sola vez en 2027 y nunca en 2026; sin letra no aparece en ninguna lista', () => {
    const nuevo = matricula('formalizar', { nivel: '1° Básico', fecha: '2027-05-03', student: { nombres: 'Nuevo', apellido_paterno: 'Ficticio', rut: 'IPE-FICTICIO-27' } });
    const id = nuevo.student_id;
    expect(fueraDeNomina(ficha(id), ANIO)).toBe('Sin curso');
    for (const c of ['crs_1a', 'crs_1b', 'crs_2a', '']) expect(lista(c)).not.toContain(id);

    matricula('asignar', { student_id: id, course_id: 'crs_1b' }, nuevo);
    expect(['crs_1a', 'crs_1b', 'crs_2a'].flatMap((c) => lista(c)).filter((x) => x === id)).toEqual([id]);
    for (const c of ['crs_1a', 'crs_1b', 'crs_2a']) {
      expect(lista(c, 2026)).not.toContain(id);
      expect(estudiantesDe(fichas(), c, 2026, ANIO).map((s) => s.id)).not.toContain(id);
    }
  });

  it('una prematrícula de 2028 no aparece en 2027', () => {
    const r = core.post(INSP, 'enrollment.save', { requestId: `pre-${++n}`, anio: 2028, accion: 'formalizar', expectedRev: 0, expectedStudentRev: 0, nivel: '1° Básico', course_id: 'crs_1a', fecha: '2027-05-03', student: { nombres: 'Futuro', apellido_paterno: 'Ficticio', rut: 'IPE-FICTICIO-28' } });
    expect(code(r)).toBe('OK');
    const id = ((r as ApiSuccess).data as EnrollmentResult).student_id;
    expect(fueraDeNomina(ficha(id), ANIO)).toBe('Prematrícula');
    expect(lista('crs_1a')).toEqual(['stu_ana']);
  });

  it('retiro y reincorporación: conserva asistencia y notas, y no exige registros durante la ausencia', () => {
    const alta = matricula('formalizar', { student_id: 'stu_ana', nivel: '1° Básico', course_id: 'crs_1a', fecha: '2027-03-01' });
    expect(code(libro.post(UTP, 'mutate', { ops: opsAsistencia([], '2027-04-05', [{ id: 'stu_ana', courseId: str(ficha('stu_ana').course_id) }], 'A') }))).toBe('OK');
    expect(code(libro.guardar(ADMIN, 'grades', 'grd_ana', 0, { student_id: 'stu_ana', course_id: 'crs_1a', period: 'S1', asignaturas: [] }))).toBe('OK');

    const baja = matricula('retirar', { student_id: 'stu_ana', fecha: '2027-04-12', motivo: 'Traslado ficticio' }, alta);
    expect(lista('crs_1a')).toEqual([]);
    expect(code(libro.guardar(DOC_A, 'student_events', 'sev_ret', 0, evento('stu_ana', 'crs_1a')))).toBe('FORBIDDEN');
    // Lo anterior al retiro sigue consultable.
    expect([libro.sync(UTP, 'attendance').filas.length, libro.sync(DOC_A, 'grades').filas.length]).toEqual([1, 1]);

    matricula('reincorporar', { student_id: 'stu_ana', fecha: '2027-05-05', course_id: 'crs_1a' }, baja);
    expect(lista('crs_1a')).toEqual(['stu_ana']);
    const ana = ficha('stu_ana');
    expect(vigenteDesde(ana)).toBe('2027-05-05');
    const regs = libro.sync(UTP, 'attendance').filas as unknown as Rec[];
    // «Nadie faltó» no la marca presente mientras no estuvo.
    const ops = opsTodosPresentes(regs, 'crs_1a', [ana], ['2027-04-20', '2027-05-04', '2027-05-06']);
    expect(ops.map((o) => [o.data!.month, Object.keys(o.data!.days as object)])).toEqual([['2027-05', ['06']]]);
    const faltan = (hasta: string) => sinReportes([{ id: 'crs_1a', rev: 1 }], [ana], [], { desde: '2027-04-15', hasta })[0]!.sinRegistros.length;
    expect([faltan('2027-04-30'), faltan('2027-05-31')]).toEqual([0, 1]);
    expect(code(libro.guardar(DOC_A, 'student_events', 'sev_vuelve', 0, evento('stu_ana', 'crs_1a')))).toBe('OK');
    expect(libro.sync(UTP, 'grades').filas.map((g) => g.id)).toEqual(['grd_ana']);
  });
});

describe('Secretaría e Inspectoría no llegan al contenido pedagógico ni clínico', () => {
  it('API_LIBRO rechaza lectura, escritura, archivos y años cerrados', () => {
    for (const t of ['student_events', 'agreements', 'attendance', 'grades', 'plans', 'evidences', 'cases', 'results']) {
      expect([t, code(libro.post(SEC, 'sync', { tables: [t], sinceRev: 0 }))]).toEqual([t, 'FORBIDDEN']);
    }
    expect(code(libro.guardar(SEC, 'student_events', 'sev_s', 0, evento('stu_ana', 'crs_1a')))).toBe('FORBIDDEN');
    expect(code(libro.guardar(SEC, 'agreements', 'agr_s', 0, { scope_type: 'student', scope_id: 'stu_ana', course_id: 'crs_1a', text: 'x' }))).toBe('FORBIDDEN');
    expect(code(libro.post(SEC, 'archive.read', { year: 2026, tables: ['student_events'], scope: { studentId: 'stu_ana' } }))).toBe('FORBIDDEN');
    expect(code(core.post(SEC, 'sync', { tables: ['student_health'], sinceRev: 0 }))).toBe('FORBIDDEN');
  });
  it('gestionar la matrícula no abre a Inspectoría acuerdos, notas, planes ni salud', () => {
    for (const t of ['agreements', 'grades', 'plans', 'evidences', 'results']) expect([t, code(libro.post(INSP, 'sync', { tables: [t], sinceRev: 0 }))]).toEqual([t, 'FORBIDDEN']);
    expect(code(core.post(INSP, 'sync', { tables: ['student_health'], sinceRev: 0 }))).toBe('FORBIDDEN');
  });
});
