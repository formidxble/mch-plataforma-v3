/** Pruebas unitarias de historialPlan.ts: reglas de brechas (§4), cronograma anual, normalizadores, orden y exportación (datos 100 % ficticios). */
import { describe, expect, it } from 'vitest';
import { IMPORTS } from '../../apps/web/src/lib/cargas';
import {
  annualGrid,
  buildGapReport,
  buildUnitPlanningFromHistory,
  compareCursos,
  compareYears,
  cursoNameOf,
  filterPlanHistory,
  gapReportSheets,
  groupPlanHistory,
  normalizePlanDetail,
  normalizePlanExpectation,
  normalizePlanHistory,
  type PlanExpectation,
  type PlanHistory,
} from '../../apps/web/src/lib/historialPlan';
import { navFor, searchNav } from '../../apps/web/src/lib/nav';
import { buildXlsx } from '../../apps/web/src/lib/xlsx';
import type { CatalogIndex } from '../../apps/web/src/modules/material/useCatalog';

const fakeCatalogIndex = (): CatalogIndex => {
  const oaList = [
    { id: 'oa_1b_matematica_1', codigo: 'OA 1', numero: 1, curso: '1b', asignatura: 'matematica', eje: 'Números', descripcion: 'Contar números del 0 al 100.', unidades: ['1'], estandares_simce: [{ id: 'std_m_1', vinculo: 'directo' as const }] },
    { id: 'oa_1b_matematica_2', codigo: 'OA 2', numero: 2, curso: '1b', asignatura: 'matematica', eje: 'Números', descripcion: 'Identificar el orden de los elementos.', unidades: ['1'], estandares_simce: [] },
    { id: 'oa_1b_matematica_3', codigo: 'OA 3', numero: 3, curso: '1b', asignatura: 'matematica', eje: 'Números', descripcion: 'Leer números del 0 al 20.', unidades: ['2'], estandares_simce: [] },
  ];
  return {
    cat: { catalog_version: 'test', fuente: 'test', actualizado: '2026-01-01', cursos: [], asignaturas: [], unidades: [], oas: oaList, estandares_simce: [] },
    oa: new Map(oaList.map((o) => [o.id, o])),
    std: new Map(),
    cursoName: (id) => ({ '1b': '1° Básico', '2b': '2° Básico', '1m': '1° Medio' }[id] ?? id),
    asigName: (id) => ({ matematica: 'Matemática', 'lenguaje-y-comunicacion': 'Lenguaje y Comunicación' }[id] ?? id),
    asignaturasDe: () => [],
    unidadesDe: () => [],
    oasDeEstandar: () => [],
  };
};

const mkPlan = (over: Partial<PlanHistory> & { id: string }): PlanHistory =>
  normalizePlanHistory({
    anio: 2026,
    curso: '1b',
    asignatura: 'matematica',
    unidad: '1',
    tipo: 'unidad',
    origen: 'drive',
    estado: 'completa',
    titulo: 'Plan ficticio',
    letras: [],
    docentes: ['Docente Ejemplo'],
    oas: [],
    oa_codigos: [],
    resumen: '',
    inicio: '',
    termino: '',
    sesiones_previstas: 10,
    sesiones_escritas: 10,
    evaluaciones: 1,
    faltas: [],
    aprobacion: '',
    archivos: [],
    cronograma: [],
    detalle_ids: [],
    ...over,
  });

const mkExp = (over: Partial<PlanExpectation> & { id: string }): PlanExpectation =>
  normalizePlanExpectation({
    anio: 2026,
    curso: '1b',
    asignatura: 'matematica',
    asignatura_nombre: 'Matemática',
    letras: [],
    docentes: ['Docente Ejemplo'],
    es_electivo: false,
    cronograma: true,
    unidades: [
      { unidad: '1', nombre: 'Unidad 1', oas: ['oa_1b_matematica_1', 'oa_1b_matematica_2'] },
      { unidad: '2', nombre: 'Unidad 2', oas: ['oa_1b_matematica_3'] },
    ],
    fuente: 'programa',
    ...over,
  });

describe('historialPlan · normalizadores y orden de cursos', () => {
  it('tolera campos faltantes o tipos inesperados', () => {
    const p = normalizePlanHistory({ id: 'plh_min' });
    expect(p.id).toBe('plh_min');
    expect(p.anio).toBe(0);
    expect(p.origen).toBe('drive');
    expect(p.estado).toBe('parcial');
    expect(p.letras).toEqual([]);
    expect(p.cronograma).toEqual([]);

    const e = normalizePlanExpectation({ id: 'pxp_min', curso: 'NT1' });
    expect(e.curso).toBe('nt1');
    expect(e.cronograma).toBe(true);
    expect(e.unidades).toEqual([]);

    const d = normalizePlanDetail({ id: 'plh_min', incompleto: true });
    expect(d.incompleto).toBe(true);
    expect(d.filas).toEqual([]);
    expect(d.clases).toEqual([]);
  });

  it('ordena cursos en orden nt1, nt2, 1b…8b, 1m…4m, hc y entrega nombres de NT1/NT2 aunque no estén en catálogo', () => {
    const idx = fakeCatalogIndex();
    const mixed = ['hc', '4m', '1b', 'nt2', '8b', 'nt1', '1m', '5b', '2b'];
    const sorted = mixed.slice().sort(compareCursos);
    expect(sorted).toEqual(['nt1', 'nt2', '1b', '2b', '5b', '8b', '1m', '4m', 'hc']);
    expect(cursoNameOf('nt1', idx)).toBe('NT1 (Prekínder)');
    expect(cursoNameOf('nt2', idx)).toBe('NT2 (Kínder)');
    expect(cursoNameOf('1b', idx)).toBe('1° Básico');
    expect(cursoNameOf('hc', idx)).toBe('Electivos HC');
  });
});

describe('historialPlan · reporte de brechas (§4)', () => {
  it('evalúa completa/parcial/falta, medios puntos (0,5) contando el cronograma como exigido y descarta vacías', () => {
    const idx = fakeCatalogIndex();
    const exp = mkExp({
      id: 'pxp_1',
      cronograma: true,
      unidades: [
        { unidad: '1', nombre: 'U1', oas: ['oa_1b_matematica_1', 'oa_1b_matematica_2'] },
        { unidad: '2', nombre: 'U2', oas: ['oa_1b_matematica_3'] },
        { unidad: '3', nombre: 'U3', oas: [] },
      ],
    });
    // Exigidos = 1 (cronograma) + 3 unidades = 4.
    // Cronograma: parcial (0.5)
    // U1: hay una parcial y una completa -> completa (1)
    // U2: solo vacia -> falta (0), y su OA no cuenta como cubierto por un plan vacío
    // U3: parcial (0.5)
    // Total puntos = 1 + 0.5 + 0.5 = 2 / 4 = 0.5 (50%)
    const history: PlanHistory[] = [
      mkPlan({ id: 'plh_c', tipo: 'cronograma', unidad: '', estado: 'parcial', cronograma: [{ oa: 'oa_1b_matematica_1', texto: 'Contar', meses: [3, 4], sesiones: 8 }] }),
      mkPlan({ id: 'plh_u1a', unidad: '1', estado: 'parcial', oas: ['oa_1b_matematica_1'] }),
      mkPlan({ id: 'plh_u1b', unidad: '1', estado: 'completa', oas: ['oa_1b_matematica_1', 'oa_1b_matematica_2'] }),
      mkPlan({ id: 'plh_u2v', unidad: '2', estado: 'vacia', oas: ['oa_1b_matematica_3'] }),
      mkPlan({ id: 'plh_u3', unidad: '3', estado: 'parcial' }),
    ];

    const rep = buildGapReport(history, [exp], idx);
    expect(rep.rows).toHaveLength(1);
    const row = rep.rows[0]!;
    expect(row.cronogramaStatus).toBe('parcial');
    expect(row.unidades.map((u) => [u.unidad, u.status])).toEqual([
      ['1', 'completa'],
      ['2', 'falta'],
      ['3', 'parcial'],
    ]);
    expect(row.exigidos).toBe(4);
    expect(row.completas).toBe(1);
    expect(row.parciales).toBe(2);
    expect(row.avance).toBe(0.5);
    expect(row.avancePct).toBe(50);
    // OA 3 solo estaba en una planificación vacía, así que falta:
    expect(row.missingOas.map((o) => o.id)).toEqual(['oa_1b_matematica_3']);
    expect(row.missingOas[0]!.codigo).toBe('OA 3');
    expect(rep.summary.avanceTotalPct).toBe(50);
    expect(rep.summary.cronogramasFaltantes).toBe(0);
    expect(rep.summary.unidadesFaltantes).toBe(1);
    expect(rep.summary.unidadesParciales).toBe(1);
    expect(rep.summary.oaSinPlanificar).toBe(1);
  });

  it('unidad 0 se muestra pero no suma ni resta', () => {
    const exp = mkExp({
      id: 'pxp_u0',
      cronograma: false,
      unidades: [
        { unidad: '0', nombre: 'Diagnóstica', oas: [] },
        { unidad: '1', nombre: 'U1', oas: ['oa_1b_matematica_1'] },
        { unidad: '2', nombre: 'U2', oas: [] },
      ],
    });
    const history: PlanHistory[] = [
      mkPlan({ id: 'plh_u0', unidad: '0', estado: 'completa', titulo: 'Diagnóstico' }),
      mkPlan({ id: 'plh_u1', unidad: '1', estado: 'completa', oas: ['oa_1b_matematica_1'] }),
    ];
    const rep = buildGapReport(history, [exp], fakeCatalogIndex());
    const row = rep.rows[0]!;
    expect(row.exigidos).toBe(2); // Solo U1 y U2, sin U0 ni cronograma
    expect(row.completas).toBe(1);
    expect(row.avance).toBe(0.5);
    expect(row.unidad0Planes).toHaveLength(1);
    expect(row.unidad0Planes[0]!.id).toBe('plh_u0');
  });

  it('asignatura sin OA no reporta OA sin planificar', () => {
    const exp = mkExp({
      id: 'pxp_rel',
      asignatura: 'religion',
      asignatura_nombre: 'Religión',
      cronograma: false,
      unidades: [{ unidad: '1', nombre: 'U1', oas: [] }],
    });
    const rep = buildGapReport([], [exp], fakeCatalogIndex());
    const row = rep.rows[0]!;
    expect(row.hasOas).toBe(false);
    expect(row.missingOas).toEqual([]);
    expect(rep.summary.oaSinPlanificar).toBe(0);
    expect(rep.summary.unidadesFaltantes).toBe(1);
  });

  it('planes sin expectativa se muestran aparte pero no suman ni restan', () => {
    const exp = mkExp({
      id: 'pxp_mat',
      cronograma: false,
      unidades: [{ unidad: '1', nombre: 'U1', oas: [] }],
    });
    const history: PlanHistory[] = [
      mkPlan({ id: 'plh_sin_exp', curso: '3b', asignatura: 'taller', unidad: '1', estado: 'completa' }),
    ];
    const rep = buildGapReport(history, [exp], fakeCatalogIndex());
    expect(rep.rows).toHaveLength(1);
    expect(rep.rows[0]!.avance).toBe(0);
    expect(rep.summary.avanceTotalPct).toBe(0);
    expect(rep.unmatchedPlans.map((p) => p.id)).toEqual(['plh_sin_exp']);
  });

  it('parvularia (NT1/NT2) planifica por meses mes-03..mes-12', () => {
    const exp = mkExp({
      id: 'pxp_nt1',
      curso: 'nt1',
      asignatura: 'parvularia',
      asignatura_nombre: 'Educación Parvularia',
      cronograma: false,
      unidades: [
        { unidad: 'mes-03', nombre: 'Marzo', oas: [] },
        { unidad: 'mes-04', nombre: 'Abril', oas: [] },
        { unidad: 'mes-05', nombre: 'Mayo', oas: [] },
      ],
    });
    const history: PlanHistory[] = [
      mkPlan({ id: 'plh_m3', curso: 'nt1', asignatura: 'parvularia', unidad: 'mes-03', tipo: 'mensual', estado: 'completa' }),
      mkPlan({ id: 'plh_m4', curso: 'nt1', asignatura: 'parvularia', unidad: 'mes-04', tipo: 'mensual', estado: 'parcial' }),
    ];
    const rep = buildGapReport(history, [exp], fakeCatalogIndex());
    const row = rep.rows[0]!;
    expect(row.ciclo).toBe('Educación Parvularia');
    expect(row.unidades.map((u) => [u.unidad, u.status])).toEqual([
      ['mes-03', 'completa'],
      ['mes-04', 'parcial'],
      ['mes-05', 'falta'],
    ]);
    // (1 + 0.5) / 3 = 0.5
    expect(row.avance).toBe(0.5);
    expect(rep.unitColumns).toEqual(['mes-03', 'mes-04', 'mes-05']);
  });

  it('letras: sin letras cubre todo el nivel; con letra específica solo cubre esa letra', () => {
    const exp = mkExp({
      id: 'pxp_letras',
      letras: ['A', 'B'],
      cronograma: false,
      unidades: [
        { unidad: '1', nombre: 'U1', oas: [] },
        { unidad: '2', nombre: 'U2', oas: [] },
        { unidad: '3', nombre: 'U3', oas: [] },
      ],
    });
    const history: PlanHistory[] = [
      // U1: plan de nivel (letras: []) -> sirve a A y B -> completa
      mkPlan({ id: 'plh_u1', unidad: '1', letras: [], estado: 'completa' }),
      // U2: solo letra A completa -> parcial (falta B)
      mkPlan({ id: 'plh_u2a', unidad: '2', letras: ['A'], estado: 'completa' }),
      // U3: A completa y B completa -> completa
      mkPlan({ id: 'plh_u3a', unidad: '3', letras: ['A'], estado: 'completa' }),
      mkPlan({ id: 'plh_u3b', unidad: '3', letras: ['B'], estado: 'completa' }),
    ];
    const rep = buildGapReport(history, [exp], fakeCatalogIndex());
    const row = rep.rows[0]!;
    expect(row.unidades[0]!.status).toBe('completa');
    expect(row.unidades[0]!.letrasFaltantes).toEqual([]);
    expect(row.unidades[1]!.status).toBe('parcial');
    expect(row.unidades[1]!.letrasFaltantes).toEqual(['B']);
    expect(row.unidades[2]!.status).toBe('completa');
    expect(row.unidades[2]!.letrasFaltantes).toEqual([]);
    // (2 completas + 0.5 * 1 parcial) / 3 = 2.5 / 3 = 83.3%
    expect(row.avancePct).toBe(83.3);
  });

  it('compara 2025 frente a 2026 y genera hojas válidas para Excel', () => {
    const idx = fakeCatalogIndex();
    const exp25 = mkExp({ id: 'pxp_25', anio: 2025, cronograma: false, unidades: [{ unidad: '1', nombre: 'U1', oas: ['oa_1b_matematica_1'] }] });
    const exp26 = mkExp({ id: 'pxp_26', anio: 2026, cronograma: false, unidades: [{ unidad: '1', nombre: 'U1', oas: ['oa_1b_matematica_1'] }] });
    const hist: PlanHistory[] = [
      mkPlan({ id: 'plh_25', anio: 2025, unidad: '1', estado: 'parcial', oas: [] }),
      mkPlan({ id: 'plh_26', anio: 2026, unidad: '1', estado: 'completa', oas: ['oa_1b_matematica_1'] }),
    ];
    const cmp = compareYears(hist, [exp25, exp26], idx, 2025, 2026);
    expect(cmp.summaryA.avanceTotalPct).toBe(50);
    expect(cmp.summaryB.avanceTotalPct).toBe(100);
    expect(cmp.deltaAvancePct).toBe(50);
    expect(cmp.rows).toHaveLength(1);
    expect(cmp.rows[0]!.delta).toBe(50);

    const rep = buildGapReport(hist, [exp26], idx, { anio: 2026 });
    const sheets = gapReportSheets(rep, cmp);
    expect(sheets.map((s) => s.name)).toEqual(['Resumen', 'Brechas por curso', 'OA sin planificar', '2025 vs 2026']);
    const bytes = buildXlsx(sheets);
    expect(bytes.byteLength).toBeGreaterThan(200);
    // Firma ZIP PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });
});

describe('historialPlan · cronograma anual (oficial y deducido)', () => {
  it('usa registros cronograma cuando existen y marca deducido cuando infiere desde inicio/término', () => {
    const idx = fakeCatalogIndex();
    const history: PlanHistory[] = [
      mkPlan({
        id: 'plh_cron_mat',
        curso: '1b',
        asignatura: 'matematica',
        tipo: 'cronograma',
        unidad: '',
        cronograma: [{ oa: 'oa_1b_matematica_1', texto: 'Contar hasta 100', meses: [3, 4, 5], sesiones: 12 }],
      }),
      mkPlan({
        id: 'plh_u1_len',
        curso: '1b',
        asignatura: 'lenguaje-y-comunicacion',
        asignatura_nombre: 'Lenguaje y Comunicación',
        tipo: 'unidad',
        unidad: '1',
        titulo: 'Lectura inicial',
        inicio: '2026-03-04',
        termino: '2026-05-20',
      }),
      mkPlan({
        id: 'plh_nt1_abr',
        curso: 'nt1',
        asignatura: 'parvularia',
        asignatura_nombre: 'Educación Parvularia',
        tipo: 'mensual',
        unidad: 'mes-04',
        titulo: 'Plan abril',
      }),
    ];

    const grid = annualGrid(history, idx, { anio: 2026 });
    expect(grid.map((r) => `${r.curso}:${r.asignatura}`)).toEqual([
      'nt1:parvularia',
      '1b:lenguaje-y-comunicacion',
      '1b:matematica',
    ]);

    const mat = grid.find((r) => r.asignatura === 'matematica')!;
    expect(mat.source).toBe('cronograma');
    expect(mat.deducido).toBe(false);
    expect(mat.months[3]).toHaveLength(1);
    expect(mat.months[5]).toHaveLength(1);
    expect(mat.months[6]).toHaveLength(0);

    const len = grid.find((r) => r.asignatura === 'lenguaje-y-comunicacion')!;
    expect(len.source).toBe('deducido');
    expect(len.deducido).toBe(true);
    expect(len.months[3]).toHaveLength(1);
    expect(len.months[4]).toHaveLength(1);
    expect(len.months[5]).toHaveLength(1);
    expect(len.months[6]).toHaveLength(0);

    const parv = grid.find((r) => r.curso === 'nt1')!;
    expect(parv.source).toBe('deducido');
    expect(parv.months[4]).toHaveLength(1);
    expect(parv.months[3]).toHaveLength(0);
  });
});

describe('historialPlan · filtros, agrupación, Usar como base, nav y cargas', () => {
  it('filtra y agrupa por curso → asignatura y construye borrador desde clases o filas', () => {
    const idx = fakeCatalogIndex();
    const p1 = mkPlan({ id: 'plh_1', curso: '2b', asignatura: 'matematica', unidad: '2', titulo: 'Multiplicación', docentes: ['Docente Norte'], oas: ['oa_1b_matematica_1'] });
    const p2 = mkPlan({ id: 'plh_2', curso: 'nt1', asignatura: 'parvularia', unidad: 'mes-03', tipo: 'mensual', titulo: 'Bienvenida', docentes: ['Docente Sur'] });

    const filtered = filterPlanHistory([p1, p2], { docente: 'norte', q: 'multiplicacion' }, idx);
    expect(filtered.map((p) => p.id)).toEqual(['plh_1']);

    const grouped = groupPlanHistory([p1, p2], idx);
    expect(grouped.map((g) => g.curso)).toEqual(['nt1', '2b']);

    const fromClases = buildUnitPlanningFromHistory(
      p1,
      normalizePlanDetail({
        id: p1.id,
        transversal: 'Trabajo colaborativo',
        clases: [{ n: 1, objetivo: 'Comprender suma iterada', actividad: 'Material concreto', instrumento: 'Ticket de salida' }],
      }),
      2027,
      idx,
    );
    expect(fromClases.status).toBe('borrador');
    expect(fromClases.anio).toBe(2027);
    expect(fromClases.lessons).toHaveLength(1);
    expect(fromClases.lessons[0]!.objetivo).toContain('Comprender suma iterada');
    expect(fromClases.standards_simce).toEqual(['std_m_1']);

    const fromFilas = buildUnitPlanningFromHistory(
      p1,
      normalizePlanDetail({
        id: p1.id,
        filas: [{ objetivo: 'Resolver problemas', actividades: 'Guía grupal', evaluacion: 'Rúbrica' }],
      }),
      2027,
      idx,
    );
    expect(fromFilas.lessons).toHaveLength(1);
    expect(fromFilas.lessons[0]!.objetivo).toBe('Resolver problemas');
    expect(fromFilas.lessons[0]!.evaluacion).toBe('Rúbrica');
  });

  it('expone la ruta en nav.ts con palabras clave y registra las 3 tablas en cargas.ts', () => {
    const docItems = navFor({
      id: 'usr_doc',
      email: 'doc@example.cl',
      nombres: 'Docente',
      apellidos: 'Prueba',
      role: 'docente',
      perms: ['material.view', 'material.plan_edit'],
      courses: ['crs_1a'],
      replacesUserId: null,
    });
    const idxPlan = docItems.findIndex((i) => i.path === '/mi-planificacion');
    const idxHist = docItems.findIndex((i) => i.path === '/historial-planificacion');
    expect(idxPlan).toBeGreaterThanOrEqual(0);
    // Queda junto al cronograma anual del año en curso.
    expect(docItems.slice(idxPlan, idxHist + 1).map((i) => i.path)).toEqual(['/mi-planificacion', '/cronograma', '/historial-planificacion']);
    expect(searchNav(docItems, 'que falto').some((i) => i.path === '/historial-planificacion')).toBe(true);
    expect(searchNav(docItems, 'cronograma anual 2025').some((i) => i.path === '/historial-planificacion')).toBe(true);

    const matImports = IMPORTS.filter((i) => i.service === 'API_MATERIAL').map((i) => [i.table, i.prefix]);
    expect(matImports).toContainEqual(['plan_history', 'plh_']);
    expect(matImports).toContainEqual(['plan_history_detail', 'phd_']);
    expect(matImports).toContainEqual(['plan_expectations', 'pxp_']);
  });
});
