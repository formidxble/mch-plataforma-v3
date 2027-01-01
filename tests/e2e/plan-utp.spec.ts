import { gzipSync } from 'node:zlib';
import type { Backend } from './backend';
import { expect, goTo, test } from './fixtures';

// Lunes 8 de marzo de 2027, con 2026 todavía sin cerrar: el plan del año siguiente se trabaja igual.
test.use({ momento: { today: '2027-03-10', activeYear: 2026 } });

const tarea = (id: string, over: Record<string, unknown> = {}) => ({ id: `plt_${id}`, anio: 2027, codigo: '24', status: 'pendiente', date_start: '2027-03-01', date_end: '2027-03-12', title: `Tarea ${id}`, action: `Acción ${id}`, project: 'DAT', kind: 'U', owner: 'UTP', source: 'INT', check: 'propuesta', product: 'Informe ficticio', note: '', trashed: false, lane: '', ...over });
const row = (b: Backend, id: string) => b.rows('DB_CORE', 'plan_tasks').find((r) => r.id === `plt_${id}`);

test.describe('plan de trabajo', () => {
  test('cargar el plan desde el .gs, sin duplicar al repetir', async ({ page, login, backend }) => {
    const old = (n: number) => ({ id: `MCH27-X-${n}`, p: 'DAT', folder: '24', drive: '24', kind: 'U', title: `Ensayo ${n}`, action: 'Ensayos', start: '2027-03-08', end: '2027-03-12', owner: 'UTP', src: 'DIA', state: 'PENDIENTE', check: 'Propuesta', product: 'Informe', note: '', removed: false });
    const b64 = gzipSync(JSON.stringify({ tasks: [1, 2, 3].map(old), routes: { 24: 'Carpeta ficticia' } })).toString('base64');
    const file = { name: 'Code.gs', mimeType: 'text/plain', buffer: Buffer.from(`var SEMILLA = ['${b64}'];`) };
    await login('utp');
    await goTo(page, 'Plan de trabajo');
    await expect(page.getByRole('heading', { name: 'Plan de trabajo', exact: true })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Año del plan' }).getByRole('button', { name: '2027' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Aún no hay tareas en el plan 2027.')).toBeVisible();
    await expect(page.locator('.enc-acts > button, .enc-acts > div > button')).toHaveText(['Tarea', 'Guía y fuentes', 'Imprimir PDF']);
    // Cargar y descargar el plan está en Datos y nóminas.
    await page.getByRole('link', { name: 'Datos y nóminas → Respaldo y conexión' }).click();
    await page.getByRole('button', { name: 'Cargar plan' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cargar plan' });
    await dialog.getByLabel('Archivos del plan').setInputFiles(file);
    await expect(dialog.getByRole('status')).toContainText('3 tareas nuevas');
    await dialog.getByRole('button', { name: 'Cargar', exact: true }).click();
    await expect.poll(() => backend.rows('DB_CORE', 'plan_tasks').length).toBe(3);
    await expect(page.getByText('3 tareas en el plan 2027.')).toBeVisible();
    const [excel] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar Excel' }).click()]);
    expect(excel.suggestedFilename()).toBe('Plan_de_trabajo_2027.xlsx');
    await page.getByRole('button', { name: 'Cargar plan' }).click();
    await dialog.getByLabel('Archivos del plan').setInputFiles(file);
    await expect(dialog.getByRole('status')).toContainText('0 tareas nuevas · 3 ya están');
    await expect(dialog.getByRole('button', { name: 'Cargar', exact: true })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await page.getByRole('button', { name: 'Ver el plan' }).click();
    await expect(page.getByRole('region', { name: 'Por tomar' }).getByRole('button', { name: 'Ensayo 2', exact: true })).toBeVisible();
  });

  test('tablero: semana y búsqueda arriba, filtros a la vista y dos PDF con lo filtrado', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'plan_tasks', [tarea('a', { owner: 'Orientadora' }), tarea('b', { status: 'en_curso' }), tarea('c', { codigo: '36', project: 'CON', date_end: '2027-06-30' }), tarea('vieja', { date_start: '2027-02-01', date_end: '2027-02-26' })]);
    await page.addInitScript(() => {
      window.print = () => {
        (window as unknown as { __hoja: string }).__hoja = document.querySelector('.hoja')?.textContent ?? '';
      };
    });
    await login('utp');
    await goTo(page, 'Plan de trabajo');
    const barra = page.locator('.plan-top');
    await expect(barra.getByRole('combobox', { name: 'Semana' })).toHaveValue('2027-03-08');
    await expect(barra.getByRole('searchbox', { name: 'Buscar' })).toBeVisible();
    const filtros = page.getByRole('group', { name: 'Filtros', exact: true });
    await expect(filtros.locator('label')).toHaveText([/^Dimensión PME/, /^Grupo de trabajo/, /^Responsable/, /^Estado/]);
    const hoja = async (opcion: RegExp) => {
      await page.evaluate(() => void ((window as unknown as { __hoja: string }).__hoja = ''));
      await page.getByRole('button', { name: 'Imprimir PDF' }).click();
      await page.getByRole('button', { name: opcion }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __hoja: string }).__hoja)).not.toBe('');
      return page.evaluate(() => (window as unknown as { __hoja: string }).__hoja);
    };
    const semana = await hoja(/^Tareas de la semana/);
    for (const x of ['Tareas de la semana', '08 mar al 12 mar 2027', '3 tareas', 'Orientadora (1)', 'Tarea a', 'Tarea b', 'Tarea vieja', 'Venció vie 26 feb', '1 tarea abierta con más plazo']) expect(semana).toContain(x);
    await filtros.getByLabel('Estado').selectOption({ label: 'En curso' });
    await expect(page.getByRole('region', { name: 'Por tomar' })).not.toContainText('Tarea a');
    const tablero = await hoja(/^Estado del tablero/);
    for (const x of ['Estado del tablero', 'Estado: En curso', 'En curso 1', 'Por tomar 0', 'Tarea b']) expect(tablero).toContain(x);
    expect(tablero).not.toContain('Tarea a');
    await filtros.getByRole('button', { name: 'Limpiar filtros' }).click();
    await expect(page.getByRole('region', { name: 'Por tomar' })).toContainText('Tarea a');
  });

  test('tablero: tomar, delegar a un grupo, recibir y visto bueno, con deshacer', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'plan_tasks', [tarea('a'), tarea('b', { owner: 'Orientadora' }), tarea('vieja', { date_start: '2027-02-01', date_end: '2027-02-26' })]);
    await login('utp');
    await goTo(page, 'Plan de trabajo');
    const col = (name: string) => page.getByRole('region', { name });
    await expect(col('Por tomar')).toContainText('Pendiente de semanas anteriores (1)');

    // Con responsable del equipo se toma directo; si es «UTP», pregunta quién.
    await page.getByRole('button', { name: 'Tomar: Tarea b' }).click();
    await expect(col('En curso')).toContainText('Tarea b');
    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect(col('Por tomar')).toContainText('Tarea b');
    await page.getByRole('button', { name: 'Tomar: Tarea a' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Jefatura UTP/ }).click();
    await expect.poll(() => row(backend, 'a')).toMatchObject({ status: 'en_curso', owner: 'Jefatura UTP' });

    await page.getByRole('button', { name: 'Delegar: Tarea a' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delegar' });
    await dialog.getByLabel('A quién se delega').selectOption('Profesores');
    await dialog.getByLabel('Entregas esperadas (opcional)').fill('5');
    await dialog.getByRole('button', { name: 'Delegar' }).click();
    await expect(col('Esperando a otros')).toContainText('Recibidas 0 de 5');
    await page.getByRole('button', { name: 'Avance: Tarea a' }).click();
    await page.getByLabel('Recibidas de 5').fill('3');
    await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click();
    await expect(col('Esperando a otros')).toContainText('Recibidas 3 de 5');
    await page.getByRole('button', { name: 'Recibida: Tarea a' }).click();
    await page.getByRole('button', { name: 'Visto bueno: Tarea a' }).click();
    await expect.poll(() => row(backend, 'a')).toMatchObject({ status: 'hecha', lane: '', delegate_to: '' });
    await expect(page.getByText('Hechas (1)')).toBeVisible();
  });

  test('dormir, anotar y renombrar a alguien del equipo', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'plan_tasks', [tarea('a', { owner: 'Orientadora', date_end: '2027-04-30' })]);
    await login('utp');
    await goTo(page, 'Plan de trabajo');
    await page.getByRole('button', { name: 'Mostrar' }).click();
    await page.getByRole('button', { name: 'Dormir: Tarea a' }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Próxima semana/ }).click();
    await expect.poll(() => row(backend, 'a')?.sleep_until).toBe('2027-03-15');
    await expect(page.getByText('Dormidas (1)')).toBeVisible();
    await page.getByLabel('Anotar algo para esta semana').fill('Llamar a la imprenta');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Por tomar' })).toContainText('Llamar a la imprenta');

    await page.getByRole('button', { name: /^Equipo…/ }).click();
    const team = page.getByLabel('Equipo principal');
    await team.fill((await team.inputValue()).replace('Orientadora', 'Olga Ficticia'));
    await page.getByRole('button', { name: 'Guardar equipo' }).click();
    await expect.poll(() => row(backend, 'a')?.owner).toBe('Olga Ficticia');
    expect(backend.rows('DB_CORE', 'plan_config')[0]).toMatchObject({ id: 'plc_2027' });
  });

  test('Gantt anual: abrir acción, crear fecha, quitar, restaurar y saltar a la semana', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'plan_tasks', [tarea('a', { action: 'Ensayo SIMCE' }), tarea('b', { action: 'Ensayo SIMCE', date_start: '2027-05-03', date_end: '2027-05-03' })]);
    await login('utp');
    await goTo(page, 'Plan de trabajo');
    await page.getByRole('tab', { name: 'Año · Gantt' }).click();
    const table = page.getByRole('table');
    await expect(page.getByText('1 acción · 2 fechas · 0 hechas · 2 por validar')).toBeVisible();
    await table.getByRole('button', { name: 'Ensayo SIMCE', exact: true }).click();
    await expect(table.getByRole('button', { name: 'Tarea b', exact: true })).toBeVisible();

    await table.getByRole('button', { name: 'Agregar fecha a Ensayo SIMCE' }).click();
    const ficha = page.getByRole('dialog', { name: 'Nueva tarea' });
    await ficha.getByLabel('Reunión, actividad o entrega').fill('Ensayo de agosto');
    await ficha.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Indica el inicio y el fin.')).toBeVisible();
    await ficha.getByLabel('Inicio').fill('2027-08-02');
    await ficha.getByLabel('Fin o entrega').fill('2027-08-06');
    await ficha.getByRole('button', { name: 'Guardar' }).click();
    await expect(table.getByRole('button', { name: 'Ensayo de agosto', exact: true })).toBeVisible();

    await table.getByRole('checkbox', { name: 'Seleccionar Tarea b' }).check();
    await page.getByRole('button', { name: 'Quitar (1)' }).click();
    await expect.poll(() => row(backend, 'b')?.trashed).toBe(true);
    await page.getByRole('button', { name: /^Papelera/ }).click();
    await page.getByRole('checkbox', { name: 'Seleccionar Tarea b' }).check();
    await page.getByRole('button', { name: 'Restaurar (1)' }).click();
    await expect.poll(() => row(backend, 'b')?.trashed).toBe(false);

    await page.getByRole('button', { name: 'Volver al plan' }).click();
    await table.getByRole('button', { name: 'May', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Semana' })).toHaveValue('2027-05-03');
    await expect(page.getByRole('region', { name: 'Por tomar' })).toContainText('Tarea b');
  });

  test('dimensión PME: filtrar, agrupar, contraer áreas y clasificar acciones', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'plan_tasks', [tarea('a', { action: 'Ensayo SIMCE' }), tarea('b', { action: 'Ensayo SIMCE', date_start: '2027-05-03', date_end: '2027-05-03' }), tarea('c', { codigo: '36', project: 'CON', action: 'Encuentro de cursos' })]);
    await login('utp');
    await goTo(page, 'Plan de trabajo');
    await page.getByRole('tab', { name: 'Año · Gantt' }).click();
    const table = page.getByRole('table');

    const filtros = page.getByRole('group', { name: 'Filtros', exact: true });
    await filtros.getByLabel('Dimensión PME').selectOption({ label: 'Convivencia Escolar' });
    await expect(page.getByText('1 acción · 1 fecha · 0 hechas · 1 por validar')).toBeVisible();
    await filtros.getByRole('button', { name: 'Limpiar filtros' }).click();
    // El mes se recorre con flechas, junto a la búsqueda.
    await page.getByRole('combobox', { name: 'Mes' }).selectOption({ label: 'May' });
    await expect(page.getByText('1 acción · 1 fecha · 0 hechas · 1 por validar')).toBeVisible();
    await page.getByRole('combobox', { name: 'Mes' }).selectOption({ label: 'Año completo' });
    await expect(table.getByRole('button', { name: 'Ensayo SIMCE', exact: true })).toBeVisible();

    // Contraer un área, y todas.
    await page.getByRole('tab', { name: 'Por dimensión PME' }).click();
    const pedagogica = table.getByRole('button', { name: /^Gestión Pedagógica 1 acción · 0 de 2 fechas hechas/ });
    await pedagogica.click();
    await expect(pedagogica).toHaveAttribute('aria-expanded', 'false');
    await expect(table.getByRole('button', { name: 'Ensayo SIMCE', exact: true })).toHaveCount(0);
    await expect(table.getByRole('button', { name: 'Tarea c', exact: true })).toBeVisible();
    // Lo contraído no se selecciona.
    await page.getByRole('button', { name: 'Seleccionar visibles' }).click();
    await expect(page.getByRole('button', { name: 'Quitar (1)' })).toBeVisible();
    await page.getByRole('button', { name: 'Desmarcar' }).click();
    await page.getByRole('button', { name: 'Contraer todo' }).click();
    await expect(table.getByRole('button', { name: 'Tarea c', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Expandir todo' }).click();

    // Clasificar una acción marcada, con deshacer.
    await table.getByRole('checkbox', { name: 'Seleccionar Ensayo SIMCE' }).check();
    await page.getByLabel('Dimensión PME de las seleccionadas').selectOption('Liderazgo');
    await expect(table.getByRole('button', { name: /^Liderazgo 1 acción/ })).toBeVisible();
    await expect.poll(() => [row(backend, 'a')?.pme, row(backend, 'b')?.pme]).toEqual(['Liderazgo', 'Liderazgo']);
    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect.poll(() => [row(backend, 'a')?.pme, row(backend, 'b')?.pme]).toEqual(['', '']);

    // En la ficha de una fecha, el cambio sigue a toda la acción.
    await table.getByRole('button', { name: 'Ensayo SIMCE', exact: true }).click();
    await table.getByRole('button', { name: 'Tarea b', exact: true }).click();
    const ficha = page.getByRole('dialog', { name: 'Ficha de tarea' });
    await ficha.getByLabel('Dimensión PME').selectOption('Gestión de Recursos');
    await ficha.getByRole('button', { name: 'Guardar' }).click();
    await expect.poll(() => [row(backend, 'a')?.pme, row(backend, 'b')?.pme]).toEqual(['Gestión de Recursos', 'Gestión de Recursos']);
  });

  test('Hoy muestra la semana del plan y permite marcar hecha, con deshacer', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'plan_tasks', [tarea('a'), tarea('larga', { date_end: '2027-06-30' }), tarea('vieja', { date_start: '2027-02-01', date_end: '2027-02-26' }), ...[1, 2, 3, 4, 5, 6].map((n) => tarea(`z${n}`))]);
    await login('utp');
    await goTo(page, 'Hoy');
    await expect(page.getByText('Atrasadas de semanas previas 1')).toBeVisible();
    await expect(page.getByText('hay 1 tarea abierta con más plazo')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Marcar hecha: Tarea z6' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Ver todas (2 más)' }).click();
    await expect(page.getByRole('checkbox', { name: 'Marcar hecha: Tarea z6' })).toBeVisible();
    const hecha = page.getByRole('checkbox', { name: 'Marcar hecha: Tarea a' });
    await hecha.click();
    await expect.poll(() => row(backend, 'a')?.status).toBe('hecha');
    await expect(hecha).toHaveCount(0);
    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect.poll(() => row(backend, 'a')?.status).toBe('pendiente');
  });

  test('con permiso de solo lectura se consulta y no se edita; un docente no lo ve', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'plan_tasks', [tarea('a')]);
    backend.edit('DB_CORE', 'users', 'usr_conv', { ...backend.rows('DB_CORE', 'users').find((u) => u.id === 'usr_conv'), perms: ['core.pme_view'] });
    await login('conv');
    await page.goto('/#/plan-utp');
    await expect(page.getByRole('region', { name: 'Por tomar' })).toContainText('Tarea a');
    await expect(page.getByRole('button', { name: /^Tomar/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cargar plan' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Tarea a', exact: true }).click();
    await expect(page.getByRole('dialog').getByLabel('Inicio')).toBeDisabled();
  });
});
