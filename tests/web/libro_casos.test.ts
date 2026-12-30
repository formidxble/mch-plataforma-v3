import { describe, expect, it } from 'vitest';
import { ApiError } from '../../apps/web/src/lib/api';
import { feriadosDe, sumarMeses, terminoHabil } from '../../apps/web/src/lib/diasHabiles';
import { conEtapa, continuar, crearCaso, datosDe, plazosDe, siguienteId, toCaso, type Caso, type Reglas } from '../../apps/web/src/lib/libroCasos';
import { faltasDe, leerFaltas, plazosConvivencia, textoFalta } from '../../apps/web/src/lib/libroConfig';
import { registrosDe } from '../../apps/web/src/lib/libroInformes';
import { origenDe, separar } from '../../apps/web/src/lib/libroReserva';
import type { MutateOp, Rec } from '../../apps/web/src/lib/sync';

const REGLAS: Reglas = { investigacion_meses: 2, suspension_dias: 15, feriados: new Set() };
const caso = (over: Record<string, unknown> = {}): Caso => toCaso({ id: 'cas_2027_0001', rev: 3, status: 'recepcion', date: '2027-05-05', recibido_el: '2027-05-03', materia: 'Prueba', ...over } as Rec);

describe('plazos en meses y días hábiles', () => {
  it('suma meses sin pasarse del último día', () => {
    expect(sumarMeses('2027-05-03', 2)).toBe('2027-07-03');
    expect(sumarMeses('2027-12-31', 2)).toBe('2028-02-29');
    expect(sumarMeses('2026-12-31', 2)).toBe('2027-02-28');
  });
  it('cuenta desde el primer día y salta fines de semana y feriados', () => {
    // Lunes 3 de mayo de 2027.
    expect(terminoHabil('2027-05-03', 1, new Set())).toBe('2027-05-03');
    expect(terminoHabil('2027-05-03', 15, new Set())).toBe('2027-05-21');
    expect(terminoHabil('2027-05-03', 15, new Set(['2027-05-21']))).toBe('2027-05-24');
    expect(terminoHabil('2027-05-08', 1, new Set())).toBe('2027-05-10');
  });
  it('vacaciones e interferiados corren: solo los feriados se descuentan', () => {
    const m = new Map([['2027-05-21', 'Glorias Navales'], ['2027-06-28', 'Interferiado'], ['2027-07-12', 'Vacaciones de invierno'], ['2027-08-02', 'Sin clases']]);
    expect([...feriadosDe(m)]).toEqual(['2027-05-21']);
  });
});

describe('vencimientos de un caso', () => {
  it('la investigación corre desde que se recibió y, una vez iniciada, desde su inicio', () => {
    expect(plazosDe(caso(), REGLAS, '2027-05-05')).toMatchObject([{ id: 'investigacion', vence: '2027-07-03', estado: 'al_dia' }]);
    const c = conEtapa(caso(), 'investigacion', '2027-05-10');
    expect(plazosDe(c, REGLAS, '2027-07-05')).toMatchObject([{ vence: '2027-07-10', estado: 'pronto' }]);
    expect(plazosDe(c, REGLAS, '2027-07-11')).toMatchObject([{ estado: 'vencido' }]);
    expect(plazosDe(conEtapa(c, 'resolucion', '2027-07-01'), REGLAS, '2027-07-11')).toMatchObject([{ estado: 'cumplido' }]);
  });
  it('una suspensión sobre el máximo vence en el máximo y se advierte', () => {
    const con = (hasta: string) => plazosDe(caso({ medidas: [{ id: 'm', tipo: 'suspension', texto: 'x', desde: '2027-05-03', hasta }] }), REGLAS, '2027-05-05').find((p) => p.id === 'm')!;
    expect(con('2027-05-14')).toMatchObject({ vence: '2027-05-14', texto: 'Termina la suspensión de resguardo' });
    expect(con('')).toMatchObject({ vence: '2027-05-21' });
    expect(con('2027-06-30')).toMatchObject({ vence: '2027-05-21', texto: 'Suspensión de resguardo sobre el máximo' });
  });
  it('ordena por fecha, deja lo cumplido al final y un caso cerrado no tiene pendientes', () => {
    const plazos = [{ id: 'a', texto: 'A', fecha: '2027-06-01', cumplido: false }, { id: 'b', texto: 'B', fecha: '2027-05-06', cumplido: true }];
    expect(plazosDe(caso({ plazos }), REGLAS, '2027-05-05').map((p) => p.id)).toEqual(['a', 'investigacion', 'b']);
    expect(plazosDe(caso({ plazos, status: 'cerrado' }), REGLAS, '2028-01-01').every((p) => p.estado === 'cumplido')).toBe(true);
  });
});

describe('número y guardado', () => {
  it('el número sigue al mayor del año', () => {
    expect(siguienteId([], 2027)).toBe('cas_2027_0001');
    expect(siguienteId(['cas_2027_0009', 'cas_2027_0014', 'cas_2026_0099'], 2027)).toBe('cas_2027_0015');
  });
  it('si el número ya existe toma el siguiente; otro error se informa', async () => {
    const usados = new Set(['cas_2027_0002', 'cas_2027_0003']);
    const pedidos: string[] = [];
    const sync = {
      select: () => [{ id: 'cas_2027_0001', rev: 1 }],
      mutate: async (ops: MutateOp[]) => {
        pedidos.push(ops[0]!.id);
        if (usados.has(ops[0]!.id)) throw new ApiError('CONFLICT', 'x');
        return [];
      },
    };
    expect(await crearCaso(sync, 2027, caso())).toBe('cas_2027_0004');
    expect(pedidos).toEqual(['cas_2027_0002', 'cas_2027_0003', 'cas_2027_0004']);
    const falla = { ...sync, mutate: async () => Promise.reject(new ApiError('FORBIDDEN', 'x')) };
    await expect(crearCaso(falla, 2027, caso())).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('cursos y estudiantes salen de los participantes, y nada se pierde al guardar', () => {
    const c = caso({ participantes: [{ student_id: 'stu_1', course_id: 'crs_1a', rol: 'afectado' }, { student_id: 'stu_2', course_id: 'crs_1a', rol: 'testigo' }], gestiones: [{ id: 'g', fecha: '2027-05-05', texto: 'Se llamó', por: 'X' }] });
    const d = datosDe(c);
    expect(d).toMatchObject({ student_ids: ['stu_1', 'stu_2'], course_ids: ['crs_1a'] });
    expect(d).not.toHaveProperty('rev');
    expect(toCaso({ ...d, id: c.id, rev: c.rev } as Rec)).toEqual(c);
  });
  it('al continuar en otro año conserva plazos y queda enlazado', () => {
    const c = conEtapa(caso({ vinculos: ['sev_1'] }), 'investigacion', '2027-12-10');
    expect(continuar(c)).toMatchObject({ viene_de: 'cas_2027_0001', vinculos: [], status: 'investigacion', etapas: c.etapas });
  });
});

describe('faltas del reglamento', () => {
  it('lee un listado pegado y señala las líneas con problemas', () => {
    let n = 0;
    const r = leerFaltas('Leve; Interrumpir; Conversación | Aviso\nGRAVÍSIMA\tAgredir\tSuspensión\n\nmedia; Otra\ngrave', () => `flt_${++n}`);
    expect(r.faltas).toEqual([{ id: 'flt_1', nombre: 'Interrumpir', gravedad: 'leve', medidas: ['Conversación', 'Aviso'] }, { id: 'flt_2', nombre: 'Agredir', gravedad: 'gravisima', medidas: ['Suspensión'] }]);
    expect(r.errores).toHaveLength(2);
    const config = [{ id: 'lcf_faltas', rev: 1, faltas: [...r.faltas].reverse(), plazos: { investigacion_meses: 1, suspension_dias: 900 } }];
    expect(faltasDe(config).map(textoFalta)).toEqual(['Leve · Interrumpir', 'Gravísima · Agredir']);
    expect(plazosConvivencia(config)).toEqual({ investigacion_meses: 1, suspension_dias: 15 });
  });
});

it('un archivo de un caso no entra a informes ni a «Mis acciones», ni como cuenta', () => {
  const ev = { id: 'ev_1', rev: 1, scope_type: 'case', scope_id: 'cas_2027_0001', uploaded_by: 'usr_c', confidentiality: 'restricted' };
  expect(separar('evidences', [ev], origenDe([], []), true)).toEqual({ visibles: [], sensibles: 0, reservados: 0 });
  expect(registrosDe('usr_c', { events: [], courseEvents: [], plans: [], evidences: [ev] }).evidences).toEqual([]);
});
