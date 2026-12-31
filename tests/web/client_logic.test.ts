import { describe, expect, it } from 'vitest';
import { anonymize, studentNameParts } from '../../apps/web/src/lib/anonymize';
import { cellValue, chunks, parseCsv, toRecords } from '../../apps/web/src/lib/csv';
import { addDays, inRange, isoWeekday, mondayOf, sameWeekday } from '../../apps/web/src/lib/dates';
import { areasFor, buildEventData, formSpec, kindsFor, validAgreements, validateForm } from '../../apps/web/src/lib/eventForm';
import { appsFor, can, entradasDe, forProfile, menuCorto, navFor, searchNav } from '../../apps/web/src/lib/nav';
import { firstLastName, IdleTracker, loadSession, needsRefresh, type Session, type SessionUser } from '../../apps/web/src/lib/session';
import { effectivePerms, type Role } from '../../backends/shared/rbac';

const user = (role: Role, extra: string[] = []): SessionUser => ({ id: `usr_${role}`, email: `${role}@example.cl`, nombres: 'N', apellidos: 'A', role, perms: effectivePerms(role, extra, []), courses: ['crs_1a'], replacesUserId: null });

describe('sesión e inactividad', () => {
  it('aviso 60 s antes y cierre a los 20 minutos; la actividad reinicia el contador', () => {
    let now = 0;
    const t = new IdleTracker(() => now);
    now = 18 * 60_000;
    expect(t.state()).toBe('active');
    now = 19 * 60_000 + 1;
    expect(t.state()).toBe('warning');
    expect(t.secondsLeft()).toBe(60);
    t.touch();
    now += 18 * 60_000;
    expect(t.state()).toBe('active');
    now += 2 * 60_000;
    expect(t.state()).toBe('expired');
    t.touch();
    expect(t.state()).toBe('expired');
  });

  it('descarta sesiones vencidas o corruptas y renueva antes de expirar', () => {
    const s: Session = { token: 't', expiresAt: 1_000_000, user: user('docente') };
    const st = (v: string | null) => ({ getItem: () => v });
    expect(loadSession(st(JSON.stringify(s)), 10)).toEqual(s);
    expect(loadSession(st(JSON.stringify(s)), 2_000_000)).toBeNull();
    expect(loadSession(st('{no json'), 10)).toBeNull();
    expect(needsRefresh(s, 1_000_000 - 31 * 60_000)).toBe(false);
    expect(needsRefresh(s, 1_000_000 - 29 * 60_000)).toBe(true);
  });
});

describe('navegación por rol', () => {
  it('docente: sin coberturas, PME ni administración; admin: todo', () => {
    const doc = navFor(user('docente')).map((i) => i.path);
    expect(doc).toContain('/cursos');
    expect(doc).toContain('/banco');
    expect(doc).not.toContain('/coberturas');
    expect(doc.some((p) => p.startsWith('/admin'))).toBe(false);
    expect(navFor(user('admin')).some((i) => i.path === '/admin/sistema')).toBe(true);
    expect(navFor(user('asistente_enfermeria')).map((i) => i.path)).not.toContain('/acuerdos');
    const para = navFor(user('paradocente')).filter((i) => i.app === 'libro').map((i) => i.path);
    expect(para).toEqual(['/libro/asistencia', '/libro/retiros']);
  });

  it('menú corto para docentes, PIE y convivencia; nada se pierde: lo demás está en «Más»', () => {
    const items = navFor(user('docente'), 2027).filter((i) => i.profile !== 'utp');
    const m = menuCorto(user('docente'), items)!;
    expect(m.principal.map((c) => c.path)).toEqual(['/hoy', '/cursos', '/cronograma', '/banco', '/pedir-espacio']);
    const todas = [...m.principal.map((c) => c.path), ...m.mas.flatMap(([, l]) => l.map((i) => i.path))];
    expect(todas.sort()).toEqual(entradasDe(items, 'docente').map((i) => i.path).sort());
    for (const r of ['convivencia', 'pie'] as const) {
      const suyo = forProfile(navFor(user(r), 2027), 'docente');
      const l = menuCorto(user(r), suyo)!;
      const rutas = [...l.principal.map((c) => c.path), ...l.mas.flatMap(([, x]) => x.map((i) => i.path))];
      // Convivencia y PIE consultan el calendario y los horarios del colegio; no los editan.
      expect(rutas).toEqual(expect.arrayContaining(['/calendario', '/horarios']));
    }
    for (const r of ['directivo_utp', 'admin'] as const) expect(menuCorto(user(r), items)).toBeNull();
  });

  it('notas y leccionario: docentes desde 2027; UTP antes, para probar', () => {
    const ve = (r: Parameters<typeof user>[0], y: number) => navFor(user(r), y).some((i) => i.path === '/libro/notas');
    expect([ve('docente', 2026), ve('docente', 2027), ve('directivo_utp', 2026), ve('paradocente', 2027)]).toEqual([false, true, true, false]);
  });

  it('barra superior: Actividades, Libro de Clases y Clases y Material; Mantenimiento no va ahí', () => {
    expect(appsFor(navFor(user('admin'))).map((a) => a.id)).toEqual(['actividades', 'libro', 'material']);
  });

  it('nombre de la barra: primer nombre y primer apellido', () => {
    expect(firstLastName({ nombres: 'Ana María', apellidos: 'Prueba Ficticia', email: 'ana@example.cl' })).toBe('Ana Prueba');
    expect(firstLastName({ nombres: '', apellidos: '', email: 'ana@example.cl' })).toBe('ana@example.cl');
  });

  it('admin no recibe libro.protocolos implícito (igual que el servidor)', () => {
    expect(can(user('admin'), 'core.users')).toBe(true);
    expect(user('admin').perms).not.toContain('libro.protocolos');
  });

  it('búsqueda rápida sin tildes y por palabras clave', () => {
    const items = navFor(user('admin'));
    expect(searchNav(items, 'licencia').map((i) => i.path)).toContain('/permisos-adm');
    expect(searchNav(items, 'administrativo').map((i) => i.path)).toContain('/permisos-adm');
    expect(searchNav(items, 'bitacora')[0]?.path).toBe('/admin/bitacora');
    // Primero la sección que se llama así, aunque otra anterior la mencione entre sus palabras clave.
    expect(searchNav(items, 'acuerdos')[0]?.path).toBe('/acuerdos');
    expect(searchNav(items, 'enfermeria')[0]?.path).toBe('/libro/enfermeria');
    expect(searchNav(items, 'zzz')).toEqual([]);
  });
});

describe('formulario único de eventos', () => {
  it('áreas según perfil y tipos según área', () => {
    expect(areasFor(user('docente'), 'student')).toEqual(['docente']);
    expect(areasFor(user('convivencia'), 'student')).toContain('convivencia');
    expect(kindsFor('student', 'enfermeria').map((k) => k.id)).toEqual(['atencion']);
    expect(kindsFor('student', 'docente').map((k) => k.id)).toContain('anotacion');
  });

  it('protocolo siempre restringido; confidencial fuerza restringido', () => {
    expect(formSpec('student', 'convivencia', 'protocolo', {}, 'normal').confidentiality).toEqual({ value: 'restricted', locked: true });
    expect(formSpec('student', 'docente', 'entrevista', { confidencial: true }).confidentiality.value).toBe('restricted');
    expect(formSpec('student', 'docente', 'entrevista', {}, 'area').confidentiality).toEqual({ value: 'area', locked: false });
  });

  it('el seguro escolar despliega sus campos solo en las áreas habilitadas', () => {
    const enf = formSpec('student', 'enfermeria', 'atencion', { seguro_escolar: true });
    expect(enf.flags.map((f) => f.id)).toContain('seguro_escolar');
    expect(enf.fields.map((f) => f.name)).toContain('hora_accidente');
    expect(formSpec('student', 'pie', 'atencion', {}).flags.map((f) => f.id)).not.toContain('seguro_escolar');
  });

  it('valida obligatorios y arma el registro con details', () => {
    const spec = formSpec('student', 'docente', 'anotacion', { requiere_seguimiento: true });
    expect(Object.keys(validateForm(spec, {}))).toEqual(['polaridad', 'summary']);
    const data = buildEventData('student', { area: 'docente', kind: 'anotacion', date: '2026-03-02', values: { polaridad: 'positiva', summary: ' Buen trabajo ' }, flags: { requiere_seguimiento: true, ajeno: true }, spec, studentId: 'stu_1', courseId: 'crs_1a' });
    expect(data).toMatchObject({ summary: 'Buen trabajo', student_id: 'stu_1', course_id: 'crs_1a', status: 'seguimiento', confidentiality: 'normal', flags: { requiere_seguimiento: true }, details: { polaridad: 'positiva' } });
    expect(data.flags).not.toHaveProperty('ajeno');
    expect(validAgreements([{ text: 'x', due_date: '2026-04-01', responsible_name: '' }, { text: '', due_date: '2026-04-01', responsible_name: '' }])).toHaveLength(1);
  });

  it('curso: dimensiones del paneo como opciones', () => {
    const spec = formSpec('course', 'docente', 'paneo_comentario', {});
    expect(spec.fields.find((f) => f.name === 'dimension')?.options?.map((o) => o.value)).toContain('socioemocional');
  });
});

describe('cargas masivas (CSV local)', () => {
  it('separador ; , comillas y saltos de línea dentro de celdas', () => {
    expect(parseCsv('id;nombre\nusr_1;"Pérez; Ana"\r\nusr_2;"dice ""hola""\notra línea"\n')).toEqual([
      ['id', 'nombre'],
      ['usr_1', 'Pérez; Ana'],
      ['usr_2', 'dice "hola"\notra línea'],
    ]);
  });

  it('convierte JSON y booleanos; valida prefijo e ids repetidos', () => {
    expect(cellValue('["crs_1a"]')).toEqual(['crs_1a']);
    expect(cellValue('true')).toBe(true);
    expect(cellValue('0123')).toBe('0123');
    const ok = toRecords('id,assigned_courses\nusr_1,"[""crs_1a""]"', 'usr_');
    expect(ok).toEqual({ records: [{ id: 'usr_1', assigned_courses: ['crs_1a'] }], errors: [] });
    expect(toRecords('id\nstu_1\nusr_2\nusr_2', 'usr_').errors).toHaveLength(2);
    expect(toRecords('nombre\nx', 'usr_').errors[0]).toMatch(/id/);
    expect(toRecords('[{"id":"usr_9"}]', 'usr_').records).toHaveLength(1);
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});

describe('anonimización antes de IA', () => {
  it('reemplaza nombres, RUN, correos y teléfonos', () => {
    const run = ['12', '345', '678', '5'];
    const text = `María José Soto (RUN ${run[0]}.${run[1]}.${run[2]}-${run[3]}) escribió a apoderado@example.cl desde +56 9 1234 5678. Soto mejoró.`;
    const out = anonymize(text, studentNameParts([{ nombres: 'María José', apellido_paterno: 'Soto', apellido_materno: 'Rojas' }]));
    expect(out).not.toMatch(/María|Soto|example|1234/);
    expect(out).toContain('[ESTUDIANTE]');
    expect(out).toContain('[RUN]');
    expect(out).toContain('[CORREO]');
    expect(out).toContain('[TELÉFONO]');
  });

  it('no reemplaza partes de otras palabras', () => {
    expect(anonymize('Analizamos el caso', [{ value: 'Ana', tag: '[ESTUDIANTE]' }])).toBe('Analizamos el caso');
  });
});

describe('fechas (America/Santiago, sin depender de la zona del equipo)', () => {
  it('días ISO, lunes de la semana y rangos', () => {
    expect(isoWeekday('2026-03-02')).toBe(1);
    expect(isoWeekday('2026-03-08')).toBe(7);
    expect(mondayOf('2026-03-05')).toBe('2026-03-02');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(inRange('2026-03-03', '2026-03-02', '')).toBe(false);
    expect(inRange('2026-03-03', '2026-03-02', '2026-03-04')).toBe(true);
    expect(sameWeekday('miércoles', '2026-03-04')).toBe(true);
    expect(sameWeekday(3, '2026-03-04')).toBe(true);
    expect(sameWeekday('MI', '2026-03-04')).toBe(true);
  });
});
