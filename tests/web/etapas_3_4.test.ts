/** Lógica de las etapas 3 y 4 (docs/11). Datos 100 % ficticios. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { opAdhesiva, ordenadas, porTraer, vencida } from '../../apps/web/src/lib/adhesivas';
import { apoyosDe } from '../../apps/web/src/lib/apoyosClase';
import nombres from '../../apps/web/src/lib/asignaturasNombres.json';
import { idApunte } from '../../apps/web/src/lib/apuntes';
import { borradores, destinatarios } from '../../apps/web/src/lib/avisosFamilias';
import type { Catalog } from '../../apps/web/src/lib/catalog';
import { opCertificado, textoCertificado } from '../../apps/web/src/lib/certificados';
import { bloquesDe, fechasDeClase } from '../../apps/web/src/lib/clasesHorario';
import { ensenado } from '../../apps/web/src/lib/coberturaEnsenada';
import { copiaDePlan, correrClases, porCorrer, type ClasePlan } from '../../apps/web/src/lib/copiarPlan';
import { conAviso, estadoSalud, leerSalud, opSalud } from '../../apps/web/src/lib/fichaSalud';
import { editaInforme, idInforme, opInforme } from '../../apps/web/src/lib/informesHogar';
import { registroPie } from '../../apps/web/src/lib/libroRegistroPie';
import { autorizadosDe, faltaRetiro, opAutorizados, opNuevoRetiro, restriccionDe, retirosDe, sinRegreso, type FormRetiro } from '../../apps/web/src/lib/libroRetiros';
import { nombreLegal, nombreLista } from '../../apps/web/src/lib/libroRegistro';
import { faltaNoticia, noticiasEn, opNoticia } from '../../apps/web/src/lib/noticias';
import { evaluaciones, operacion, salidas, seguimiento } from '../../apps/web/src/lib/panelDirectivo';
import { completarPlano, enPuesto, leerPlano, limpiar, redimensionar, sentar, sinPuesto } from '../../apps/web/src/lib/planoSala';
import { configOficial, fechasOficiales, OFICIALES, sinClasesOficial } from '../../apps/web/src/lib/calendarioOficial';
import { feriadosDe } from '../../apps/web/src/lib/diasHabiles';
import { semanasDe } from '../../apps/web/src/lib/prepararAnio';
import { enlacePublico, evaluacionesPorDia, paginaCurso, paginaIndice } from '../../apps/web/src/lib/publico';
import { adultosDe, faltaSalida, jornadaDe, leerSalida, opSalida, ponerAutorizacion, salidaVacia, vuelveARevision } from '../../apps/web/src/lib/salidasPedagogicas';
import { MemoryStore } from '../../apps/web/src/lib/store';
import { SyncClient, type Rec } from '../../apps/web/src/lib/sync';
import { guardarSesion, inscribir, inscritosDe, marcaDe, resumenTaller, retirar, sesionesDe, vigentesEn } from '../../apps/web/src/lib/talleres';
import type { ApiClient } from '../../apps/web/src/lib/api';

const HOY = '2027-05-04'; // martes
const alumno = (id: string, extra: Record<string, unknown> = {}): Rec => ({ id, rev: 1, course_id: 'crs_1a', status: 'activo', nombres: 'Ana María', apellido_paterno: 'Ficticia', apellido_materno: 'Uno', ...extra });
const docente = { id: 'usr_d', role: 'docente', perms: ['libro.view_fichas', 'libro.create_events', 'libro.course_events'] } as const;
const utp = { id: 'usr_u', role: 'directivo_utp', perms: ['libro.view_fichas', 'libro.create_events', 'libro.course_events', 'libro.edit_fichas'] } as const;
const user = (u: typeof docente | typeof utp) => ({ ...u, perms: [...u.perms] });
/** El registro tal como quedaría guardado. */
const guardado = (op: { id: string; data?: Record<string, unknown> }, rev = 1): Rec => ({ id: op.id, rev, ...op.data });

describe('nombre social', () => {
  it('las pantallas usan el social y los documentos el legal', () => {
    const s = alumno('stu_1', { nombre_social: 'Anita' });
    expect(nombreLista(s)).toContain('Anita');
    expect(nombreLegal(s)).toBe('Ana María Ficticia Uno');
  });
});

describe('retiros', () => {
  const s = alumno('stu_1', { contacto: { titular: { nombre: 'Rosa Prueba', telefono: '+56 9 0000 0000' } }, retiro: { autorizados: [{ nombre: 'rosa  prueba', relacion: 'Madre' }, { nombre: 'Tío Ficticio', relacion: 'Tío' }] } });
  const f: FormRetiro = { student_id: 'stu_1', date: HOY, hora_salida: '11:00', motivo: 'Control médico', retira_nombre: 'Rosa Prueba', retira_relacion: 'Madre', documento: true, observacion: '' };
  it('junta matrícula y ficha sin repetir personas', () => {
    expect(autorizadosDe(s).map((p) => p.nombre)).toEqual(['Rosa Prueba', 'Tío Ficticio']);
  });
  it('exige escribir quién autorizó si no figura o hay restricción', () => {
    expect(faltaRetiro(f, s)).toEqual([]);
    expect(faltaRetiro({ ...f, retira_nombre: 'Otra Persona' }, s)).toEqual(['Anote quién autorizó el retiro.']);
    const con = { ...s, retiro: { autorizados: [], hay_restriccion: true } };
    expect(restriccionDe(con)).toEqual({ hay: true, texto: '' });
    expect(faltaRetiro(f, con)).toHaveLength(1);
    expect(faltaRetiro({ ...f, hora_salida: '25:00' }, s)).toEqual(['Indique la hora de salida.']);
  });
  it('anulados al final y fuera de los pendientes de regreso', () => {
    const a = guardado(opNuevoRetiro('sev_a', f, s, { ...user(docente), perms: ['libro.attendance_edit'] }));
    const b = { ...a, id: 'sev_b', status: 'anulado' };
    expect(retirosDe([b, a], HOY).map((e) => e.id)).toEqual(['sev_a', 'sev_b']);
    expect([a, b].filter(sinRegreso)).toEqual([a]);
  });
  it('guardar autorizados conserva el resto de la ficha', () => {
    expect(opAutorizados(s, [{ nombre: ' ', relacion: '', telefono: '' }], ' x ').data).toMatchObject({ nombres: 'Ana María', retiro: { autorizados: [], restriccion: 'x' } });
  });
});

describe('ficha de salud', () => {
  it('parte con la matrícula, se confirma cada año', () => {
    const s = alumno('stu_1', { salud: { resumen: 'Dato de matrícula' } });
    expect(leerSalud(undefined, s).observaciones).toBe('Dato de matrícula');
    const r = guardado(opSalud(s, undefined, { ...leerSalud(undefined, s), que_hacer: 'Avisar a enfermería', confirmada_el: '2026-04-01', condiciones: [{ tipo: 'alergia', detalle: ' ' }] }));
    expect(r.condiciones).toEqual([]);
    expect(conAviso(r)).toBe(true);
    expect([estadoSalud(undefined, 2027), estadoSalud(r, 2027), estadoSalud(r, 2026)]).toEqual(['sin_ficha', 'por_confirmar', 'al_dia']);
  });
});

describe('certificados', () => {
  it('folio correlativo por año y texto con nombre legal', () => {
    const s = alumno('stu_1', { nombre_social: 'Anita' });
    const form = { tipo: 'asistencia' as const, finalidad: 'Beca o beneficio', firmante: 'X', cargo: 'Y' };
    const texto = textoCertificado(form, { student: s, curso: '1° Básico A', year: 2027, asistencia: 91.5 });
    expect(texto).toContain('Ana María Ficticia Uno es estudiante regular de 1° Básico A');
    expect(texto).toContain('91,5 %');
    const op = (ids: string[]) => opCertificado(ids, { student: s, date: HOY, texto, form, user: user(utp) }).id;
    const primero = op([]);
    const segundo = op([primero]);
    expect(segundo).not.toBe(primero);
    expect(op([segundo, primero])).not.toBe(segundo);
  });
});

describe('salidas pedagógicas', () => {
  const f = { ...salidaVacia('crs_1a', HOY), title: 'Museo', destino: 'Museo', hora_salida: '09:00', hora_regreso: '13:00' };
  it('valida horas y propone la jornada sin clases', () => {
    expect(faltaSalida(f)).toEqual([]);
    expect(faltaSalida({ ...f, hora_regreso: '08:00' })).toEqual(['La hora de regreso debe ser posterior a la de salida.']);
    expect([jornadaDe(f), jornadaDe({ ...f, hora_salida: '14:00', hora_regreso: '17:00' }), jornadaDe({ ...f, hora_regreso: '16:00' })]).toEqual(['manana', 'tarde', 'ambas']);
  });
  it('cambiar lo aprobado vuelve a revisión, salvo que lo cambie UTP', () => {
    const e = guardado(opSalida('cev_1', f, user(docente), undefined, 'aprobada'));
    expect(vuelveARevision(user(docente), e, { ...f, destino: 'Parque' })).toBe(true);
    expect(vuelveARevision(user(docente), e, { ...f, summary: 'otra' })).toBe(false);
    expect(vuelveARevision(user(utp), e, { ...f, destino: 'Parque' })).toBe(false);
    expect(leerSalida(e)).toEqual(f);
  });
  it('una autorización por estudiante; los adultos se cuentan sin filas vacías', () => {
    const x = ponerAutorizacion(ponerAutorizacion(f, 'stu_1', 'autorizado'), 'stu_1', 'no_asiste');
    expect([x.autorizados, x.no_asisten]).toEqual([[], ['stu_1']]);
    expect(adultosDe({ ...f, acompanantes: ['usr_d'], apoderados: [{ nombre: ' ', telefono: '' }, { nombre: 'A', telefono: '' }] })).toBe(2);
  });
});

describe('talleres', () => {
  const base: Rec = { id: 'wsh_1', rev: 1, titulo: 'Ajedrez', estudiantes: [], sesiones: [] };
  it('retirar con historial conserva la asistencia; volver no duplica', () => {
    let w = guardado(inscribir(base, [{ student: alumno('stu_1'), curso: '1A' }], '2027-04-06'));
    w = guardado(guardarSesion(w, { fecha: '2027-04-13', ausentes: ['stu_1'], justificados: [], nota: '' }));
    w = guardado(retirar(w, 'stu_1', '2027-04-20'));
    expect(vigentesEn(w, '2027-04-13')).toHaveLength(1);
    expect(vigentesEn(w, '2027-04-27')).toHaveLength(0);
    expect(resumenTaller(w)[0]).toMatchObject({ sesiones: 1, ausencias: 1, pct: 0 });
    w = guardado(inscribir(w, [{ student: alumno('stu_1'), curso: '1A' }], HOY));
    expect(inscritosDe(w)).toHaveLength(1);
    expect(marcaDe(sesionesDe(w)[0], 'stu_1')).toBe('ausente');
  });
  it('sin historial se quita del todo', () => {
    const w = guardado(inscribir(base, [{ student: alumno('stu_1'), curso: '1A' }], HOY));
    expect(inscritosDe(guardado(retirar(w, 'stu_1', HOY)))).toEqual([]);
  });
});

describe('avisos a familias', () => {
  const con = (id: string, email: string, suplente = '') => alumno(id, { contacto: { titular: { email }, suplente: { email: suplente } } });
  it('sin repetir correos y con los estudiantes sin correo aparte', () => {
    const d = destinatarios([con('stu_1', 'A@example.cl', 'b@example.cl'), con('stu_2', 'a@example.cl'), con('stu_3', 'no-es-correo')], true);
    expect(d.correos).toEqual(['a@example.cl', 'b@example.cl']);
    expect(d.sinCorreo.map((s) => s.id)).toEqual(['stu_3']);
  });
  it('reparte sin perder a nadie y siempre en copia oculta', () => {
    const correos = Array.from({ length: 200 }, (_, i) => `apoderado${i}@example.cl`);
    const l = borradores(correos, 'Aviso', 'Texto')!;
    expect(l.flatMap((b) => b.bcc)).toEqual(correos);
    expect(l.every((b) => b.bcc.length <= 90 && b.url.length <= 6000 && b.url.includes('&bcc=') && !b.url.includes('&to='))).toBe(true);
    expect(borradores(correos, 'Aviso', 'x'.repeat(7000))).toBeNull();
  });
});

describe('informe al hogar', () => {
  it('uno por estudiante y semestre; solo su autor o UTP lo cambian', () => {
    const c = { comentario: ' Bien ', fortalezas: '', sugerencias: '' };
    const e = guardado(opInforme(alumno('stu_1'), 's1', c, 'listo', user(docente), undefined, HOY));
    expect(e.id).toBe(idInforme('stu_1', 's1'));
    expect(e.summary).toBe('Bien');
    expect(editaInforme(user(docente), e)).toBe(true);
    expect(editaInforme({ ...user(docente), id: 'usr_otro' }, e)).toBe(false);
    expect(editaInforme(user(utp), e)).toBe(true);
    expect(opInforme(alumno('stu_1'), 's1', c, 'listo', user(utp), e, HOY).data).toMatchObject({ author_id: 'usr_d' });
  });
});

describe('plano de sala', () => {
  const l = [alumno('stu_1'), alumno('stu_2'), alumno('stu_3')];
  it('intercambia, completa y no pierde a nadie al achicar', () => {
    let p = completarPlano(leerPlano({ filas: 1, columnas: 3, puestos: [] }, 3), l);
    p = sentar(p, 'stu_1', 1, 3);
    expect([enPuesto(p, 1, 3)?.student_id, enPuesto(p, 1, 1)?.student_id]).toEqual(['stu_1', 'stu_3']);
    p = redimensionar(p, 1, 2);
    expect(sinPuesto(p, l).map((s) => s.id)).toEqual(['stu_1']);
    expect(limpiar(p, [l[1]!]).puestos).toHaveLength(1);
  });
  it('un plano por curso y docente', () => {
    expect(idApunte({ kind: 'plano', course_id: 'crs_1a', asignatura: '', periodo: 'general', author_id: 'usr_d' })).toBe('trc_plano_1a_general_d');
  });
});

describe('notas adhesivas y noticias', () => {
  it('solo las propias, pendientes primero; traer del año anterior no repite', () => {
    const n = (id: string, x: Partial<{ hecha: boolean; vence: string }> = {}, autor = 'usr_d') => guardado(opAdhesiva(id, { texto: id, color: 'verde', vence: '', hecha: false, ...x }, autor));
    const l = [n('a', { hecha: true }), n('b'), n('c', { vence: '2027-05-01' }), n('d', {}, 'usr_x')];
    expect(ordenadas(l, 'usr_d').map((r) => r.id)).toEqual(['c', 'b', 'a']);
    expect(vencida(l[2]!, HOY)).toBe(true);
    expect(porTraer(l, [l[1]!], 'usr_d').map((o) => o.id)).toEqual(['c']);
  });
  it('vigentes por fecha, destacadas arriba y sin datos personales', () => {
    const n = (id: string, desde: string, hasta: string, destacada = false) => guardado(opNoticia(`lcf_noticia_${id}`, { titulo: id, cuerpo: '', desde, hasta, destacada }));
    const l = [n('a', '2027-05-01', '2027-05-10'), n('b', '2027-04-01', '2027-05-04', true), n('c', '2027-05-05', '2027-05-10'), n('d', '', '2027-05-03')];
    expect(noticiasEn(l, HOY).map((r) => r.titulo)).toEqual(['b', 'a']);
    const base = { titulo: 'Reunión', cuerpo: '', desde: HOY, hasta: HOY, destacada: false };
    expect(faltaNoticia(base)).toEqual([]);
    expect(faltaNoticia({ ...base, cuerpo: 'Escribir a persona@example.cl' })[0]).toContain('Quite los datos personales');
  });
});

describe('fechas de clase, copiar y correr', () => {
  const bloque = (id: string, day: number, extra: Record<string, unknown> = {}): Rec => ({ id, rev: 1, user_id: 'usr_d', course_id: 'crs_1a', day, start: '08:00', end: '09:30', type: 'clase', subject: 'Matemática', ...extra });
  const catalogo = [{ id: 'matematica', nombre: 'Matemática' }];
  const bloques = bloquesDe([bloque('b1', 2), bloque('b2', 4), bloque('b3', 3, { subject: 'Lenguaje' }), bloque('b4', 5, { user_id: 'usr_x' })], { userId: 'usr_d', courseId: 'crs_1a', asignatura: 'matematica', catalogo });
  it('salta los días sin clases y los recesos', () => {
    const suspensions: Rec[] = [{ id: 's', rev: 1, date_from: '2027-05-06', date_to: '2027-05-06', jornada: 'ambas', courses: ['crs_1a'] }];
    expect(fechasDeClase(bloques, { weeks: [], suspensions }, HOY, 3)).toEqual(['2027-05-04', '2027-05-11', '2027-05-13']);
    const weeks: Rec[] = [{ id: 'w1', rev: 1, inicio: '2027-05-03', fin: '2027-05-07', tipo: 'lectiva' }, { id: 'w2', rev: 1, inicio: '2027-05-10', fin: '2027-05-14', tipo: 'receso' }];
    expect(fechasDeClase(bloques, { weeks, suspensions: [] }, HOY, 5)).toEqual(['2027-05-04', '2027-05-06']);
  });
  const clases = (...f: string[]) => f.map((fecha_estimada, i): ClasePlan => ({ numero: i + 1, fecha_estimada, objetivo: `o${i}`, actividades: '', evaluacion: '', material_ids: ['mat_1'] }));
  it('correr mueve esa clase y las siguientes; las anteriores y las sin fecha no', () => {
    const l = clases('2027-05-04', '2027-05-06', '', '2027-05-11');
    expect(porCorrer(l, 1)).toEqual({ cuantas: 2, buscarDesde: '2027-05-07' });
    expect(correrClases(l, 1, ['2027-05-11', '2027-05-13']).lessons.map((x) => x.fecha_estimada)).toEqual(['2027-05-04', '2027-05-11', '', '2027-05-13']);
    expect(correrClases(l, 1, ['2027-05-11'])).toMatchObject({ sinFecha: 1 });
  });
  it('la copia es un borrador propio; a otro nivel no lleva los OA', () => {
    const p: Rec = { id: 'upl_1', rev: 3, title: 'Fracciones', curso: '1b', unidad: '2', oas: ['oa_1'], status: 'revisada', author_id: 'usr_x', school_week_ids: ['w'], lessons: clases('2026-05-04', '2026-05-06') };
    const igual = copiaDePlan(p, { id: 'upl_2', userId: 'usr_d', anio: 2027, curso: '1b', fechas: ['2027-05-04'] });
    expect(igual).toMatchObject({ id: 'upl_2', expectedRev: 0, data: { status: 'borrador', author_id: 'usr_d', anio: 2027, oas: ['oa_1'], school_week_ids: [], copiada_de: 'upl_1' } });
    expect((igual.data!.lessons as ClasePlan[]).map((x) => x.fecha_estimada)).toEqual(['2027-05-04', '']);
    expect(copiaDePlan(p, { id: 'upl_3', userId: 'usr_d', anio: 2027, curso: '2b', fechas: [] }).data).toMatchObject({ oas: [], unidad: '' });
  });
});

describe('cobertura de lo enseñado y apoyos', () => {
  const cat = { cursos: [{ id: '1b', nombre: '1° Básico', niveles: ['1b'] }], asignaturas: [], unidades: [], estandares_simce: [], oas: [1, 2].map((numero) => ({ id: `oa_${numero}`, curso: '1b', asignatura: 'matematica', numero, codigo: `OA ${numero}`, descripcion: '', unidades: [], estandares_simce: [] })) } as unknown as Catalog;
  it('cuenta los OA anotados del período por curso', () => {
    const clase = (fecha: string, oas: string[]) => ({ fecha, bloque: '08:00', objetivo: '', hecho: 'x', pendiente: '', oas });
    const recs: Rec[] = [{ id: 't', rev: 1, kind: 'clases', course_id: 'crs_1b', asignatura: 'matematica', periodo: '2027-05', author_id: 'usr_d', clases: [clase('2027-05-04', ['oa_1']), clase('2027-09-01', ['oa_2'])] }];
    const [f] = ensenado(cat, recs, [{ id: 'crs_1b', rev: 1, name: '1° Básico' }], { desde: '2027-01-01', hasta: '2027-07-31' });
    expect(f).toMatchObject({ clases: 1, conRegistro: 1 });
    expect(f!.oas.map((o) => o.fechas)).toEqual([['2027-05-04'], []]);
  });
  it('apoyos: solo planes de aula vigentes y visibles, con la adecuación de esa asignatura', () => {
    const plan = (id: string, x: Record<string, unknown>): Rec => ({ id, rev: 1, type: 'paci', status: 'vigente', scope_type: 'student', scope_id: 'stu_1', strategies: ['Sentar adelante'], details: { asignaturas: [{ nombre: 'Matemática', apoyo: 'Material concreto' }, { nombre: 'Lenguaje', apoyo: 'Texto breve' }] }, ...x });
    const r = apoyosDe([plan('p1', {}), plan('p2', { restricted: true, strategies: ['No debe verse'] }), plan('p3', { status: 'borrador', strategies: ['Borrador'] })], [alumno('stu_1')], 'crs_1a', 'Matemática');
    expect(r.map((x) => x.estrategias)).toEqual([['Sentar adelante', 'Material concreto']]);
  });
});

describe('registro oficial PIE', () => {
  it('usa el nombre legal, cuenta lo reservado sin mostrarlo y dice qué falta', () => {
    const r = registroPie(
      {
        students: [alumno('stu_1', { nombre_social: 'Anita', flags: { pie: true } }), alumno('stu_2')],
        users: new Map([['usr_p', { id: 'usr_p', rev: 1, nombres: 'Paula', apellidos: 'Prueba' }]]),
        course: { id: 'crs_1a', rev: 1, name: '1A' },
        plans: [],
        events: [{ id: 'e1', rev: 1, student_id: 'stu_1', area: 'pie', kind: 'pie', date: HOY, restricted: true, summary: 'reservado', author_id: 'usr_p' }],
        courseEvents: [],
        blocks: [{ id: 'b', rev: 1, course_id: 'crs_1a', user_id: 'usr_p', type: 'codocencia', subject: '' }],
      },
      { desde: '2027-01-01', hasta: '2027-12-31' },
    );
    expect(r.estudiantes).toEqual([{ nombre: 'Ana María Ficticia Uno', run: '', plan: '' }]);
    expect(r.equipo).toEqual([{ nombre: 'Paula Prueba', funcion: 'Apoyo PIE' }]);
    expect(JSON.stringify(r)).not.toContain('reservado"');
    expect(r.reservados).toBe(1);
    expect(r.falta.length).toBeGreaterThan(0);
  });
});

describe('panel directivo', () => {
  const v = (l: { label: string; valor: number }[], label: string) => l.find((x) => x.label === label)?.valor;
  it('cifras por área', () => {
    const d = { users: [], courses: [], blocks: [], absences: [], matrix: [], bookings: [], suspensions: [{ id: 's', rev: 1, date_from: HOY, date_to: HOY, courses: ['crs_1a', 'crs_2a'] }], requests: [{ id: 'r', rev: 1, status: 'pendiente' }] };
    expect(v(operacion(d, HOY), 'Cursos sin clases hoy')).toBe(2);
    expect(v(operacion(d, HOY), 'Permisos por responder')).toBe(1);
    const seg = seguimiento({ students: [alumno('stu_1'), alumno('stu_2')], events: [{ id: 'e', rev: 1, student_id: 'stu_1', date: HOY, area: 'docente', kind: 'positiva' }, { id: 'c', rev: 1, student_id: 'stu_2', date: HOY, area: 'utp', kind: 'certificado' }], agreements: [] }, HOY);
    expect(v(seg, 'Registros en los últimos 30 días')).toBe(1);
    expect(v(seg, 'Estudiantes sin registros este año')).toBe(1);
    const ev = (id: string, date: string): Rec => ({ id, rev: 1, course_id: 'crs_1a', date });
    expect(evaluaciones([ev('1', HOY), ev('2', HOY), ev('3', '2027-06-30')], HOY).map((x) => x.valor)).toEqual([2, 1]);
    expect(v(salidas({ events: [], courseEvents: [{ id: 'x', rev: 1, kind: 'salida_pedagogica', status: 'solicitada', date: HOY }] }, HOY), 'Salidas pedagógicas por aprobar')).toBe(1);
  });
});

describe('páginas de evaluaciones para las familias', () => {
  it('dirección por curso y orden por día', () => {
    expect(enlacePublico('https://x.example/#/evaluaciones', 'crs_1a')).toBe('https://x.example/evaluaciones/1a.html');
    expect(enlacePublico('https://x.example/sub/#/evaluaciones')).toBe('https://x.example/sub/evaluaciones/');
    expect(evaluacionesPorDia([{ fecha: '2027-05-06', asignatura: 'a', tipo: 'p' }, { fecha: HOY, asignatura: 'b', tipo: 'p' }]).map((x) => x.fecha)).toEqual([HOY, '2027-05-06']);
  });
  it('sin scripts, con el texto escapado y lo pasado aparte', () => {
    const html = paginaCurso({ id: 'crs_1a', nombre: '1° <b>A' }, [{ fecha: '2027-04-10', asignatura: 'ingles', tipo: 'control' }, { fecha: '2027-05-10', asignatura: 'matematica', tipo: 'prueba' }], HOY);
    expect(html).toContain('1° &#60;b&#62;A');
    expect(html).not.toMatch(/<script|<b>/);
    const [antes, despues] = html.split('<details>');
    expect(antes).toContain('<strong>Matemática</strong><span>Prueba escrita</span>');
    expect(antes).not.toContain('Inglés');
    expect(despues).toContain('Inglés');
    expect(paginaIndice([{ id: 'crs_1a', nombre: '1° A' }], HOY)).toContain('<a href="1a.html">1° A</a>');
  });
});

describe('calendario oficial del Biobío 2027', () => {
  const c = OFICIALES[2027]!;
  it('cumple las 38 y 40 semanas mínimas de la resolución', () => {
    const lectivas = (jec: boolean) => semanasDe(fechasOficiales(c, jec)).filter((w) => w.tipo === 'lectiva').length;
    expect([lectivas(true), lectivas(false)]).toEqual([38, 40]);
  });
  it('conserva los días del colegio y cuenta los días de clases', () => {
    const r = configOficial(c, true, new Map([['2027-08-20', 'Aniversario']]));
    expect(r.dias.get('2027-08-20')).toBe('Aniversario');
    expect(r).toMatchObject({ inicio_clases: '2027-03-03', termino_clases: '2027-12-03' });
    expect(configOficial(c, true, new Map()).dias_totales_clases - r.dias_totales_clases).toBe(1);
  });
  it('el receso no es feriado, salvo el feriado que cae dentro', () => {
    const f = feriadosDe(sinClasesOficial(c));
    expect([f.has('2027-07-05'), f.has('2027-07-19'), f.has('2027-07-16'), f.has('2027-09-17')]).toEqual([false, false, true, true]);
  });
  it('repartir clases salta los feriados', () => {
    const lunes: Rec = { id: 'b', rev: 1, user_id: 'u', course_id: 'crs_1a', type: 'clase', day: 1, start: '08:00', end: '09:30' };
    expect(fechasDeClase([lunes], { weeks: [], suspensions: [], sinClases: sinClasesOficial(c) }, '2027-06-14', 3)).toEqual(['2027-06-14', '2027-07-26', '2027-08-02']);
  });
});

describe('precarga del ingreso', () => {
  it('lo sembrado se ve al instante y no se vuelve a pedir; lo demás sí', async () => {
    const pedidas: string[][] = [];
    const api = { call: async (_s: string, _a: string, p: { tables: string[] }) => (pedidas.push(p.tables), { data: { unchanged: false, full: true, rev: 5, changes: Object.fromEntries(p.tables.map((t) => [t, { upserts: [], deletes: [] }])) } }) } as unknown as ApiClient;
    const c = new SyncClient(api, new MemoryStore(), () => 2027, 'usr_d');
    c.sembrar([{ tables: ['users', 'courses'], data: { unchanged: false, full: true, rev: 4, changes: { users: { upserts: [{ id: 'usr_d', rev: 4 }], deletes: [] }, courses: { upserts: [], deletes: [] } } } }]);
    expect(c.select('users')).toHaveLength(1);
    await c.sync(['users', 'courses']);
    expect(pedidas).toEqual([]);
    await c.sync(['users', 'spaces']);
    expect(pedidas).toEqual([['spaces']]);
    await c.sync(['users'], { full: true });
    expect(pedidas).toHaveLength(2);
  });
  it('queda guardada en el equipo y la copia anterior no la pisa', async () => {
    const store = new MemoryStore();
    const fila = (rev: number) => ({ unchanged: false, full: true, rev, changes: { users: { upserts: [{ id: 'usr_d', rev }], deletes: [] } } });
    const api = { call: async () => ({ data: fila(9) }) } as unknown as ApiClient;
    const nuevo = () => new SyncClient(api, store, () => 2027, 'usr_d');
    nuevo().sembrar([{ tables: ['users'], data: fila(3) }]);
    const c = nuevo();
    const leyendo = c.warm(['users']);
    c.sembrar([{ tables: ['users'], data: fila(4) }]);
    await leyendo;
    expect(c.select('users')).toMatchObject([{ rev: 4 }]);
    const otra = nuevo();
    await otra.warm(['users']);
    expect(otra.select('users')).toMatchObject([{ rev: 4 }]);
  });
  it('pasado el plazo se vuelve a pedir', async () => {
    let n = 0;
    const api = { call: async () => (n++, { data: { unchanged: true, full: false, rev: 4, changes: {} } }) } as unknown as ApiClient;
    const c = new SyncClient(api, new MemoryStore(), () => 2027, 'usr_d');
    c.sembrar([{ tables: ['users'], data: { unchanged: false, full: true, rev: 4, changes: { users: { upserts: [], deletes: [] } } } }], -1);
    await c.sync(['users']);
    expect(n).toBe(1);
  });
});

describe('tablas de una misma pantalla', () => {
  it('ningún useTables ni useBooks mezcla libros: la pantalla completa se caería', () => {
    const raiz = join(import.meta.dirname, '../..');
    const libros = (JSON.parse(readFileSync(join(raiz, 'schemas/headless-tables.json'), 'utf8')) as { books: Record<string, { tables: object }> }).books;
    const de = new Map(Object.entries(libros).flatMap(([k, b]) => Object.keys(b.tables).map((t) => [t, k] as const)));
    const malos: string[] = [];
    for (const f of readdirSync(join(raiz, 'apps/web/src'), { recursive: true, encoding: 'utf8' }).filter((x) => /\.tsx?$/.test(x)))
      for (const m of readFileSync(join(raiz, 'apps/web/src', f), 'utf8').matchAll(/use(?:Tables|Books)\(\s*\[([^\]]*)\]/g)) {
        const t = [...m[1]!.matchAll(/'(\w+)'/g)].map((x) => x[1]!);
        if (new Set(t.map((x) => de.get(x) ?? '?')).size > 1) malos.push(`${f}: ${t.join(', ')}`);
      }
    expect(malos).toEqual([]);
  });
});

describe('nombres de asignatura de la página para familias', () => {
  it('son los mismos del catálogo de OA (la página no lo descarga: pesa 1 MB)', () => {
    const cat = JSON.parse(readFileSync(join(__dirname, '../../apps/web/public/catalogo/oa-catalog.json'), 'utf8')) as Catalog;
    expect(nombres).toEqual(Object.fromEntries(cat.asignaturas.map((a) => [a.id, a.nombre])));
  });
});
