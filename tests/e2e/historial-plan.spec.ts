import { enVista, expect, goTo, test } from './fixtures';

/** Historial de planificaciones: vista docente (sin «Qué faltó» ni vacías), vista UTP (brechas, detalle, Excel, Usar como base) y móvil 390px. */
test.describe('historial de planificaciones', () => {
  test('docente ve el historial y cronograma, no ve plantillas vacías ni la pestaña Qué faltó', async ({ page, login }) => {
    await login('docente');
    await goTo(page, 'Historial de planificaciones');
    await enVista(page, 'Años anteriores');

    // El docente ve Planificaciones y Por mes, pero NO «Qué faltó».
    await expect(page.getByRole('tab', { name: 'Planificaciones' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Por mes' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Qué faltó' })).toHaveCount(0);

    // Ve las planificaciones no vacías de 2026 y 2025, pero no la plantilla vacía (`plh_demo_mat_u3`).
    await expect(page.getByRole('button', { name: 'Contamos y ordenamos' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Estimamos cantidades' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Leemos mensajes' })).toBeVisible();
    await expect(page.getByText('Plantilla de sumas')).toHaveCount(0);
    // No recibe `faltas` ni `aprobacion`.
    await expect(page.getByText('Falta instrumento de evaluación')).toHaveCount(0);

    // Filtro por año 2025 deja solo Lenguaje y Comunicación.
    await page.getByRole('group', { name: 'Año' }).getByRole('button', { name: '2025' }).click();
    await expect(page.getByRole('button', { name: 'Leemos mensajes' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Contamos y ordenamos' })).toHaveCount(0);

    // El filtro acompaña al cambiar de pestaña.
    await page.getByRole('group', { name: 'Año' }).getByRole('button', { name: '2026' }).click();
    // Pestaña Por mes: muestra el cronograma oficial de Matemática 2026 y el detalle al elegir fila.
    await page.getByRole('tab', { name: 'Por mes' }).click();
    await expect(page.locator('tbody .mt-hp-pill.cronograma').first()).toBeVisible();
    await page.getByRole('button', { name: /1° Básico · Matemática/ }).click();
    await expect(page.getByText('Adición y sustracción')).toBeVisible();
  });

  test('UTP revisa Qué faltó (brechas y comparación 2025 vs 2026), exporta Excel, abre detalle concatenado y usa como base', async ({ page, login, backend }) => {
    await login('utp');
    await goTo(page, 'Historial de planificaciones');

    // UTP sí ve la plantilla vacía en Planificaciones.
    await expect(page.getByRole('button', { name: 'Plantilla de sumas' })).toBeVisible();

    // Pestaña Qué faltó: resumen de brechas 2026 (Matemática: cronograma + U1 completas, U2 parcial, U3/U4 faltan -> 50%).
    await page.getByRole('tab', { name: 'Qué faltó' }).click();
    await expect(page.getByRole('heading', { name: /Reporte de brechas de planificación · 2026/ })).toBeVisible();
    const kpis = page.getByRole('group', { name: 'Resumen de brechas' });
    await expect(kpis).toContainText('50%');
    await expect(kpis).toContainText('Unidades faltantes');

    // Al elegir la fila de Matemática 2026 se muestra el detalle con OA faltante, docentes y faltas.
    await page.getByRole('button', { name: /1° Básico · Matemática/ }).click();
    const detail = page.getByLabel('Detalle de brecha 1° Básico Matemática');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Docente Ficticia Ábaco');
    await expect(detail).toContainText('Falta instrumento de evaluación');
    await expect(detail).toContainText('OA 20');

    // Comparación 2025 frente a 2026 visible.
    const cmp = page.getByLabel('Comparación 2025 frente a 2026');
    await expect(cmp).toBeVisible();
    await expect(cmp).toContainText('20%');
    await expect(cmp).toContainText('50%');

    // Exportar a Excel genera descarga .xlsx sin errores.
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Exportar a Excel' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('brechas-planificacion-2026.xlsx');

    // Abrir el detalle de U1 («Contamos y ordenamos») que concatena 2 detalles (`phd_demo_mat_u1_a` y `b`).
    await detail.getByRole('button', { name: /U1 · Contamos y ordenamos/ }).click();
    const modal = page.getByRole('dialog', { name: /Detalle de Contamos y ordenamos/ });
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('Contar de dos en dos');
    await expect(modal).toContainText('Ordenar una fila de objetos');
    await expect(modal).toContainText('Respetar los turnos de participación');

    // «Usar como base» crea una unidad borrador en `unit_plannings` y navega a `/planificador/<id>`.
    await modal.getByRole('button', { name: 'Usar como base' }).click();
    await expect(page).toHaveURL(/#\/planificador\/upl_/);
    await expect(page.getByRole('heading', { name: 'Editar unidad' })).toBeVisible();
    await expect(page.getByLabel('Título de la unidad')).toHaveValue('Contamos y ordenamos');
    await expect(page.getByText('Clase 1')).toBeVisible();
    await expect(page.getByText('Clase 2')).toBeVisible();

    const created = backend.rows('DB_MATERIAL', 'unit_plannings').find((u) => u.title === 'Contamos y ordenamos');
    expect(created).toBeTruthy();
    expect(created?.status).toBe('borrador');
    expect(Array.isArray(created?.lessons) ? created.lessons.length : 0).toBe(2);
  });

  test('en móvil 390 px no produce desborde horizontal de la página', async ({ page, login }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login('utp');
    await goTo(page, 'Historial de planificaciones');
    await enVista(page, 'Años anteriores');

    for (const tabName of ['Planificaciones', 'Por mes', 'Qué faltó'] as const) {
      await page.getByRole('tab', { name: tabName }).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `Desborde horizontal en pestaña ${tabName}`).toBeLessThanOrEqual(1);
    }
  });
});
