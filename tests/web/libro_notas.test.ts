import { describe, expect, it } from 'vitest';
import { teacherRecordId } from '../../backends/api-libro/src/teacher_rules';
import { ApiError } from '../../apps/web/src/lib/api';
import { asignaturaDeTexto, asignaturasPara, guardarApunte, idApunte, porCompartir, semestreDe, type Clave } from '../../apps/web/src/lib/apuntes';
import { columnasDe, evaluacionesPorTraer, filasDe, leerNota, leerPegado, ponerColumnas, ponerNotas, promedio, quitarColumna, textoNota, type Columna } from '../../apps/web/src/lib/libroNotas';
import type { MutateOp, Rec } from '../../apps/web/src/lib/sync';

const col = (id: string, peso = 1, fecha = ''): Columna => ({ id, titulo: id, fecha, evaluacion_id: '', peso });
const K: Clave = { kind: 'notas', course_id: 'crs_1a', asignatura: 'matematica', periodo: 's1', author_id: 'usr_ana' };
const CAT = [
  { id: 'lenguaje-y-comunicacion', nombre: 'Lenguaje y Comunicación' },
  { id: 'matematica', nombre: 'Matemática' },
  { id: 'educacion-fisica-y-salud', nombre: 'Educación Física y Salud' },
  { id: 'educacion-fisica-y-salud-1', nombre: 'Educación Física y Salud 1' },
];

describe('notas de apoyo', () => {
  it('acepta 45, 4,5, 4.5 y 5; rechaza lo que no es una nota', () => {
    expect(['45', '4,5', '4.5', '5', ' 70 ', 'na', ''].map(leerNota)).toEqual([45, 45, 45, 50, 70, 'NA', '']);
    expect(['71', '7,5', '0', '8', '09', '450', 'x'].map(leerNota)).toEqual(Array(7).fill(null));
    expect([45, 70, 'NA', ''].map((n) => textoNota(n as number))).toEqual(['4,5', '7,0', 'NA', '']);
  });
  it('NA y vacío no entran al promedio; pondera y redondea', () => {
    expect(promedio({ a: 40, b: 'NA' }, [col('a'), col('b'), col('c')])).toBe(40);
    expect(promedio({ a: 39, b: 40 }, [col('a'), col('b')])).toBe(40);
    expect(promedio({ a: 70, b: 40 }, [col('a', 1), col('b', 2)])).toBe(50);
    expect(promedio({ b: 'NA' }, [col('b')])).toBeNull();
    expect(promedio(undefined, [col('a')])).toBeNull();
  });
  it('pone y borra notas sin tocar las demás; una columna quitada se lleva las suyas', () => {
    let d = ponerColumnas({}, [col('b', 1, '2027-05-02'), col('a', 1, '2027-04-01')]);
    expect(columnasDe(d).map((c) => c.id)).toEqual(['a', 'b']);
    d = ponerNotas(d, [{ student: 'stu_1', columna: 'a', nota: 45 }, { student: 'stu_1', columna: 'b', nota: 60 }, { student: 'stu_2', columna: 'a', nota: 'NA' }, { student: 'stu_2', columna: 'zz', nota: 70 }]);
    expect(filasDe(d)).toEqual({ stu_1: { a: 45, b: 60 }, stu_2: { a: 'NA' } });
    expect(filasDe(ponerNotas(d, [{ student: 'stu_2', columna: 'a', nota: '' }]))).toEqual({ stu_1: { a: 45, b: 60 } });
    expect(filasDe(quitarColumna(d, 'a'))).toEqual({ stu_1: { b: 60 } });
  });
  it('trae del calendario solo las sumativas del curso, asignatura y semestre que faltan', () => {
    const e = (id: string, x: Record<string, unknown> = {}) => ({ id, rev: 1, course_id: 'crs_1a', asignatura: 'matematica', date: '2027-04-10', tipo: 'prueba', titulo: id, ...x }) as Rec;
    const evals = [e('evl_1'), e('evl_2', { tipo: 'formativa' }), e('evl_3', { date: '2027-09-01' }), e('evl_4', { asignatura: 'ingles' }), e('evl_5', { course_id: 'crs_2a' }), e('evl_6', { date: '2027-03-20' })];
    expect(evaluacionesPorTraer(evals, K, [col('evl_1')], semestreDe).map((c) => c.id)).toEqual(['evl_6']);
  });
  it('pega desde una planilla de cálculo y cuenta lo que no pudo leer', () => {
    expect(leerPegado('4,5\t60\r\nxx\tNA\r\n70\t70\r\n', { fila: 0, col: 0 }, ['s1', 's2'], ['a', 'b'])).toEqual({
      cambios: [{ student: 's1', columna: 'a', nota: 45 }, { student: 's1', columna: 'b', nota: 60 }, { student: 's2', columna: 'b', nota: 'NA' }],
      malas: 3,
    });
  });
});

describe('apuntes', () => {
  it('el id coincide con el que exige el servidor', () => {
    expect(idApunte(K)).toBe(teacherRecordId({ ...K }, K.author_id));
    const clases: Clave = { ...K, kind: 'clases', periodo: '2027-04' };
    expect(idApunte(clases)).toBe(teacherRecordId({ ...clases }, K.author_id));
  });
  it('reconoce la asignatura del horario; si no está en el catálogo usa el texto', () => {
    const id = (t: string) => asignaturaDeTexto(t, CAT)?.id;
    expect([id('Lenguaje'), id('Matemáticas'), id('Ed. Física'), id('MATEMÁTICA · taller'), id('Religión')]).toEqual(['lenguaje-y-comunicacion', 'matematica', 'educacion-fisica-y-salud', 'matematica', 'religion']);
    expect(asignaturaDeTexto('Lenguaje', [{ id: 'lengua-y-literatura', nombre: 'Lengua y Literatura' }])?.id).toBe('lengua-y-literatura');
    // Dos posibles: no adivina.
    expect(asignaturaDeTexto('Historia', [{ id: 'h1', nombre: 'Historia (FG): Mundo global' }, { id: 'h2', nombre: 'Historia (FG): Chile' }])?.id).toBe('historia');
    expect(asignaturaDeTexto('', CAT)).toBeNull();
  });
  it('ofrece primero las asignaturas propias', () => {
    const b = (user_id: string, subject: string) => ({ id: subject, rev: 1, user_id, subject, course_id: 'crs_1a', type: 'clase' }) as Rec;
    const r = asignaturasPara(CAT, [b('usr_ana', 'Matemática'), b('usr_ana', 'Religión'), b('usr_otro', 'Lenguaje')], 'crs_1a', 'usr_ana');
    expect(r.mias.map((a) => a.id)).toEqual(['matematica', 'religion']);
    expect(r.otras.map((a) => a.id)).not.toContain('matematica');
  });
  it('compartir abarca los demás períodos de la misma materia, no lo ajeno', () => {
    const r = (id: string, x: Record<string, unknown> = {}) => ({ ...K, id, rev: 1, visibility: 'propio', ...x }) as unknown as Rec;
    expect(porCompartir([r('1'), r('2', { periodo: 's2' }), r('3', { asignatura: 'ingles' }), r('4', { author_id: 'usr_otro' }), r('5', { visibility: 'compartido' })], K, true).map((x) => x.id)).toEqual(['1', '2']);
  });
  it('si otro dispositivo guardó antes, conserva los dos cambios', async () => {
    let server = { ...K, id: idApunte(K), rev: 5, ...ponerNotas(ponerColumnas({}, [col('a')]), [{ student: 'stu_2', columna: 'a', nota: 60 }]) } as unknown as Rec;
    let local = { ...server, rev: 4, filas: {} } as Rec;
    const enviados: MutateOp[] = [];
    await guardarApunte(
      {
        get: () => local,
        select: () => [local],
        sync: async () => void (local = server),
        queueMutate: async ([op]: MutateOp[]) => {
          enviados.push(op!);
          if (op!.expectedRev !== server.rev) throw new ApiError('CONFLICT', 'x');
          server = { ...op!.data, id: op!.id, rev: 6 } as Rec;
          return [];
        },
      },
      K,
      (d) => ponerNotas(d, [{ student: 'stu_1', columna: 'a', nota: 45 }]),
    );
    expect(enviados).toHaveLength(2);
    expect(server.filas).toEqual({ stu_1: { a: 45 }, stu_2: { a: 60 } });
  });
});
