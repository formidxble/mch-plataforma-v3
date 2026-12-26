import { describe, expect, it } from 'vitest';
import { counts, docsOf, EMPTY_REVIEW_FILTERS, feedbackText, filterReviews, highlightedFor, options, sortTeachers, teacherKeys, teachersSummary } from '../../apps/web/src/lib/revision';
import { pendingActions, spaceClashesForDay } from '../../apps/web/src/lib/revisionDatos';
import type { Rec } from '../../apps/web/src/lib/sync';

const names: Record<string, string> = { usr_ana: 'Ana Prueba', usr_beto: 'Beto Ejemplo' };
const nameOf = (id: string) => names[id] ?? '';
const r = (id: string, extra: Record<string, unknown>): Rec => ({ id, rev: 1, name: `Guía ${id}`, anio: 2026, ciclo: '1° Ciclo', curso: '2° Básico', asignatura: 'Matemática', severity: 'limpio', categories: [], findings: [], teacher_ids: ['usr_ana'], teacher_names: [], ...extra });

const list = [
  r('a', { severity: 'critico', categories: ['oa_numero_erroneo', 'ortografia_redaccion'], findings: [{ categoria: 'oa_numero_erroneo', severidad: 'critico', titulo: 'OA 5 no corresponde', evidencia: 'Trabaja el OA 9' }], recomendacion: 'Corregir el OA' }),
  r('b', { severity: 'moderado', categories: ['ortografia_redaccion'], findings: [{ categoria: 'ortografia_redaccion', severidad: 'moderado', titulo: 'Tildes', evidencia: '' }], anio: 2025, follow_up: 'conversado' }),
  r('c', { teacher_ids: ['usr_ana', 'usr_beto'] }),
  r('d', { severity: 'critico', categories: ['estructura_rota'], findings: [{ categoria: 'estructura_rota', severidad: 'critico', titulo: 'Ítem 4 repetido', evidencia: '' }], teacher_ids: [], teacher_names: ['Docente sin cuenta'], asignatura: 'Lenguaje y Comunicación', highlighted: [{ teacher_name: 'Docente sin cuenta', drive_id: 'copia_destacada_01' }] }),
];

describe('revisión de material por docente', () => {
  it('resumen general y por docente (incluye docentes sin cuenta por nombre)', () => {
    expect(counts(list)).toEqual({ total: 4, criticos: 2, moderados: 1, limpios: 1, conErrores: 3, tasa: 75, porConversar: 2 });
    const t = sortTeachers(teachersSummary(list, nameOf), 'criticos');
    expect(t.map((x) => x.name)).toEqual(['Ana Prueba', 'Docente sin cuenta', 'Beto Ejemplo']);
    expect(t[0]).toMatchObject({ total: 3, criticos: 1, moderados: 1, limpios: 1, tasa: 67, porConversar: 1 });
    expect(t[0]!.categories[0]).toEqual(['ortografia_redaccion', 2]);
    expect(sortTeachers(t, 'nombre').map((x) => x.name)).toEqual(['Ana Prueba', 'Beto Ejemplo', 'Docente sin cuenta']);
    expect(teacherKeys(list[3]!)).toEqual(['nombre:Docente sin cuenta']);
  });

  it('filtros por severidad, año, asignatura y búsqueda sin tildes (también por hallazgo y docente)', () => {
    expect(filterReviews(list, { ...EMPTY_REVIEW_FILTERS, severidad: 'errores' }, nameOf).map((x) => x.id)).toEqual(['a', 'b', 'd']);
    expect(filterReviews(list, { ...EMPTY_REVIEW_FILTERS, anio: '2025' }, nameOf).map((x) => x.id)).toEqual(['b']);
    expect(filterReviews(list, { ...EMPTY_REVIEW_FILTERS, q: 'item 4' }, nameOf).map((x) => x.id)).toEqual(['d']);
    expect(filterReviews(list, { ...EMPTY_REVIEW_FILTERS, q: 'beto' }, nameOf).map((x) => x.id)).toEqual(['c']);
    expect(options(list, 'anio').map((o) => o.value)).toEqual(['2026', '2025']);
  });

  it('documentos del docente, copia destacada y pauta de retroalimentación', () => {
    expect(docsOf(list, 'usr_ana').map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(highlightedFor(list[3]!, 'nombre:Docente sin cuenta')).toBe('copia_destacada_01');
    expect(highlightedFor(list[0]!, 'usr_ana')).toBe('');
    const ana = teachersSummary(list, nameOf).find((x) => x.key === 'usr_ana')!;
    const txt = feedbackText(ana, docsOf(list, 'usr_ana'));
    expect(txt.split('\n')).toEqual([
      'Retroalimentación de material · Ana Prueba',
      '3 documentos revisados: 1 crítico, 1 moderado, 1 sin errores relevantes (67% con errores).',
      '',
      'Patrones recurrentes:',
      '• Ortografía / redacción: 2 documentos',
      '• N° de OA erróneo (MINEDUC): 1 documento',
      '',
      'Ejemplos para revisar juntos:',
      '• Guía a (2° Básico, Matemática): OA 5 no corresponde',
      '  Sugerencia: Corregir el OA',
    ]);
  });
});

describe('choques de espacio en acciones pendientes', () => {
  const DAY = '2026-10-14'; // miércoles
  const spaces: Rec[] = [
    { id: 'spc_aud', rev: 1, name: 'Auditorio' },
    { id: 'spc_lab', rev: 1, name: 'Laboratorio' },
  ];
  const courses: Rec[] = [
    { id: 'crs_1', rev: 1, name: '1° Básico A', sala_id: 'spc_lab' },
    { id: 'crs_2', rev: 1, name: '2° Básico A', sala_id: 'spc_aud' },
  ];

  it('detecta choques evento–evento, evento–matriz y reserva–clase sin duplicados; respeta override y suspensiones', () => {
    const res = spaceClashesForDay(DAY, {
      spaces,
      courses,
      blocks: [
        { id: 'blk_1', rev: 1, day: 3, start: '10:00', end: '11:30', type: 'clase', course_id: 'crs_1', subject: 'Ciencias' },
        { id: 'blk_2', rev: 1, day: 3, start: '10:00', end: '11:30', type: 'clase', course_id: 'crs_2', subject: 'Música' },
      ],
      matrix: [
        { id: 'mtx_1', rev: 1, category: 'REUNION_FIJA', day: 3, start: '08:00', end: '09:00', title: 'Consejo', space_id: 'spc_aud' },
        { id: 'mtx_2', rev: 1, category: 'TALLER_ACLE', day: 3, start: '15:00', end: '16:30', title: 'Teatro', space_id: 'spc_aud' },
      ],
      events: [
        // Reemplaza mtx_1: no debe chocar con ella.
        { id: 'cal_ov', rev: 1, date: DAY, time: '08:00-09:00', title: 'Consejo ampliado', space_id: 'spc_aud', fixed_override_id: 'mtx_1' },
        { id: 'cal_1', rev: 1, date: DAY, time: '15:00-16:00', title: 'Acto cívico', space_id: 'spc_aud' },
        { id: 'cal_2', rev: 1, date: DAY, time: '15:30-16:30', title: 'Charla', space_id: 'spc_aud' },
      ],
      bookings: [
        { id: 'res_1', rev: 1, date: DAY, start: '10:30', end: '11:30', space_id: 'spc_lab', course_id: 'crs_2', activity: 'Experimento' },
        { id: 'res_2', rev: 1, date: DAY, start: '10:30', end: '11:30', space_id: 'spc_aud', activity: 'Ensayo' },
      ],
      // crs_2 está suspendido todo el día, así que blk_2 no choca con res_2.
      suspensions: [{ id: 'sus_1', rev: 1, date_from: DAY, date_to: DAY, courses: ['crs_2'], jornada: 'completa' }],
      weeks: [],
    });

    expect(res.count).toBe(4);
    expect(res.summary.some((s) => s.includes('Consejo ampliado') && s.includes('Consejo'))).toBe(false);
    expect(res.summary.some((s) => s.includes('Acto cívico') && s.includes('Charla'))).toBe(true);
    expect(res.summary.some((s) => s.includes('Acto cívico') && s.includes('Teatro'))).toBe(true);
    expect(res.summary.some((s) => s.includes('Charla') && s.includes('Teatro'))).toBe(true);
    expect(res.summary.some((s) => s.includes('Laboratorio') && s.includes('Experimento') && s.includes('Clase 1° Básico A'))).toBe(true);
    expect(res.summary.some((s) => s.includes('Clase 2° Básico A'))).toBe(false);

    const items = pendingActions({ uncovered: [], requests: [], spaceClashes: [res], findings: [] });
    expect(items).toEqual([
      expect.objectContaining({
        group: 'Choques de espacio',
        kind: 'c',
        date: DAY,
        title: 'Miércoles 14 Oct: 4 choques de espacio',
      }),
    ]);
  });

  it('no reporta choques de clase en un feriado', () => {
    const res = spaceClashesForDay(DAY, {
      spaces,
      courses,
      blocks: [{ id: 'blk_1', rev: 1, day: 3, start: '10:00', end: '11:30', type: 'clase', course_id: 'crs_1', subject: 'Ciencias' }],
      matrix: [],
      events: [{ id: 'cal_fer', rev: 1, date: DAY, title: 'Feriado institucional', section: 'INFO' }],
      bookings: [{ id: 'res_1', rev: 1, date: DAY, start: '10:30', end: '11:30', space_id: 'spc_lab', activity: 'Taller' }],
      suspensions: [],
      weeks: [],
    });
    expect(res.count).toBe(0);
  });
});
