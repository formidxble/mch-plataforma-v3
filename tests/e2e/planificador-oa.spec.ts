import { expect, test } from './fixtures';

/** Reutilizar los OA al planificar: programa, años anteriores, DIA, material y cronograma (docs/13). */
test.describe('planificar con los OA del catálogo, el historial y el DIA', () => {
  test('docente arma una unidad con los OA del año anterior y del DIA', async ({ page, login, backend }) => {
    await login('docente');
    await page.goto('#/planificador');
    await page.getByRole('button', { name: 'Nueva unidad' }).click();
    await page.getByLabel('Título de la unidad').fill('Contar y ordenar');
    await page.getByLabel('Curso', { exact: true }).selectOption('1b');
    await page.getByLabel('Asignatura', { exact: true }).selectOption('matematica');
    await page.getByLabel('Unidad', { exact: true }).selectOption('1');
    const reusar = page.getByRole('group', { name: 'Reutilizar OA' });
    await expect(reusar.getByRole('button', { name: /del programa \(\d+\)/ })).toBeVisible();
    await reusar.getByRole('button', { name: 'planificados en 2026 (2)' }).click();
    await expect(page.getByRole('heading', { name: 'Objetivos de Aprendizaje (2)' })).toBeVisible();
    await expect(reusar.getByRole('button', { name: 'planificados en 2026 ✓' })).toBeDisabled();
    const oas = page.getByRole('group', { name: 'Objetivos de Aprendizaje' });
    await expect(oas.getByText('Planificado en 2026: Unidad 1').first()).toBeVisible();

    // El objetivo de la clase sale de un OA elegido y queda guardado.
    await page.getByRole('button', { name: '+ Clase' }).click();
    await page.getByLabel('Tomar el objetivo de un OA').selectOption('oa_1b_matematica_1');
    await expect(page.getByLabel('Objetivo', { exact: true })).toHaveValue(/^OA 1 · /);
    await page.getByRole('button', { name: 'Guardar planificación' }).click();
    await expect(page.getByText('Planificación guardada.')).toBeVisible();
    const saved = backend.rows('DB_MATERIAL', 'unit_plannings').find((r) => r.title === 'Contar y ordenar')!;
    expect(saved.oas).toEqual(['oa_1b_matematica_1', 'oa_1b_matematica_2']);
    expect((saved.lessons as { objetivo: string }[])[0]!.objetivo).toMatch(/^OA 1 · /);
  });

  test('muestra el logro DIA, filtra los más bajos y propone reforzar la base del curso anterior', async ({ page, login }) => {
    await login('docente');
    await page.goto('#/planificador');
    await page.getByRole('button', { name: 'Nueva unidad' }).click();
    await page.getByLabel('Curso', { exact: true }).selectOption('4b');
    await page.getByLabel('Asignatura', { exact: true }).selectOption('matematica');
    const oas = page.getByRole('group', { name: 'Objetivos de Aprendizaje' });
    // (30 × 20 + 45 × 10) / 30 estudiantes.
    await expect(oas.getByText('DIA 35 %')).toBeVisible();
    await expect(oas.getByText('DIA 45 % (señal débil)')).toBeVisible();
    await page.getByLabel(/Solo los de menor logro en el DIA/).check();
    await expect(oas.getByRole('checkbox')).toHaveCount(2);

    await page.getByLabel('Curso', { exact: true }).selectOption('5b');
    await page.getByLabel('Asignatura', { exact: true }).selectOption('matematica');
    await page.getByText(/Base del curso anterior por reforzar \(2 OA/).click();
    await page.getByRole('checkbox', { name: /^4° Básico, OA 1:/ }).check();
    // El OA de otro curso queda en la lista con su procedencia y se puede quitar.
    await expect(oas.getByText('4° Básico · Matemática:')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Objetivos de Aprendizaje (1)' })).toBeVisible();
  });

  test('integra los estándares SIMCE: buscar OA, niveles, evaluación y sugerencia para guías', async ({ page, login, backend }) => {
    await login('docente');
    await page.goto('#/planificador');
    await page.getByRole('button', { name: 'Nueva unidad' }).click();
    await page.getByLabel('Título de la unidad').fill('Números hasta 100');
    await page.getByLabel('Curso', { exact: true }).selectOption('1b');
    await page.getByLabel('Asignatura', { exact: true }).selectOption('matematica');
    await page.getByLabel('Buscar OA por estándar SIMCE').selectOption('sim_m4-num-01');
    const oas = page.getByRole('group', { name: 'Objetivos de Aprendizaje' });
    await expect(oas.getByRole('checkbox')).toHaveCount(6);
    await oas.getByRole('checkbox', { name: /^OA 1:/ }).check();
    await expect(oas.getByText('Sugerencia para guías:')).toHaveCount(1);
    const est = page.getByRole('group', { name: 'Estándares SIMCE de la unidad' });
    await est.getByText('M4-NUM-01').click();
    await expect(est.getByText('Adecuado', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '+ Clase' }).click();
    await page.getByLabel('Tomar la evaluación de un estándar SIMCE').selectOption('sim_m4-num-01|adecuado');
    await page.getByLabel('Tomar una sugerencia para guías').selectOption('oa_1b_matematica_1');
    await page.getByRole('button', { name: 'Guardar planificación' }).click();
    await expect(page.getByText('Planificación guardada.')).toBeVisible();
    const saved = backend.rows('DB_MATERIAL', 'unit_plannings').find((r) => r.title === 'Números hasta 100')!;
    expect(saved.standards_simce).toEqual(['sim_m4-num-01']);
    const clase = (saved.lessons as { evaluacion: string; actividades: string }[])[0]!;
    expect(clase.evaluacion).toMatch(/^M4-NUM-01, nivel Adecuado: /);
    expect(clase.actividades).toContain('Conteo hasta 100');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });

  test('desde Cobertura se abre una unidad con su curso y sus OA', async ({ page, login }) => {
    await login('docente');
    await page.goto('#/cobertura');
    await page.getByLabel('Mayor brecha primero').check();
    await page.getByRole('button', { name: /^1° Básico · Matemática · Unidad 1 ·/ }).click();
    await page.getByRole('button', { name: 'Planificar 1° Básico · Matemática Unidad 1' }).click();
    await expect(page.getByLabel('Título de la unidad')).toHaveValue('Matemática · Unidad 1');
    await expect(page.getByLabel('Curso', { exact: true })).toHaveValue('1b');
    await expect(page.getByRole('heading', { name: /Objetivos de Aprendizaje \([1-9]\d*\)/ })).toBeVisible();
  });

  test('el cronograma anual trae los meses del año anterior y se revisan antes de guardar', async ({ page, login, backend }) => {
    await login('docente');
    await page.goto('#/cronograma');
    await page.getByRole('group', { name: 'Año' }).getByRole('button', { name: '2027' }).click();
    await page.getByRole('combobox', { name: 'Curso' }).selectOption('1b');
    await page.getByRole('combobox', { name: 'Asignatura' }).selectOption('matematica');
    await page.getByRole('button', { name: 'Traer meses de 2026' }).click();
    await expect(page.getByText(/Se propusieron meses para \d+ unidad/)).toBeVisible();
    await expect(page.locator('.mt-cro-mes button[aria-pressed=true]').first()).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'unit_plannings').some((r) => r.anio === 2027)).toBe(false);
    await page.getByRole('button', { name: 'Guardar cronograma' }).click();
    await expect(page.getByText('Cronograma guardado.')).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'unit_plannings').some((r) => r.anio === 2027 && (r.meses as number[]).length > 0)).toBe(true);
  });

  test('en 390 px el selector de OA no desborda la página', async ({ page, login }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login('docente');
    await page.goto('#/planificador/upl_fracciones');
    await expect(page.getByRole('group', { name: 'Objetivos de Aprendizaje' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
