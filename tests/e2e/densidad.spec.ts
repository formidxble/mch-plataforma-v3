import { expect, test } from '@playwright/test';
import { createBackend, idTokenFor } from './backend';
import { HOY, seedDenso } from './densos';
const GIS = `window.google={accounts:{id:{initialize:c=>{window.__g=c},renderButton:el=>{let b=document.createElement('button');b.textContent='Entrar';b.onclick=()=>window.__g.callback({credential:window.__t});el.replaceChildren(b)},disableAutoSelect(){}}}};`;
test('Línea marina con colegio completo y coberturas agrupadas por profesor', async ({ page }) => {
  test.setTimeout(90000);
  const now = Date.parse(`${HOY}T09:10:00-03:00`);
  const b = createBackend({ now, activeYear: 2026 });
  seedDenso(b);
  await page.clock.setFixedTime(now);
  await page.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: GIS }));
  await page.route(/^https:\/\/e2e\.invalid\/(core|libro|material)$/, async (r) => {
    const s = ({ core: 'API_CORE', libro: 'API_LIBRO', material: 'API_MATERIAL' } as const)[new URL(r.request().url()).pathname.slice(1) as 'core'];
    const res = b.handle(s, r.request().postData() ?? undefined);
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  await page.addInitScript((k) => ((window as unknown as { __t: string }).__t = k), idTokenFor('utp@example.cl'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar' }).click();
  const titulares = page.locator('table.cob').first().locator('.aus-h button');
  await expect.poll(() => titulares.count()).toBeGreaterThan(1);
  const nombres = await titulares.allTextContents();
  expect(nombres).toEqual([...nombres].sort((a, b) => a.localeCompare(b, 'es')));
  for (const [ruta, selector] of [['/hoy', '.aus-h'], ['/semana', '.semana .ev'], ['/registro/asistencia', '.att-list li'], ['/cobertura', '.mt-cov-grupo']] as const) {
    await page.goto('/#' + ruta);
    if (ruta.includes('asistencia')) {
      const curso = page.getByLabel('Curso', { exact: true });
      await expect.poll(() => curso.locator('option').count()).toBeGreaterThanOrEqual(30);
      await curso.selectOption('crs_7ba');
      await expect.poll(() => page.locator(selector).count()).toBeGreaterThan(20);
    }
    await expect(page.locator(selector).first()).toBeVisible();
    if (ruta === '/cobertura') {
      expect(await page.locator('.mt-cov-oa').count()).toBe(0);
      await page.locator('.mt-cov-grupo button').first().click();
      await expect(page.locator('.mt-cov-oa').first()).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});
