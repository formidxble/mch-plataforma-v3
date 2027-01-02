/** Matrícula en pantalla (V3.1 C1–C6): filtros, acciones, `requestId`, solicitudes y documentos. Datos 100 % ficticios. */
import { describe, expect, it } from 'vitest';
import {
  ENROLLMENT_ACTION_PERM,
  ENROLLMENT_ACTIONS,
  ENROLLMENT_PERMS,
  ENROLLMENT_REQUEST_ID_RE,
  ENROLLMENT_STATUSES,
  esTransicionValida,
  type Enrollment,
  type EnrollmentForm,
  type EnrollmentListResult,
  type EnrollmentPerm,
  type EnrollmentStudentRecord,
} from '../../backends/shared/enrollment';
import { ApiClient, ApiError } from '../../apps/web/src/lib/api';
import { navFor } from '../../apps/web/src/lib/nav';
import type { SessionUser } from '../../apps/web/src/lib/session';
import type { Rec } from '../../apps/web/src/lib/sync';
import { compromisos, documentoMatricula, documentosPendientes, DOCUMENTOS_REQUERIDOS } from '../../apps/web/src/modules/secretaria/impresos';
import {
  accionesDisponibles,
  accionesFicha,
  aniosPanel,
  armarSolicitud,
  avisoTitular,
  cambioDeTitular,
  cambiosDeRetiro,
  coincidencias,
  crearGestorEnvio,
  fichaDesde,
  filasPanel,
  fusionarFicha,
  movimientoVacio,
  nuevoRequestId,
  resumenAnio,
  SIN_FILTROS,
  soloLectura,
  vacantesCurso,
  validarFicha,
  validarMovimiento,
  type FichaForm,
  type FiltrosPanel,
} from '../../apps/web/src/modules/secretaria/matricula';

const ANIO = 2027;

const alumno = (n: number, extra: Partial<EnrollmentStudentRecord> = {}): EnrollmentStudentRecord => ({
  id: `stu_${n}`,
  rev: 100 + n,
  rut: `rut-ficticio-0${n}`,
  rut_norm: `ficticio0${n}`,
  nombres: ['Camila Antonia', 'Matías Ignacio', 'Valentina Paz', 'Tomás', 'Josefa', 'Benjamín'][n - 1] ?? 'Persona',
  apellido_paterno: ['Rojas', 'Soto', 'Muñoz', 'Araya', 'Pérez', 'Lagos'][n - 1] ?? 'Ficticio',
  apellido_materno: 'Demo',
  status: 'activo',
  ...extra,
});
const matricula = (n: number, extra: Partial<Enrollment> = {}): Enrollment => ({
  id: `enr_${n}`,
  rev: 200 + n,
  student_id: `stu_${n}`,
  anio: ANIO,
  numero: `${ANIO}-00${n}`,
  nivel: '1° Medio',
  course_id: 'crs_1ma',
  status: 'matriculada',
  fecha_matricula: '2026-12-14',
  movimientos: [],
  ...extra,
});

const DATOS: EnrollmentListResult = {
  students: [
    alumno(1, { rutes_anteriores: ['IPE-2025-0001'] }),
    alumno(2),
    alumno(3, { status: 'prematricula' }),
    alumno(4, { status: 'retirado' }),
    alumno(5, { paso_curso: { anio: ANIO, accion: 'nuevo' } }),
    alumno(6),
  ],
  enrollments: [matricula(1), matricula(2, { course_id: '' }), matricula(3, { status: 'borrador', numero: '', course_id: '' }), matricula(5, { status: 'enviada', numero: '' }), matricula(6, { status: 'anulada' })],
};

const ids = (f: Partial<FiltrosPanel>) => filasPanel(DATOS, { ...SIN_FILTROS, ...f }, ANIO).map((x) => x.student.id).sort();

const persona = (perms: EnrollmentPerm[], role = 'paradocente'): Pick<SessionUser, 'role' | 'perms'> => ({ role, perms });
const SECRETARIA = persona(['core.enrollment_read', 'core.enrollment_edit', 'core.enrollment_formalize', 'core.enrollment_export']);
const ADMIN = persona([], 'admin');

describe('C1 · panel anual', () => {
  it('sin búsqueda muestra solo las matrículas del año', () => {
    expect(ids({})).toEqual(['stu_1', 'stu_2', 'stu_3', 'stu_5', 'stu_6']);
  });

  it('busca en todo el padrón, incluidos retirados sin matrícula y RUN anteriores', () => {
    expect(ids({ q: 'IPE 2025-0001' })).toEqual(['stu_1']);
    expect(ids({ q: 'araya tomas' })).toEqual(['stu_4']);
    expect(ids({ q: 'ficticio04' })).toEqual(['stu_4']);
    expect(ids({ q: '2027-005' })).toEqual([]);
    expect(ids({ q: '2027-001' })).toEqual(['stu_1']);
    expect(ids({ q: 'munoz' })).toEqual(['stu_3']);
  });

  it('filtra por estado, sin letra, pendientes, nuevos y sin matrícula', () => {
    expect(ids({ sinLetra: true })).toEqual(['stu_2']);
    expect(ids({ curso: 'sin' })).toEqual(['stu_2']);
    expect(ids({ pendientes: true })).toEqual(['stu_3', 'stu_5']);
    expect(ids({ nuevos: true })).toEqual(['stu_3', 'stu_5']);
    expect(ids({ estado: 'anulada' })).toEqual(['stu_6']);
    expect(ids({ estado: 'sin_matricula' })).toEqual(['stu_4', 'stu_6']);
    expect(ids({ curso: 'crs_1ma', estado: 'matriculada' })).toEqual(['stu_1']);
    expect(ids({ nivel: '2° Medio' })).toEqual([]);
    expect(resumenAnio(DATOS, ANIO)).toEqual({ matriculadas: 2, pendientes: 2, sinLetra: 1, nuevos: 2, retiradas: 0 });
  });

  it('el año pasado es de solo consulta', () => {
    expect(aniosPanel(ANIO)).toEqual([2026, 2027, 2028]);
    expect([2026, 2027, 2028, 2029].map((a) => soloLectura(a, ANIO))).toEqual([true, false, false, true]);
    expect(accionesDisponibles(ADMIN, matricula(1), ANIO - 1, ANIO)).toEqual([]);
    expect(accionesDisponibles(ADMIN, undefined, ANIO + 1, ANIO)).not.toEqual([]);
  });

  it('cuenta vacantes solo si el curso declara capacidad', () => {
    const curso = (extra: Record<string, unknown>) => ({ id: 'crs_1ma', rev: 1, name: '1° Medio A', ...extra }) as unknown as Rec;
    expect(vacantesCurso(curso({}), DATOS.enrollments, ANIO)).toBeNull();
    expect(vacantesCurso(curso({ capacity: 30 }), DATOS.enrollments, ANIO)).toEqual({ capacidad: 30, ocupadas: 1, libres: 29 });
    expect(vacantesCurso(curso({ cupos: '1' }), DATOS.enrollments, ANIO)?.libres).toBe(0);
    expect(vacantesCurso(curso({ capacidad: 30 }), DATOS.enrollments, ANIO + 1)?.ocupadas).toBe(0);
  });

  it('el menú muestra Matrícula con permiso de lectura y deja las importaciones aparte', () => {
    const rutas = (perms: string[]) => navFor({ id: 'u', email: 'u@example.cl', nombres: 'U', apellidos: 'Demo', role: 'paradocente', perms, courses: [], replacesUserId: null }).map((i) => i.path);
    expect(rutas(['core.enrollment_read'])).toContain('/matricula');
    expect(rutas(['core.enrollment_read'])).not.toContain('/admin/importar');
    expect(rutas(['core.imports'])).toContain('/admin/importar');
    expect(rutas(['core.imports'])).not.toContain('/matricula');
  });
});

describe('acciones disponibles', () => {
  it('es exactamente el cruce de permiso y transición, para cada perfil y estado', () => {
    const perfiles = [SECRETARIA, persona([...ENROLLMENT_PERMS]), persona(['core.enrollment_read']), persona(['core.enrollment_edit']), persona(['core.enrollment_cancel', 'core.enrollment_identity'])];
    for (const u of perfiles) {
      for (const status of [undefined, ...ENROLLMENT_STATUSES]) {
        const esperado = ENROLLMENT_ACTIONS.filter((a) => u.perms.includes(ENROLLMENT_ACTION_PERM[a]) && esTransicionValida(status, a));
        expect(accionesDisponibles(u, status ? { status } : undefined, ANIO, ANIO)).toEqual(esperado);
      }
    }
  });

  it('Inspectoría no anula ni corrige RUN; administración sí', () => {
    const sec = accionesDisponibles(SECRETARIA, { status: 'matriculada' }, ANIO, ANIO);
    expect(sec).toEqual(['corregir', 'asignar', 'retirar']);
    expect(accionesDisponibles(ADMIN, { status: 'matriculada' }, ANIO, ANIO)).toEqual(['corregir', 'asignar', 'retirar', 'anular', 'corregir_run']);
    expect(accionesDisponibles(SECRETARIA, undefined, ANIO, ANIO)).toEqual(['registrar_pendiente', 'guardar', 'enviar', 'formalizar']);
    expect(accionesDisponibles(ADMIN, { status: 'retirada' }, ANIO, ANIO)).toContain('reincorporar');
    expect(accionesDisponibles(ADMIN, { status: 'anulada' }, ANIO, ANIO)).toEqual([]);
    expect(accionesDisponibles(persona(['core.enrollment_read'], 'directivo_utp'), { status: 'borrador' }, ANIO, ANIO)).toEqual([]);
  });

  it('en un borrador no repite «guardar» como «corregir»', () => {
    expect(accionesFicha(accionesDisponibles(SECRETARIA, { status: 'borrador' }, ANIO, ANIO), 'borrador')).toEqual(['guardar', 'enviar', 'formalizar']);
    expect(accionesFicha(accionesDisponibles(SECRETARIA, { status: 'enviada' }, ANIO, ANIO), 'enviada')).toEqual(['guardar', 'formalizar', 'corregir']);
  });
});

/** Alta ficticia completa. */
function altaNueva(): { base: FichaForm; ficha: FichaForm } {
  const base = { ...fichaDesde(), fecha_matricula: '2027-01-05' };
  const ficha: FichaForm = {
    ...base,
    rut: 'rut-ficticio-09',
    nombres: 'Amanda',
    apellido_paterno: 'Vega',
    nivel: '7° Básico',
    titular: { ...base.titular, nombre: 'Carlos Vega Demo', parentesco: 'Padre', telefono: '+56900000003', correo: 'apoderado@example.cl' },
  };
  return { base, ficha };
}

describe('requestId estable', () => {
  const armar = (ficha: FichaForm, base: FichaForm) => armarSolicitud({ accion: 'formalizar', anio: ANIO, ficha, base });

  it('se mantiene ante doble clic y reintento, y se renueva al editar o tras el éxito', () => {
    let n = 0;
    const gestor = crearGestorEnvio(() => `req-${++n}`);
    const { base, ficha } = altaNueva();
    const primero = gestor.idPara(armar(ficha, base));
    expect(gestor.idPara(armar({ ...ficha }, base))).toBe(primero);
    // Recargar revisiones no cambia la intención.
    expect(gestor.idPara({ ...armar(ficha, base), expectedRev: 9, expectedStudentRev: 9 })).toBe(primero);
    const editado = gestor.idPara(armar({ ...ficha, procedencia: 'Escuela Ficticia' }, base));
    expect(editado).not.toBe(primero);
    gestor.confirmar();
    expect(gestor.idPara(armar(ficha, base))).not.toBe(primero);
    expect(nuevoRequestId()).toMatch(ENROLLMENT_REQUEST_ID_RE);
    expect(nuevoRequestId()).not.toBe(nuevoRequestId());
  });

  it('tras un corte de red el reenvío lleva el mismo número', async () => {
    const enviados: string[] = [];
    const api = new ApiClient(
      async (_s, body) => {
        enviados.push((JSON.parse(body) as { payload: { requestId: string } }).payload.requestId);
        if (enviados.length === 1) throw new ApiError('UPSTREAM_ERROR', 'Sin conexión.');
        return JSON.stringify({ ok: true, data: {} });
      },
      () => 'token',
    );
    const gestor = crearGestorEnvio(nuevoRequestId);
    const { base, ficha } = altaNueva();
    const enviar = () => {
      const s = armar(ficha, base);
      return api.call('API_CORE', 'enrollment.save', { ...s, requestId: gestor.idPara(s) });
    };
    await expect(enviar()).rejects.toThrow('Sin conexión.');
    await enviar();
    expect(enviados[1]).toBe(enviados[0]);
  });
});

describe('armado de enrollment.save', () => {
  const student = alumno(1, { contacto: { titular: { nombre: 'Patricia Demo', telefono: '+56900000001', email: 'titular@example.cl' }, otro: 'se conserva' }, direccion: 'Calle Ficticia 1' });

  it('alta nueva: sin id ni student_id, revisiones en cero y RUN incluido', () => {
    const { base, ficha } = altaNueva();
    const req = armarSolicitud({ accion: 'formalizar', anio: ANIO, ficha, base });
    expect(req).toMatchObject({ accion: 'formalizar', expectedRev: 0, expectedStudentRev: 0, nivel: '7° Básico', course_id: '', fecha_matricula: '2027-01-05' });
    expect(req).not.toHaveProperty('id');
    expect(req).not.toHaveProperty('student_id');
    expect(req).not.toHaveProperty('fecha');
    expect(req).not.toHaveProperty('numero');
    expect(req.student).toMatchObject({ rut: 'rut-ficticio-09', nombres: 'Amanda', contacto: { titular: { nombre: 'Carlos Vega Demo', email: 'apoderado@example.cl' } } });
    expect(req.form?.datos).toMatchObject({ apoderado_titular: { nombre: 'Carlos Vega Demo', correo: 'apoderado@example.cl' } });
  });

  it('guardar un estudiante existente no manda RUN ni fecha de matrícula, y conserva el contacto desconocido', () => {
    const base = { ...fichaDesde(student), fecha_matricula: '2027-01-05' };
    const ficha = { ...base, titular: { ...base.titular, telefono: '+56900000009' } };
    const req = armarSolicitud({ accion: 'guardar', anio: ANIO, student, ficha, base });
    expect(req).toMatchObject({ student_id: 'stu_1', expectedStudentRev: 101, expectedRev: 0 });
    expect(req).not.toHaveProperty('fecha_matricula');
    expect(req.student).not.toHaveProperty('rut');
    expect(req.student).not.toHaveProperty('nombres');
    expect(req.student?.contacto).toEqual({ titular: { nombre: 'Patricia Demo', telefono: '+56900000009', email: 'titular@example.cl' }, otro: 'se conserva' });
    expect(req).not.toHaveProperty('course_id');
  });

  it('corregir una matrícula formalizada no toca curso, nivel, número ni RUN', () => {
    const m = matricula(1);
    const base = fichaDesde(student, m);
    const ficha = { ...base, course_id: 'crs_otro', nivel: '2° Medio', numero: '9', rut: 'otro', procedencia: 'Liceo Ficticio' };
    const req = armarSolicitud({ accion: 'corregir', anio: ANIO, matricula: m, student, ficha, base });
    expect(req).toMatchObject({ id: 'enr_1', expectedRev: 201, procedencia: 'Liceo Ficticio' });
    for (const k of ['course_id', 'nivel', 'numero', 'fecha', 'fecha_matricula']) expect(req).not.toHaveProperty(k);
    expect(req.student?.rut).toBeUndefined();
  });

  it('sin cambios no crea otra versión de la declaración; con cambios conserva respaldos y claves ajenas', () => {
    const previo: EnrollmentForm = { id: 'enf_1', rev: 1, enrollment_id: 'enr_1', student_id: 'stu_1', anio: ANIO, version: 1, datos: { apoderado_titular: { nombre: 'Patricia Demo' }, dato_importado: 'x' }, aceptaciones: [], documentos: ['drv_ficticio_01'] };
    const m = matricula(1);
    const base = fichaDesde(student, m, previo);
    expect(armarSolicitud({ accion: 'corregir', anio: ANIO, matricula: m, student, ficha: base, base, formPrevio: previo })).not.toHaveProperty('form');
    const req = armarSolicitud({ accion: 'corregir', anio: ANIO, matricula: m, student, ficha: { ...base, vive_con: 'Madre' }, base, formPrevio: previo });
    expect(req.form).toMatchObject({ documentos: ['drv_ficticio_01'], datos: { dato_importado: 'x', vive_con: 'Madre' } });
  });

  it('cada movimiento lleva solo lo suyo y una sola fecha', () => {
    const m = matricula(1);
    const mov = { ...movimientoVacio('2027-03-10'), course_id: 'crs_1mb', motivo: 'Motivo ficticio', rut: 'rut-ficticio-10' };
    const armar = (accion: 'asignar' | 'retirar' | 'reincorporar' | 'anular' | 'corregir_run', extra: Partial<typeof mov> = {}) =>
      armarSolicitud({ accion, anio: ANIO, matricula: m, student, movimiento: { ...mov, ...extra } });
    const comun = { anio: ANIO, id: 'enr_1', student_id: 'stu_1', expectedRev: 201, expectedStudentRev: 101 };
    expect(armar('asignar', { motivo: '' })).toEqual({ ...comun, accion: 'asignar', course_id: 'crs_1mb' });
    expect(armar('retirar')).toEqual({ ...comun, accion: 'retirar', fecha: '2027-03-10', motivo: 'Motivo ficticio' });
    expect(armar('retirar', { traslado: true }).motivo).toBe('Traslado: Motivo ficticio');
    expect(armar('reincorporar', { motivo: '' })).toEqual({ ...comun, accion: 'reincorporar', fecha: '2027-03-10' });
    expect(armar('anular')).toEqual({ ...comun, accion: 'anular', motivo: 'Motivo ficticio' });
    expect(armar('corregir_run')).toEqual({ ...comun, accion: 'corregir_run', motivo: 'Motivo ficticio', student: { rut: 'rut-ficticio-10' } });
  });

  it('al cambiar titular, vaciar suplente o quitar emergencia2, emite null explícito para borrar en servidor (P0-1)', () => {
    const rico = alumno(1, {
      contacto: {
        titular: { nombre: 'Patricia Demo', run: 'rut-apo-01', telefono: '+56900000001', telefono2: '+56900000002', email: 'patricia@example.cl' },
        suplente: { nombre: 'Suplente Demo', telefono: '+56900000003' },
        emergencia: { nombre: 'Emerg Uno', parentesco: 'Tía', telefono: '+56900000004' },
        emergencia2: { nombre: 'Emerg Dos', parentesco: 'Abuelo', telefono: '+56900000005' },
        otro: 'se conserva',
      },
    });
    const base = fichaDesde(rico);
    const ficha: FichaForm = {
      ...base,
      titular: { nombre: 'Nuevo Titular Demo', run: '', parentesco: '', telefono: '+56900000099', telefono2: '', correo: '', direccion: '', comuna: '' },
      suplente: { nombre: '', run: '', parentesco: '', telefono: '', telefono2: '', correo: '', direccion: '', comuna: '' },
      emergencias: [base.emergencias[0]!],
    };
    const req = armarSolicitud({ accion: 'corregir', anio: ANIO, matricula: matricula(1), student: rico, ficha, base });
    expect(req.student?.contacto).toEqual({
      titular: { nombre: 'Nuevo Titular Demo', telefono: '+56900000099', run: null, telefono2: null, email: null },
      suplente: null,
      emergencia: { nombre: 'Emerg Uno', parentesco: 'Tía', telefono: '+56900000004' },
      emergencia2: null,
      otro: 'se conserva',
    });
  });

  it('asignar permite cambiar nivel y curso juntos (P1-6)', () => {
    const m = matricula(1, { nivel: '1° Medio', course_id: 'crs_1ma' });
    const ctx = { matricula: m, student: DATOS.students[0]!, students: DATOS.students };
    expect(validarMovimiento('asignar', { ...movimientoVacio(''), nivel: '1° Medio', course_id: 'crs_1ma' }, ctx)).toHaveProperty('course_id');
    expect(validarMovimiento('asignar', { ...movimientoVacio(''), nivel: '2° Medio', course_id: 'crs_1ma' }, ctx)).toEqual({});
    const req = armarSolicitud({ accion: 'asignar', anio: ANIO, matricula: m, student, movimiento: { ...movimientoVacio(''), nivel: '2° Medio', course_id: 'crs_2ma' } });
    expect(req).toEqual({ accion: 'asignar', anio: ANIO, id: 'enr_1', student_id: 'stu_1', expectedRev: 201, expectedStudentRev: 101, course_id: 'crs_2ma', nivel: '2° Medio' });
  });

  it('corregir solo envía fecha_matricula en estados formalizados y permite vaciar fecha_ingreso (P1-7)', () => {
    const envM = matricula(1, { status: 'enviada', fecha_ingreso: '2027-03-03' });
    const baseEnv = { ...fichaDesde(student, envM), fecha_matricula: '2027-01-05' };
    const fichaEnv = { ...baseEnv, fecha_matricula: '2027-01-10', fecha_ingreso: '' };
    const reqEnv = armarSolicitud({ accion: 'corregir', anio: ANIO, matricula: envM, student, ficha: fichaEnv, base: baseEnv });
    expect(reqEnv).not.toHaveProperty('fecha_matricula');
    expect(reqEnv.fecha_ingreso).toBe('');

    const matM = matricula(1, { status: 'matriculada', fecha_matricula: '2027-01-05' });
    const baseMat = fichaDesde(student, matM);
    const reqMat = armarSolicitud({ accion: 'corregir', anio: ANIO, matricula: matM, student, ficha: { ...baseMat, fecha_matricula: '2027-01-08' }, base: baseMat });
    expect(reqMat.fecha_matricula).toBe('2027-01-08');
  });

  it('valida lo obligatorio antes de enviar', () => {
    const { ficha } = altaNueva();
    expect(validarFicha('formalizar', ficha, { nuevo: true })).toEqual({});
    expect(Object.keys(validarFicha('formalizar', { ...ficha, nivel: '', fecha_matricula: '2027-02-30' }, { nuevo: true })).sort()).toEqual(['fecha_matricula', 'nivel']);
    expect(validarFicha('guardar', { ...ficha, rut: '', nivel: '', fecha_matricula: '' }, { nuevo: true })).toHaveProperty('rut');
    // Dígito verificador errado, armado en tiempo de ejecución.
    expect(validarFicha('guardar', { ...ficha, rut: ['9'.repeat(8), '0'].join('-') }, { nuevo: true })).toHaveProperty('rut');

    const ctx = { matricula: matricula(1), student: DATOS.students[0]!, students: DATOS.students };
    const vacio = movimientoVacio('');
    expect(validarMovimiento('asignar', { ...vacio, course_id: 'crs_1ma' }, ctx)).toHaveProperty('course_id');
    expect(validarMovimiento('retirar', { ...vacio, traslado: true }, ctx)).toMatchObject({ fecha: expect.any(String), motivo: expect.any(String) });
    expect(validarMovimiento('anular', vacio, ctx)).toHaveProperty('motivo');
    expect(validarMovimiento('corregir_run', { ...vacio, motivo: 'm', rut: 'rut-ficticio-02' }, ctx).rut).toContain('otra persona');
    expect(validarMovimiento('corregir_run', { ...vacio, motivo: 'm', rut: 'IPE-2025-0001' }, ctx)).toEqual({});
  });
});

describe('C2 · coincidencias antes de crear', () => {
  it('detecta identificadores (actuales y anteriores) y nombres parecidos, también de retirados', () => {
    const f = { rut: 'ipe 2025 0001', nombres: 'Tomás Andrés', apellido_paterno: 'araya', fecha_nacimiento: '' };
    expect(coincidencias(DATOS.students, f).map((c) => [c.student.id, c.motivo])).toEqual([
      ['stu_1', 'identificador'],
      ['stu_4', 'nombre'],
    ]);
    expect(coincidencias(DATOS.students, { ...f, rut: '', apellido_paterno: 'Nadie' })).toEqual([]);
  });
});

describe('C3 · cambio de apoderado titular y conflicto', () => {
  const student = alumno(1, { contacto: { titular: { nombre: 'Patricia Demo', telefono: '+56900000001' } } });
  const base = fichaDesde(student);

  it('avisa revisar contactos solo si cambia la persona', () => {
    expect(cambioDeTitular(base, { ...base, titular: { ...base.titular, telefono: '+56900000002' } })).toBe(false);
    const otro = { ...base, titular: { ...base.titular, nombre: 'Rodrigo Tercero Demo' } };
    expect(cambioDeTitular(base, otro)).toBe(true);
    expect(avisoTitular(base, otro)).toContain('revise teléfonos');
    expect(avisoTitular(base, otro)).toContain('teléfono');
    expect(cambioDeTitular(fichaDesde(), otro)).toBe(false);
  });

  it('al comparar, conserva lo editado y toma del servidor lo que no se tocó', () => {
    const mia = { ...base, comuna: 'Comuna Mía', vive_con: 'Madre' };
    const servidor = { ...base, comuna: 'Comuna Servidor', direccion: 'Pasaje Demo 2' };
    const { ficha, diferencias } = fusionarFicha(base, mia, servidor);
    expect(ficha).toMatchObject({ comuna: 'Comuna Mía', direccion: 'Pasaje Demo 2', vive_con: 'Madre' });
    expect(diferencias.map((d) => [d.campo, d.choque])).toEqual([
      ['direccion', false],
      ['comuna', true],
    ]);
  });
});

describe('C6 · documentos', () => {
  const clinico = 'DATO-CLINICO-FICTICIO';
  const student = alumno(1, { salud: clinico, diagnostico: clinico, contacto: { titular: { nombre: 'Patricia Demo', alergias: clinico } } });
  const form: EnrollmentForm = {
    id: 'enf_1',
    rev: 1,
    enrollment_id: 'enr_1',
    student_id: 'stu_1',
    anio: ANIO,
    version: 1,
    datos: { apoderado_titular: { nombre: 'Patricia Demo', medicamentos: clinico }, ficha_salud: { diagnosticos: clinico }, grupo_sanguineo: clinico, contactos_emergencia: [{ nombre: 'Tía Demo', enfermedad: clinico }] },
    aceptaciones: [compromisos(ANIO)[0]!.codigo],
    documentos: [],
  };

  it('comprobante, ficha y compromisos no exponen datos clínicos, ni tampoco la solicitud', () => {
    for (const tipo of ['comprobante', 'ficha', 'compromisos'] as const) {
      const doc = documentoMatricula(tipo, { matricula: matricula(1), student, form, curso: '1° Medio A' });
      const salida = JSON.stringify(doc);
      expect(salida).toContain('Patricia Demo');
      expect(salida).not.toContain(clinico);
    }
    const base = fichaDesde(student, matricula(1), form);
    const req = armarSolicitud({ accion: 'corregir', anio: ANIO, matricula: matricula(1), student, ficha: { ...base, vive_con: 'Madre' }, base, formPrevio: form });
    expect(JSON.stringify(req.form)).not.toContain(clinico);
  });

  it('lista documentos y firmas pendientes', () => {
    const todos = { recibidos: DOCUMENTOS_REQUERIDOS.map((d) => d.codigo), aceptaciones: compromisos(ANIO).map((c) => c.codigo) };
    expect(documentosPendientes(todos, ANIO)).toEqual([]);
    const pendientes = documentosPendientes(fichaDesde(student, matricula(1), form), ANIO);
    expect(pendientes).toContain('Certificado de nacimiento');
    expect(pendientes.filter((p) => p.startsWith('Firma:'))).toHaveLength(1);
  });
});

describe('apoderados que cambian quién puede retirar hoy', () => {
  const s = alumno(1, { contacto: { titular: { nombre: 'Persona Ficticia', telefono: '1' }, suplente: { nombre: 'Otra Persona' } } });
  const cambios = (editar: (f: FichaForm) => void) => {
    const base = fichaDesde(s);
    const ficha = structuredClone(base);
    editar(ficha);
    return cambiosDeRetiro(s, armarSolicitud({ accion: 'guardar', anio: ANIO + 1, student: s, ficha, base }).student);
  };

  it('pide confirmar si cambia, se quita o se agrega una persona; no por un teléfono', () => {
    expect(cambios((f) => void (f.titular.nombre = 'Tercera Persona'))).toEqual([{ sale: 'Persona Ficticia', entra: 'Tercera Persona' }]);
    expect(cambios((f) => void (f.suplente.nombre = ''))).toEqual([{ sale: 'Otra Persona', entra: '' }]);
    expect(cambios((f) => void (f.titular.telefono = '2'))).toEqual([]);
    expect(cambios((f) => void (f.madre.nombre = 'Cuarta Persona'))).toEqual([]);
  });
});
