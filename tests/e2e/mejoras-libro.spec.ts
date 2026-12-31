/** Línea marina en el Libro: contexto que se conserva al volver, enlaces tolerantes e indicadores legibles. Datos ficticios. */
import { expect, test } from './fixtures';
import { sembrar } from './libro-informes.datos';

test('Acuerdos: el filtro sigue puesto al volver a la pantalla', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('docente');
  await page.goto('/#/acuerdos');
  await page.getByPlaceholder('Buscar estudiante').fill('ana');
  await page.goto('/#/estudiantes/stu_1');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Ana');
  await page.goBack();
  await expect(page.getByPlaceholder('Buscar estudiante')).toHaveValue('ana');
});

test('un enlace con una pestaña que no existe abre el resumen, no una página vacía', async ({ page, login, backend }) => {
  sembrar(backend);
  await login('docente');
  await page.goto('/#/cursos/crs_1a?ver=inexistente');
  await expect(page.getByRole('columnheader', { name: 'Estudiante' })).toBeVisible();
  await page.goto('/#/estudiantes/stu_1?ver=inexistente');
  await expect(page.getByRole('tab', { name: 'Resumen' })).toHaveAttribute('aria-selected', 'true');
});

test('los indicadores de Mantenimiento se leen al pasar el cursor', async ({ page, login }) => {
  await login('utp');
  await page.goto('/#/mantenimiento/resumen');
  const dato = page.locator('button.m-stat--btn').first();
  await dato.hover();
  await page.waitForTimeout(250);
  expect(await dato.evaluate((x) => getComputedStyle(x).backgroundColor)).toBe('rgb(255, 255, 255)');
});
