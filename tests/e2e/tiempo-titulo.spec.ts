/** El tiempo va junto al título, y la acción parte en el momento que se mira. */
import { expect, goTo, test } from './fixtures';

test.use({ momento: { today: '2026-05-06', activeYear: 2026 } });

test('el título va primero y el control de tiempo a su derecha, antes de las pestañas', async ({ page, login }, info) => {
  await login('utp');
  await page.goto('/#/libro/entrevistas');
  const fila = page.locator('.tit-fila');
  await expect(fila.getByRole('heading', { level: 1, name: 'Entrevistas' })).toBeVisible();
  const fecha = fila.getByRole('group', { name: 'Cambiar fecha' });
  await expect(fecha).toContainText('Mayo 2026');
  await fecha.getByRole('button', { name: 'Mes siguiente' }).click();
  await expect(fecha).toContainText('Junio 2026');
  const h = (await fila.getByRole('heading').boundingBox())!;
  const f = (await fecha.boundingBox())!;
  const t = (await page.getByRole('tablist', { name: 'Secciones de entrevistas' }).boundingBox())!;
  if (info.project.name === 'escritorio') expect(f.x).toBeGreaterThan(h.x + h.width);
  expect(f.y).toBeLessThan(t.y);

  // Los dos semestres, a la vista como botones.
  await page.goto('/#/libro/notas');
  const sem = page.locator('.tit-fila').getByRole('group', { name: 'Semestre' });
  await expect(sem.getByRole('button')).toHaveText(['1° semestre', '2° semestre']);
  await sem.getByRole('button', { name: '2° semestre' }).click();
  await expect(sem.getByRole('button', { name: '2° semestre' })).toHaveAttribute('aria-pressed', 'true');
});

test('la acción usa la fecha elegida: entrevista, registro y evaluación', async ({ page, login }) => {
  await login('utp');
  await page.goto('/#/libro/entrevistas');
  const fecha = page.getByRole('group', { name: 'Cambiar fecha' });
  await fecha.getByRole('button', { name: 'Mes siguiente' }).click();
  await page.getByRole('button', { name: 'Agendar entrevista' }).click();
  await expect(page.getByRole('dialog', { name: 'Agendar entrevista' }).getByLabel('Fecha')).toHaveValue('2026-06-01');
  await page.keyboard.press('Escape');

  await fecha.getByRole('button', { name: 'Mes anterior' }).click();
  await fecha.getByRole('button', { name: 'Mes anterior' }).click();
  await page.getByRole('link', { name: 'Registrar entrevista' }).first().click();
  await page.getByLabel('Buscar por nombre o RUN').fill('bruno');
  await page.getByRole('link', { name: /Ficticio Dos Bruno/ }).click();
  await expect(page.getByLabel('Fecha', { exact: true })).toHaveValue('2026-04-01');

  await goTo(page, 'Calendario Evaluaciones');
  await page.getByRole('tab', { name: 'Calendario', exact: true }).click();
  await page.getByRole('button', { name: 'Mes siguiente' }).click();
  await page.getByRole('button', { name: 'Agendar evaluación' }).click();
  await expect(page.getByLabel('Fecha', { exact: true })).toHaveValue('2026-06-01');
});
