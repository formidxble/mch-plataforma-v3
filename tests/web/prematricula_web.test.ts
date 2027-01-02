/** Prematrícula y convivencia 2027–2028 en pantalla (V3.2): lógica pura. Datos 100 % ficticios. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Enrollment, EnrollmentForm, EnrollmentListResult, EnrollmentStudentRecord } from '../../backends/shared/enrollment';
import type { ResumenInvitacion } from '../../backends/shared/prematricula';
import {
  armarSolicitud,
  comparaDeclaracion,
  fichaDesde,
  filasPanel,
  nivelSiguiente,
  porActivar,
  SIN_FILTROS,
  sinProceso,
  situacionPrematricula,
} from '../../apps/web/src/modules/secretaria/matricula';

const ANIO = 2028;
const cursos = [
  { id: 'crs_1a', name: '1° Básico A' },
  { id: 'crs_4m', name: '4° Medio A' },
] as never[];
const est = (id: string, extra: Partial<EnrollmentStudentRecord> = {}): EnrollmentStudentRecord => ({ id, rev: 1, rut: `rut-${id}`, nombres: id, apellido_paterno: 'Ficticio', status: 'activo', course_id: 'crs_1a', ...extra });
const mat = (student_id: string, extra: Partial<Enrollment> = {}): Enrollment => ({ id: `enr_${student_id}`, rev: 1, student_id, anio: ANIO, numero: '', nivel: '2° Básico', course_id: '', status: 'borrador', movimientos: [], ...extra }) as Enrollment;
const datos = (students: EnrollmentStudentRecord[], enrollments: Enrollment[]) => ({ students, enrollments }) as unknown as EnrollmentListResult;

describe('convivencia con el año siguiente', () => {
  it('sugiere el nivel que sigue, sin inventar tras 4° Medio', () => {
    expect(['Pre-Kínder A', 'Kínder', '1° Básico A', '8° Básico B', '4° Medio A', 'Taller', undefined].map(nivelSiguiente)).toEqual(['Kínder', '1° Básico', '2° Básico', '1° Medio', '', '', '']);
  });

  it('lista a quienes faltan por continuar: activos, sin egresar y sin matrícula vigente del año', () => {
    const d = datos([est('falta'), est('tiene'), est('anulada'), est('retirado', { status: 'retirado' }), est('egresa', { course_id: 'crs_4m' }), est('nuevo', { status: 'prematricula', course_id: '' })], [mat('tiene'), mat('anulada', { status: 'anulada' }), mat('falta', { anio: 2027, status: 'matriculada' })]);
    const faltan = sinProceso(d, cursos, ANIO);
    expect([...faltan].sort()).toEqual(['anulada', 'falta']);
    expect(filasPanel(d, { ...SIN_FILTROS, sinProceso: true }, ANIO, faltan).map((f) => f.student.id).sort()).toEqual(['anulada', 'falta']);
    // Sin el filtro, el panel sigue mostrando solo las matrículas del año.
    expect(filasPanel(d, SIN_FILTROS, ANIO, faltan).map((f) => f.student.id).sort()).toEqual(['anulada', 'tiene']);
  });

  it('cuenta las matrículas que la nómina aún no refleja', () => {
    const ok = { status: 'matriculada', course_id: 'crs_2a' } as const;
    expect(porActivar(datos([est('a'), est('b', { course_id: 'crs_2a' }), est('c', { course_id: 'crs_2a', status: 'retirado' }), est('d')], [mat('a', ok), mat('b', ok), mat('c', ok), mat('d', { status: 'matriculada' })]), ANIO)).toBe(2);
  });
});

describe('declaración de la familia', () => {
  const vigente = { telefono: '1', titular: { nombre: 'Titular Uno', telefono: '111' } };
  const s = est('s', { direccion: 'Calle Uno 1', comuna: 'Comuna Uno', contacto: vigente });
  const declarado = { domicilio: { direccion: 'Calle Dos 2', comuna: 'Comuna Uno' }, contacto_estudiante: { telefono: '1' }, apoderado_titular: { nombre: 'Titular Dos', correo: 'dos@example.cl' } };
  const form = { id: 'f', enrollment_id: 'enr_s', version: 1, datos: declarado, aceptaciones: [], documentos: [] } as unknown as EnrollmentForm;

  it('se compara con lo vigente, también después de aceptada', () => {
    const esperado = [
      ['direccion', 'Calle Uno 1', 'Calle Dos 2'],
      ['titular.nombre', 'Titular Uno', 'Titular Dos'],
      ['titular.telefono', '111', ''],
      ['titular.correo', '', 'dos@example.cl'],
    ];
    for (const previo of [undefined, form]) expect(comparaDeclaracion(s, previo, { datos: declarado }).map((d) => [d.campo, d.mio, d.servidor])).toEqual(esperado);
  });

  it('formalizar después no mezcla a dos apoderados ni pisa el domicilio declarado', () => {
    const m = mat('s', { status: 'enviada' });
    const base = fichaDesde(s, m, form);
    const pedir = (cambios: object) => armarSolicitud({ accion: 'formalizar', anio: ANIO, matricula: m, student: s, base, ficha: { ...base, fecha_matricula: '2027-11-02', ...cambios }, formPrevio: form });
    expect(pedir({})).not.toHaveProperty('student');
    expect(pedir({})).not.toHaveProperty('form');
    expect(pedir({ recibidos: ['certificado_nacimiento'] }).form?.datos).toMatchObject({ domicilio: declarado.domicilio, documentos_recibidos: ['certificado_nacimiento'] });
    // Si Inspectoría edita a ese apoderado, pasa completo en vez de mezclarse con el anterior.
    expect(pedir({ titular: { ...base.titular, telefono: '222' } }).student?.contacto).toMatchObject({ titular: { nombre: 'Titular Dos', telefono: '222', email: 'dos@example.cl' } });
  });

  it('dice en qué va cada invitación', () => {
    const i = (estado: string, d?: string) => ({ estado, ...(d ? { declaracion: { estado: d } } : {}) }) as unknown as ResumenInvitacion;
    expect([undefined, i('activa'), i('activa', 'borrador'), i('vencida', 'borrador'), i('bloqueada'), i('revocada', 'enviada'), i('activa', 'devuelta'), i('vencida', 'aceptada')].map((x) => situacionPrematricula(x).label)).toEqual([
      'Sin invitación', 'Invitación sin usar', 'La familia la está completando', 'Código vencido', 'Código bloqueado por intentos', 'Por revisar', 'Devuelta a la familia', 'Aceptada',
    ]);
    expect(situacionPrematricula(i('activa', 'enviada'), true).label).toBe('Formalizada sin revisar lo declarado');
  });
});

it('la página de las familias no usa almacenamiento, registros ni módulos del personal', () => {
  const src = readFileSync('apps/web/src/modules/prematricula/Prematricula.tsx', 'utf8');
  expect(src).not.toMatch(/localStorage|sessionStorage|indexedDB|console\.|document\.cookie/);
  expect([...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort()).toEqual(['../../../../../backends/shared/prematricula', '../../lib/api', '../../ui/kit', 'react']);
});
