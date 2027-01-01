import { expect, goTo, test, todayParts } from './fixtures';

// Fecha fija: con la real, la semana que cruza el año parte en uno ya cerrado.
const HOY = '2027-04-16';
const AHORA = new Date(`${HOY}T12:00:00Z`);
test.use({ momento: { today: HOY, activeYear: 2027 } });

const shift = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test.describe('actividades: semana, calendario y formulario', () => {
  test('UTP agrega una actividad desde la Semana, la mueve y la elimina con deshacer', async ({ page, login, backend }) => {
    const { today, weekday } = todayParts(AHORA);
    const monday = shift(today, 1 - weekday);
    backend.seed('DB_GESTION', 'weekly_matrix', [
      { id: 'mtx_t', category: 'TALLER_ACLE', day: 2, start: '15:00', end: '16:30', title: 'Taller de Ajedrez', group: '', space_id: '', participant_ids: [], excluded_dates: [], valid_from: '', valid_to: '' },
      { id: 'mtx_d', category: 'REUNION_FIJA', day: 3, start: '15:00', end: '16:00', title: 'Reunión de Departamento Historia', group: '', space_id: '', participant_ids: [], excluded_dates: [], valid_from: '', valid_to: '' },
    ]);
    await login('utp');
    await goTo(page, 'Semana');
    await expect(page.getByRole('heading', { level: 1, name: /^Semana/ })).toBeVisible();
    await expect(page.locator('.secbar')).toHaveText(['Actividades estudiantes', 'Actividades funcionarios', 'Talleres y reforzamientos']);
    await expect(page.locator('.k-tal').filter({ hasText: 'Talleres extraescolares' })).toContainText('Ajedrez');
    await expect(page.locator('.k-col').filter({ hasText: 'Reuniones de departamento' })).toContainText('15:00 Historia');

    // «+» del lunes en la banda de estudiantes (la 1.ª celda con ese botón tras el encabezado de la banda).
    await page.getByRole('button', { name: 'Agregar actividad' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo evento' });
    await expect(dialog.getByRole('radio', { name: 'Estudiantes' })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'Semana' })).toBeChecked();
    for (const name of ['Mes', 'Web', 'TV']) await expect(dialog.getByRole('checkbox', { name })).not.toBeChecked();
    await dialog.getByRole('checkbox', { name: 'TV' }).check();
    await dialog.getByLabel('Actividad', { exact: true }).fill('Feria científica');
    await dialog.getByLabel('Horario').fill('10:00-12:00');
    await dialog.getByRole('button', { name: 'Línea' }).click();
    await dialog.getByLabel('Hora', { exact: true }).fill('10:30');
    await dialog.getByLabel('Curso o ciclo').fill('1° Básico A');
    await dialog.getByLabel('Actividad del detalle').fill('Presentación');
    // El ciclo sale del detalle.
    await expect(dialog.getByRole('checkbox', { name: 'Primer ciclo' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad agregada.')).toBeVisible();
    const [ev] = backend.rows('DB_GESTION', 'calendar_events').filter((r) => r.title === 'Feria científica');
    expect(ev).toMatchObject({ date: monday, section: 'ESTUDIANTES', weekly: true, monthly: false, web: false, tv: true, time: '10:00-12:00', detail_lines: ['10:30 | 1° Básico A | Presentación |'] });
    const card = page.locator('.ev.evs').filter({ hasText: 'Feria científica' });
    await expect(card).toContainText('10:00–12:00');
    await expect(card).toContainText('1° Básico A · Presentación');

    await expect(card).toHaveClass(/k-c1/);

    // Otro ciclo marcado a mano: azul. Sin «Semana», deja de verse aquí.
    await card.click();
    const edit = page.getByRole('dialog', { name: 'Editar evento' });
    await edit.getByRole('checkbox', { name: 'Media' }).check();
    await edit.getByRole('button', { name: 'Guardar' }).click();
    await expect(card).toHaveClass(/k-est/);
    await expect.poll(() => backend.rows('DB_GESTION', 'calendar_events').find((r) => r.id === ev!.id)).toMatchObject({ ciclos: ['C1', 'EM'] });
    await card.click();
    await edit.getByRole('checkbox', { name: 'Semana' }).uncheck();
    await edit.getByRole('button', { name: 'Guardar' }).click();
    await expect(card).toHaveCount(0);
    await expect.poll(() => backend.rows('DB_GESTION', 'calendar_events').find((r) => r.id === ev!.id)).toMatchObject({ weekly: false });
  });

  test('la Semana tiene arriba solo Actividad, Orden y Generar PDF; el cumpleaños se cambia desde su tarjeta', async ({ page, login, backend }) => {
    const { today } = todayParts(AHORA);
    await login('admin');
    await goTo(page, 'Semana');
    const acciones = page.locator('.enc-acts').getByRole('button');
    await expect(acciones).toHaveText(['Actividad', 'Orden: por sección', 'Generar PDF']);
    await acciones.nth(1).click();
    await expect(acciones.nth(1)).toHaveText('Orden: por hora');
    await expect(page.locator('.secbar')).toHaveCount(0);
    await acciones.nth(0).click();
    await expect(page.getByRole('dialog', { name: 'Nuevo evento' })).toBeVisible();
    await page.getByRole('button', { name: 'Cerrar' }).click();

    await page.locator('.k-cum').getByRole('button', { name: /Ulises Prueba/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar cumpleaños' });
    await expect(dialog.getByLabel('Día')).toHaveValue(String(Number(today.slice(8, 10))));
    await dialog.getByLabel('Día').fill('15');
    await dialog.getByLabel('Mes').selectOption('7');
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Cumpleaños guardado.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'users').find((u) => u.id === 'usr_utp')).toMatchObject({ cumpleanos: '07-15' });
  });

  test('calendario: hitos del mes, filtro por sección y arrastrar para cambiar de día', async ({ page, login, backend }, testInfo) => {
    const { today } = todayParts(AHORA);
    const ym = today.slice(0, 7);
    const target = `${ym}-${today.slice(8, 10) === '10' ? '11' : '10'}`;
    backend.seed('DB_GESTION', 'calendar_events', [
      { id: 'cal_m1', date: today, title: 'Ensayo general de prueba', section: 'ESTUDIANTES', time: '09:00-10:30', monthly: true, detail_lines: [] },
      { id: 'cal_m2', date: today, title: 'Revisión de libros', section: 'UTP', time: '', monthly: true, detail_lines: [] },
      { id: 'cal_s1', date: today, title: 'Solo de la semana', section: 'UTP', time: '', monthly: false, detail_lines: [] },
    ]);
    await login('utp');
    await goTo(page, 'Calendario');
    await expect(page.getByText(/^2 eventos este mes/)).toBeVisible();
    const day = page.locator(`.cal-d[data-date="${today}"]`);
    await expect(day.locator('.ev')).toHaveText(['Revisión de libros', '09:00–10:30Ensayo general de prueba']);
    await page.locator('.pills').getByRole('button', { name: 'Colegio', exact: true }).click();
    await expect(day.locator('.ev')).toHaveText(['Revisión de libros']);
    await page.locator('.pills').getByRole('button', { name: 'Todas', exact: true }).click();

    await day.getByRole('button', { name: /Revisión de libros/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Editar evento' });
    await expect(dialog.getByRole('checkbox', { name: 'Mes' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Cerrar' }).click();

    test.skip(testInfo.project.name !== 'escritorio', 'Arrastrar se prueba en escritorio.');
    await day.getByRole('button', { name: /Ensayo general de prueba/ }).dragTo(page.locator(`.cal-d[data-date="${target}"]`));
    await expect(page.getByText(/^Movido al /)).toBeVisible();
    const moved = backend.rows('DB_GESTION', 'calendar_events').find((r) => r.id === 'cal_m1')!;
    expect(moved.date).toBe(target);
    expect(moved.rev).toBeGreaterThan(1);
  });

  test('Hoy: «+ Actividad» abre el mismo formulario y guarda solo en la semana', async ({ page, login, backend }) => {
    const { today } = todayParts(AHORA);
    await login('utp');
    await page.getByRole('button', { name: 'Actividad', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo evento' });
    await expect(dialog.getByRole('checkbox', { name: 'Semana' })).toBeChecked();
    await expect(dialog.getByRole('checkbox', { name: 'Mes' })).not.toBeChecked();
    await dialog.getByLabel('Actividad', { exact: true }).fill('Visita de apoderados');
    await dialog.getByText('Colegio', { exact: true }).click();
    await expect(dialog.getByRole('radio', { name: 'Colegio' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad agregada.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'calendar_events').find((r) => r.title === 'Visita de apoderados')).toMatchObject({ date: today, section: 'COLEGIO', monthly: false });
    await expect(page.locator('.agenda .k-col').filter({ hasText: 'Visita de apoderados' })).toBeVisible();
  });
});

test.describe('actividades: avisos, repetidos y cambios de actividades fijas', () => {
  test('el formulario avisa el lugar ocupado y el curso con evaluación ese día', async ({ page, login, backend }) => {
    const { today } = todayParts(AHORA);
    backend.seed('DB_GESTION', 'calendar_events', [{ id: 'cal_lab', date: today, title: 'Charla de prueba', section: 'ESTUDIANTES', time: '10:00-11:00', space_id: 'spc_lab', monthly: false, detail_lines: [] }]);
    backend.seed('DB_LIBRO', 'evaluations', [{ id: 'evl_1', date: today, course_id: 'crs_1a', asignatura: 'Lenguaje', titulo: 'Prueba de unidad', tipo: 'prueba', author_id: 'usr_docente' }]);
    await login('utp');
    await page.getByRole('button', { name: 'Actividad', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Nuevo evento' });
    await dialog.getByLabel('Actividad', { exact: true }).fill('Feria científica');
    await dialog.getByLabel('Horario').fill('10:30-11:30');
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Línea' }).click();
    await dialog.getByLabel('Curso o ciclo').fill('1° Básico A');
    await dialog.getByLabel('Lugar').fill('Laboratorio de ciencias');
    const alert = dialog.getByRole('alert');
    await expect(alert).toContainText('Cosas por resolver');
    await expect(alert).toContainText('Lugar ocupado');
    await expect(alert).toContainText('Laboratorio de ciencias: Charla de prueba (10:00-11:00)');
    await expect(alert).toContainText('Curso con evaluación ese día');
    await expect(alert).toContainText('1° Básico A tiene Prueba de unidad (Lenguaje)');
    await dialog.getByLabel('Horario').fill('12:00-13:00');
    await expect(alert).not.toContainText('Lugar ocupado');
  });

  test('une un hito del mensual con la misma actividad de la semana', async ({ page, login, backend }) => {
    const { today, weekday } = todayParts(AHORA);
    const tuesday = shift(today, 2 - weekday);
    backend.seed('DB_GESTION', 'calendar_events', [
      { id: 'cal_h', date: tuesday, title: 'Día del libro', section: 'ESTUDIANTES', time: '', monthly: true, detail_lines: [] },
      { id: 'cal_w', date: tuesday, title: 'Celebración Día del libro', section: 'ESTUDIANTES', time: '10:00-12:00', monthly: false, detail_lines: ['10:00 Lectura compartida'] },
    ]);
    await login('utp');
    await goTo(page, 'Calendario');
    await expect(page.locator('.enc-acts button')).toHaveText(['Evento', 'Imprimir PDF']);
    await page.getByRole('button', { name: 'Unir repetidos (1)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Eventos repetidos (1)' });
    await expect(dialog).toContainText('Celebración Día del libro');
    await dialog.getByRole('button', { name: 'Desmarcar todos' }).click();
    await expect(dialog.getByRole('button', { name: 'Unir marcados' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Marcar todos', exact: true }).click();
    await dialog.getByRole('button', { name: 'Unir marcados (1)' }).click();
    await expect(page.getByText('1 evento unido.')).toBeVisible();
    const rows = backend.rows('DB_GESTION', 'calendar_events');
    expect(rows.find((r) => r.id === 'cal_w')).toBeUndefined();
    expect(rows.find((r) => r.id === 'cal_h')).toMatchObject({ title: 'Día del libro', monthly: true, time: '10:00-12:00', detail_lines: ['10:00 Lectura compartida'], origin: 'Calendario anual + semanal' });
    await expect(page.getByRole('button', { name: /Unir repetidos/ })).toHaveCount(0);

    await goTo(page, 'Semana');
    await expect(page.locator('.ev.evs').filter({ hasText: 'Día del libro' })).toHaveCount(1);
  });

  test('cambia una reunión fija o un taller solo ese día o desde una fecha', async ({ page, login, backend }) => {
    const { today, weekday } = todayParts(AHORA);
    const monday = shift(today, 1 - weekday);
    const tuesday = shift(monday, 1);
    const wednesday = shift(monday, 2);
    backend.seed('DB_GESTION', 'weekly_matrix', [
      { id: 'mtx_t', category: 'TALLER_ACLE', day: 2, start: '15:00', end: '16:30', title: 'Taller de Ajedrez', group: '', space_id: '', participant_ids: [], excluded_dates: [], valid_from: '', valid_to: '' },
      { id: 'mtx_d', category: 'REUNION_FIJA', day: 3, start: '15:00', end: '16:00', title: 'Reunión de Departamento Historia', group: '', space_id: '', participant_ids: [], excluded_dates: [], valid_from: '', valid_to: '' },
    ]);
    const matrix = (id: string) => backend.rows('DB_GESTION', 'weekly_matrix').find((r) => r.id === id)!;
    await login('utp');
    await goTo(page, 'Semana');
    const group = page.locator('.k-col').filter({ hasText: 'Reuniones de departamento' });

    // Quitar solo esta semana y deshacer.
    await group.getByRole('button', { name: '15:00 Historia' }).click();
    let dialog = page.getByRole('dialog', { name: 'Reunión de Departamento Historia' });
    await expect(dialog).toContainText('15:00–16:00');
    await dialog.getByRole('button', { name: 'Quitar solo esta semana' }).click();
    await expect(page.locator('.undo-bar')).toContainText('Quitada solo el');
    await expect(group).toHaveCount(0);
    await expect.poll(() => matrix('mtx_d').excluded_dates).toEqual([wednesday]);
    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect(page.getByText('Cambio deshecho.')).toBeVisible();
    await expect(group).toHaveCount(1);
    expect(matrix('mtx_d').excluded_dates).toEqual([]);

    // Cambiar solo ese día: queda una actividad que reemplaza la reunión.
    await group.getByRole('button', { name: '15:00 Historia' }).click();
    dialog = page.getByRole('dialog', { name: 'Reunión de Departamento Historia' });
    await dialog.getByRole('button', { name: /^Cambiar solo el miércoles/ }).click();
    const form = page.getByRole('dialog', { name: 'Nuevo evento' });
    await expect(form.getByLabel('Actividad', { exact: true })).toHaveValue('Reunión de Departamento Historia');
    await expect(form.getByLabel('Horario')).toHaveValue('15:00-16:00');
    await expect(form.getByRole('radio', { name: 'Colegio' })).toBeChecked();
    await form.getByLabel('Actividad', { exact: true }).fill('Historia: revisión de pruebas');
    await form.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad agregada.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'calendar_events').find((r) => r.title === 'Historia: revisión de pruebas')).toMatchObject({ date: wednesday, time: '15:00-16:00', section: 'COLEGIO', monthly: false, fixed_override_id: 'mtx_d' });
    await expect(group).toHaveCount(0);
    await expect(page.locator('.ev.evs').filter({ hasText: 'Historia: revisión de pruebas' })).toBeVisible();

    // El taller deja de hacerse desde el martes; las semanas anteriores lo conservan.
    await page.locator('.k-tal').getByRole('button', { name: /Ajedrez/ }).click();
    await page.getByRole('dialog', { name: 'Taller de Ajedrez' }).getByRole('button', { name: 'Terminar desde este día' }).click();
    const end = page.getByRole('dialog', { name: 'Eliminar · Taller de Ajedrez' });
    await expect(end.getByLabel('Deja de hacerse desde')).toHaveValue(tuesday);
    await end.getByRole('button', { name: 'Desde esa fecha en adelante' }).click();
    await expect(page.locator('.undo-bar')).toContainText('Deja de hacerse desde el');
    await expect.poll(() => matrix('mtx_t')).toMatchObject({ valid_to: monday });
    await expect(page.locator('.k-tal').filter({ hasText: 'Talleres extraescolares' })).toHaveCount(0);
  });
});

test('Duplicar una actividad pública permite cancelar o crear una copia interna', async ({ page, login, backend }) => {
  const { today } = todayParts(AHORA);
  backend.seed('DB_GESTION', 'calendar_events', [
    { id: 'cal_publica', date: today, title: 'Encuentro de prueba', section: 'UTP', monthly: true, web: true, public_detail: 'Invitación', detail_lines: [] },
  ]);
  await login('utp');
  await goTo(page, 'Calendario');
  const eventos = () => backend.rows('DB_GESTION', 'calendar_events').filter((e) => e.title === 'Encuentro de prueba');
  for (const accion of ['Cerrar', 'Crear copia']) {
    await page.getByRole('button', { name: /Encuentro de prueba/ }).click();
    await page.getByRole('button', { name: 'Duplicar +7 días' }).click();
    const copia = page.getByRole('dialog', { name: 'Revisar copia' });
    await expect(copia.getByRole('checkbox', { name: 'Web' })).not.toBeChecked();
    expect(eventos()).toHaveLength(1);
    await copia.getByRole('button', { name: accion }).click();
  }
  await expect.poll(() => eventos().length).toBe(2);
  expect(eventos().find((e) => e.id === 'cal_publica')).toMatchObject({ date: today, web: true, public_detail: 'Invitación' });
  expect(eventos().find((e) => e.id !== 'cal_publica')).toMatchObject({ date: shift(today, 7), web: false, public_detail: '' });
});
