/** Apuntes opcionales del docente: notas de apoyo y leccionario. Datos 100 % ficticios. */
import { expect, goTo, test } from './fixtures';

const HOY = '2027-05-04';

test.describe('apuntes del docente', () => {
  test.use({ momento: { today: HOY, activeYear: 2027 } });

  test('notas: trae el calendario, se ingresan, sobreviven a un corte y a volver a entrar; UTP solo si se comparten', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'evaluations', [{ id: 'evl_frac', date: '2027-04-20', course_id: 'crs_1a', asignatura: 'matematica', tipo: 'prueba', titulo: 'Prueba de fracciones', notas: '', oas: [], author_id: 'usr_docente' }]);
    await login('docente');
    await goTo(page, 'Mis notas');
    await expect(page.getByText('El documento oficial es el libro de papel.')).toBeVisible();
    await page.getByLabel('Asignatura').selectOption('matematica');
    await page.getByRole('button', { name: 'Traer del calendario (1)' }).click();
    const ana = page.getByLabel('Prueba de fracciones, Ficticia Uno Ana');
    const bruno = page.getByLabel('Prueba de fracciones, Ficticio Dos Bruno');
    await ana.fill('45');
    await ana.press('Enter');
    await expect(bruno).toBeFocused();
    await bruno.fill('9');
    await bruno.blur();
    await expect(bruno).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('Todo guardado')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'teacher_records')[0]!.filas).toEqual({ stu_1: { evl_frac: 45 } });

    // Se corta la conexión al guardar: lo escrito sigue en pantalla y se envía al volver.
    let cortado = true;
    await page.route('https://e2e.invalid/libro', (route) => (cortado ? route.abort() : route.fallback()));
    await bruno.fill('3,5');
    await bruno.press('Enter');
    await expect(page.getByText('Guardando…')).toBeVisible();
    await expect(bruno).toHaveValue('3,5');
    await expect(page.getByRole('row', { name: /Promedio del curso/ })).toContainText('4,0');
    cortado = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByText('Todo guardado')).toBeVisible({ timeout: 15_000 });
    expect(backend.rows('DB_LIBRO', 'teacher_records')[0]!.filas).toEqual({ stu_1: { evl_frac: 45 }, stu_2: { evl_frac: 35 } });

    await page.reload();
    await page.getByLabel('Asignatura').selectOption('matematica');
    await expect(ana).toHaveValue('4,5');
    await ana.focus();
    await page.getByRole('button', { name: 'Marcar NA' }).click();
    await expect(ana).toHaveValue('NA');
    await expect(page.getByText('Todo guardado')).toBeVisible();

    // UTP no la ve mientras no se comparte.
    await page.getByRole('button', { name: 'Salir' }).click();
    await login('utp');
    await page.goto('/#/libro/notas');
    await expect(page.getByLabel('Curso')).toBeVisible();
    await expect(page.getByLabel('Ver', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Salir' }).click();
    await login('docente');
    await page.goto('/#/libro/notas');
    await page.getByLabel('Asignatura').selectOption('matematica');
    await page.getByLabel('Compartir con UTP').check();
    await expect(page.getByText('UTP puede leerlo, sin editarlo.')).toBeVisible();
    await expect(page.getByText('Todo guardado')).toBeVisible();
    await page.getByRole('button', { name: 'Salir' }).click();
    await login('utp');
    await page.goto('/#/libro/notas');
    await page.getByLabel('Ver', { exact: true }).selectOption({ label: 'Daniela Prueba · 1° Básico A · Matemática · 1° semestre' });
    await expect(page.getByRole('row', { name: /Ficticio Dos Bruno/ })).toContainText('3,5');
    await expect(page.getByRole('table').getByRole('textbox')).toHaveCount(0);
  });

  test('notas desde la ficha del curso: columna propia con peso y quitarla', async ({ page, login, backend }) => {
    await login('docente');
    await page.goto('/#/cursos/crs_1a');
    await page.getByRole('tab', { name: 'Mis notas' }).click();
    await page.getByLabel('Asignatura').selectOption('matematica');
    for (const [nombre, peso, nota] of [['Control 1', '1', '70'], ['Trabajo', '2', '40']] as const) {
      await page.getByRole('button', { name: 'Agregar columna' }).click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel('Nombre').fill(nombre);
      await dlg.getByLabel('Peso en el promedio').fill(peso);
      await dlg.getByRole('button', { name: 'Guardar' }).click();
      await page.getByLabel(`${nombre}, Ficticia Uno Ana`).fill(nota);
      await page.getByLabel(`${nombre}, Ficticia Uno Ana`).blur();
    }
    const fila = page.getByRole('row', { name: /Ficticia Uno Ana/ });
    await expect(fila.getByRole('cell').last()).toHaveText('5,0');
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: /Trabajo/ }).click();
    await page.getByRole('button', { name: 'Quitar columna' }).click();
    await expect(fila.getByRole('cell').last()).toHaveText('7,0');
    await expect(page.getByText('Todo guardado')).toBeVisible();
    expect((backend.rows('DB_LIBRO', 'teacher_records')[0]!.columnas as unknown[]).length).toBe(1);
  });

  test('leccionario: se anota desde «Mi día» con lo planificado y queda en el mes', async ({ page, login, backend }) => {
    backend.seed('DB_MATERIAL', 'unit_plannings', [{ id: 'upl_hoy', title: 'Fracciones', curso: '1b', asignatura: 'matematica', unidad: '2', anio: 2027, oas: [], status: 'borrador', author_id: 'usr_docente', lessons: [{ numero: 1, fecha_estimada: HOY, objetivo: 'Representar fracciones', actividades: 'Guía 3', evaluacion: '', material_ids: [] }] }]);
    await login('docente');
    await page.getByRole('button', { name: /^Anotar clase: .*Matemática/ }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Qué se hizo').fill('Trabajamos en parejas.');
    await dlg.getByRole('button', { name: 'Traer de mi planificación' }).click();
    await expect(dlg.getByLabel('Objetivo', { exact: true })).toHaveValue('Representar fracciones');
    await expect(dlg.getByLabel('Qué se hizo')).toHaveValue('Trabajamos en parejas.');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('button', { name: /^Ver lo anotado: .*Matemática/ })).toBeVisible();
    await expect.poll(() => backend.rows('DB_LIBRO', 'teacher_records').length).toBe(1);
    expect(backend.rows('DB_LIBRO', 'teacher_records')[0]).toMatchObject({ kind: 'clases', asignatura: 'matematica', periodo: '2027-05', author_id: 'usr_docente', visibility: 'propio', clases: [{ fecha: HOY, bloque: '10:00' }] });

    await page.reload();
    await goTo(page, 'Leccionario');
    await page.getByLabel('Asignatura').selectOption('matematica');
    await expect(page.getByText('Trabajamos en parejas.')).toBeVisible();
    await page.getByRole('button', { name: /^Editar clase del/ }).click();
    await expect(page.getByRole('dialog').getByLabel('Qué se hizo')).toHaveValue('Trabajamos en parejas.');
  });
});

test.describe('antes de 2027', () => {
  test.use({ momento: { today: '2026-05-04', activeYear: 2026 } });
  test('el docente no ve notas ni leccionario', async ({ page, login }) => {
    await login('docente');
    await expect(page.getByRole('heading', { name: 'Mi día' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Anotar clase/ })).toHaveCount(0);
    await page.goto('/#/libro/notas');
    await expect(page.getByRole('heading', { name: 'Página no disponible' })).toBeVisible();
  });
});
