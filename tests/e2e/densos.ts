/**
 * Colegio ficticio con el VOLUMEN de un colegio completo (30 cursos, ~900 estudiantes, ~159 funcionarios,
 * ~3.200 bloques). Todos los nombres y textos son inventados y se generan con una semilla fija.
 */
import type { Backend } from './backend';

export const HOY = '2026-10-14';
const YEAR = 2026;
let s = 20261014;
const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(l: readonly T[]) => l[int(0, l.length - 1)]!;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');
export const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const wd = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay() || 7;

const NOM = 'Agustina Amaro Antonia Aurelio Benita Bastián Celeste Ciro Dafne Damián Elisa Emiliano Florencia Facundo Gala Gaspar Helena Hilario Ileana Isidro Julieta Joaquín Lía Leandro Maite Matías Nadia Nicanor Olivia Octavio Pía Pascual Renata Rodolfo Selma Silvano Trinidad Tadeo Violeta Vicente'.split(' ');
const APE = 'Alerce Boldo Canelo Coigüe Copihue Espino Laurel Lenga Litre Luma Maitén Mañío Maqui Mirto Notro Peumo Pitao Quillay Raulí Roble Tepa Ulmo Avellano Arrayán Ciruelillo Culén Hualo Huingán Lingue Molle Patagua Pelú Queule Radal Tamarugo Temu Tineo Trevo Belloto Corcolén'.split(' ');
const nombre = (i: number, k = 1) => ({ nombres: NOM[(i * 7 + k) % NOM.length]!, p: APE[(i * 11 + Math.floor(i / 40) * 3 + k) % APE.length]!, m: APE[(i * 13 + 5 * k) % APE.length]! });

const CURSOS: [string, string, string, 'manana' | 'tarde', number][] = [
  ['pk', 'Pre-Kínder', 'Educación Parvularia', 'manana', 15], ['k', 'Kínder', 'Educación Parvularia', 'manana', 19],
  ...[1, 2, 3, 4].flatMap((n) => ['A', 'B'].map((l) => [`${n}b${l.toLowerCase()}`, `${n}° Básico ${l}`, 'Primer ciclo', 'manana', 20 + ((n * 5 + l.charCodeAt(0)) % 8)] as [string, string, string, 'manana', number])),
  ...[5, 6, 7, 8].flatMap((n) => ['A', 'B'].map((l) => [`${n}b${l.toLowerCase()}`, `${n}° Básico ${l}`, 'Segundo ciclo', 'tarde', 26 + ((n * 3 + l.charCodeAt(0)) % 10)] as [string, string, string, 'tarde', number])),
  ...[1, 2, 3, 4].flatMap((n) => ['A', 'B', 'C'].map((l) => [`${n}m${l.toLowerCase()}`, `${n}° Medio ${l}`, 'Enseñanza media', 'manana', 38 + ((n * 7 + l.charCodeAt(0)) % 8)] as [string, string, string, 'manana', number])),
];
const HM = [['08:00', '08:45'], ['08:45', '09:30'], ['09:45', '10:30'], ['10:30', '11:15'], ['11:30', '12:15'], ['12:15', '13:00'], ['13:00', '13:45']];
const HT = [['13:45', '14:30'], ['14:30', '15:15'], ['15:30', '16:15'], ['16:15', '17:00'], ['17:15', '18:00'], ['18:00', '18:45']];
const ASIG = ['Lenguaje', 'Matemática', 'Historia', 'Cs. Naturales', 'Inglés', 'Ed. Física', 'Artes', 'Música', 'Tecnología', 'Orientación', 'Religión'];
const PLAN = ['Lenguaje', 'Lenguaje', 'Lenguaje', 'Lenguaje', 'Lenguaje', 'Lenguaje', 'Matemática', 'Matemática', 'Matemática', 'Matemática', 'Matemática', 'Matemática', 'Historia', 'Historia', 'Historia', 'Historia', 'Cs. Naturales', 'Cs. Naturales', 'Cs. Naturales', 'Cs. Naturales', 'Inglés', 'Inglés', 'Inglés', 'Ed. Física', 'Ed. Física', 'Artes', 'Música', 'Tecnología', 'Orientación', 'Religión', 'Lenguaje', 'Matemática', 'Historia', 'Inglés', 'Ed. Física'];

export function seedDenso(real: Backend) {
  // El motor admite 500 operaciones por lote.
  const b = { seed: (k: string, t: string, l: Record<string, unknown>[]) => { for (let i = 0; i < l.length; i += 500) real.seed(k, t, l.slice(i, i + 500)); } };
  const correo = (id: string) => `${id.slice(4)}@example.cl`;
  // ---- Funcionarios (159)
  const users: Record<string, unknown>[] = [];
  const add = (id: string, role: string, i: number, extra: Record<string, unknown> = {}) => {
    const n = nombre(i, 3);
    users.push({ id, email: correo(id), role, status: 'active', nombres: n.nombres, apellidos: `${n.p} ${n.m}`, assigned_courses: [], horas: `${int(20, 44)}:00`, cumpleanos: `${pad(int(1, 12))}-${pad(int(1, 28))}`, ...extra });
  };
  add('usr_admin', 'admin', 1, { cargo: 'Coordinación UTP', departamento: 'Dirección' });
  add('usr_utp', 'directivo_utp', 2, { cargo: 'Jefatura UTP', departamento: 'Dirección' });
  const profes: { id: string; asig: string }[] = [];
  for (let i = 0; i < 64; i++) {
    const asig = i < 12 ? 'Básica' : ASIG[(i - 12) % 11]!;
    const id = i === 14 ? 'usr_docente' : `usr_prof${pad(i)}`;
    profes.push({ id, asig });
    add(id, 'docente', 10 + i, { estamento: 'Docente', departamento: asig === 'Básica' ? 'Primer Ciclo' : asig, cargo: `Docente ${asig}`, ...(i % 21 === 5 ? { cumpleanos: '10-14' } : {}) });
  }
  const pies = Array.from({ length: 26 }, (_, i) => `usr_pie${pad(i)}`);
  pies.forEach((id, i) => add(id, 'pie', 100 + i, { estamento: 'Asistente', departamento: 'Pie', cargo: pick(['Educación diferencial', 'Fonoaudiología', 'Psicología PIE']) }));
  for (let i = 0; i < 20; i++) add(`usr_conv${pad(i)}`, 'convivencia', 140 + i, { estamento: 'Asistente', departamento: i < 13 ? 'Inspectoría' : 'Convivencia y apoyo', cargo: i < 13 ? 'Inspectoría de patio' : 'Dupla psicosocial' });
  for (let i = 0; i < 45; i++) add(`usr_asis${pad(i)}`, i % 9 ? 'docente' : 'paradocente', 170 + i, { estamento: 'Asistente', departamento: pick(['Servicios', 'Administración', 'Párvulo', 'CRA', 'Primer Ciclo']), cargo: pick(['Asistente de aula', 'Auxiliar', 'Secretaría', 'Biblioteca']) });
  add('usr_enf', 'asistente_enfermeria', 230, { estamento: 'Asistente', departamento: 'Salud', cargo: 'Enfermería' });
  const userById = new Map(users.map((u) => [u.id as string, u]));
  const nom = (id: string) => `${userById.get(id)!.nombres} ${String(userById.get(id)!.apellidos).split(' ')[0]}`;

  // ---- Espacios (51)
  const spaces: Record<string, unknown>[] = [];
  CURSOS.slice(0, 24).forEach(([, ], i) => spaces.push({ id: `spc_s${pad(i + 1)}`, name: `Sala ${i + 1}`, edificio: i < 11 ? 'ED_CICLO_MENOR' : 'ED_MATRIZ', tipo: 'sala', capacidad: 45, reservable: false, orden: i }));
  ['Biblioteca Matriz', 'Biblioteca Ciclo Menor', 'Gimnasio Matriz', 'Gimnasio Ciclo Menor', 'Laboratorio de Ciencias', 'Laboratorio de Computación', 'Sala de Música', 'Taller de Artes', 'Patio Techado', 'Comedor', 'Aula de Recursos PIE'].forEach((n, i) => spaces.push({ id: `spc_c${pad(i)}`, name: n, edificio: n.includes('Menor') ? 'ED_CICLO_MENOR' : 'ED_MATRIZ', tipo: ['biblioteca', 'biblioteca', 'gimnasio', 'gimnasio', 'laboratorio', 'laboratorio', 'taller', 'taller', 'patio', 'comedor', 'aula_recursos'][i], capacidad: 45, reservable: true, orden: 40 + i, encargado_id: 'usr_asis03' }));
  ['Sala Coordinación UTP', 'Sala de Profesores', 'Sala PIE', 'Inspectoría', 'Dirección', 'Sala de Entrevistas 1', 'Sala de Entrevistas 2', 'Enfermería', 'Oficina Convivencia', 'Secretaría', 'Sala Multiuso', 'Bodega CRA', 'Portería', 'Recepción', 'Sala Reuniones Matriz', 'Archivo'].forEach((n, i) => spaces.push({ id: `spc_o${pad(i)}`, name: n, edificio: 'ED_MATRIZ', tipo: 'oficina', capacidad: 12, reservable: /Entrevistas|Multiuso|Reuniones/.test(n), orden: 60 + i }));
  b.seed('DB_CORE', 'spaces', spaces);

  // ---- Cursos y estudiantes
  const jefe = (i: number) => (CURSOS[i]![0] === '7ba' ? 'usr_docente' : profes[(i * 2 + 1) % 64]!.id === 'usr_docente' ? 'usr_prof40' : profes[(i * 2 + 1) % 64]!.id);
  b.seed('DB_CORE', 'courses', CURSOS.map(([id, name, ciclo, jornada], i) => ({ id: `crs_${id}`, name, ciclo, orden: i + 1, status: 'activo', anio: YEAR, jornada: jornada === 'manana' ? 'mañana' : 'tarde', sala_id: `spc_s${pad((i % 24) + 1)}`, profesor_jefe_id: jefe(i), profesor_pie_id: pies[i % 26], equipo_pie_ids: [pies[(i + 3) % 26], pies[(i + 9) % 26]] })));
  const students: { id: string; course_id: string; n: string }[] = [];
  const stuRows: Record<string, unknown>[] = [];
  let k = 0;
  for (const [cid, , , , cant] of CURSOS) for (let i = 0; i < cant; i++) {
    k++;
    const n = nombre(k + 300, 1);
    const id = `stu_${pad(k, 4)}`;
    students.push({ id, course_id: `crs_${cid}`, n: `${n.nombres} ${n.p}` });
    stuRows.push({ id, course_id: `crs_${cid}`, status: 'activo', nombres: `${n.nombres} ${NOM[(k * 3) % NOM.length]}`, apellido_paterno: n.p, apellido_materno: n.m, fecha_nacimiento: `${2026 - int(5, 17)}-${pad(int(1, 12))}-${pad(int(1, 28))}`, sexo: k % 2 ? 'Femenino' : 'Masculino', comuna: 'Concepción', direccion: `Calle Ficticia ${int(100, 999)}`, contacto: { titular: { nombre: `${pick(NOM)} ${n.p}`, parentesco: pick(['Madre', 'Padre', 'Abuela']), telefono: '+56 9 0000 0000', email: 'apoderado@example.cl' }, suplente: { nombre: `${pick(NOM)} ${n.m}`, telefono: '+56 9 0000 0001', email: '' } }, flags: k % 6 === 0 ? { pie: true } : {} });
  }
  for (const u of users) if (u.role === 'docente') u.assigned_courses = u.id === 'usr_docente' ? ['crs_7ba', 'crs_7bb', 'crs_8ba', 'crs_8bb', 'crs_1ma', 'crs_2ma'] : [];
  b.seed('DB_CORE', 'users', users);
  b.seed('DB_CORE', 'students', stuRows);
  const de = (c: string) => students.filter((x) => x.course_id === c);

  // ---- Horario: sin choques de docentes; el docente de prueba da clases en 7°, 8° y media.
  const blocks: Record<string, unknown>[] = [];
  const busy = new Set<string>();
  const libre = (u: string, d: number, h: string) => !busy.has(`${u}|${d}|${h}`);
  let bi = 0;
  const put = (u: string, d: number, h: string[], x: Record<string, unknown>) => {
    busy.add(`${u}|${d}|${h[0]}`);
    blocks.push({ id: `blk_${pad(++bi, 4)}`, user_id: u, day: d, start: h[0], end: h[1], ...x });
  };
  CURSOS.forEach(([cid, , ciclo, jor], ci) => {
    const H = jor === 'tarde' ? HT : ciclo === 'Enseñanza media' ? HM : HM.slice(0, 6);
    for (let d = 1; d <= 5; d++) H.forEach((h, hi) => {
      const asig = PLAN[(ci * 5 + (d - 1) * 7 + Math.floor(hi / 2) * 6 + (hi % 2 ? 0 : 0)) % PLAN.length]!;
      const mio = ['7ba', '7bb', '8ba', '8bb'].includes(cid) && asig === 'Historia';
      const cand = mio && libre('usr_docente', d, h[0]!) ? { id: 'usr_docente' } : (profes.filter((p) => p.asig === asig && p.id !== 'usr_docente' && libre(p.id, d, h[0]!))[ci % 3] ?? profes.find((p) => (p.asig === asig || p.asig === 'Básica') && libre(p.id, d, h[0]!)) ?? profes.find((p) => libre(p.id, d, h[0]!))!);
      put(cand.id, d, h, { course_id: `crs_${cid}`, type: 'clase', subject: asig, ...(asig === 'Ed. Física' ? { space_id: ciclo === 'Primer ciclo' ? 'spc_c03' : 'spc_c02' } : {}) });
      if (hi % 2 === 0 && (asig === 'Lenguaje' || asig === 'Matemática')) {
        const p = pies.find((x, q) => (q + ci) % 3 === 0 && libre(x, d, h[0]!));
        if (p) put(p, d, h, { course_id: `crs_${cid}`, type: 'codocencia', subject: asig });
      }
    });
  });
  for (const p of [...profes.map((x) => x.id), ...pies]) for (let d = 1; d <= 5; d++) {
    const all = [...HM, ...HT].filter((h) => libre(p, d, h[0]!));
    const T: [string, string][] = pies.includes(p) ? [['recurso', 'Aula de recursos'], ['recurso', 'Aula de recursos'], ['colaborativo', 'Trabajo colaborativo'], ['coord', 'Coordinación']] : [['no_lectivo', 'Preparación'], ['colaborativo', 'Trabajo colaborativo']];
    if (d === 3 && !pies.includes(p)) T.push(['consejo', 'Consejo de profesores']);
    if (d === 2 && !pies.includes(p)) T.push(['depto', 'Reunión de departamento']);
    T.forEach(([type, subject], i) => all[i * 2] && put(p, d, all[i * 2]!, { type, subject }));
  }
  b.seed('DB_GESTION', 'schedule_blocks', blocks);

  // ---- Semanas, calendario (~780) y matriz fija (89)
  const lunes = plus(HOY, 1 - wd(HOY));
  b.seed('DB_GESTION', 'school_weeks', Array.from({ length: 44 }, (_, i) => ({ id: `wk_${pad(i)}`, inicio: plus(lunes, (i - 30) * 7), fin: plus(lunes, (i - 30) * 7 + 4), tipo: i === 17 || i === 18 ? 'vacaciones' : 'lectiva', semestre: i < 18 ? 1 : 2, etiqueta: '' })));
  const EV: [string, string[]][] = [
    ['ESTUDIANTES', ['Salida pedagógica Museo', 'Ensayo SIMCE Lectura', 'Muestra territorial de danza', 'Charla vocacional', 'Campeonato de vóleibol', 'Feria científica', 'Operativo dental', 'Taller de primeros auxilios', 'Ensayo de la banda', 'Evaluación dominio lector', 'Visita a la biblioteca municipal', 'Acto cívico', 'Reforzamiento PAES', 'Debate interescolar', 'Jornada de autocuidado', 'Preparación alianzas']],
    ['UTP', ['Reunión de departamento', 'Revisión de instrumentos', 'Entrega de planificaciones', 'Acompañamiento al aula', 'Calendario de evaluaciones', 'Red de jefaturas técnicas']],
    ['INFO', ['Cierre de notas parciales', 'Toma de fotografías', 'Mantención eléctrica']], ['EXTERNA', ['Jornada territorial', 'Capacitación externa', 'Red de convivencia']],
    ['COLEGIO', ['Consejo de profesores', 'Día del profesor/a', 'Aniversario del colegio']], ['PIE', ['Proceso de reevaluación PIE', 'Reunión ampliada PIE']],
  ];
  const cal: Record<string, unknown>[] = [];
  const hora = () => { const h = int(8, 17); return `${pad(h)}:${pick(['00', '15', '30', '45'])}-${pad(h + 1)}:${pick(['00', '30'])}`; };
  for (let i = -160; i <= 60; i++) {
    const date = plus(HOY, i);
    if (wd(date) > 5) continue;
    const near = date >= lunes && date <= plus(lunes, 4);
    const total = date === HOY ? 16 : near ? int(8, 12) : int(3, 7);
    for (let j = 0; j < total; j++) {
      const [section, l] = EV[j < total * 0.66 ? 0 : 1 + (j % 5)]!;
      const title = l[(j + i + 320) % l.length]!;
      cal.push({ id: `cal_${pad(cal.length, 4)}`, date, section, title, time: j % 6 === 5 ? '' : hora(), web: j % 7 === 0, monthly: j % 5 === 0, courses: section === 'ESTUDIANTES' && j % 2 ? [`crs_${pick(CURSOS)[0]}`] : [], space_id: j % 4 === 1 ? pick(['spc_c02', 'spc_c00', 'spc_c04']) : '', detail_lines: j === 1 && near ? ['08:00-08:30 | Bienvenida | Sala | ', '08:30-09:30 | Presentación de alianzas | Gimnasio | ', '09:45-11:15 | Traje reciclado | Patio | ', '11:30-12:30 | Baile por alianza | Gimnasio | ', '12:30-13:00 | Cierre y limpieza | Patio | '] : [] });
    }
  }
  b.seed('DB_GESTION', 'calendar_events', cal);
  const mtx: Record<string, unknown>[] = [];
  const M = (category: string, n: number, titles: string[], grupos: string[], esp: string[]) => { for (let i = 0; i < n; i++) { const h = int(9, 18); mtx.push({ id: `mtx_${pad(mtx.length)}`, category, day: (i % 5) + 1, start: `${pad(h)}:${pick(['00', '15', '30'])}`, end: `${pad(h + 1)}:30`, title: titles[i % titles.length], group: grupos[i % grupos.length], space_id: esp[i % esp.length], valid_from: '', valid_to: '', excluded_dates: [], participant_ids: [] }); } };
  M('TALLER_ACLE', 32, ['Futsal damas', 'Ajedrez', 'Básquetbol', 'Escritura creativa', 'Gimnasia rítmica', 'Muralismo', 'Cortometraje', 'Folclor', 'Robótica', 'Medio ambiente', 'Vóleibol', 'Debate', 'Experimentación musical'], ['1° ciclo', '2° ciclo', 'E. Media', '5° a 8° Básico'], ['spc_c02', 'spc_c03', 'spc_c07', 'spc_c00', '']);
  M('REUNION_FIJA', 19, ['Reunión lineal', 'Trabajo colaborativo PIE', 'Departamento Matemática', 'Departamento Lenguaje', 'Departamento Historia', 'Consejo de profesores', 'Equipo directivo'], ['2° ciclo', '1° ciclo', 'E. Media', 'Coordinadores'], ['spc_o00', 'spc_o02', 'spc_c00', 'spc_o14']);
  M('REFORZAMIENTO', 4, ['Reforzamiento Lenguaje', 'Reforzamiento Matemática'], ['5°-6°', '7°-8°'], ['spc_c01', 'spc_c00']);
  M('USO_ESPACIO', 34, ['Ed. Física 4° Básico A', 'Ed. Física 7° Básico B', 'Lectura CRA 2° Básico', 'Laboratorio 1° Medio', 'Computación 6° Básico', 'Ed. Física 2° Medio C'], [''], ['spc_c02', 'spc_c03', 'spc_c00', 'spc_c04', 'spc_c05']);
  b.seed('DB_GESTION', 'weekly_matrix', mtx);

  // ---- Ausencias del año (~800; hoy 14), solicitudes y reservas
  const abs: Record<string, unknown>[] = [];
  const ausente = (u: string, from: string, days: number, kind: string, cubierto: number) => {
    const bl = blocks.filter((x) => x.user_id === u && x.day === wd(from) && ['clase', 'codocencia', 'recurso'].includes(x.type as string)).sort((a, c) => String(a.start).localeCompare(String(c.start)));
    const cov = bl.filter((_, i) => i < bl.length * cubierto).map((x) => ({ date: from, block_id: x.id, start: x.start, end: x.end, user_id: profes.map((p) => p.id).find((p) => p !== u && libre(p, wd(from), String(x.start)) && rnd() > 0.6) ?? 'usr_conv02' }));
    abs.push({ id: `abs_${pad(abs.length, 4)}`, user_id: u, date_from: from, date_to: plus(from, days - 1), kind, jornada: kind === 'admin_medio' ? pick(['manana', 'tarde']) : 'completa', note: '', replacement_mode: 'blocks', block_coverages: cov });
  };
  const hoyAus = ['usr_prof13', 'usr_prof18', 'usr_prof25', 'usr_prof31', 'usr_prof36', 'usr_prof03', 'usr_prof07', 'usr_prof44', 'usr_pie04', 'usr_pie11', 'usr_conv05', 'usr_asis12', 'usr_asis20', 'usr_prof52'];
  hoyAus.forEach((u, i) => ausente(u, HOY, 1, i % 4 === 3 ? 'licencia' : i % 3 === 2 ? 'admin_medio' : 'administrativo', [1, 0.5, 1, 0, 0.7, 1, 0.4][i % 7]!));
  for (let i = -150; i <= 25; i++) { const d = plus(HOY, i); if (wd(d) > 5 || d === HOY) continue; for (let j = 0; j < int(3, 6); j++) ausente(pick([...profes.map((p) => p.id), ...pies]), d, j === 0 ? int(3, 11) : 1, j === 0 ? 'licencia' : pick(['administrativo', 'administrativo', 'admin_medio']), 1); }
  b.seed('DB_GESTION', 'absences', abs);
  b.seed('DB_GESTION', 'leave_requests', ['usr_prof15', 'usr_prof22', 'usr_prof33', 'usr_pie07', 'usr_prof41', 'usr_prof09', 'usr_docente'].map((u, i) => ({ id: `req_${i}`, user_id: u, status: i < 5 ? 'pendiente' : 'aprobada', kind: i % 3 === 1 ? 'admin_medio' : 'administrativo', date_from: plus(HOY, i + 1 + (i > 1 ? 2 : 0)), date_to: plus(HOY, i + 1 + (i > 1 ? 2 : 0)), jornada: i % 3 === 1 ? 'manana' : 'completa', reason: 'Trámite personal', block_materials: [] })));
  b.seed('DB_GESTION', 'space_bookings', Array.from({ length: 34 }, (_, i) => { const h = int(8, 17); return { id: `res_${pad(i)}`, date: plus(lunes, (i % 5) + (i > 25 ? 7 : 0)), space_id: pick(['spc_c00', 'spc_c02', 'spc_c04', 'spc_c05', 'spc_o10', 'spc_c06', 'spc_c08']), user_id: i % 9 ? pick(profes).id : 'usr_docente', start: `${pad(h)}:00`, end: `${pad(h + 1)}:30`, purpose: pick(['Trabajo de investigación', 'Ensayo de presentación', 'Laboratorio guiado', 'Lectura compartida', 'Evaluación práctica']), title: 'Reserva de curso', course_id: `crs_${pick(CURSOS)[0]}` }; }));

  // ---- Libro: registros (~1.300), acuerdos (~1.250), asistencia (~4.000 meses) y evaluaciones
  const TXT = ['Se conversa sobre el avance del semestre y la organización del estudio en casa. La familia se compromete a revisar la agenda cada semana.', 'Se revisan las inasistencias del mes y se acuerda presentar los certificados en inspectoría dentro del plazo.', 'Participa con entusiasmo en la exposición grupal y apoya a sus compañeros en la preparación del material.', 'Llega sin los materiales solicitados por tercera vez en el mes. Se conversa y se deja constancia en la agenda.', 'Se analizan resultados de Matemática y se ofrece reforzamiento los martes. Queda pendiente la confirmación del apoderado.', 'Se realiza seguimiento del plan de apoyo: mejora la comprensión lectora y persisten dificultades en producción de textos.'];
  const ev: Record<string, unknown>[] = [], ag: Record<string, unknown>[] = [];
  const foco = de('crs_7ba');
  const pesos = [...students, ...Array.from({ length: 6 }, () => foco).flat()];
  for (let i = 0; i < 1320; i++) {
    const st = i < 26 ? foco[4]! : pesos[(i * 37) % pesos.length]!;
    const t = i % 10;
    const [area, kind, details] = t < 5 ? ['convivencia', 'entrevista', { motivo: pick(['Avance del semestre', 'Asistencia', 'Convivencia de curso', 'Apoyo en casa']), participantes: 'Apoderado/a', tipo: 'apoderado' }] : t < 7 ? ['docente', 'anotacion', { polaridad: t === 5 ? 'positiva' : 'negativa' }] : t < 9 ? ['enfermeria', 'atencion', { motivo: pick(['Dolor de cabeza', 'Golpe en recreo', 'Malestar estomacal']), atencion: 'Se controla y regresa a clases.' }] : ['docente', 'entrevista', { motivo: 'Rendimiento', participantes: 'Estudiante', tipo: 'estudiante' }];
    const id = `sev_${pad(i, 4)}`;
    const date = plus(HOY, -int(0, i < 80 ? 7 : 150));
    const au = area === 'convivencia' ? `usr_conv${pad(int(13, 19))}` : area === 'enfermeria' ? 'usr_enf' : pick(profes).id;
    ev.push({ id, student_id: st.id, course_id: st.course_id, date, area, kind, confidentiality: 'normal', status: 'vigente', author_id: i % 30 === 3 ? 'usr_utp' : au, summary: pick(TXT), details, flags: t < 5 ? { tiene_acuerdos: true } : {}, evidence_ids: [] });
    if (t < 6 || t === 9) ag.push({ id: `agr_${pad(ag.length, 4)}`, scope_type: 'student', scope_id: st.id, course_id: st.course_id, event_id: id, due_date: plus(date, int(5, 40)), responsible_id: i % 11 === 0 ? 'usr_utp' : i % 13 === 0 ? 'usr_docente' : au, responsible_name: '', status: i % 4 === 0 ? 'cumplido' : 'pendiente', text: pick(['Revisar la agenda y firmar cada viernes', 'Entregar certificado médico en inspectoría', 'Asistir a reforzamiento de Matemática los martes', 'Reunirse con la dupla psicosocial', 'Enviar guías de apoyo a la familia', 'Revisar avance del plan lector']), history: [] });
  }
  for (let i = 0; i < 26; i++) { const st = foco[i % foco.length]!; ag.push({ id: `agr_c${pad(i)}`, scope_type: 'student', scope_id: st.id, course_id: st.course_id, event_id: '', kind: 'entrevista', due_date: plus(lunes, (i % 5) + (i > 14 ? 7 : 0)), time: `${pad(int(8, 17))}:${pick(['00', '30'])}`, motivo: pick(['Avance del semestre', 'Asistencia', 'Convivencia']), text: 'Entrevista con apoderado/a', participantes: ['usr_utp'], responsible_id: i % 3 ? pick(profes).id : 'usr_utp', responsible_name: '', status: 'pendiente', history: [] }); }
  b.seed('DB_LIBRO', 'student_events', ev);
  b.seed('DB_LIBRO', 'agreements', ag);
  const att: Record<string, unknown>[] = [];
  students.forEach((st, i) => { for (const m of ['2026-08', '2026-09', '2026-10']) {
    const days: Record<string, { st: string }> = {}; let P = 0, A = 0, T = 0, J = 0;
    const falta = i % 17 === 0 ? 0.3 : i % 5 === 0 ? 0.14 : 0.05;
    for (let d = 1; d <= 31; d++) { const iso = `${m}-${pad(d)}`; if (iso > (m === '2026-10' ? '2026-10-13' : '2026-12') || wd(iso) > 5 || (m !== '2026-09' ? false : d > 30)) continue; const r = rnd(); const x = r < falta * 0.7 ? 'A' : r < falta ? 'J' : r < falta + 0.05 ? 'T' : 'P'; days[pad(d)] = { st: x }; if (x === 'P') P++; if (x === 'A') A++; if (x === 'J') { A++; J++; } if (x === 'T') T++; }
    att.push({ id: `att_${st.id}_${m.replace('-', '')}`, course_id: st.course_id, student_id: st.id, month: m, days, totals: { presentes: P, ausentes: A, justificados: J, atrasos: T, registrados: P + A + T } });
  } });
  b.seed('DB_LIBRO', 'attendance', att);
  b.seed('DB_LIBRO', 'evaluations', Array.from({ length: 170 }, (_, i) => { let d = plus('2026-10-01', int(0, 44)); if (wd(d) > 5) d = plus(d, 2); return { id: `evl_${pad(i, 3)}`, date: d, course_id: `crs_${i % 5 ? CURSOS[i % 30]![0] : '7ba'}`, asignatura: pick(['matematica', 'lenguaje-y-comunicacion', 'ciencias-naturales', 'historia-geografia-y-ciencias-sociales', 'ingles']), tipo: pick(['prueba', 'prueba', 'trabajo', 'control']), titulo: pick(['Unidad 4: números', 'Comprensión lectora', 'Ecosistemas', 'Expansión territorial', 'Reading test', 'Proyecto grupal']), author_id: i % 6 ? pick(profes).id : 'usr_docente' }; }));

  // ---- Plan UTP 2026 y 2027 (335 tareas por año)
  const codes = ['00', '1', '2', '3', '4', '6', '8', '9', '10', '12', '13', '15', '16', '17', '21', '22', '23', '24', '25', '26', '30', '31', '32', '35', '40'];
  const ACC = ['Reunión semanal', 'Ensayo y análisis', 'Entrega de informe', 'Acompañamiento al aula', 'Revisión de planificaciones', 'Coordinación con jefaturas', 'Aplicación de instrumento', 'Taller con estudiantes'];
  const tareas = (anio: number) => Array.from({ length: 335 }, (_, i) => { const st = plus(anio === 2026 ? '2026-03-02' : '2027-03-01', Math.floor(i / 8) * 7 + int(0, 2)); const dur = pick([0, 4, 4, 11, 25]); const done = anio === 2026 && plus(st, dur) < HOY && i % 9; return { id: `plt_${anio}_${pad(i, 3)}`, anio, codigo: codes[i % codes.length], status: done ? 'hecha' : anio === 2026 && st <= HOY && i % 3 === 0 ? 'en_curso' : 'pendiente', date_start: st, date_end: plus(st, dur), title: `${ACC[i % 8]} · ${pick(['primer ciclo', 'segundo ciclo', 'media', 'Matemática', 'Lenguaje', 'todo el colegio'])}`, action: ACC[(i * 3) % 8], project: pick(['DAT']), kind: 'U', owner: pick(['UTP', 'Jefatura UTP', 'Orientadora']), source: 'INT', check: 'propuesta', product: 'Informe', note: '', trashed: false, lane: '' }; });
  b.seed('DB_CORE', 'plan_tasks', [...tareas(2026), ...tareas(2027)]);

  // ---- Banco de material y revisión docente
  const CUR = ['1b', '2b', '3b', '4b', '5b', '6b', '7b', '8b', '1m', '2m', '3m', '4m'];
  const AS = ['matematica', 'lenguaje-y-comunicacion', 'ciencias-naturales', 'historia-geografia-y-ciencias-sociales', 'ingles'];
  const TIT = ['Fracciones y decimales', 'Comprensión de lectura', 'Sistema solar', 'Independencia de Chile', 'Daily routines', 'Ecuaciones de primer grado', 'Texto argumentativo', 'Célula y tejidos', 'Pueblos originarios', 'Food and health'];
  const mats = Array.from({ length: 1400 }, (_, i) => { const c = CUR[i % 12]!; const kind = pick(['evaluacion', 'evaluacion', 'evaluacion', 'guia', 'guia', 'pauta', 'taller', 'diagnostico', 'lectura']); return { id: `mat_${pad(i, 4)}`, name: `${{ evaluacion: 'Evaluación', guia: 'Guía', pauta: 'Pauta', taller: 'Taller', diagnostico: 'Diagnóstico', lectura: 'Lectura' }[kind]} ${int(1, 9)} · ${TIT[(i * 3) % 10]}`, ciclo: i % 12 < 4 ? '1° Ciclo' : i % 12 < 8 ? '2° Ciclo' : 'Enseñanza Media', curso: c, asignatura: AS[(i * 7) % 5], unidad: String(int(1, 4)), kind, status: 'activo', drive_id: `archivo_ficticio_${pad(i, 5)}`, folder_id: 'carpeta_ficticia', author_id: pick(profes).id, oas: [], oas_legacy: [`OA ${int(1, 9)}`, `OA ${int(10, 18)}`], anio: pick([2024, 2025, 2026]), file_kind: pick(['pdf', 'docx', 'pptx']), source: 'banco_anterior', origen: 'Banco' }; });
  b.seed('DB_MATERIAL', 'materials', mats);
  b.seed('DB_MATERIAL', 'material_reviews', mats.slice(0, 480).map((m, i) => ({ id: `mrv_${pad(i, 3)}`, material_id: m.id, drive_id: m.drive_id, name: m.name, anio: m.anio, ciclo: m.ciclo, curso: m.curso, asignatura: m.asignatura, unidad: m.unidad, tipo: m.kind, teacher_ids: [profes[i % 53]!.id], teacher_names: [], severity: pick(['critica', 'critica', 'moderada', 'moderada', 'sin_errores']), categories: ['Alineación con OA'], findings: ['El objetivo declarado no coincide con las preguntas 4 a 7.'], objetivo_declarado: 'Resolver problemas', contenido_real: 'Ejercicios de cálculo', recomendacion: 'Agregar dos problemas en contexto.', highlighted: false, source: 'prueba', reviewed_at: '2026-09-01', follow_up: '' })));
  b.seed('DB_MATERIAL', 'copy_requests', []);

  // ---- Dotación 2027: 81 docentes y ~400 asignaciones
  const SC = CURSOS.slice(2).map(([id, n, c, j], i) => ({ id: id.toUpperCase().replace('B', 'B'), nombre: n, ciclo: c === 'Primer ciclo' ? '1Ciclo' : c === 'Segundo ciclo' ? '2Ciclo' : 'Media', orden: i + 1, jornada: j, horas_plan: c === 'Primer ciclo' ? 38 : 42 }));
  const pie: Record<string, unknown> = {};
  SC.forEach((c) => (pie[c.id] = { activo: true, jec: c.ciclo !== 'Media', neet: int(3, 5), neep: int(0, 4), base: null, h_neet: null }));
  b.seed('DB_CORE', 'staffing_config', [{ id: 'stc_2027', anio: 2027, tabla6535: {}, cursos: SC, pie: { cursos: pie, coord: { docente: '', horas: 6 } } }]);
  const sta: Record<string, unknown>[] = [];
  const DEP: [string, string, number][] = [['Lenguaje', 'len', 6], ['Matemática', 'mat', 6], ['Historia', 'his', 4], ['Ciencias', 'cie', 4], ['Ingles', 'ing', 3], ['Ed. Física', 'efi', 2], ['Artes', 'art', 2], ['Música', 'mus', 2], ['Tecnología', 'tec', 1], ['Religión', 'rel', 2]];
  const docs = Array.from({ length: 81 }, (_, i) => { const n = nombre(i + 10, 3); const esPie = i >= 60 && i < 76; const dep = DEP[i % 10]!; const ciclo = ['1Ciclo', '2Ciclo', 'Media'][Math.floor(i / 10) % 3]!; return { id: `stt_${pad(i)}`, dep, ciclo, esPie, anio: 2027, user_id: i < 60 ? profes[i]!.id : '', nombre: i >= 76 ? `Vacante ${dep[0]}` : `${n.nombres} ${n.p} ${n.m}`, depto: esPie ? 'PIE' : dep[0], vacante: i >= 76, horas: { sr_tit: 0, sr_cta: 0, sep_tit: 0, sep_cta: !esPie && i % 3 === 0 ? int(2, 14) : 0, pie_tit: esPie ? int(30, 44) : 0, pie_cta: !esPie && i % 4 === 0 ? 3 : 0 } }; });
  const carga = new Map<string, number>();
  SC.forEach((c, ci) => DEP.forEach(([, a, h], di) => { const pool = docs.filter((d) => !d.esPie && !d.vacante && d.ciclo === c.ciclo && d.dep[1] === a); const t = pool[ci % Math.max(pool.length, 1)] ?? docs[di]!; carga.set(t.id, (carga.get(t.id) ?? 0) + h); sta.push({ id: `sta_${c.id}_${a}`, anio: 2027, docente_id: t.id, asignatura: a, tipo: 'SR', horas: h, cursos: [c.id] }); if (di === 0) { const j = docs[(ci * 2 + 1) % 60]!; carga.set(j.id, (carga.get(j.id) ?? 0) + 1); sta.push({ id: `sta_${c.id}_ori`, anio: 2027, docente_id: j.id, asignatura: 'ori', tipo: 'SR', horas: 1, cursos: [c.id] }); } }));
  docs.filter((d) => d.esPie).forEach((d, i) => { for (let j = 0; j < 4; j++) sta.push({ id: `sta_pie_${i}_${j}`, anio: 2027, docente_id: d.id, asignatura: 'pie', tipo: 'PIE', horas: int(5, 9), cursos: [SC[(i * 4 + j) % SC.length]!.id] }); });
  b.seed('DB_CORE', 'staffing_teachers', docs.map(({ dep, esPie, ...d }, i) => { const c = Math.ceil((carga.get(d.id) ?? 0) * 1.16); return { ...d, horas: { ...d.horas, sr_tit: esPie || d.vacante ? 0 : Math.max(8, Math.min(44, c + [0, 0, 1, -2, 0, 4, 0][i % 7]!)) } }; }));
  b.seed('DB_CORE', 'staffing_assignments', sta);
  return { users: users.length, students: students.length, blocks: blocks.length, cal: cal.length, abs: abs.length, ev: ev.length, ag: ag.length, plan: 335, mats: mats.length, spaces: spaces.length, mtx: mtx.length, docs: docs.length, sta: sta.length, foco: foco[4]!.id, nom: nom('usr_docente') };
}
