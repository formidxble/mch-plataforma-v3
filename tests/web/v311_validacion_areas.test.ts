/**
 * V3.1.1 · Validación funcional web por área (G3–G15), privacidad pública y limpieza de sesión/IndexedDB.
 * Incluye pruebas de regresión para las correcciones acotadas en `SyncClient` y exportación CSV de revisiones.
 */
import { describe, expect, it } from 'vitest';
import { opAdhesiva, ordenadas, porTraer, vencida } from '../../apps/web/src/lib/adhesivas';
import { anonymize, studentNameParts } from '../../apps/web/src/lib/anonymize';
import { ApiClient, type Transport } from '../../apps/web/src/lib/api';
import { borradores, destinatarios } from '../../apps/web/src/lib/avisosFamilias';
import { driveLinks } from '../../apps/web/src/lib/banco';
import type { Catalog } from '../../apps/web/src/lib/catalog';
import { textoCertificado } from '../../apps/web/src/lib/certificados';
import { placeClashes } from '../../apps/web/src/lib/choques';
import { copiaDePlan, correrClases } from '../../apps/web/src/lib/copiarPlan';
import { linkedOas, simceAsignaturas, simceCursos } from '../../apps/web/src/lib/estandares';
import { exportFet, importFet } from '../../apps/web/src/lib/fet';
import { conAviso, editaSalud, leerSalud } from '../../apps/web/src/lib/fichaSalud';
import { DEFAULT_FET } from '../../apps/web/src/lib/horarioDocente';
import { choques as choquesHorario, type HorarioCtx } from '../../apps/web/src/lib/horariosCurso';
import { clasePlanificada, completar, ponerClase } from '../../apps/web/src/lib/leccionario';
import { convivencia as tarjetaConvivencia, seguimiento as tarjetaSeguimiento } from '../../apps/web/src/lib/panelDirectivo';
import { planConfig, scheduleUnits } from '../../apps/web/src/lib/mantenimiento';
import { APUNTES_DESDE, menuCorto, navFor, veApuntes } from '../../apps/web/src/lib/nav';
import { faltaNoticia, noticiasEn } from '../../apps/web/src/lib/noticias';
import { parteDiario, parteHtml, parteText } from '../../apps/web/src/lib/parteDiario';
import { archivoCurso, paginaCurso, paginaIndice } from '../../apps/web/src/lib/publico';
import { faltasDe, REGLAS_BASE } from '../../apps/web/src/lib/reglasEvaluaciones';
import { revisarArchivo } from '../../apps/web/src/lib/revisarArchivo';
import { csvCellSafe, highlightedFor } from '../../apps/web/src/lib/revision';
import { IdleTracker, loadSession, saveSession, type Session, type SessionUser } from '../../apps/web/src/lib/session';
import { MemoryStore, type KvStore } from '../../apps/web/src/lib/store';
import { SyncClient, type Rec } from '../../apps/web/src/lib/sync';
import { coincideEstudiante, nombreLegal, nombreLista, nombrePila } from '../../apps/web/src/lib/libroRegistro';
import { autorizadosDe, faltaRetiro, restriccionDe } from '../../apps/web/src/lib/libroRetiros';
import { crearTaller, guardarSesion, inscribir, resumenTaller, retirar } from '../../apps/web/src/lib/talleres';
import { effectivePerms, type Role } from '../../backends/shared/rbac';

const rec = (id: string, extra: Record<string, unknown> = {}, rev = 1): Rec => ({ id, rev, ...extra });

function userOf(role: Role, permsExtra: string[] = [], courses: string[] = ['crs_1a']): SessionUser {
  return {
    id: `usr_${role}`,
    email: `usr_${role}@example.cl`,
    nombres: 'Persona',
    apellidos: role,
    role,
    perms: effectivePerms(role, permsExtra, []),
    courses: role === 'admin' || role === 'directivo_utp' || role === 'convivencia' ? ['*'] : courses,
    replacesUserId: null,
  };
}

describe('G3–G4 · Parte diario, ausencias, FET y detección de choques', () => {
  it('parte diario refleja ausencia parcial, licencia completa, curso sin clases y taller cancelado en la misma fecha', () => {
    const fecha = '2027-06-14'; // lunes
    const users = [
      rec('usr_a', { nombres: 'Ana', apellidos: 'Uno' }),
      rec('usr_b', { nombres: 'Bruno', apellidos: 'Dos' }),
      rec('usr_c', { nombres: 'Carla', apellidos: 'Tres' }),
      rec('usr_r', { nombres: 'Rosa', apellidos: 'Reemp' }),
    ];
    const courses = [rec('crs_1a', { name: '1° Básico A' }), rec('crs_2a', { name: '2° Básico A' })];
    const blocks = [
      rec('blk_1', { user_id: 'usr_a', day: 1, start: '08:00', end: '09:30', type: 'clase', course_id: 'crs_1a', subject: 'Lenguaje' }),
      rec('blk_2', { user_id: 'usr_a', day: 1, start: '14:30', end: '16:00', type: 'clase', course_id: 'crs_1a', subject: 'Artes' }),
    ];
    const absences = [
      rec('abs_1', {
        user_id: 'usr_a',
        kind: 'admin_medio',
        jornada: 'manana',
        date_from: fecha,
        date_to: fecha,
        replacement_mode: 'blocks',
        block_coverages: [], // pendiente en mañana; tarde no se afecta por ser jornada mañana
      }),
      rec('abs_2', {
        user_id: 'usr_b',
        kind: 'licencia',
        jornada: 'completa',
        date_from: fecha,
        date_to: '2027-06-18',
        replacement_mode: 'full_period',
        replacement_user_id: 'usr_r',
      }),
    ];
    const suspensions = [rec('sus_1', { date_from: fecha, date_to: fecha, courses: ['crs_2a'], jornada: 'tarde', reason: 'Salida pedagógica' })];
    const matrix = [rec('mtx_t1', { category: 'TALLER_ACLE', day: 1, start: '16:00', end: '17:30', title: 'Taller de Música', space_id: 'spc_gim' })];
    const events = [rec('cal_1', { date: fecha, time: '16:00-17:30', title: 'Acto comunal', section: 'COLEGIO', space_id: 'spc_gim' })];

    const groups = parteDiario({ users, courses, blocks, absences, suspensions, matrix, bookings: [], events }, fecha);
    const txt = parteText('Parte diario', fecha, groups);
    const html = parteHtml('Parte diario', fecha, groups);

    expect(txt).toContain('LICENCIAS MÉDICAS');
    expect(txt).toContain('Reemplazo: Rosa Reemp');
    expect(txt).toContain('ADMINISTRATIVOS');
    expect(txt).toContain('08:00–09:30 (1ºA) POR DEFINIR');
    expect(txt).not.toContain('14:30–16:00');
    expect(txt).toContain('CURSOS SIN CLASES');
    expect(txt).toContain('Taller de Música (Acto comunal) CANCELADO');
    expect(html).toContain('POR DEFINIR');
    expect(html).toContain('CANCELADO');
  });

  it('exportación e importación FET y detección de choques de espacio y horario', () => {
    const plan = planConfig(
      rec('stc_2027', {
        anio: 2027,
        cursos: [{ id: '1MA', nombre: '1° Medio A', ciclo: 'Enseñanza Media', orden: 1, jornada: 'manana', horas_plan: 4, sala: 's1', jefe: '', sin_clases: [] }],
        espacios: [{ id: 's1', nombre: 'Sala 1', sede: 'matriz', tipo: 'aula', ubicacion: '', capacidad: 1, reservable: true }],
      }),
      2027,
    );
    const asignaciones = [
      rec('sta_len', { anio: 2027, asignatura: 'len', tipo: 'SR', horas: 2, cursos: ['1MA'], docente_id: 'stt_ana' }),
      rec('sta_mat', { anio: 2027, asignatura: 'mat', tipo: 'SR', horas: 2, cursos: ['1MA'], docente_id: 'stt_ana' }),
    ];
    const teachers = [rec('stt_ana', { anio: 2027, nombre: 'Ana Docente', horas: { sr_tit: 10 }, bloques: [], no_disponible: [], fet: {} })];
    const units = scheduleUnits(asignaciones, plan.asignaturas);
    const hCtx: HorarioCtx = { plan, fet: DEFAULT_FET, units, teachers, sessions: [], actividades: [], codes: new Map([['stt_ana', 'ANA']]) };

    const exported = exportFet(hCtx, 'Colegio Prueba');
    expect(exported.actividades).toBe(2);
    expect(exported.xml).toContain('<fet version=');

    // Simular resultado resuelto por FET (_activities.xml) con dos bloques en días distintos → 0 choques.
    const actXml = [
      '<Activities_Timetable>',
      '<Activity><Id>1</Id><Day>Lunes</Day><Hour>08:00</Hour><Room>Sala 1</Room></Activity>',
      '<Activity><Id>2</Id><Day>Martes</Day><Hour>08:00</Hour><Room>Sala 1</Room></Activity>',
      '</Activities_Timetable>',
    ].join('');
    const imp = importFet(actXml, { plan, units, mapa: exported.mapa });
    expect(imp.errores).toEqual([]);
    expect(imp.bloques).toHaveLength(2);
    const sessionsOk = imp.bloques.map((b, i) => ({ id: `sts_${i}`, rev: 1, fijo: false, ...b }));
    expect(choquesHorario({ ...hCtx, sessions: sessionsOk }).size).toBe(0);

    // Si dos actividades caen en el mismo día y bloque → detecta choque de curso/docente/sala.
    const sessionsChoque = [
      { id: 'sts_a', rev: 1, unidad: 'A:sta_len', dia: 0, p: 0, len: 2, fijo: false },
      { id: 'sts_b', rev: 1, unidad: 'A:sta_mat', dia: 0, p: 0, len: 2, fijo: false },
    ];
    expect(choquesHorario({ ...hCtx, sessions: sessionsChoque }).size).toBe(2);

    // Choque de lugar en calendario contra una reserva existente.
    const clashes = placeClashes(rec('cal_nuevo', { date: '2027-06-15', time: '09:00-10:30', space_id: 'spc_lab', title: 'Charla' }), {
      events: [],
      matrix: [],
      blocks: [],
      bookings: [rec('res_1', { date: '2027-06-15', start: '09:30', end: '11:00', space_id: 'spc_lab', activity: 'Práctica Lab' })],
      suspensions: [],
      weeks: [],
      evaluations: [],
      spaces: [rec('spc_lab', { name: 'Laboratorio' })],
      courses: [rec('crs_1a', { name: '1° Básico A' })],
    });
    expect(clashes).toHaveLength(1);
    expect(clashes[0]).toContain('Laboratorio');
  });
});

describe('G5, G9–G14 · Menú docente, privacidad, salud, nombre social, retiros, talleres, avisos y adhesivas', () => {
  it('menú docente y año escolar: notas de apoyo y leccionario aparecen para docente solo desde 2027; casos solo con libro.protocolos', () => {
    const doc = userOf('docente');
    const utp = userOf('directivo_utp');
    const adminSinProt = userOf('admin');
    const conv = userOf('convivencia');

    // Apuntes docentes condicionados al año activo (2027).
    expect(veApuntes(doc, 2026)).toBe(false);
    expect(veApuntes(doc, APUNTES_DESDE)).toBe(true);
    expect(veApuntes(utp, 2026)).toBe(true);

    expect(navFor(doc, 2026).some((i) => i.path === '/libro/notas' || i.path === '/libro/leccionario')).toBe(false);
    expect(navFor(doc, 2027).some((i) => i.path === '/libro/notas')).toBe(true);
    expect(navFor(doc, 2027).some((i) => i.path === '/libro/leccionario')).toBe(true);

    // Casos de convivencia nunca aparecen en menú sin libro.protocolos explícito (ni siquiera para admin).
    expect(navFor(adminSinProt, 2027).some((i) => i.path === '/libro/casos')).toBe(false);
    expect(navFor(doc, 2027).some((i) => i.path === '/libro/casos')).toBe(false);
    expect(navFor(conv, 2027).some((i) => i.path === '/libro/casos')).toBe(true);

    // Menú corto de docente incluye Mi día, Mis cursos, Planificación, Material y Pedir espacio.
    const corto = menuCorto(doc, navFor(doc, 2027));
    expect(corto?.principal.map((p) => p.path)).toEqual(['/hoy', '/cursos', '/cronograma', '/banco', '/pedir-espacio']);

    // Panel directivo: pasar estudiante con nombre y evento real; las cifras no deben exponer nombres ni IDs de casos.
    const cifrasSeg = tarjetaSeguimiento(
      {
        students: [rec('stu_1', { nombres: 'Nombre Ficticio', apellido_paterno: 'Prueba', course_id: 'crs_1a' })],
        events: [rec('sev_1', { student_id: 'stu_1', course_id: 'crs_1a', date: '2027-06-10', area: 'docente', kind: 'anotacion', summary: 'Registro normal' })],
        agreements: [],
      },
      '2027-06-14',
    );
    expect(JSON.stringify(cifrasSeg)).not.toMatch(/Nombre Ficticio|Prueba|cas_/);
    const cifrasConv = tarjetaConvivencia([], { investigacion_meses: 1, suspension_dias: 5, feriados: new Set() }, '2027-06-14');
    expect(cifrasConv.every((c) => c.valor === 0)).toBe(true);
  });

  it('ficha de salud, nombre social vs legal, retiros, talleres, leccionario, adhesivas y avisos/noticias', () => {
    const enf = userOf('asistente_enfermeria');
    const doc = userOf('docente');
    const utp = userOf('directivo_utp');
    expect(editaSalud(enf)).toBe(true);
    expect(editaSalud(doc)).toBe(false);
    expect(editaSalud(utp)).toBe(false);

    const saludRec = rec('shl_1', { student_id: 'stu_1', que_hacer: 'Avisar a enfermería', condiciones: [{ tipo: 'alergia', detalle: 'Maní' }] });
    expect(conAviso(saludRec)).toBe(true);
    expect(leerSalud(saludRec).que_hacer).toBe('Avisar a enfermería');

    // Nombre social en pantallas/listas vs nombre legal en certificados + anonimización de ambos para IA.
    const est = rec('stu_1', {
      nombres: 'María José',
      nombre_social: 'Alex',
      apellido_paterno: 'Prueba',
      apellido_materno: 'Uno',
      rut: 'rut-ficticio-1',
      course_id: 'crs_1a',
      contacto: { titular: { nombre: 'Apoderada Uno', parentesco: 'Madre', email: 'apoderada1@example.cl', telefono: '000' } },
      retiro: { autorizados: [{ nombre: 'Tío Ficticio', relacion: 'Tío', telefono: '111' }], restriccion: 'Solo retira apoderada titular' },
    });
    expect(nombrePila(est)).toBe('Alex');
    expect(nombreLista(est)).toBe('Prueba Uno Alex');
    expect(nombreLegal(est)).toBe('María José Prueba Uno');
    expect(coincideEstudiante(est, 'alex')).toBe(true);
    expect(coincideEstudiante(est, 'maria jose')).toBe(true);
    const cert = textoCertificado({ tipo: 'alumno_regular', finalidad: 'Beca', firmante: 'Dirección', cargo: 'Directora' }, { student: est, curso: '1° Básico A', year: 2027 });
    expect(cert).toContain('María José Prueba Uno');
    expect(cert).not.toContain('Alex');
    const anon = anonymize('Conversación con Alex (María José Prueba Uno) correo apoderada1@example.cl', studentNameParts([est]));
    expect(anon).not.toContain('Alex');
    expect(anon).not.toContain('María');
    expect(anon).not.toContain('apoderada1@example.cl');

    // Retiros durante jornada: autorizados y obligación de anotar quién autorizó si hay restricción o tercero.
    expect(autorizadosDe(est).map((a) => a.nombre)).toEqual(['Apoderada Uno', 'Tío Ficticio']);
    expect(restriccionDe(est)).toEqual({ hay: true, texto: 'Solo retira apoderada titular' });
    expect(
      faltaRetiro({ student_id: 'stu_1', date: '2027-06-14', hora_salida: '11:00', motivo: 'Médico', retira_nombre: 'Persona Externa', retira_relacion: 'Vecino', documento: true, observacion: '' }, est),
    ).toContain('Anote quién autorizó el retiro.');

    // Talleres: inscripción, asistencia y retiro conservando historial.
    const w0 = rec('wsh_1', crearTaller(rec('mtx_1', { title: 'Ajedrez' }), 'usr_doc').data!);
    const w1 = rec('wsh_1', inscribir(w0, [{ student: est, curso: '1° A' }], '2027-04-01').data!, 2);
    const w2 = rec('wsh_1', guardarSesion(w1, { fecha: '2027-04-08', ausentes: [], justificados: [], nota: 'OK' }).data!, 3);
    const w3 = rec('wsh_1', retirar(w2, 'stu_1', '2027-04-15').data!, 4);
    expect(resumenTaller(w3)[0]).toMatchObject({ student_id: 'stu_1', sesiones: 1, pct: 100, hasta: '2027-04-15' });

    // Leccionario: traer desde planificación propia sin pisar lo escrito.
    const planPropio = rec('upl_1', { author_id: 'usr_doc', asignatura: 'len', curso: '1-basico', lessons: [{ fecha_estimada: '2027-06-14', objetivo: 'OA planificado', actividades: 'Lectura guiada' }] });
    const sug = clasePlanificada([planPropio], { author_id: 'usr_doc', asignatura: 'len', cursos: ['1-basico'], fecha: '2027-06-14' })!;
    expect(completar({ fecha: '2027-06-14', bloque: '08:00', objetivo: 'Objetivo ya escrito', hecho: '', pendiente: '', oas: [] }, sug)).toMatchObject({ objetivo: 'Objetivo ya escrito', hecho: 'Lectura guiada' });
    const puesto = ponerClase({ clases: [] }, { fecha: '2027-06-14', bloque: '08:00', objetivo: 'Obj', hecho: 'Hecho', pendiente: '', oas: [] });
    expect((puesto.clases as unknown[]).length).toBe(1);

    // Notas adhesivas privadas: orden, vencimiento y traspaso sin duplicar.
    const a1 = rec('trc_1', opAdhesiva('trc_1', { texto: 'Vencida', color: 'amarillo', vence: '2027-06-10', hecha: false }, 'usr_doc').data!);
    const a2 = rec('trc_2', opAdhesiva('trc_2', { texto: 'Ajena', color: 'celeste', vence: '2027-06-11', hecha: false }, 'usr_otro').data!);
    expect(ordenadas([a1, a2], 'usr_doc').map((x) => x.id)).toEqual(['trc_1']);
    expect(vencida(a1, '2027-06-14')).toBe(true);
    expect(porTraer([a1, a2], [], 'usr_doc').map((o) => o.id)).toEqual(['trc_1']);
    expect(porTraer([a1], [a1], 'usr_doc')).toEqual([]);

    // Avisos a familias (bcc copia oculta) y muro de noticias (vigencia + bloqueo de PII).
    const dest = destinatarios([est], true);
    expect(dest.correos).toEqual(['apoderada1@example.cl']);
    const draft = borradores(dest.correos, 'Reunión', 'Estimadas familias');
    expect(draft?.[0]?.url).toContain('bcc=apoderada1%40example.cl');
    expect(faltaNoticia({ titulo: 'Aviso', cuerpo: 'Escribir a correo@example.cl', desde: '2027-06-01', hasta: '2027-06-30', destacada: false }).length).toBeGreaterThan(0);
    expect(noticiasEn([rec('lcf_noticia_1', { titulo: 'Acto', desde: '2027-06-01', hasta: '2027-06-20' }), rec('lcf_noticia_2', { titulo: 'Pasada', desde: '2027-05-01', hasta: '2027-05-10' })], '2027-06-14').map((n) => n.id)).toEqual(['lcf_noticia_1']);
  });
});

describe('G6 · Material: continuidad de planificaciones, enlaces SIMCE, privacidad y regresión CSV de revisión', () => {
  it('copia de planificación conserva OA en mismo nivel, los limpia en otro nivel y desplaza clases tras suspensión', () => {
    const plan = rec('upl_orig', {
      title: 'Unidad 1',
      curso: '4-basico',
      asignatura: 'matematica',
      unidad: '1',
      oas: ['oa_4b_mat_1'],
      standards_simce: ['std_4b_mat_1'],
      status: 'aprobada',
      lessons: [
        { numero: 1, fecha_estimada: '2027-04-06', objetivo: 'C1', actividades: 'A1', evaluacion: '', material_ids: ['mat_1'] },
        { numero: 2, fecha_estimada: '2027-04-08', objetivo: 'C2', actividades: 'A2', evaluacion: '', material_ids: [] },
      ],
    });
    const mismoNivel = copiaDePlan(plan, { id: 'upl_copia_1', userId: 'usr_doc', anio: 2027, curso: '4-basico', fechas: ['2027-04-13', '2027-04-15'] });
    expect(mismoNivel.data).toMatchObject({ status: 'borrador', oas: ['oa_4b_mat_1'], standards_simce: ['std_4b_mat_1'], copiada_de: 'upl_orig' });

    const otroNivel = copiaDePlan(plan, { id: 'upl_copia_2', userId: 'usr_doc', anio: 2027, curso: '5-basico', fechas: ['2027-04-13'] });
    expect(otroNivel.data).toMatchObject({ oas: [], standards_simce: [], unidad: '' });

    const corridas = correrClases(mismoNivel.data!.lessons as { numero: number; fecha_estimada: string; objetivo: string; actividades: string; evaluacion: string; material_ids: string[] }[], 0, ['2027-04-20', '2027-04-22']);
    expect(corridas.sinFecha).toBe(0);
    expect(corridas.lessons.map((l) => l.fecha_estimada)).toEqual(['2027-04-20', '2027-04-22']);
  });

  it('enlaces SIMCE, verificador de privacidad según formato y regresión de inyección CSV en revisión docente', async () => {
    const cat: Catalog = {
      catalog_version: '2026.1',
      fuente: 'prueba',
      actualizado: '2026-01-01',
      cursos: [{ id: '4b', nombre: '4° Básico', niveles: ['4b'] }],
      asignaturas: [{ id: 'matematica', nombre: 'Matemática' }],
      unidades: [{ curso: '4b', asignatura: 'matematica', unidad: '1', etiqueta: 'Unidad 1', nombre: 'Números' }],
      oas: [
        {
          id: 'oa_4b_mat_1',
          curso: '4b',
          asignatura: 'matematica',
          codigo: 'OA 1',
          numero: 1,
          descripcion: 'Representar números',
          eje: 'Números',
          unidades: ['1'],
          estandares_simce: [{ id: 'std_1', vinculo: 'directo' }],
        },
      ],
      estandares_simce: [
        {
          id: 'std_1',
          curso: '4b',
          asignatura: 'Matemática',
          codigo: 'EST 1',
          eje: 'Números',
          tema: 'Números naturales',
          nivel_minimo: 'Adecuado',
          tramo: '4° Básico',
          documento: 'Estándares',
          puntaje_elemental: '245 a 294',
          puntaje_adecuado: '295 o más',
          descriptor_elemental: 'Representa números',
          descriptor_adecuado: 'Resuelve problemas',
          descriptor_sobre_adecuado: 'Aplica en contextos nuevos',
        },
      ],
    };
    expect(simceCursos(cat)).toEqual([{ curso: '4b', nombre: '4° Básico', ciclo: '1° Ciclo', directo: true }]);
    expect(simceAsignaturas(cat, '4b')[0]).toMatchObject({ id: 'matematica', vinculo: 'directo' });
    expect(linkedOas(cat, '4b', 'matematica').map((o) => o.id)).toEqual(['oa_4b_mat_1']);
    expect(driveLinks(rec('m1', { drive_id: 'drv_valido_12345' }))?.open).toBe('https://drive.google.com/file/d/drv_valido_12345/view');

    // Verificador de privacidad distingue alcance: texto revisa contenido; PDF informa que solo revisa nombre.
    const txtFile = new File(['Nómina con contacto docente@example.cl'], 'guia.txt', { type: 'text/plain' });
    const revTxt = await revisarArchivo(txtFile);
    expect(revTxt.alcance).toContain('el nombre y el texto');
    expect(revTxt.hallazgos.length).toBeGreaterThan(0);

    const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'guia-limpia.pdf', { type: 'application/pdf' });
    const revPdf = await revisarArchivo(pdfFile);
    expect(revPdf.alcance).toContain('solo el nombre');

    // Carpeta de errores (`highlightedFor`) y regresión CSV (`csvCellSafe` protege contra fórmulas, espacios previos, saltos y ancho completo).
    const review = rec('mrv_1', { highlighted: [{ teacher_id: 'usr_doc_a', drive_id: 'drv_error_destacado' }] });
    expect(highlightedFor(review, 'usr_doc_a')).toBe('drv_error_destacado');
    expect(csvCellSafe('=HYPERLINK("http://x","clic")')).toBe(`"'=HYPERLINK(""http://x"",""clic"")"`);
    expect(csvCellSafe('+1+2')).toBe(`"'+1+2"`);
    expect(csvCellSafe('-cmd')).toBe(`"'-cmd"`);
    expect(csvCellSafe('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
    expect(csvCellSafe('\t=1+1')).toBe(`"'\t=1+1"`);
    expect(csvCellSafe('\r=1+1')).toBe(`"'\r=1+1"`);
    expect(csvCellSafe('\n=1+1')).toBe(`"'\n=1+1"`);
    expect(csvCellSafe('  =1+1')).toBe(`"'  =1+1"`);
    expect(csvCellSafe('＝1+1')).toBe(`"'＝1+1"`);
    expect(csvCellSafe('Guía\ncon "comillas"')).toBe(`"Guía\ncon ""comillas"""`);
    expect(csvCellSafe(null)).toBe(`""`);
    expect(csvCellSafe(undefined)).toBe(`""`);
  });
});

describe('G15 · Calendario familiar público estático y reglas de evaluaciones', () => {
  it('HTML público estático no incluye scripts, enlaces internos ni datos privados y escapa contenido', () => {
    const cursos = [{ id: 'crs_1a', nombre: '1° Básico A' }];
    const evals = [{ fecha: '2027-06-25', asignatura: 'matematica', tipo: 'prueba' }];

    expect(archivoCurso('crs_1a')).toBe('1a.html');
    const idx = paginaIndice(cursos, '2027-06-14');
    const pag = paginaCurso(cursos[0]!, evals, '2027-06-14');

    for (const html of [idx, pag]) {
      expect(html).toContain("default-src 'none'");
      expect(html).toContain('name="robots" content="noindex"');
      expect(html).not.toContain('<script');
      expect(html).not.toContain('#/');
      expect(html).not.toContain('drive.google.com');
    }
    expect(pag).toContain('Prueba escrita');
    expect(pag).toContain('1° Básico A');

    // Intento de inyección en nombre de curso queda escapado.
    const xss = paginaCurso({ id: 'crs_1b', nombre: '<script>alert(1)</script>' }, [], '2027-06-14');
    expect(xss).not.toContain('<script>');
    expect(xss).toContain('&#60;script&#62;');

    // Reglas de evaluaciones: bloquea exceso de sumativas y falta de anticipación, pero permite formativas.
    const ctxReglas = {
      reglas: REGLAS_BASE,
      config: [],
      variables: [],
      suspensiones: [],
      evaluaciones: [
        rec('e1', { course_id: 'crs_1a', date: '2027-06-25', tipo: 'prueba' }),
        rec('e2', { course_id: 'crs_1a', date: '2027-06-25', tipo: 'trabajo' }),
      ],
      hoy: '2027-06-14',
    };
    expect(faltasDe(ctxReglas, { date: '2027-06-25', course_id: 'crs_1a', tipo: 'prueba' }).length).toBeGreaterThan(0);
    expect(faltasDe(ctxReglas, { date: '2027-06-15', course_id: 'crs_1a', tipo: 'prueba' }).length).toBeGreaterThan(0);
    expect(faltasDe(ctxReglas, { date: '2027-06-25', course_id: 'crs_1a', tipo: 'formativa' })).toEqual([]);
  });
});

describe('Cierre de sesión y limpieza de caché local / IndexedDB (incluye regresión absorb)', () => {
  it('al cerrar sesión se limpian sessionStorage e IndexedDB y otra cuenta no ve datos previos', async () => {
    const store = new MemoryStore();
    const map = new Map<string, string>();
    const storage: Storage = {
      get length() { return map.size; },
      clear: () => map.clear(),
      getItem: (k) => map.get(k) ?? null,
      key: (i) => [...map.keys()][i] ?? null,
      removeItem: (k) => { map.delete(k); },
      setItem: (k, v) => { map.set(k, v); },
    };

    const sessA: Session = { token: 'tok_a', expiresAt: 10_000, user: userOf('convivencia') };
    saveSession(storage, sessA);
    expect(loadSession(storage, 1_000)?.user.id).toBe('usr_convivencia');

    const transport: Transport = async (_svc, body) => {
      const req = JSON.parse(body) as { action: string; payload: { tables?: string[] } };
      if (req.action === 'sync') {
        const t = req.payload.tables?.[0] ?? 'cases';
        return JSON.stringify({
          ok: true,
          rev: 5,
          data: { unchanged: false, full: true, rev: 5, changes: { [t]: { upserts: [rec('cas_2027_0001', { relato: 'Dato sensible A' }, 5)], deletes: [] } } },
        });
      }
      return JSON.stringify({ ok: true, data: {} });
    };

    const apiA = new ApiClient(transport, () => sessA.token, () => {});
    const syncA = new SyncClient(apiA, store, () => 2027, 'usr_convivencia');
    await syncA.sync(['cases']);
    expect(syncA.select('cases')).toHaveLength(1);
    expect(store.size).toBeGreaterThan(0);

    // Simulación exacta de cierre de sesión (App.tsx: closeSession).
    syncA.cancelPending();
    storage.clear();
    await store.clear();

    expect(loadSession(storage, 1_000)).toBeNull();
    expect(store.size).toBe(0);

    // Nueva sesión (docente sin casos) sobre el mismo store: cero rastros del usuario anterior.
    const emptyTransport: Transport = async () => JSON.stringify({ ok: true, rev: 5, data: { unchanged: false, full: true, rev: 5, changes: { cases: { upserts: [], deletes: [] } } } });
    const syncB = new SyncClient(new ApiClient(emptyTransport, () => 'tok_b', () => {}), store, () => 2027, 'usr_docente');
    await syncB.sync(['cases']);
    expect(syncB.select('cases')).toEqual([]);

    // Inactividad de 20 minutos con aviso a los 60 segundos antes.
    let now = 0;
    const idle = new IdleTracker(() => now);
    expect(idle.state()).toBe('active');
    now = 19 * 60_000 + 1;
    expect(idle.state()).toBe('warning');
    now = 20 * 60_000;
    expect(idle.state()).toBe('expired');
  });

  it('regresión: absorb() pendiente al cerrar sesión no vuelve a escribir datos del usuario anterior en el store limpio', async () => {
    let releaseRead!: () => void;
    const readGate = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    const inner = new MemoryStore();
    const slowStore: KvStore = {
      get: async (k) => {
        await readGate;
        return inner.get(k);
      },
      getMany: async (ks) => {
        await readGate;
        return inner.getMany(ks);
      },
      set: (k, v) => inner.set(k, v),
      setMany: (entries) => inner.setMany(entries),
      clear: () => inner.clear(),
    };

    const transport: Transport = async () => JSON.stringify({ ok: true, data: {} });
    const sync = new SyncClient(new ApiClient(transport, () => 'tok_a', () => {}), slowStore, () => 2027, 'usr_a');

    // `absorb` dispara lectura asíncrona del store porque `evidences` aún no estaba cargada.
    sync.absorb('evidences', [rec('ev_priv_1', { title: 'Evidencia privada usuario A' }, 7)]);
    // Antes de que termine la lectura de IndexedDB, el usuario cierra sesión y limpia el store.
    sync.cancelPending();
    await slowStore.clear();
    // Ahora se resuelve la lectura pendiente de IndexedDB.
    releaseRead();
    await new Promise((r) => setTimeout(r, 10));

    // El store debe permanecer completamente vacío: nada de usuario A re-escrito tras logout.
    expect(inner.size).toBe(0);
    expect(sync.select('evidences')).toEqual([]);
  });

  it('regresión P0/P1: dispose + installLifecycle (StrictMode) reabre la instancia, absorb posterior no escribe, pendingSyncs se cancela y mutate rechaza en cliente cerrado', async () => {
    const store = new MemoryStore();
    let syncCalls = 0;
    const transport: Transport = async (_svc, body) => {
      const req = JSON.parse(body) as { action: string; payload: { tables?: string[] } };
      if (req.action === 'sync') {
        syncCalls++;
        const t = req.payload.tables?.[0] ?? 'courses';
        return JSON.stringify({ ok: true, rev: 1, data: { unchanged: false, full: true, rev: 1, changes: { [t]: { upserts: [rec('crs_1a', { name: '1°A' }, 1)], deletes: [] } } } });
      }
      return JSON.stringify({ ok: true, data: { results: [] } });
    };
    const sync = new SyncClient(new ApiClient(transport, () => 'tok_a', () => {}), store, () => 2027, 'usr_a');

    // Ciclo StrictMode: installLifecycle -> dispose -> installLifecycle -> sync vuelve a funcionar.
    const cleanup1 = sync.installLifecycle();
    cleanup1();
    sync.dispose();
    const cleanup2 = sync.installLifecycle();
    await sync.sync(['courses']);
    expect(syncCalls).toBe(1);
    expect(sync.select('courses')).toHaveLength(1);
    cleanup2();

    // Encolado en microtask + cancelPending() inmediato: no dispara request de red ni deja waiters colgados.
    const callsAntes = syncCalls;
    const encolado = sync.sync(['spaces']);
    sync.cancelPending();
    await encolado;
    expect(syncCalls).toBe(callsAntes);

    // Tras cancelPending(), absorb() y mutate()/queueMutate() quedan bloqueados.
    await store.clear();
    sync.absorb('evidences', [rec('ev_tardio', { title: 'No debe escribirse' }, 9)]);
    expect(store.size).toBe(0);
    expect(sync.select('evidences')).toEqual([]);
    await expect(sync.mutate([{ table: 'courses', op: 'upsert', id: 'crs_x', expectedRev: 0, data: {} }])).rejects.toThrow(/Sesión cerrada/);
    await expect(sync.queueMutate([{ table: 'courses', op: 'upsert', id: 'crs_x', expectedRev: 0, data: {} }])).rejects.toThrow(/Sesión cerrada/);
  });
});
