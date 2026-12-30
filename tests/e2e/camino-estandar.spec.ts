import { expect, goTo, test } from './fixtures';

test.describe('Camino al estándar y Excel OA por estándar', () => {
  test('es la primera pestaña de Trayectorias, muestra SIMCE vigente, eje más bajo, DIA, banco, planificar e impresión', async ({ page, login }) => {
    await login('docente');
    await goTo(page, 'Trayectorias SIMCE');

    // Es la primera pestaña y está activa por defecto.
    const tabs = page.getByRole('tablist', { name: 'Vistas de Trayectorias SIMCE' }).getByRole('tab');
    await expect(tabs.first()).toHaveText(/Camino al estándar/);
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');

    // Resultado SIMCE 4° Básico Matemática (sembrado en backend.ts).
    await expect(page.getByRole('heading', { name: 'Matemática 4° Básico, SIMCE 2025', level: 1 })).toBeVisible();
    await expect(page.locator('.mt-ce-big')).toContainText('34,5 %');
    await expect(page.locator('.mt-ce-change')).toContainText('sube 14,5 puntos porcentuales');
    await expect(page.locator('.mt-ce-legend')).toContainText('Insuficiente');
    await expect(page.locator('.mt-ce-legend')).toContainText('Elemental');
    await expect(page.locator('.mt-ce-legend')).toContainText('Adecuado');
    await expect(page.locator('.mt-ce-scores')).toContainText('262');
    await expect(page.locator('.mt-ce-scores')).toContainText('Significativamente más alto');
    await expect(page.getByRole('heading', { name: 'Nivel Adecuado por año' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Por dónde empezar: Números y operaciones/ })).toBeVisible();

    // Habilidad inicial (Números y operatoria) con logro DIA de 4° Básico y recurso en 1° Básico OA 5.
    const oa1Card = page.locator('.mt-ce-oa', { has: page.getByText('OA 1', { exact: true }) }).filter({ hasText: 'DIA:' }).first();
    await expect(oa1Card).toContainText('Directo al estándar');
    await expect(oa1Card).toContainText('DIA: 35 %');

    const oa3Card = page.locator('.mt-ce-oa', { has: page.getByText('OA 3', { exact: true }) }).filter({ hasText: 'DIA:' }).first();
    await expect(oa3Card).toContainText('DIA: 45 %');
    await expect(oa3Card).toContainText('señal débil');

    // Selector de tema del estándar (hay varios en Números y operatoria).
    await expect(page.getByLabel('Tema del estándar')).toBeVisible();

    // Cambiar a Lectura 2° Básico: sin resultado SIMCE, indica que se mide en 4° Básico.
    await page.getByRole('group', { name: 'Asignatura' }).getByRole('button', { name: 'Lectura' }).click();
    await expect(page.getByRole('heading', { name: 'Lectura 4° Básico, SIMCE 2025', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Por dónde empezar: Interpretar y relacionar/ })).toBeVisible();
    await page.getByRole('group', { name: 'Curso evaluado' }).getByRole('button', { name: '2° Básico' }).click();
    await expect(page.getByText(/No hay resultados SIMCE de 2° Básico cargados/)).toBeVisible();
    await expect(page.getByText(/El avance de este tramo se mide en 4° Básico/)).toBeVisible();

    // Cambiar a Historia 8° Básico: sin porcentajes por nivel.
    await page.getByRole('group', { name: 'Asignatura' }).getByRole('button', { name: 'Historia' }).click();
    await expect(page.getByRole('heading', { name: 'Historia 8° Básico, SIMCE 2025', level: 1 })).toBeVisible();
    await expect(page.getByText(/255.*puntos\. Esta prueba no informa porcentajes por nivel/)).toBeVisible();
    await expect(page.getByRole('heading', { name: /Por dónde empezar: Historia/ })).toBeVisible();

    // Volver a Matemática 4° Básico para probar versión imprimible, Excel, Banco y Planificar.
    await page.getByRole('group', { name: 'Asignatura' }).getByRole('button', { name: 'Matemática' }).click();
    await expect(page.getByRole('heading', { name: 'Matemática 4° Básico, SIMCE 2025', level: 1 })).toBeVisible();

    // Versión para imprimir: alterna entre esta habilidad y todas, y vuelve.
    await page.getByRole('button', { name: 'Versión para imprimir' }).click();
    const printView = page.getByRole('region', { name: 'Versión para imprimir de Camino al estándar' });
    await expect(printView).toBeVisible();
    await expect(printView.getByText('OA con material sobre el total de OA de cada curso')).toBeVisible();
    await printView.getByRole('button', { name: 'Todas las habilidades' }).click();
    await expect(printView.getByRole('heading', { name: 'Medición, perímetro, área y volumen' })).toBeVisible();
    await printView.getByRole('button', { name: 'Volver' }).click();

    // Descarga Excel «OA por estándar».
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Descargar OA por estándar (Excel)' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('OA_por_estandar.xlsx');

    // Abrir «1 recurso» en el banco (1° Básico OA 5).
    const firstCol = page.locator('.mt-ce-course-col', { has: page.getByRole('heading', { name: /1° Básico/ }) });
    const oa5Card = firstCol.locator('.mt-ce-oa').filter({ has: page.getByText('OA 5', { exact: true }) });
    await oa5Card.getByRole('button', { name: '1 recurso' }).click();
    await expect(page.getByRole('heading', { name: '1° Básico · Matemática' })).toBeVisible();
    await expect(page.getByRole('article', { name: 'Guía de fracciones' })).toBeVisible();

    // Volver a Trayectorias y probar «Planificar» (docente tiene material.plan_edit).
    await goTo(page, 'Trayectorias SIMCE');
    const col1b = page.locator('.mt-ce-course-col', { has: page.getByRole('heading', { name: /1° Básico/ }) });
    await col1b.locator('.mt-ce-oa').filter({ has: page.getByText('OA 5', { exact: true }) }).getByRole('button', { name: 'Planificar' }).click();
    await expect(page).toHaveURL(/#\/planificador\/upl_/);
    await expect(page.getByRole('heading', { name: 'Nueva unidad' })).toBeVisible();
  });

  test('en móvil 390 px no produce desborde horizontal de la página', async ({ page, login }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login('docente');
    await goTo(page, 'Trayectorias SIMCE');
    await expect(page.getByRole('heading', { name: 'Matemática 4° Básico, SIMCE 2025', level: 1 })).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'Desborde horizontal en Camino al estándar (390 px)').toBeLessThanOrEqual(1);
  });
});
