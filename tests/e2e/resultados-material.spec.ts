import { test, expect, goTo } from './fixtures';

const menu = 'Resultados del colegio';
test('Docente revisa SIMCE, abre DIA y filtra las preguntas', async ({ page, login }) => {
  await login('docente');
  await goTo(page, menu);
  await expect(page.getByRole('tab', { name: 'Importación' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'De mis cursos, por estudiante' })).toHaveAttribute('href', '#/libro/resultados');
  await expect(page.getByText('12,5 %', { exact: true })).toBeVisible();
  const meta = page.getByRole('slider');
  await meta.press('ArrowRight');
  await page.getByRole('tab', { name: 'SIMCE', exact: true }).click();
  await page.getByLabel('Prueba SIMCE').selectOption('rpt_s1');
  await expect(page.getByRole('img', { name: /2023 colegio 254/ })).toBeVisible();
  await page.getByRole('button', { name: 'Niveles', exact: true }).click();
  await expect(page.getByRole('img', { name: /Adecuado 34,5/ })).toBeVisible();
  await page.getByRole('button', { name: /Ver DIA .* Básico A/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('señal débil', { exact: true })).toBeVisible();
  await dialog.getByLabel('OA de la pregunta').selectOption('OA 2');
  await expect(dialog.getByText('Indicador de prueba 2.')).toBeVisible();
  await expect(dialog.getByText('Indicador de prueba 1.')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Panorama' }).click();
  await expect(meta).toHaveValue('31');
  await page.getByRole('tab', { name: 'DIA', exact: true }).click();
  await expect(page.locator('.mt-rs article h2')).toHaveText([/Básico A/, /Básico B/]);
  await page.getByRole('combobox', { name: 'Letra' }).selectOption('B');
  await expect(page.getByRole('button', { name: 'Ver detalle' })).toHaveCount(1);
});

test('UTP consulta mapa, prioridades ponderadas y Excel', async ({ page, login }) => {
  await login('utp');
  await goTo(page, menu);
  await page.getByRole('tab', { name: 'Prioridades' }).click();
  await page.getByRole('tab', { name: 'Mapa' }).click();
  await expect(page.getByText('OA críticos · 2 de 3')).toBeVisible();
  await page.getByRole('tab', { name: 'Lista' }).click();
  await expect(page.locator('.mt-rs-prioridad strong')).toHaveText(['35 %', '45 %']);
  await page.getByLabel('Umbral de logro').selectOption('');
  await expect(page.locator('.mt-rs-prioridad strong')).toHaveText(['35 %', '45 %', '72 %']);
  await page.getByLabel('Buscar OA o eje').fill('oa3');
  await expect(page.locator('.mt-rs-prioridad')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar a Excel' }).click();
  expect((await download).suggestedFilename()).toBe('prioridades-dia.xlsx');
  await page.getByRole('button', { name: 'Planificar este OA' }).click();
  await expect(page).toHaveURL(/#\/planificador\/upl_/);
  // El informe de importación está con el resto de la gestión del banco.
  await goTo(page, 'Aportes y reubicaciones');
  await page.getByRole('tab', { name: 'Importación' }).click();
  await expect(page.getByText(/falta un dato/)).toBeVisible();
  await expect(page.getByRole('cell', { name: '80' })).toBeVisible();
});

test('Las pestañas y el detalle caben en 390 px', async ({ page, login }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login('utp');
  await goTo(page, menu);
  for (const name of ['Panorama', 'SIMCE', 'Prioridades', 'Mapa', 'DIA']) {
    await page.getByRole('tab', { name, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(390);
  }
  await page.getByRole('button', { name: 'Ver detalle' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.locator('.mt-rs-detalle').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole('button', { name: 'Ver material', exact: true }).first().click();
  await expect(page).toHaveURL(/#\/banco$/);
});

test('Permite reintentar la carga del catálogo sin salir de Resultados', async ({ page, login }) => {
  await login('docente');
  await page.route('**/catalogo/oa-catalog.json*', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto('/#/resultados-dia');
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.getByRole('tab', { name: 'Panorama' })).toBeVisible();
});
