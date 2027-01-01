import { expect, test, type Page } from '@playwright/test';
import { createBackend, idTokenFor } from './backend';
import { HOY, seedDenso } from './densos';
const GIS = `window.google={accounts:{id:{initialize:c=>{window.__g=c},renderButton:el=>{let b=document.createElement('button');b.textContent='Entrar';b.onclick=()=>window.__g.callback({credential:window.__t});el.replaceChildren(b)},disableAutoSelect(){}}}};`;
/** Entra al colegio denso (30 cursos, 945 estudiantes, 1.400 recursos; todo ficticio) con la fecha fija. */
async function entrarDenso(page: Page, correo: string) {
  const now = Date.parse(`${HOY}T09:10:00-03:00`);
  const b = createBackend({ now, activeYear: 2026 });
  seedDenso(b);
  await page.clock.setFixedTime(now);
  await page.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: GIS }));
  await page.route(/^https:\/\/e2e\.invalid\/(core|libro|material)$/, async (r) => {
    const s = ({ core: 'API_CORE', libro: 'API_LIBRO', material: 'API_MATERIAL' } as const)[new URL(r.request().url()).pathname.slice(1) as 'core'];
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b.handle(s, r.request().postData() ?? undefined)) });
  });
  await page.addInitScript((k) => ((window as unknown as { __t: string }).__t = k), idTokenFor(correo));
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar' }).click();
  return b;
}
const visibles = (page: Page, sel: string) =>
  page.locator(sel).evaluateAll((l) => l.filter((x) => { const r = x.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 1; }).length);

test('filas a la vista sin desplazarse en las pantallas de consulta', async ({ page }) => {
  test.setTimeout(90000);
  test.skip((page.viewportSize()?.width ?? 0) < 1000, 'La meta de filas es para 1280×800.');
  const b = await entrarDenso(page, 'utp@example.cl');
  await expect.poll(() => visibles(page, 'table.cob tbody tr:not(:has(.aus-h))')).toBeGreaterThanOrEqual(8);
  const st = b.rows('DB_CORE', 'students').filter((x) => x.course_id === 'crs_7ba')[4]!.id;
  for (const [ruta, sel, min] of [['/acuerdos', 'main li', 15], [`/estudiantes/${st}?ver=registros`, '.reg-linea', 15], ['/buscador', '.mt-tabla-banco tbody tr', 10], ['/dotacion', 'main tbody tr', 12]] as const) {
    await page.goto('/#' + ruta);
    await expect.poll(() => visibles(page, sel), { message: ruta }).toBeGreaterThanOrEqual(min);
  }
  // La planilla del mes reemplaza a la lista del día.
  await page.goto('/#/libro/asistencia/planilla');
  await expect.poll(() => page.getByLabel('Curso', { exact: true }).locator('option').count()).toBeGreaterThanOrEqual(30);
  await page.getByLabel('Curso', { exact: true }).selectOption('crs_7ba');
  await expect.poll(() => visibles(page, '.asis-grid tbody tr')).toBeGreaterThanOrEqual(12);
});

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
  for (const [ruta, selector] of [['/hoy', '.aus-h'], ['/semana', '.semana .ev'], ['/libro/asistencia/planilla', '.asis-grid tbody tr'], ['/cobertura', '.mt-cov-grupo']] as const) {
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
