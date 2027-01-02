import { describe, expect, it } from 'vitest';
import {
  ENROLLMENT_ACTION_PERM,
  ENROLLMENT_ACTIONS,
  ENROLLMENT_BATCH_MAX,
  ENROLLMENT_OPERATION_PERM,
  ENROLLMENT_PERMS,
  ENROLLMENT_REQUEST_ID_RE,
  ENROLLMENT_STATUSES,
  esFechaIso,
  estadoResultante,
  esTransicionValida,
  integraNomina,
  type EnrollmentAction,
  type EnrollmentStatus,
} from '../../backends/shared/enrollment';
import { loadSchema } from '../../backends/shared/schema';

describe('contrato de matrícula (backends/shared/enrollment.ts)', () => {
  it('expone las constantes exactas de estados, acciones, permisos y límites', () => {
    expect(ENROLLMENT_STATUSES).toEqual(['pendiente', 'borrador', 'enviada', 'matriculada', 'retirada', 'anulada']);
    expect(ENROLLMENT_ACTIONS).toEqual([
      'registrar_pendiente',
      'guardar',
      'enviar',
      'formalizar',
      'corregir',
      'asignar',
      'retirar',
      'reincorporar',
      'anular',
      'corregir_run',
    ]);
    expect(ENROLLMENT_PERMS).toEqual([
      'core.enrollment_read',
      'core.enrollment_edit',
      'core.enrollment_formalize',
      'core.enrollment_cancel',
      'core.enrollment_identity',
      'core.enrollment_export',
    ]);
    expect(ENROLLMENT_BATCH_MAX).toBe(50);
    expect(ENROLLMENT_OPERATION_PERM).toEqual({
      'enrollment.list': 'core.enrollment_read',
      'enrollment.get': 'core.enrollment_read',
      'enrollment.applyBatch': 'core.imports',
      'enrollment.activateYear': 'core.enrollment_formalize',
    });

    // Cada acción tiene asignado un permiso válido de ENROLLMENT_PERMS.
    const permSet = new Set<string>(ENROLLMENT_PERMS);
    expect(Object.keys(ENROLLMENT_ACTION_PERM).sort()).toEqual([...ENROLLMENT_ACTIONS].sort());
    for (const accion of ENROLLMENT_ACTIONS) {
      expect(permSet.has(ENROLLMENT_ACTION_PERM[accion])).toBe(true);
    }
    expect(ENROLLMENT_ACTION_PERM).toEqual({
      registrar_pendiente: 'core.enrollment_edit',
      guardar: 'core.enrollment_edit',
      enviar: 'core.enrollment_edit',
      formalizar: 'core.enrollment_formalize',
      corregir: 'core.enrollment_edit',
      asignar: 'core.enrollment_edit',
      retirar: 'core.enrollment_formalize',
      reincorporar: 'core.enrollment_formalize',
      anular: 'core.enrollment_cancel',
      corregir_run: 'core.enrollment_identity',
    });
  });

  it('valida el formato de requestId (1..80 caracteres [a-zA-Z0-9_-])', () => {
    expect(ENROLLMENT_REQUEST_ID_RE.test('a')).toBe(true);
    expect(ENROLLMENT_REQUEST_ID_RE.test('mat_2027-alta-01')).toBe(true);
    expect(ENROLLMENT_REQUEST_ID_RE.test('x'.repeat(80))).toBe(true);
    expect(ENROLLMENT_REQUEST_ID_RE.test('')).toBe(false);
    expect(ENROLLMENT_REQUEST_ID_RE.test('x'.repeat(81))).toBe(false);
    expect(ENROLLMENT_REQUEST_ID_RE.test('con espacio')).toBe(false);
    expect(ENROLLMENT_REQUEST_ID_RE.test('req:123')).toBe(false);
    expect(ENROLLMENT_REQUEST_ID_RE.test('req/123')).toBe(false);
  });

  it('alinea enrollments y enrollment_forms en DB_CORE de schemas/headless-tables.json', () => {
    const core = loadSchema().books.DB_CORE!;
    expect(core.tables.enrollments).toMatchObject({
      idPrefix: 'enr_',
      indexColumns: [
        'id',
        'rev',
        'student_id',
        'anio',
        'numero',
        'nivel',
        'course_id',
        'status',
        'updated_at',
        'updated_by',
        'deleted_at',
        'schema_v',
      ],
    });
    expect(core.tables.enrollment_forms).toMatchObject({
      idPrefix: 'enf_',
      indexColumns: [
        'id',
        'rev',
        'enrollment_id',
        'student_id',
        'anio',
        'version',
        'updated_at',
        'updated_by',
        'deleted_at',
        'schema_v',
      ],
    });
  });
});

describe('integraNomina()', () => {
  it('devuelve true solo para matrículas vigentes del año, formalizadas y con curso asignado', () => {
    expect(integraNomina({ anio: 2027, status: 'matriculada', course_id: 'crs_1ma' }, 2027)).toBe(true);
    expect(integraNomina({ anio: 2027, status: 'matriculada', course_id: 'crs_1ma', deleted_at: '' }, 2027)).toBe(true);
  });

  it('excluye matrículas sin curso, en otros estados, de otro año o eliminadas lógicamente', () => {
    expect(integraNomina({ anio: 2027, status: 'matriculada', course_id: '' }, 2027)).toBe(false);
    expect(integraNomina({ anio: 2027, status: 'matriculada', course_id: '   ' }, 2027)).toBe(false);
    expect(integraNomina({ anio: 2027, status: 'matriculada', course_id: 'crs_1ma' }, 2026)).toBe(false);
    expect(integraNomina({ anio: 2027, status: 'matriculada', course_id: 'crs_1ma', deleted_at: 1735689600000 }, 2027)).toBe(false);

    for (const status of ENROLLMENT_STATUSES) {
      if (status === 'matriculada') continue;
      expect(integraNomina({ anio: 2027, status, course_id: 'crs_1ma' }, 2027), status).toBe(false);
    }
  });
});

describe('esTransicionValida() y estadoResultante()', () => {
  const matrizEsperada: Record<string, Partial<Record<EnrollmentAction, EnrollmentStatus>>> = {
    nueva: {
      registrar_pendiente: 'pendiente',
      guardar: 'borrador',
      enviar: 'enviada',
      formalizar: 'matriculada',
    },
    pendiente: {
      guardar: 'borrador',
      enviar: 'enviada',
      formalizar: 'matriculada',
      corregir: 'pendiente',
      anular: 'anulada',
      corregir_run: 'pendiente',
    },
    borrador: {
      guardar: 'borrador',
      enviar: 'enviada',
      formalizar: 'matriculada',
      corregir: 'borrador',
      anular: 'anulada',
      corregir_run: 'borrador',
    },
    enviada: {
      guardar: 'borrador',
      formalizar: 'matriculada',
      corregir: 'enviada',
      anular: 'anulada',
      corregir_run: 'enviada',
    },
    matriculada: {
      corregir: 'matriculada',
      asignar: 'matriculada',
      retirar: 'retirada',
      anular: 'anulada',
      corregir_run: 'matriculada',
    },
    retirada: {
      corregir: 'retirada',
      reincorporar: 'matriculada',
      anular: 'anulada',
      corregir_run: 'retirada',
    },
    anulada: {},
  };

  it('cubre exhaustivamente las 70 combinaciones de (estado origen × acción)', () => {
    const origenes: Array<EnrollmentStatus | undefined> = [undefined, ...ENROLLMENT_STATUSES];
    for (const from of origenes) {
      const clave = from ?? 'nueva';
      const esperadas = matrizEsperada[clave]!;
      for (const accion of ENROLLMENT_ACTIONS) {
        const destino = esperadas[accion];
        const etiqueta = `${clave} -> ${accion}`;
        if (destino) {
          expect(esTransicionValida(from, accion), etiqueta).toBe(true);
          expect(estadoResultante(from, accion), etiqueta).toBe(destino);
        } else {
          expect(esTransicionValida(from, accion), etiqueta).toBe(false);
          expect(() => estadoResultante(from, accion), etiqueta).toThrow(/Transición de matrícula inválida/);
        }
      }
    }
  });
});

describe('esFechaIso()', () => {
  it('acepta fechas YYYY-MM-DD existentes en calendario real (incluyendo años bisiestos)', () => {
    for (const valida of ['2026-12-31', '2027-01-01', '2027-02-28', '2024-02-29', '2000-02-29', '2027-04-30', '2027-03-03']) {
      expect(esFechaIso(valida), valida).toBe(true);
    }
  });

  it('rechaza fechas inexistentes en calendario, formatos incorrectos y valores no string', () => {
    const invalidas: unknown[] = [
      '2027-02-29',
      '2027-02-30',
      '1900-02-29',
      '2027-04-31',
      '2027-06-31',
      '2027-00-10',
      '2027-13-01',
      '2027-01-00',
      '2027-01-32',
      '2027-3-5',
      '05-03-2027',
      '2027/03/05',
      '2027-03-05T12:00:00Z',
      ' 2027-03-05',
      '2027-03-05 ',
      '',
      null,
      undefined,
      20270305,
      new Date('2027-03-05T00:00:00Z'),
      {},
    ];
    for (const v of invalidas) {
      expect(esFechaIso(v), String(v)).toBe(false);
    }
  });
});
