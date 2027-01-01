import { expect, test, type Page } from '@playwright/test';
import { createBackend, idTokenFor, type Backend } from './backend';
import { HOY, seedDenso } from './densos';

const GIS = `window.google={accounts:{id:{initialize:c=>{window.__g=c},renderButton:el=>{let b=document.createElement('button');b.textContent='Entrar';b.onclick=()=>window.__g.callback({credential:window.__t});el.replaceChildren(b)},disableAutoSelect(){}}}};`;
const FOTOS = process.env.FOTOS;

async function entrar(page: Page, antes?: (b: Backend) => void) {
  const now = Date.parse(`${HOY}T09:10:00-03:00`);
  const b = createBackend({ now, activeYear: 2026 });
  seedDenso(b);
  antes?.(b);
  await page.clock.setFixedTime(now);
  await page.route('https://accounts.google.com/gsi/client', (r) => r.fulfill({ status: 200, contentType: 'application/javascript', body: GIS }));
  await page.route(/^https:\/\/e2e\.invalid\/(core|libro|material)$/, async (r) => {
    const s = ({ core: 'API_CORE', libro: 'API_LIBRO', material: 'API_MATERIAL' } as const)[new URL(r.request().url()).pathname.slice(1) as 'core'];
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b.handle(s, r.request().postData() ?? undefined)) });
  });
  await page.addInitScript((k) => ((window as unknown as { __t: string }).__t = k), idTokenFor('utp@example.cl'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.locator('.aus-h').first()).toBeVisible({ timeout: 30000 });
}
const foto = async (page: Page, n: string) => {
  if (FOTOS) await page.screenshot({ path: `${FOTOS}/${n}-${page.viewportSize()!.width}.png` });
};
const color = (page: Page, sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).backgroundColor);

test('cada ausente de Hoy es un bloque con fondo propio', async ({ page }) => {
  await entrar(page);
  const titulo = await color(page, '.cob .aus-h th');
  const fila = await color(page, '.cob .aus .afe td');
  expect(titulo).toBe('rgb(233, 238, 247)');
  expect(fila).toBe('rgb(245, 247, 251)');
  await page.locator('.cob .aus').nth(1).scrollIntoViewIfNeeded();
  await foto(page, 'hoy');
});

test('al resolver un permiso, el material va una vez junto a su clase', async ({ page }) => {
  const dia = '2026-10-15';
  await entrar(page, (b) => {
    const jueves = b.rows('DB_GESTION', 'schedule_blocks').filter((x) => x.type === 'clase' && Number(x.day) === 4);
    // El colegio denso cambia entre pruebas: se toma a quien tenga clases ese día.
    const quien = jueves[0]!.user_id;
    const block_materials = jueves.filter((x) => x.user_id === quien).map((x) => ({ block_id: x.id, date: dia, instructions: `Guía de ${x.course_id as string}` }));
    b.seed('DB_GESTION', 'leave_requests', [{ id: 'req_mat', user_id: quien, status: 'pendiente', kind: 'administrativo', date_from: dia, date_to: dia, jornada: 'completa', reason: 'Con material', block_materials }]);
  });
  await page.goto('/#/permisos-adm');
  await page.locator('.lic-row').filter({ hasText: 'Con material' }).getByRole('button', { name: 'Resolver' }).click();
  const dlg = page.getByRole('dialog');
  const filas = dlg.locator('.coverage-row');
  await expect(filas.first()).toBeVisible();
  await expect(filas.first()).toContainText(/\d° (Básico|Medio)|Kínder/);
  const con = filas.filter({ has: page.locator('.coverage-mat') });
  expect(await con.count()).toBeGreaterThan(0);
  await expect(con.first().locator('.coverage-mat')).toHaveCount(1);
  await expect(dlg.getByText(/^Material entregado/)).toHaveCount(0);
  await filas.first().scrollIntoViewIfNeeded();
  await foto(page, 'resolver');
  // Sin cobertura por bloques, la lista dice de qué clase es cada material.
  await dlg.getByLabel('Reemplazo').selectOption('none');
  await dlg.getByText(/^Material entregado/).click();
  await expect(dlg.locator('details li').first()).toContainText(/\d\d:\d\d–\d\d:\d\d · .+ — /);
  await foto(page, 'resolver-lista');
});

test('un curso con demasiadas pruebas no marca a los demás cursos del día', async ({ page }) => {
  await entrar(page, (b) => {
    // El colegio denso cambia entre pruebas: lo suyo queda como formativa (no cuenta) y se siembra un solo exceso.
    for (const x of b.rows('DB_LIBRO', 'evaluations')) b.edit('DB_LIBRO', 'evaluations', x.id as string, { ...x, tipo: 'formativa' });
    const sumativa = (id: string, course_id: string) => ({ id, course_id, date: '2026-10-20', asignatura: 'matematica', tipo: 'prueba', titulo: 'Unidad 4' });
    b.seed('DB_LIBRO', 'evaluations', [sumativa('evl_x1', 'crs_7ba'), sumativa('evl_x2', 'crs_7ba'), sumativa('evl_x3', 'crs_7ba'), sumativa('evl_x4', 'crs_8ba')]);
  });
  await page.goto('/#/evaluaciones');
  const mes = page.locator('details.mt-eva-mes').filter({ hasText: 'Octubre' });
  await expect(mes.locator('tr.mt-row-warn').first()).toBeAttached();
  const marcados = await mes.locator('tr.mt-row-warn td:nth-child(2)').allInnerTexts();
  expect(marcados).toEqual(['7° Básico A', '7° Básico A', '7° Básico A']);
  await mes.locator('tr.mt-row-warn').first().scrollIntoViewIfNeeded();
  await foto(page, 'evaluaciones');
  await page.getByText('Calendario', { exact: true }).click();
  await expect(page.locator('.eva-chip.excede')).toHaveCount(3);
  await page.locator('.eva-chip.excede').first().scrollIntoViewIfNeeded();
  await foto(page, 'evaluaciones-cal');
});

test('los días del horario docente no se pisan', async ({ page }) => {
  await entrar(page);
  await page.goto('/#/mantenimiento/horario-docente');
  const dias = page.locator('.m-doc-t--jornada thead th');
  await expect(dias).toHaveCount(7);
  await dias.first().scrollIntoViewIfNeeded();
  expect(await dias.evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
  await foto(page, 'horario-docente');
});

test('en Horarios, una clase cubierta va en verde', async ({ page }) => {
  await entrar(page, (b) => {
    const x = b.rows('DB_GESTION', 'schedule_blocks').find((y) => y.type === 'clase' && y.course_id === 'crs_pk' && Number(y.day) === 5)!;
    const dia = '2026-10-16';
    b.seed('DB_GESTION', 'absences', [{ id: 'abs_cubierta', user_id: x.user_id, kind: 'administrativo', date_from: dia, date_to: dia, jornada: 'completa', replacement_mode: 'blocks', block_coverages: [{ date: dia, block_id: x.id, start: x.start, end: x.end, user_id: 'usr_utp' }] }]);
  });
  await page.goto('/#/horarios');
  const cubierta = page.locator('.hb.aus.cub').first();
  await expect(cubierta).toContainText('↪');
  await cubierta.scrollIntoViewIfNeeded();
  await foto(page, 'horarios');
});
