/** UTP mira el Libro como un docente: el selector del pie del menú, sus cursos agrupados y nada que se guarde. */
import type { Page } from '@playwright/test';
import { expect, goTo, test } from './fixtures';

async function verComo(page: Page, perfil: 'UTP' | 'Docente') {
  const toggle = page.getByRole('button', { name: 'Menú' });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('group', { name: 'Perfil de vista' }).getByRole('button', { name: perfil }).click();
}

test('el Libro como docente: mismo menú, sus cursos y sin guardar', async ({ page, login, backend }) => {
  backend.seed('DB_LIBRO', 'student_events', [
    { id: 'sev_utp', student_id: 'stu_1', course_id: 'crs_1a', date: '2026-05-04', area: 'utp', kind: 'anotacion', author_id: 'usr_utp', confidentiality: 'area', status: 'registrado', summary: 'Nota interna de UTP.', details: { polaridad: 'positiva' } },
  ]);
  await login('utp');
  await goTo(page, 'Cursos');
  await expect(page.getByRole('link', { name: /2° Básico A/ })).toBeVisible();

  // Sigue en la misma página, con lo del docente.
  await verComo(page, 'Docente');
  await expect(page.getByLabel('Ver como')).toHaveValue('usr_docente');
  await expect(page.getByRole('region', { name: 'Jefatura' }).getByRole('link', { name: /1° Básico A/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /2° Básico A/ })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Cargas masivas' })).toHaveCount(0);

  // Lo reservado de otra área no se lee.
  await page.goto('/#/estudiantes/stu_1?ver=registros');
  await expect(page.getByRole('heading', { name: 'Ficticia Uno Ana' })).toBeVisible();
  await expect(page.getByText('Nota interna de UTP.')).toHaveCount(0);

  // Los botones están, pero no guardan.
  await page.goto('/#/libro');
  await page.getByRole('main').getByRole('button', { name: 'Anotación negativa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuevo registro' });
  await dialog.getByLabel('Buscar estudiante').fill('bruno');
  await dialog.getByRole('button', { name: /Ficticio Dos Bruno/ }).click();
  await dialog.getByLabel('Detalle').fill('No debe guardarse.');
  await dialog.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText(/aquí no se guarda nada/)).toBeVisible();
  expect(backend.rows('DB_LIBRO', 'student_events')).toHaveLength(1);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByRole('button', { name: 'Volver a la gestión' }).click();
  await expect(page.getByLabel('Ver como')).toHaveCount(0);
  await page.goto('/#/estudiantes/stu_1?ver=registros');
  await expect(page.getByText('Nota interna de UTP.').first()).toBeVisible();
});

test('una página que el docente no tiene lleva a su inicio del Libro; un docente no ve el selector', async ({ page, login }) => {
  await login('utp');
  await page.goto('/#/libro/informes/certificados');
  await expect(page.getByRole('heading', { name: 'Informes y certificados' })).toBeVisible();
  await verComo(page, 'Docente');
  await expect(page.getByRole('heading', { name: 'Seguimiento del Libro' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Acuerdos', exact: true })).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  await login('docente');
  await page.goto('/#/estudiantes');
  await expect(page.getByRole('heading', { name: 'Mi jefatura · 1° Básico A' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Ficticia Uno Ana/ })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Perfil de vista' })).toHaveCount(0);
});

test('quien hace clases en un curso con Simce lee las fichas de todo el nivel, sin poder registrar', async ({ page, login, backend }) => {
  const core = backend.rows('DB_CORE', 'courses');
  for (const [id, name] of [['crs_1a', '4° Básico A'], ['crs_2a', '4° Básico B']] as const) {
    const { rev: _rev, id: _id, ...c } = core.find((x) => x.id === id)!;
    backend.edit('DB_CORE', 'courses', id, { ...c, name });
  }
  backend.seed('DB_LIBRO', 'student_events', [
    { id: 'sev_ajeno', student_id: 'stu_3', course_id: 'crs_2a', date: '2026-05-04', area: 'docente', kind: 'anotacion', author_id: 'usr_utp', confidentiality: 'normal', status: 'registrado', summary: 'Apoya a sus compañeros.', details: { polaridad: 'positiva' } },
  ]);
  await login('docente');
  await page.goto('/#/cursos');
  const simce = page.getByRole('region', { name: 'Simce · Resto del nivel' }).getByRole('link', { name: /4° Básico B/ });
  await expect(simce).toContainText('Solo lectura');
  await simce.click();
  await expect(page.getByText('1 estudiantes · solo lectura')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Nuevo registro' })).toHaveCount(0);
  await page.goto('/#/estudiantes/stu_3?ver=registros');
  await expect(page.getByRole('heading', { name: 'Ficticia Tres Carla' })).toBeVisible();
  await expect(page.getByText('Apoya a sus compañeros.')).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: /Nuevo registro|Agendar entrevista/ })).toHaveCount(0);
  // Sus propias fichas siguen igual, y el curso ajeno no entra en sus formularios.
  await page.goto('/#/estudiantes/stu_1');
  await expect(page.getByRole('main').getByRole('button', { name: 'Nuevo registro' })).toBeVisible();
  await page.goto('/#/libro/asistencia');
  await expect(page.getByLabel('Curso', { exact: true }).locator('option')).not.toContainText(['4° Básico B']);
});
