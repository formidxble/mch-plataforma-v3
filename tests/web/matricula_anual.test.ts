import { describe, expect, it } from 'vitest';
import { digitoVerificador, runFormato } from '../../apps/web/src/lib/libroPlanillas';
import { MENSAJES, previsualizarMatricula, SIN_CURSO, SIN_NIVEL, type Enrollment, type FilaAnual, type VistaMatricula } from '../../apps/web/src/lib/matriculaAnual';
import type { Rec } from '../../apps/web/src/lib/sync';
import type { HojaLeida } from '../../apps/web/src/lib/xlsxLeer';

// Todo es inventado: RUN correlativos con dígito calculado y nombres de relleno.
const conDv = (cuerpo: number) => `${cuerpo}${digitoVerificador(String(cuerpo))}`;
const run = (n: number) => conDv(5_000_000 + n);
const ipe = (n: number) => conDv(100_000_000 + n);
const L = 'abcdefghijklmnop';
const cursos = ['1° Básico A', '1° Básico B', '2° Básico A', 'Kínder'].map((name, i) => ({ id: `crs_${i}`, rev: 1, name, status: 'activo' })) as Rec[];
const st = (n: number, x: Record<string, unknown> = {}) => ({ id: `stu_${n}`, rev: 10 + n, status: 'activo', course_id: 'crs_0', rut: runFormato(run(n)), rut_norm: run(n), nombres: `Nombre${L[n]}`, apellido_paterno: `Prueba${L[n]}`, apellido_materno: `Caso${L[n]}`, ...x }) as Rec;
const enr = (n: number, x: Partial<Enrollment> = {}): Enrollment => ({ id: `enr_${n}`, rev: 20 + n, student_id: `stu_${n}`, anio: 2027, numero: String(100 + n), nivel: '1° Básico', course_id: 'crs_0', status: 'matriculada', movimientos: [], ...x });

const CAB = ['N° matrícula', 'Estado', 'RUN', 'Nombres', 'Apellido paterno', 'Apellido materno', 'Nivel 2027', 'Letra', 'Curso de procedencia', 'Fecha envío', 'Fecha matrícula', 'Fecha ingreso', 'Fecha retiro', 'Fecha reincorporación', 'Última modificación'] as const;
type Fila = Partial<Record<(typeof CAB)[number], string | number>>;
const fila = (n: number, x: Fila = {}) => {
  const base: Fila = { 'N° matrícula': 100 + n, Estado: 'Matriculada', RUN: runFormato(run(n)), Nombres: `Nombre${L[n]}`, 'Apellido paterno': `Prueba${L[n]}`, 'Apellido materno': `Caso${L[n]}`, 'Nivel 2027': '1° Básico', Letra: 'A', 'Fecha matrícula': '15/12/2026', ...x };
  return CAB.map((c) => base[c] ?? '');
};
const hoja = (rows: (string | number)[][], name = 'Fichas'): HojaLeida => ({ name, rows: [[...CAB], ...rows] });
const ver = (rows: (string | number)[][], estudiantes: Rec[] = [], matriculas: Enrollment[] = []) => previsualizarMatricula([hoja(rows)], 2027, estudiantes, matriculas, cursos);
const una = (x: Fila, estudiantes: Rec[] = [], matriculas: Enrollment[] = [], n = 1) => ver([fila(n, x)], estudiantes, matriculas).filas[0]!;

describe('D1 · encabezados, año y hojas', () => {
  it('lee los encabezados del Excel exportado', () => {
    const f = una({ 'Curso de procedencia': 'Kínder', 'Fecha envío': '01/12/2026' });
    expect(f).toMatchObject({ hoja: 'Fichas', fila: 2, anio: 2027, run: run(1), nivel: '1° Básico', letra: 'A', course_id: 'crs_0', procedencia: 'Kínder', estadoOriginal: 'Matriculada', status: 'matriculada', numero: '101', fecha_envio: '2026-12-01', fecha_matricula: '2026-12-15', conflictos: [], resultado: 'alta' });
  });

  it('lee los encabezados técnicos y separa contactos, autorizados y salud', () => {
    const rows = [
      ['numero_matricula', 'estado', 'est_run', 'est_nombres', 'est_apellido_paterno', 'est_apellido_materno', 'fechaNacimiento', 'est_sexo', 'direccion', 'comuna', 'nivel', 'curso_procedencia', 'fecha_matricula', 'apo_es', 'mad_nombre', 'mad_telefono', 'mad_correo', 'pad_nombre', 'sup_nombre', 'sup_parentesco', 'sup_telefono', 'Contacto de emergencia', 'Teléfono de emergencia', 'Autorizado retiro 1', 'Autorizado retiro 2', 'Personas no autorizadas a retirar', 'Alergias', 'Observaciones', 'Color favorito'],
      ['7', 'matriculada', run(1), 'NOMBREB', 'PRUEBAB', 'CASOB', '05/03/2019', 'F', 'CALLE FICTICIA 1', 'PENCO', '1° Básico', 'Kínder', '2026-12-15', 'Madre', 'MADRE FICTICIA', '900000001', 'Madre@example.cl', 'PADRE FICTICIO', 'SUPLENTE FICTICIA', 'Tía', '900000002', 'VECINA FICTICIA', '900000003', 'PERSONA UNO', 'PERSONA DOS', 'PERSONA TRES', 'Dato ficticio', 'Nota ficticia', 'Azul'],
    ];
    const v = previsualizarMatricula([{ name: 'Fichas', rows }], 2027, [st(1)], [], cursos);
    const f = v.filas[0]!;
    expect(f).toMatchObject({ run: run(1), numero: '7', procedencia: 'Kínder', fecha_matricula: '2026-12-15', fecha_ingreso: '', resultado: 'actualizacion' });
    expect(f.datos).toMatchObject({
      nombres: 'Nombreb', fecha_nacimiento: '2019-03-05', sexo: 'Femenino', direccion: 'Calle Ficticia 1', comuna: 'Penco',
      'contacto.madre.nombre': 'Madre Ficticia', 'contacto.padre.nombre': 'Padre Ficticio',
      'contacto.titular.nombre': 'Madre Ficticia', 'contacto.titular.parentesco': 'Madre', 'contacto.titular.telefono': '900000001', 'contacto.titular.email': 'madre@example.cl',
      'contacto.suplente.nombre': 'Suplente Ficticia', 'contacto.suplente.parentesco': 'Tía', 'contacto.suplente.telefono': '900000002',
      'contacto.emergencia.nombre': 'Vecina Ficticia', 'contacto.emergencia.telefono': '900000003',
      'retiro.autorizados.1.nombre': 'Persona Uno', 'retiro.autorizados.2.nombre': 'Persona Dos',
    });
    // La salud va aparte y no llega a la ficha general ni a las diferencias.
    expect(f.salud).toEqual({ alergias: 'Dato ficticio', observaciones: 'Nota ficticia' });
    expect(JSON.stringify([f.datos, f.diferencias])).not.toMatch(/Dato ficticio|Nota ficticia|Persona Tres/i);
    expect(v.columnasIgnoradas.map((c) => c.encabezado)).toEqual(['Color favorito', 'Personas no autorizadas a retirar']);
  });

  it('no supone quién es el titular si el archivo no lo dice', () => {
    const rows = [['RUN', 'Nombres', 'Apellido paterno', 'Madre', 'Nombre apoderado titular', 'Teléfono apoderado titular'], [run(1), 'Nombreb', 'Pruebab', 'Madre Ficticia', '', ''], [run(2), 'Nombrec', 'Pruebac', 'Madre Ficticia', 'Abuela Ficticia', '900000009']];
    const f = previsualizarMatricula([{ name: 'x', rows }], 2027, []).filas;
    expect(f[0]!.datos).not.toHaveProperty(['contacto.titular.nombre']);
    expect(f[1]!.datos).toMatchObject({ 'contacto.titular.nombre': 'Abuela Ficticia', 'contacto.titular.telefono': '900000009' });
  });

  it('marca el año distinto en la fila, el encabezado, la hoja o el título', () => {
    const cab = ['Año', 'RUN', 'Nombres', 'Apellido paterno', 'Nivel', 'Estado'];
    const datos = (n: number, anio: string | number) => [anio, run(n), `Nombre${L[n]}`, `Prueba${L[n]}`, '1° Básico', 'Matriculada'];
    const mezcla = previsualizarMatricula([{ name: 'Fichas', rows: [cab, datos(1, 2027), datos(2, 2026), datos(3, 'otro')] }], 2027, [], [], cursos).filas;
    expect(mezcla.map((f) => [f.anio, f.conflictos, f.resultado])).toEqual([[2027, [], 'alta'], [2026, ['anio_distinto'], 'conflicto'], [2027, ['anio_ilegible'], 'conflicto']]);
    const conflictos = (h: HojaLeida) => previsualizarMatricula([h], 2027, [], [], cursos).filas.map((f) => f.conflictos);
    expect(conflictos({ name: 'Fichas', rows: [CAB.map((c) => c.replace('2027', '2026')), fila(1)] })).toEqual([['anio_distinto']]);
    expect(conflictos(hoja([fila(1)], 'Matrícula 2026'))).toEqual([['anio_distinto']]);
    expect(conflictos({ name: 'Fichas', rows: [['Proceso de matrícula 2026'], [...CAB], fila(1)] })).toEqual([['anio_distinto']]);
    // La fecha de exportación no es el año del proceso.
    expect(conflictos({ name: 'export_2026-12-20', rows: [['Matrícula 2027, exportada el 20/12/2026'], [...CAB], fila(1)] })).toEqual([[]]);
  });

  it('«Curso 2026» junto a «Nivel 2027» es la procedencia', () => {
    const rows = [['RUN', 'Nombres', 'Apellido paterno', 'Curso 2026', 'Nivel 2027'], [run(1), 'Nombreb', 'Pruebab', '1° Básico A', '2° Básico']];
    expect(previsualizarMatricula([{ name: 'x', rows }], 2027, [], [], cursos).filas[0]).toMatchObject({ nivel: '2° Básico', letra: '', procedencia: '1° Básico A', conflictos: [] });
  });

  it('agrupa por hoja o por bloque y avisa lo que no pudo leer', () => {
    const cab = ['RUN', 'Nombres', 'Apellido paterno', 'Estado'];
    const d = (n: number) => [run(n), `Nombre${L[n]}`, `Prueba${L[n]}`, 'Matriculada'];
    const v = previsualizarMatricula([
      { name: '1° Básico A', rows: [cab, d(1)] },
      { name: '2° Básico', rows: [['Listado'], [], cab, d(2), ['Total', 1]] },
      { name: 'Todos', rows: [['1° Básico A'], cab, d(3), [], ['1° Básico B'], cab, d(4)] },
      { name: '1° a 4° Básico', rows: [cab, d(5)] },
      { name: 'Portada', rows: [['Documento de ejemplo']] },
    ], 2027, [], [], cursos);
    expect(v.filas.map((f) => [f.hoja, f.fila, f.nivel, f.letra, f.course_id])).toEqual([
      ['1° Básico A', 2, '1° Básico', 'A', 'crs_0'],
      ['1° a 4° Básico', 2, '', '', ''],
      ['2° Básico', 4, '2° Básico', '', ''],
      ['Todos', 3, '1° Básico', 'A', 'crs_0'],
      ['Todos', 7, '1° Básico', 'B', 'crs_1'],
    ]);
    expect(v.hojasSinLeer).toEqual(['Portada']);
    // El nivel de la fila no puede contradecir al de su hoja.
    expect(previsualizarMatricula([hoja([fila(1, { 'Nivel 2027': '2° Básico' })], '1° Básico A')], 2027, [], [], cursos).filas[0]!.conflictos).toEqual(['nivel_contradictorio']);
  });

  it('una fila con datos y sin identidad queda a la vista', () => {
    expect(una({ RUN: '', Nombres: '', 'Apellido paterno': '', 'Apellido materno': '' }).conflictos).toEqual(['sin_identidad']);
  });
});

describe('D2 · fechas, nivel y curso', () => {
  it('mantiene separadas las cinco fechas', () => {
    const f = una({ 'Fecha envío': '01/12/2026', 'Fecha matrícula': '15/12/2026', 'Fecha ingreso': 46450, 'Fecha retiro': '10/04/2027', 'Fecha reincorporación': '2027-05-03', 'Última modificación': '03/05/2027 09:30' });
    expect(f).toMatchObject({ fecha_envio: '2026-12-01', fecha_matricula: '2026-12-15', fecha_ingreso: '2027-03-04', fecha_retiro: '2027-04-10', fecha_reincorporacion: '2027-05-03', modificacion: '2027-05-03T09:30', conflictos: [] });
  });

  it('nunca toma la fecha de matrícula como ingreso, ni descarta una fecha ilegible', () => {
    const f = una({}, [st(1, { matricula: { fecha_ingreso: '2020-03-04' } })]);
    expect(f.fecha_ingreso).toBe('');
    expect(f.diferencias).toEqual([{ campo: 'matricula.fecha_ingreso', actual: '2020-03-04', entrante: '', aplicar: false, origen_vacio: true }]);
    expect(una({ 'Fecha matrícula': 'mediados de diciembre' }).conflictos).toEqual(['fecha_ilegible']);
  });

  it('asigna el curso solo si nivel y letra calzan con uno', () => {
    const curso = (nivel: string, letra = '') => { const f = una({ 'Nivel 2027': nivel, Letra: letra }); return [f.nivel, f.letra, f.course_id, f.conflictos.join()]; };
    expect(curso('1° Básico', 'B')).toEqual(['1° Básico', 'B', 'crs_1', '']);
    expect(curso('1° Básico B')).toEqual(['1° Básico', 'B', 'crs_1', '']);
    expect(curso('1° Básico')).toEqual(['1° Básico', '', '', '']);
    expect(curso('2° Básico')).toEqual(['2° Básico', '', '', '']); // Hay un solo 2°, pero falta la letra.
    expect(curso('NT2')).toEqual(['Kínder', '', 'crs_3', '']);
    expect(curso('1° Básico', 'C')).toEqual(['1° Básico', 'C', '', '']);
    expect(curso('1° Básico A', 'B')[3]).toBe('nivel_contradictorio');
    expect(curso('Taller')).toEqual(['Taller', '', '', 'nivel_no_reconocido']);
    expect(curso('')[3]).toBe('sin_nivel');
    const dobles = [...cursos, { id: 'crs_9', rev: 1, name: '1° Básico A', status: 'activo' } as Rec];
    expect(previsualizarMatricula([hoja([fila(1)])], 2027, [], [], dobles).filas[0]!.course_id).toBe('');
  });
});

describe('D3 · repetidas e independencia del orden', () => {
  const estudiantes = [st(1), st(2), st(3), st(4), st(5), st(6, { rutes_anteriores: [runFormato(run(9))] })];
  const rows = [
    fila(1, { Estado: 'Enviada', 'N° matrícula': '', 'Fecha matrícula': '', 'Última modificación': '01/12/2026' }),
    fila(1, { 'Última modificación': '15/12/2026' }),
    fila(2), fila(2, { 'N° matrícula': 999 }),
    fila(3), fila(3, { 'Fecha retiro': '20/12/2026', Estado: 'Retirada' }),
    fila(4, { 'Última modificación': '15/12/2026 10:00' }), fila(4, { 'Última modificación': '15/12/2026 11:00' }),
    fila(5), fila(5),
    fila(6), fila(6, { RUN: runFormato(run(9)) }),
    fila(7), fila(7, { 'Fecha matrícula': '16/12/2026' }),
    fila(8, { 'N° matrícula': 101 }),
  ];
  const cuerpo = (f: FilaAnual) => { const { fila: _f, duplicadaDe: _d, ...resto } = f; return JSON.stringify(resto); };
  const normal = ver(rows, estudiantes);

  it('detecta cada discrepancia y bloquea todas las filas implicadas', () => {
    const c = normal.filas.map((f) => f.conflictos.join());
    expect(c[0]).toBe('duplicado_estado,duplicado_fecha_matricula,duplicado_modificacion,duplicado_numero');
    expect(c[1]).toBe(`${c[0]},numero_repetido`);
    expect(c.slice(2, 4)).toEqual(['duplicado_numero', 'duplicado_numero']);
    expect(c.slice(4, 6)).toEqual(Array(2).fill('duplicado_estado,duplicado_fecha_retiro'));
    expect(c.slice(6, 8)).toEqual(Array(2).fill('duplicado_modificacion'));
    expect(c.slice(10, 12)).toEqual(Array(2).fill('duplicado_run'));
    expect(c.slice(12, 14)).toEqual(Array(2).fill('duplicado_fecha_matricula'));
    expect(c[14]).toBe('numero_repetido');
  });

  it('una copia idéntica se excluye y dice qué fila la representa', () => {
    expect(normal.filas.slice(8, 10).map((f) => [f.resultado, f.duplicadaDe])).toEqual([['actualizacion', undefined], ['exclusion', { hoja: 'Fichas', fila: 10 }]]);
  });

  it('invertir las filas de una hoja da las mismas decisiones', () => {
    const invertida = ver([...rows].reverse(), [...estudiantes].reverse());
    // La fila `k` del original quedó en la posición simétrica.
    const lugar = new Map(invertida.filas.map((f) => [rows.length + 3 - f.fila, f]));
    for (const f of normal.filas) {
      const g = lugar.get(f.fila)!;
      // De dos copias idénticas se excluye una; cuál de ellas es indiferente porque dicen lo mismo.
      if (f.run !== run(5)) expect(cuerpo(g)).toBe(cuerpo(f));
    }
    expect(invertida.filas.map(cuerpo).sort()).toEqual(normal.filas.map(cuerpo).sort());
    expect({ ...invertida, filas: [] }).toEqual({ ...normal, filas: [] });
  });

  it('invertir las hojas da exactamente la misma vista, también por hoja y fila', () => {
    const hojas = [hoja(rows.filter((_, i) => i % 2 === 0), 'Uno'), hoja(rows.filter((_, i) => i % 2), 'Dos')];
    const a = previsualizarMatricula(hojas, 2027, estudiantes, [], cursos);
    expect(previsualizarMatricula([...hojas].reverse(), 2027, [...estudiantes].reverse(), [], [...cursos].reverse())).toEqual(a);
    expect(a.filas.find((f) => f.run === run(1))!.conflictos).toContain('duplicado_estado');
  });

  it('una hoja resumen con menos columnas no genera conflicto; datos partidos entre filas, sí', () => {
    const resumen = { name: 'Resumen', rows: [['RUN', 'Nombres', 'Apellido paterno', 'Estado'], [run(1), 'Nombreb', 'Pruebab', 'Matriculada']] };
    for (const hojas of [[resumen, hoja([fila(1)])], [hoja([fila(1)]), resumen]]) {
      expect(previsualizarMatricula(hojas, 2027, [], [], cursos).filas.map((f) => [f.hoja, f.resultado])).toEqual([['Fichas', 'alta'], ['Resumen', 'exclusion']]);
    }
    const partidas = ver([fila(1, { 'Fecha ingreso': '04/03/2027' }), fila(1, { 'Fecha envío': '01/12/2026' })]).filas;
    expect(partidas.map((f) => f.conflictos)).toEqual(Array(2).fill(['duplicado_complementario']));
  });
});

describe('D4 · estado e identidad', () => {
  it('conserva el estado original y nunca matricula lo que no está matriculado', () => {
    const casos: [string, string, string][] = [
      ['Enviada', 'enviada', 'pendiente'], ['Enviada por la familia', 'enviada', 'pendiente'], ['Borrador', 'borrador', 'pendiente'], ['Pendiente', 'pendiente', 'pendiente'], ['Sin iniciar', 'pendiente', 'pendiente'],
      ['En proceso', 'pendiente', 'pendiente'], ['Desbloqueada', 'pendiente', 'pendiente'], ['Prematriculada', 'enviada', 'pendiente'], ['', 'pendiente', 'pendiente'],
      ['Matriculado', 'matriculada', 'alta'], ['Retirada', 'retirada', 'exclusion'], ['Anulada', 'anulada', 'exclusion'], ['No matriculada', 'pendiente', 'conflicto'],
    ];
    for (const [Estado, status, resultado] of casos) expect(una({ Estado }), Estado).toMatchObject({ estadoOriginal: Estado, status, resultado, seleccionada: false });
    expect(una({ Estado: 'Enviada' }).advertencias).toContain('formalizacion_previa');
    expect(una({ 'Fecha retiro': '10/04/2027' }).conflictos).toEqual(['retiro_contradictorio']);
  });

  it('vincula por RUN actual o anterior, con las revisiones para escribir', () => {
    const previo = st(2, { rutes_anteriores: [runFormato(run(1))], nombres: 'Nombreb', apellido_paterno: 'Pruebab', apellido_materno: 'Casob' });
    expect(una({}, [previo])).toMatchObject({ student_id: 'stu_2', expectedStudentRev: 12, id: '', expectedRev: 0, candidatos: [], advertencias: ['run_anterior'], resultado: 'actualizacion' });
    expect(una({}, [st(1)], [enr(1)])).toMatchObject({ student_id: 'stu_1', expectedStudentRev: 11, id: 'enr_1', expectedRev: 21, resultado: 'actualizacion' });
    expect(una({})).toMatchObject({ student_id: '', expectedStudentRev: 0, id: '', expectedRev: 0, resultado: 'alta' });
  });

  it('un RUN compartido por dos fichas no vincula ninguna', () => {
    expect(una({}, [st(2, { rutes_anteriores: [run(1)] }), st(1)])).toMatchObject({ student_id: '', candidatos: ['stu_1', 'stu_2'], conflictos: ['run_ambiguo'], resultado: 'conflicto', seleccionada: false });
  });

  it('homónimos, IPE y RUN malos van a candidatos, nunca se unen', () => {
    const homonimo = st(3, { nombres: 'Nombreb', apellido_paterno: 'Pruebab', apellido_materno: 'Casob' });
    const duda = (x: Fila, s: Rec[] = [homonimo]) => { const f = una(x, s); return [f.student_id, f.candidatos, f.conflictos, f.resultado, f.seleccionada]; };
    expect(duda({})).toEqual(['', ['stu_3'], ['homonimo'], 'conflicto', false]);
    expect(duda({ RUN: '' })).toEqual(['', ['stu_3'], ['sin_run'], 'conflicto', false]);
    // Un IPE tiene dígito verificador válido, pero no es un RUN, aunque venga en esa columna y calce con una ficha.
    expect(duda({ RUN: runFormato(ipe(1)) })).toEqual(['', ['stu_3'], ['identificador_provisorio'], 'conflicto', false]);
    expect(duda({ RUN: ipe(1) }, [st(4, { rut: ipe(1), rut_norm: ipe(1) })])).toEqual(['', ['stu_4'], ['identificador_provisorio'], 'conflicto', false]);
    expect(duda({ RUN: 'P5000001-X' })).toEqual(['', ['stu_3'], ['identificador_provisorio'], 'conflicto', false]);
    const malo = `${run(1).slice(0, -1)}-${run(1).endsWith('1') ? '2' : '1'}`;
    expect(duda({ RUN: malo })).toEqual(['', ['stu_3'], ['run_invalido'], 'conflicto', false]);
    const rows = [['RUN', 'IPE', 'Nombres', 'Apellido paterno'], ['', `IPE ${ipe(2)}`, 'Nombrea', 'Pruebaa']];
    expect(previsualizarMatricula([{ name: 'x', rows }], 2027, []).filas[0]).toMatchObject({ run: '', provisorio: ipe(2), candidatos: [], resultado: 'conflicto' });
  });

  it('dos filas nuevas con el mismo nombre y distinto RUN se revisan', () => {
    const v = ver([fila(1), fila(2, { Nombres: 'Nombreb', 'Apellido paterno': 'Pruebab', 'Apellido materno': 'Casob' })]);
    expect(v.filas.map((f) => f.conflictos)).toEqual(Array(2).fill(['homonimo_en_archivo']));
  });

  it('identidad o número incompatibles bloquean la coincidencia por RUN', () => {
    expect(una({ Nombres: 'Otra', 'Apellido paterno': 'Persona', 'Apellido materno': 'Distinta' }, [st(1)])).toMatchObject({ student_id: 'stu_1', candidatos: ['stu_1'], conflictos: ['identidad_incompatible'], resultado: 'conflicto' });
    const rows = [['RUN', 'Nombres', 'Apellido paterno', 'Fecha nacimiento'], [run(1), 'Nombreb', 'Pruebab', '05/03/2019']];
    expect(previsualizarMatricula([{ name: 'x', rows }], 2027, [st(1, { fecha_nacimiento: '2018-03-05' })]).filas[0]).toMatchObject({ conflictos: ['fecha_nacimiento_contradictoria'], resultado: 'conflicto' });
    expect(una({ 'N° matrícula': 555 }, [st(1)], [enr(1)]).conflictos).toEqual(['numero_incompatible']);
    expect(una({ 'N° matrícula': '0101' }, [st(1)], [enr(1)]).conflictos).toEqual([]);
    expect(una({ 'N° matrícula': 102 }, [st(1)], [enr(2)]).conflictos).toEqual(['numero_ocupado']);
    expect(una({}, [st(1)], [enr(1), enr(1, { id: 'enr_x' })])).toMatchObject({ id: '', conflictos: ['matriculas_multiples'] });
  });

  it('distingue reincorporación de un archivo atrasado', () => {
    const retirado = st(1, { status: 'retirado', matricula: { fecha_retiro: '2025-10-01' } });
    expect(una({}, [retirado]).resultado).toBe('reincorporacion');
    expect(una({}, [st(1, { status: 'retirado', matricula: { fecha_retiro: '2026-12-20' } })]).conflictos).toEqual(['retiro_posterior']);
    const m = enr(1, { status: 'retirada', fecha_retiro: '2027-04-10' });
    expect(una({}, [st(1)], [m]).conflictos).toEqual(['estado_distinto']);
    expect(una({ 'Fecha retiro': '10/04/2027', 'Fecha reincorporación': '03/05/2027' }, [st(1)], [m])).toMatchObject({ conflictos: [], resultado: 'reincorporacion' });
    expect(una({ Estado: 'Enviada' }, [st(1)], [enr(1)]).conflictos).toEqual(['estado_distinto']);
    expect(una({ Estado: 'Retirada', 'Fecha retiro': '10/04/2027' }, [st(1)], [enr(1)])).toMatchObject({ conflictos: [], resultado: 'exclusion' });
  });
});

describe('D5 · diferencias, resumen y continuidad', () => {
  it('muestra campo por campo y nunca propone borrar lo vigente', () => {
    const rows = [
      ['RUN', 'Nombres', 'Apellido paterno', 'Dirección', 'Comuna', 'Nombre apoderado titular', 'Teléfono apoderado titular', 'Autorizado retiro 1', 'N° matrícula', 'Nivel 2027', 'Estado'],
      [run(1), 'NOMBREB', 'PRUEBAB', 'CALLE NUEVA 2', '', 'PERSONA UNO', '+56 9 0000 0001', 'PERSONA DOS', '', '1° Básico', 'Matriculada'],
    ];
    const s = st(1, { direccion: 'Calle Vieja 1', comuna: 'Penco', contacto: { titular: { nombre: 'Persona Uno', telefono: '900000001', email: 'uno@example.cl' } }, retiro: { autorizados: [{ nombre: 'Persona Tres' }] } });
    const antes = JSON.stringify([rows, s]);
    const f = previsualizarMatricula([{ name: 'x', rows }], 2027, [s], [enr(1)], cursos).filas[0]!;
    expect(f.diferencias).toEqual([
      { campo: 'comuna', actual: 'Penco', entrante: '', aplicar: false, origen_vacio: true },
      { campo: 'course_id', actual: 'crs_0', entrante: '', aplicar: false, origen_vacio: true },
      { campo: 'direccion', actual: 'Calle Vieja 1', entrante: 'Calle Nueva 2', aplicar: false },
      { campo: 'numero', actual: '101', entrante: '', aplicar: false, origen_vacio: true },
      { campo: 'retiro.autorizados', actual: 'Persona Tres', entrante: 'Persona Dos', aplicar: false },
    ]);
    expect(f.datos).not.toHaveProperty('comuna');
    expect(JSON.stringify([rows, s])).toBe(antes);
  });

  it('repetir lo ya aplicado no propone altas ni cambios', () => {
    const f = una({}, [st(1)], [enr(1, { fecha_matricula: '2026-12-15' })]);
    expect([f.resultado, f.diferencias]).toEqual(['actualizacion', []]);
  });

  it('resume por resultado, estado, nivel y curso', () => {
    const v = ver([fila(1), fila(2), fila(3, { Letra: '', Estado: 'Enviada' }), fila(4, { 'Nivel 2027': '2° Básico', Estado: 'Retirada' }), fila(5, { 'Nivel 2027': '', Letra: '', Estado: 'Borrador' }), fila(6, { RUN: '' })], [st(2)]);
    expect(v.resumen).toEqual({
      total: 6,
      porResultado: { alta: 1, actualizacion: 1, reincorporacion: 0, pendiente: 2, exclusion: 1, conflicto: 1 },
      porEstado: { pendiente: 0, borrador: 1, enviada: 1, matriculada: 3, retirada: 1, anulada: 0 },
      porNivel: { '1° Básico': 4, '2° Básico': 1, [SIN_NIVEL]: 1 },
      porCurso: { crs_0: 3, crs_2: 1, [SIN_CURSO]: 2 },
    });
    expect(v.filas.every((f) => !f.seleccionada)).toBe(true);
  });

  it('señala la continuidad pendiente, sin egresados, retirados ni casos ya resueltos', () => {
    const estudiantes = [st(1), st(2), st(3, { status: 'retirado' }), st(4, { status: 'egresado' }), st(5, { status: 'retirado' }), st(6), st(7), st(8, { deleted_at: 1 })];
    const matriculas = [enr(4, { anio: 2026 }), enr(5, { status: 'enviada', numero: '' }), enr(6), enr(7, { anio: 2026 }), enr(9, { anio: 2026 }), enr(10, { anio: 2026, status: 'anulada' })];
    const de = (v: VistaMatricula) => v.continuidadPendiente;
    expect(de(ver([fila(1)], estudiantes, matriculas))).toEqual(['stu_2', 'stu_5', 'stu_7', 'stu_9']);
    // Una fila de otro año o de identidad dudosa no confirma a nadie.
    expect(de(previsualizarMatricula([hoja([fila(1)], 'Matrícula 2026')], 2027, [st(1)]))).toEqual(['stu_1']);
    expect(de(ver([fila(1, { RUN: '' })], [st(1)]))).toEqual(['stu_1']);
  });

  it('todo código tiene su texto', () => {
    const v = ver([fila(1), fila(1, { Estado: 'x', 'Fecha retiro': 'y' }), fila(2, { RUN: '', Letra: '?' })], [st(2)]);
    for (const c of v.filas.flatMap((f) => [...f.conflictos, ...f.advertencias])) expect(MENSAJES[c], c).toBeTruthy();
  });
});

describe('regresiones Ronda 1 (Claude Opus + Gemini Neon)', () => {
  it('excluye matrículas anuladas de unicidad, número ocupado y continuidad pendiente', () => {
    const anulada = enr(1, { id: 'enr_1_anu', rev: 5, status: 'anulada', numero: '101' });
    const vigente = enr(1, { id: 'enr_1_vig', rev: 8, status: 'matriculada', numero: '205' });
    // 1. Anulada + vigente: solo enlaza a la vigente sin `matriculas_multiples`.
    const conDos = una({ 'N° matrícula': '205' }, [st(1)], [anulada, vigente]);
    expect(conDos.conflictos).toEqual([]);
    expect([conDos.id, conDos.expectedRev]).toEqual(['enr_1_vig', 8]);
    // 2. Solo anulada: la fila nueva entra con id vacío y expectedRev 0.
    const soloAnulada = una({ 'N° matrícula': '205' }, [st(1)], [anulada]);
    expect(soloAnulada.conflictos).toEqual([]);
    expect([soloAnulada.id, soloAnulada.expectedRev, soloAnulada.resultado]).toEqual(['', 0, 'actualizacion']);
    // 3. Número de una anulada ajena no bloquea como `numero_ocupado`.
    const reuso = una({ 'N° matrícula': '101' }, [st(2)], [anulada], 2);
    expect(reuso.conflictos).toEqual([]);
    // 4. Estudiante activo con matrícula anulada y sin fila sí aparece en `continuidadPendiente`.
    const v = ver([], [st(1)], [anulada]);
    expect(v.continuidadPendiente).toEqual(['stu_1']);
  });

  it('detecta columnas sinónimas contradictorias, preserva salud repetida y excluye encabezados ajenos', () => {
    const rowsA = [
      ['RUN', 'Nombres', 'Apellido paterno', 'Nivel 2027', 'Curso', 'Estado ficha', 'Estado matrícula', 'Observaciones', 'Observaciones', 'Fecha de ingreso al país', 'Teléfono clínica', 'Dirección hospital', 'Correo colegio anterior'],
      [run(1), 'Nombreb', 'Pruebab', '1° Básico', 'Taller', 'Matriculada', 'Anulada', 'Nota uno', 'Nota dos', '2020-01-10', '900000099', 'Av Salud 1', 'info@example.cl'],
    ];
    const rowsB = rowsA.map((r) => [...r.slice(0, 5), r[6]!, r[5]!, r[8]!, r[7]!, ...r.slice(9)]);
    const va = previsualizarMatricula([{ name: 'x', rows: rowsA }], 2027, [], [], cursos);
    const vb = previsualizarMatricula([{ name: 'x', rows: rowsB }], 2027, [], [], cursos);
    expect(va.filas[0]!.conflictos).toEqual(vb.filas[0]!.conflictos);
    expect(va.filas[0]!.conflictos).toContain('columnas_contradictorias');
    expect(va.filas[0]!.conflictos).toContain('nivel_no_reconocido');
    expect(va.filas[0]!.salud.observaciones).toBe('Nota dos | Nota uno');
    expect(va.filas[0]!.fecha_ingreso).toBe('');
    expect(va.filas[0]!.datos['contacto.telefono']).toBeUndefined();
    expect(va.filas[0]!.datos.direccion).toBeUndefined();
    expect(va.filas[0]!.datos['contacto.email']).toBeUndefined();
    expect(va.columnasIgnoradas.map((c) => c.encabezado)).toEqual(
      expect.arrayContaining(['Fecha de ingreso al país', 'Teléfono clínica', 'Dirección hospital', 'Correo colegio anterior']),
    );
  });

  it('acota la hora Excel cerca de medianoche para no producir T24:00', () => {
    const f = una({ 'Última modificación': 46371.999999 });
    expect(f.modificacion).toMatch(/T23:59$/);
  });
});
