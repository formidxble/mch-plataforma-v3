/**
 * Organización académica y perfil docente (paridad con la plataforma publicada): Horarios, Actividades
 * permanentes, Espacios por edificio y las vistas del docente (Mi día, Mi semana, Pedir espacio, Permisos).
 * Datos 100 % ficticios sembrados en cada prueba.
 */
import type { Page } from '@playwright/test';
import { abrirMas, expect, test, todayParts } from './fixtures';
import { seedOrganizacion } from './organizacion-datos';

/** Abre el menú en móvil (si corresponde) y elige una entrada del menú lateral. */
async function menu(page: Page, label: string) {
  const toggle = page.getByRole('button', { name: 'Menú' });
  if (await toggle.isVisible()) await toggle.click();
  const nombre = await abrirMas(page, label);
  await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: nombre, exact: true }).click();
}

async function verComoDocente(page: Page) {
  const toggle = page.getByRole('button', { name: 'Menú' });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('group', { name: 'Perfil de vista' }).getByRole('button', { name: 'Docente' }).click();
  if (await toggle.isVisible()) await toggle.click();
}

// Fecha fija: en la semana que cruza de año el horario base es el de otro libro.
const HOY = '2026-05-06';
const AHORA = new Date(`${HOY}T12:00:00Z`);
test.use({ momento: { today: HOY, activeYear: 2026 } });

test.describe('organización académica', () => {
  test('horarios: por curso con ausencia marcada, por docente y sábana', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts(AHORA).today);
    await login('utp');
    await menu(page, 'Horarios');
    await expect(page.getByRole('heading', { name: 'Horarios', exact: true })).toBeVisible();

    await page.getByRole('group', { name: 'Ciclo' }).getByRole('button', { name: /Educación parvularia/ }).click();
    const grid = page.getByRole('table', { name: 'Horario semanal' });
    await expect(grid.getByText('Lenguaje verbal').first()).toBeVisible();
    await expect(page.locator('.enc-acts button')).toHaveText(['Editar', 'Imprimir', 'Imprimir todos']);
    await expect(page.getByRole('tablist', { name: 'Vista' }).getByRole('tab')).toHaveText(['Por curso', 'Por docente', 'PIE', 'Asistentes', 'Sábana']);
    // M1 está cubierta; M2, M3–M4 (una sola tarjeta) y M5 quedan sin cubrir.
    await expect(grid.getByText('Ausente · sin cubrir')).toHaveCount(3);
    await expect(grid.getByText(/↪ Pamela/)).toHaveCount(1);

    await page.getByRole('tab', { name: 'Por docente' }).click();
    await page.getByLabel('Funcionario/a').selectOption('usr_educ');
    await expect(page.getByRole('table', { name: 'Horario semanal' }).getByText('Preparación').first()).toBeVisible();
    // Las dos horas de preparación (14:00–15:30) van en una tarjeta por día.
    await expect(page.getByRole('table', { name: 'Horario semanal' }).getByText('No lectivo / Preparación', { exact: true })).toHaveCount(5);
    await page.getByRole('tab', { name: 'PIE', exact: true }).click();
    await expect(page.getByLabel('Funcionario/a')).toContainText('Pamela Prueba');
    await expect(page.getByLabel('Funcionario/a')).not.toContainText('Elisa');

    await page.getByRole('tab', { name: 'Sábana', exact: true }).click();
    const sab = page.getByRole('table', { name: /Sábana del/ });
    await expect(sab.getByText('Pre Kínder A')).toBeVisible();
    await expect(sab.getByText('1° Medio A')).toBeVisible();
  });

  // Fecha fija: en la semana que cruza de año los horarios no se editan, y estas pruebas fallarían cada fin de diciembre.
  test.describe('en una semana completa del año', () => {
    const DIA = { today: '2026-05-06', activeYear: 2026 };
    test.use({ momento: DIA });

    test('horarios editables: arrastrar para mover e intercambiar', async ({ page, login, backend }, testInfo) => {
      test.skip(testInfo.project.name !== 'escritorio', 'Arrastrar se prueba en escritorio; en móvil se mueve desde el editor.');
      seedOrganizacion(backend, DIA.today);
      await login('utp');
      await menu(page, 'Horarios');
      await page.getByRole('group', { name: 'Ciclo' }).getByRole('button', { name: /Educación parvularia/ }).click();
      await expect(page.getByText(/^Arrastra una asignatura/)).toHaveCount(0);
      await page.getByRole('button', { name: 'Editar', exact: true }).click();
      await expect(page.getByText(/^Arrastra una asignatura/)).toBeVisible();
      // Origen y destino a la vista: si `dragTo` tiene que desplazar la página entre presionar y soltar, el arrastre
      // empieza sobre otra celda (la que quedó bajo el puntero) y la prueba movería otro bloque.
      await page.setViewportSize({ width: 1280, height: 1200 });
      await page.locator('[data-cell="M6|1"]').scrollIntoViewIfNeeded();
      const block = (id: string) => backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.id === id)!;

      // A una celda vacía: el bloque se mueve con su duración.
      await page.locator('[data-cell="M1|1"]').getByRole('button', { name: /Lenguaje verbal/ }).dragTo(page.locator('[data-cell="M6|1"]'));
      await expect(page.getByText('Bloque movido.')).toBeVisible();
      expect(block('blk_pk10')).toMatchObject({ day: 1, start: '12:15', end: '13:00' });

      // Sobre otra asignatura: se intercambian (M2 del lunes con M4 del martes).
      await page.locator('[data-cell="M2|1"]').getByRole('button', { name: /Lenguaje verbal/ }).dragTo(page.locator('[data-cell="M4|2"]'));
      await expect(page.getByText('Bloques intercambiados.')).toBeVisible();
      expect(block('blk_pk11')).toMatchObject({ day: 2, start: '10:30', end: '11:15' });
      expect(block('blk_pk23')).toMatchObject({ day: 1, start: '08:45', end: '09:30' });
    });

    test('horarios editables: crear desde una celda vacía, editar y eliminar un bloque', async ({ page, login, backend }) => {
      seedOrganizacion(backend, DIA.today);
      await login('utp');
      await menu(page, 'Horarios');
      await page.getByRole('group', { name: 'Ciclo' }).getByRole('button', { name: /Educación parvularia/ }).click();

      await page.getByRole('button', { name: 'Editar', exact: true }).click();
      await page.getByRole('button', { name: 'Nuevo bloque M6 Miércoles' }).click();
      const dlg = page.getByRole('dialog', { name: 'Nuevo bloque' });
      await expect(dlg.getByLabel('Inicio')).toHaveValue('12:15');
      await dlg.getByLabel('Funcionario/a').selectOption('usr_educ');
      await dlg.getByLabel('Asignatura / detalle').fill('Artes visuales');
      await dlg.getByRole('button', { name: 'Guardar' }).click();
      await expect(page.getByText('Bloque creado.')).toBeVisible();
      const created = backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.subject === 'Artes visuales');
      expect(created).toMatchObject({ day: 3, start: '12:15', end: '13:00', course_id: 'crs_pk', space_id: 'spc_s1', user_id: 'usr_educ', type: 'clase' });

      await page.locator('[data-cell="M6|3"]').getByRole('button', { name: /Artes visuales/ }).click();
      const ed = page.getByRole('dialog', { name: 'Editar bloque' });
      await ed.getByLabel('Asignatura / detalle').fill('Artes visuales y música');
      await ed.getByRole('button', { name: 'Guardar' }).click();
      await expect(page.getByText('Bloque actualizado.')).toBeVisible();
      const edited = backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.id === created!.id)!;
      expect(edited.subject).toBe('Artes visuales y música');
      expect(Number(edited.rev)).toBeGreaterThan(Number(created!.rev));

      page.once('dialog', (d) => void d.accept());
      await page.locator('[data-cell="M6|3"]').getByRole('button', { name: /Artes visuales/ }).click();
      await ed.getByRole('button', { name: 'Eliminar' }).click();
      await expect(page.getByText('Bloque eliminado.')).toBeVisible();
      expect(backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.id === created!.id)).toBeUndefined();
    });
  });

  test('horarios: «Imprimir todos» arma una hoja por curso con el horario base', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts(AHORA).today);
    await page.addInitScript(() => {
      window.print = () => {
        (window as unknown as { __hojas: string[] }).__hojas = [...document.querySelectorAll('.hoja h2')].map((x) => x.textContent ?? '');
      };
    });
    await login('utp');
    await menu(page, 'Horarios');
    await expect(page.getByRole('table', { name: 'Horario semanal' })).toBeVisible();
    await page.getByRole('button', { name: 'Imprimir todos' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __hojas?: string[] }).__hojas)).toEqual(['Horario · Pre Kínder A', 'Horario · 1° Básico A', 'Horario · 1° Medio A']);
    await page.getByRole('button', { name: 'Imprimir', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __hojas?: string[] }).__hojas?.length)).toBe(1);
  });

  test('actividades permanentes: «Uso gimnasios» suma las clases de Ed. Física del horario', async ({ page, login, backend }) => {
    seedOrganizacion(backend, HOY);
    const clase = (id: string, course_id: string, start: string, end: string) => ({ id, user_id: 'usr_conv', day: 2, course_id, start, end, type: 'clase', subject: 'Ed. Física' });
    backend.seed('DB_GESTION', 'schedule_blocks', [clase('blk_ef1', 'crs_pk', '14:00', '14:45'), clase('blk_ef2', 'crs_pk', '14:45', '15:30'), clase('blk_ef3', 'crs_1ma', '14:00', '14:45')]);
    backend.seed('DB_GESTION', 'weekly_matrix', [{ id: 'mtx_aula', category: 'USO_ESPACIO', day: 2, start: '08:00', end: '09:30', title: 'Aula de recursos', group: '', space_id: 'spc_s1', valid_from: '', valid_to: '', excluded_dates: [], participant_ids: [] }]);
    await login('utp');
    await menu(page, 'Actividades permanentes');
    await page.getByRole('tab', { name: /^Uso gimnasios/ }).click();
    // Dos horas seguidas, una tarjeta; cada clase con el color del gimnasio de su ciclo.
    await expect(page.locator('.mgb.k-c1').filter({ hasText: 'Ed. Física Pre Kínder A' })).toContainText('14:00–15:30');
    await expect(page.locator('.mgb.k-em').filter({ hasText: 'Ed. Física 1° Medio A' })).toHaveCount(1);
    await expect(page.locator('.mgb.k-em').filter({ hasText: 'Fútbol' })).toHaveCount(1);
    // Nada de lo que ocurre en otros lugares.
    await expect(page.locator('.mgb')).toHaveCount(4);
    for (const otra of ['Aula de recursos', 'Ajedrez', 'Consejo de profesores', 'Reforzamiento de lectura']) await expect(page.getByText(otra)).toHaveCount(0);

    // La ficha del gimnasio en Espacios, lo mismo.
    await menu(page, 'Espacios');
    await page.getByRole('button', { name: /Espacios Deportivos/ }).click();
    await page.getByRole('button', { name: /^Gimnasio:/ }).click();
    const ficha = page.getByRole('dialog', { name: 'Gimnasio' });
    await expect(ficha.getByText('Ed. Física 1° Básico A').first()).toBeVisible();
    for (const otra of ['Aula de recursos', 'Ajedrez', 'Consejo de profesores']) await expect(ficha.getByText(otra)).toHaveCount(0);
  });

  test('actividades permanentes: categorías, vigencia y edición con revisión', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts(AHORA).today);
    await login('utp');
    await menu(page, 'Actividades permanentes');
    await expect(page.getByRole('heading', { name: 'Actividades permanentes' })).toBeVisible();
    await expect(page.locator('.enc-acts > button, .enc-acts > div > button')).toHaveText(['Actividad', 'Mostrar', 'Imprimir PDF']);
    const ver = page.getByRole('tablist', { name: 'Actividades' });
    await expect(ver.getByRole('tab')).toHaveText(['Todas (5)', 'Reuniones (1)', 'Talleres (2)', 'Reforzamiento (1)', /^Uso gimnasios \(\d+\)$/]);
    await expect(page.getByText(/Terminó/)).toBeVisible();
    await page.getByRole('button', { name: 'Mostrar' }).click();
    await page.getByRole('checkbox', { name: 'Solo vigentes' }).check();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('checkbox', { name: 'Solo vigentes' })).toHaveCount(0);
    await expect(page.getByText('Fútbol')).toHaveCount(0);
    await expect(page.getByText(/No se hace/)).toBeVisible();

    // Crear desde el «+» del jueves.
    await page.getByRole('button', { name: 'Agregar actividad el Jueves' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Actividad').fill('Taller de robótica');
    await dlg.getByLabel('Inicio').fill('15:30');
    await dlg.getByLabel('Fin').fill('17:00');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad creada.')).toBeVisible();
    const created = backend.rows('DB_GESTION', 'weekly_matrix').find((r) => r.title === 'Taller de robótica');
    expect(created).toMatchObject({ day: 4, start: '15:30', end: '17:00', category: 'TALLER_ACLE' });
    const rev0 = Number(created!.rev);

    // Editar con la revisión vigente.
    await page.getByRole('button', { name: /Taller de robótica/ }).click();
    await dlg.getByLabel('Actividad').fill('Taller de robótica avanzada');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Actividad actualizada.')).toBeVisible();
    const edited = backend.rows('DB_GESTION', 'weekly_matrix').find((r) => r.id === created!.id);
    expect(edited).toMatchObject({ title: 'Taller de robótica avanzada' });
    expect(Number(edited!.rev)).toBeGreaterThan(rev0);

    // Eliminar: queda con deleted_at (borrado lógico).
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: /Taller de robótica avanzada/ }).click();
    await dlg.getByRole('button', { name: 'Eliminar' }).click();
    await expect(page.getByText('Actividad eliminada.')).toBeVisible();
    await expect(page.getByText('Taller de robótica avanzada')).toHaveCount(0);
    expect(backend.rows('DB_GESTION', 'weekly_matrix').find((r) => r.id === created!.id)).toBeUndefined();

    await page.getByRole('tablist', { name: 'Forma' }).getByRole('tab', { name: 'Semanal' }).click();
    await expect(page.getByText('Ajedrez').first()).toBeVisible();
  });

  test('espacios: grupos por edificio con conteo, ficha con ocupación y reserva sin cruces', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts(AHORA).today);
    await login('utp');
    await menu(page, 'Espacios');
    await expect(page.getByRole('heading', { name: 'Espacios', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Edificio Matriz/ })).toContainText('1');
    await page.getByRole('button', { name: /Edificio Matriz/ }).click();
    await page.getByRole('button', { name: /Biblioteca/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Biblioteca' });
    await expect(sheet.getByText('Ocupación fija semanal')).toBeVisible();
    await sheet.getByRole('button', { name: 'Reservar', exact: true }).click();
    const form = page.getByRole('dialog', { name: 'Reservar espacio' });
    await form.getByLabel('Inicio').fill('16:00');
    await form.getByLabel('Término').fill('17:00');
    await form.getByLabel('Actividad').fill('Experimento de germinación');
    await form.getByRole('button', { name: 'Reservar', exact: true }).click();
    await expect(page.getByText('Reserva registrada.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'space_bookings')).toHaveLength(1);
    await sheet.getByRole('button', { name: 'Reservar', exact: true }).click();
    await form.getByLabel('Inicio').fill('16:30');
    await form.getByLabel('Término').fill('17:30');
    await expect(form.getByText(/Se cruza con otra reserva/)).toBeVisible();
    await expect(form.getByRole('button', { name: 'Reservar', exact: true })).toBeDisabled();
  });
});

test.describe('perfil docente', () => {
  test.describe('vistas docentes en día hábil', () => {
    test.use({ momento: { today: '2026-05-04', activeYear: 2026 } });

    test('menú del docente y vistas Mi día, Mi semana e Inicio', async ({ page, login, backend }) => {
      seedOrganizacion(backend, '2026-05-04');
      await login('docente');
      const toggle = page.getByRole('button', { name: 'Menú' });
      if (await toggle.isVisible()) await toggle.click();
      const nav = page.getByRole('navigation', { name: 'Navegación principal' });
      // Menú corto: cinco entradas y «Más», que guarda el resto.
      await expect(nav.locator('.nav-group').getByRole('link')).toHaveText(['Mi día', 'Mis cursos', 'Planificación', 'Material', 'Pedir espacio']);
      await nav.getByRole('button', { name: 'Más', exact: true }).click();
      for (const label of ['Estudiantes', 'Entrevistas', 'Calendario Evaluaciones']) await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Horarios', exact: true })).toHaveCount(0);
      await expect(nav.getByRole('link', { name: 'Espacios', exact: true })).toHaveCount(0);
      await nav.getByRole('link', { name: 'Mi día', exact: true }).click();
      await page.getByRole('navigation', { name: 'Vistas de Mi día' }).getByRole('link', { name: 'Semana', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Mi semana' })).toBeVisible();
      await expect(page.getByRole('table', { name: 'Mi horario semanal' }).getByText('Lenguaje').first()).toBeVisible();
      await menu(page, 'Mi día');
      await expect(page.getByRole('heading', { name: 'Mi día' })).toBeVisible();
      await expect(page.getByText('Mi horario')).toBeVisible();
    });
  });

  test('subtítulo del menú según el perfil y horario de solo lectura para el docente', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts(AHORA).today);
    await login('docente');
    const toggle = page.getByRole('button', { name: 'Menú' });
    if (await toggle.isVisible()) await toggle.click();
    const nav = page.getByRole('navigation', { name: 'Navegación principal' });
    await expect(nav.getByRole('link', { name: 'Mi día', exact: true })).toBeVisible();
    await page.goto('/#/horarios');
    await page.getByRole('group', { name: 'Ciclo' }).getByRole('button', { name: /Educación parvularia/ }).click();
    await expect(page.getByText(/Arrastra una asignatura/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Nuevo bloque/ })).toHaveCount(0);
    await page.locator('[data-cell="M1|1"]').getByRole('button', { name: /Lenguaje verbal/ }).click();
    const info = page.getByRole('dialog', { name: 'Bloque' });
    await expect(info.getByText('Lenguaje verbal')).toBeVisible();
    await expect(info.getByRole('button', { name: 'Guardar' })).toHaveCount(0);
  });

  test('UTP en vista docente: ver como otra persona y volver a la gestión', async ({ page, login, backend }) => {
    seedOrganizacion(backend, todayParts(AHORA).today);
    await login('utp');
    const toggle = page.getByRole('button', { name: 'Menú' });
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.getByRole('group', { name: 'Perfil de vista' }).getByRole('button', { name: 'UTP' })).toHaveAttribute('aria-pressed', 'true');
    if (await toggle.isVisible()) await toggle.click();
    await verComoDocente(page);
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.getByRole('group', { name: 'Perfil de vista' }).getByRole('button', { name: 'Docente' })).toHaveAttribute('aria-pressed', 'true');
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.getByRole('heading', { name: 'Mi día' })).toBeVisible();
    await page.getByLabel('Ver como').selectOption('usr_educ');
    await expect(page.getByText(/Elisa Prueba/).first()).toBeVisible();
    await page.getByRole('button', { name: 'Volver a la gestión' }).click();
    await expect(page.getByRole('heading', { name: 'Mi día' })).toHaveCount(0);
  });

  test('pedir espacio: elige bloque libre y reserva', async ({ page, login, backend }) => {
    const { weekday } = todayParts(AHORA);
    seedOrganizacion(backend, todayParts(AHORA).today);
    await login('docente');
    await menu(page, 'Pedir espacio');
    await expect(page.getByRole('heading', { name: 'Pedir espacio' })).toBeVisible();
    for (let i = weekday; i > 5 && i <= 7; i++) await page.getByRole('button', { name: 'Día siguiente' }).click();
    await page.getByRole('combobox', { name: 'Espacio' }).selectOption({ label: 'Gimnasio' });
    const t7 = page.locator('.pe-row').filter({ hasText: 'T7' });
    await t7.getByRole('button', { name: 'Libre · elegir' }).click();
    await page.getByLabel('Curso', { exact: true }).selectOption({ index: 1 });
    await page.getByLabel('¿Qué van a hacer?').fill('Circuito de habilidades motrices');
    await page.getByRole('button', { name: 'Reservar', exact: true }).click();
    await expect(page.getByText('Reserva guardada.')).toBeVisible();
    expect(backend.rows('DB_GESTION', 'space_bookings')).toMatchObject([{ space_id: 'spc_gim', start: '19:00', end: '19:45', user_id: 'usr_docente' }]);
    await expect(t7.getByRole('button', { name: 'Libre · elegir' })).toHaveCount(0);
  });
});
