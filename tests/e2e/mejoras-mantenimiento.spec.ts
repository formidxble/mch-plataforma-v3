import { expect, goTo, test } from './fixtures';
import type { Backend } from './backend';

/** Mejoras de Mantenimiento: casos del resumen, un bloque en tres vistas, copias, excepciones y entrega. Datos ficticios. */
const sesion = (backend: Backend, id: string) => backend.rows('DB_CORE', 'staffing_sessions').find((x) => x.id === id) as unknown as { dia: number; p: number };
const cfg = (backend: Backend) => backend.rows('DB_CORE', 'staffing_config').find((c) => c.id === 'stc_2027') as unknown as { jornadas?: { nombre: string; periodos: string[][] }[]; actividades?: { titulo: string; docentes: string[]; destino: string }[] };

test('dos choques son dos casos; el bloque se sigue por curso, docente y sala, y el hueco se comprueba al elegir', async ({ page, login, backend }) => {
  backend.seed('DB_CORE', 'staffing_sessions', [
    { id: 'sts_len', anio: 2027, unidad: 'A:sta_len_a', dia: 0, p: 0, len: 1, fijo: false },
    { id: 'sts_ori', anio: 2027, unidad: 'A:sta_ori_a', dia: 0, p: 0, len: 1, fijo: false },
  ]);
  await login('utp');
  await page.goto('./#/mantenimiento/resumen');
  await page.getByRole('button', { name: /^2 ?choques de horario/ }).click();
  const casos = page.getByRole('region', { name: 'Casos por resolver' });
  await expect(casos.getByRole('heading', { name: 'Choques de horario 2027 (2)' })).toBeVisible();
  await expect(casos.getByRole('listitem')).toHaveCount(2);
  await casos.getByRole('button', { name: /Orientación/ }).click();

  const tabla = page.getByRole('table', { name: 'Horario de 1° Medio A' });
  await expect(tabla.locator('td.is-foco')).toHaveCount(1);
  await tabla.getByRole('button', { name: /^Orientación/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Orientación' });
  await expect(dlg).toContainText('1° Medio A ya tiene Lenguaje a esa hora.');
  await dlg.getByRole('button', { name: 'Ver Ana María Prueba Ejemplo' }).click();
  await expect(page.getByRole('heading', { name: 'Horario del docente' })).toBeVisible();
  await expect(page.locator('td.is-foco')).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: 'Lunes 08:00–08:45' })).toBeVisible();
  await page.getByRole('button', { name: 'Curso: 1° Medio A' }).click();
  await expect(tabla.locator('td.is-foco')).toHaveCount(1);

  // Otra persona ocupa el hueco mientras se elige: no se mueve y se explica.
  await tabla.getByRole('button', { name: /^Orientación/ }).click();
  const huecos = dlg.getByRole('region', { name: 'Huecos compatibles' });
  const primero = huecos.getByRole('button').first();
  const texto = (await primero.innerText()).trim();
  backend.seed('DB_CORE', 'staffing_sessions', Array.from({ length: 2 }, (_, k) => ({ id: `sts_x${k}`, anio: 2027, unidad: 'A:sta_mat', dia: 0, p: k + 1, len: 1, fijo: false })));
  await primero.click();
  await expect(dlg.getByRole('alert')).toContainText(`${texto} ya no está libre`);
  expect(sesion(backend, 'sts_ori')).toMatchObject({ dia: 0, p: 0 });
  await huecos.getByRole('button').first().click();
  await expect(page.getByText(/^Bloque movido a /)).toBeVisible();
  expect(sesion(backend, 'sts_ori')).not.toMatchObject({ dia: 0, p: 0 });
});

test('ocupación: la sala completa lo dice con texto y ofrece la siguiente hora libre', async ({ page, login, backend }) => {
  const c = backend.rows('DB_CORE', 'staffing_config')[0]!;
  const { rev: _rev, id, ...data } = c;
  backend.edit('DB_CORE', 'staffing_config', id, { ...data, cursos: (c.cursos as Record<string, unknown>[]).map((x, i) => ({ ...x, sala: `s${i + 1}` })) });
  backend.seed('DB_CORE', 'staffing_sessions', [{ id: 'sts_len', anio: 2027, unidad: 'A:sta_len_a', dia: 0, p: 0, len: 2, fijo: false }]);
  await login('utp');
  await page.goto('./#/mantenimiento/ocupacion');
  await page.getByRole('button', { name: /1° Medio A.*Lenguaje/ }).focus();
  await page.keyboard.press('Enter');
  const dlg = page.getByRole('dialog', { name: 'Lenguaje' });
  await expect(dlg).toContainText(/Sala 1: 1 de 1 curso a esta hora · capacidad completa · siguiente hora libre: Lunes \d\d:\d\d/);
});

test('jornada duplicada: no se confirma con bloques que se pisan y la original no cambia', async ({ page, login, backend }) => {
  await login('utp');
  await page.goto('./#/mantenimiento/cursos');
  await page.getByRole('tab', { name: 'Bloques de horas' }).click();
  await page.getByRole('button', { name: /^Duplicar jornada Jornada mañana/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Duplicar jornada · 2027' });
  const bloques = dlg.getByLabel('Un bloque por línea (inicio-fin)');
  await dlg.getByLabel('Nombre de la copia').fill('Mañana corta');
  await bloques.fill('08:00-08:45\n08:30-09:15');
  await expect(dlg.getByRole('alert')).toContainText('El bloque 1 (08:00–08:45) se pisa con el 2 (08:30–09:15).');
  await expect(dlg.getByRole('button', { name: 'Crear jornada' })).toBeDisabled();
  await bloques.fill('08:00-08:45\n08:45-09:30');
  await dlg.getByRole('button', { name: 'Crear jornada' }).click();
  await expect(page.getByRole('region', { name: 'Mañana corta' })).toContainText('2 bloques');
  await expect.poll(() => cfg(backend).jornadas?.map((j) => [j.nombre.startsWith('Jornada mañana'), j.periodos.length]).filter(([m]) => m)).toEqual([[true, 8]]);
});

test('no lectivas: el grupo se reutiliza sin tocar la actividad original', async ({ page, login, backend }) => {
  await login('utp');
  await page.goto('./#/mantenimiento/no-lectivas');
  await page.getByRole('button', { name: 'Nueva actividad' }).click();
  const nueva = page.getByRole('dialog');
  await nueva.getByLabel('Nombre').fill('Reunión de ciclo');
  await nueva.getByLabel('Martes').check();
  await nueva.getByLabel('Desde').fill('16:00');
  await nueva.getByLabel('Hasta').fill('17:00');
  await nueva.getByLabel('Participan').selectOption('lista');
  await nueva.getByLabel('Ana María Prueba Ejemplo').check();
  await expect(nueva.getByText('Integrantes: 1 persona')).toBeVisible();
  await nueva.getByRole('button', { name: 'Guardar' }).click();
  await page.getByRole('button', { name: 'Usar Reunión de ciclo como modelo' }).click();
  // Idéntica a la original no se guarda; con otro grupo, sí.
  await expect(nueva.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  await nueva.getByLabel('Nombre').fill('Reunión ampliada');
  await nueva.getByLabel('Bruno Ejemplo Soto').check();
  await expect(nueva.getByText('Integrantes: 2 personas')).toBeVisible();
  await nueva.getByRole('button', { name: 'Guardar' }).click();
  await expect.poll(() => cfg(backend).actividades?.map((a) => [a.titulo, a.docentes])).toEqual([
    ['Reunión de ciclo', ['stt_ana']],
    ['Reunión ampliada', ['stt_ana', 'stt_bruno']],
  ]);
});

test('FET abre con las excepciones y restablecer una no altera a los demás', async ({ page, login, backend }) => {
  for (const [id, n] of [['stt_ana', 1], ['stt_bruno', 2]] as const) {
    const { rev: _r, id: _i, ...t } = backend.rows('DB_CORE', 'staffing_teachers').find((x) => x.id === id)!;
    backend.edit('DB_CORE', 'staffing_teachers', id, { ...t, fet: { dias_max: null, bloques_dia: null, ventanas: n } });
  }
  await login('utp');
  await page.goto('./#/mantenimiento/fet');
  await expect(page.getByRole('button', { name: 'Solo excepciones (2)' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Restablecer la regla general de Ana María Prueba Ejemplo' }).click();
  await expect(page.getByLabel('Ventanas máx. por semana de Ana María Prueba Ejemplo')).toHaveCount(0);
  await expect(page.getByLabel('Ventanas máx. por semana de Bruno Ejemplo Soto')).toHaveValue('2');
  await expect(page.getByText('1 docente sigue la regla general.')).toBeVisible();
  const fet = (id: string) => (backend.rows('DB_CORE', 'staffing_teachers').find((t) => t.id === id)!.fet as { ventanas: number | null }).ventanas;
  await expect.poll(() => [fet('stt_ana'), fet('stt_bruno')]).toEqual([null, 2]);
});

test('entrega: las personas elegidas valen para el documento y la planilla, con lo que falta revisar', async ({ page, login }) => {
  await login('utp');
  await page.goto('./#/mantenimiento/entrega');
  await page.getByText('Personas: todas (2)').click();
  await page.getByRole('checkbox', { name: 'Bruno Ejemplo Soto' }).check();
  await expect(page.getByRole('button', { name: 'Imprimir elegidas (1)' })).toBeVisible();
  await expect(page.getByText('Revisar 1 ficha antes de imprimir')).toBeVisible();
  await page.getByRole('tab', { name: 'Planilla consolidada' }).click();
  await expect(page.getByRole('button', { name: 'Bruno Ejemplo Soto' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ana María Prueba Ejemplo' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Documento por docente' }).click();
  await expect(page.getByRole('article', { name: 'Entrega de carga de Bruno Ejemplo Soto' })).toBeVisible();
});

test('asignación: el saldo se anticipa y una franja repetida se avisa en el campo', async ({ page, login, backend }) => {
  backend.seed('DB_CORE', 'staffing_assignments', [{ id: 'sta_ele', anio: 2027, docente_id: '', asignatura: 'ele', tipo: 'SR', horas: 6, cursos: ['1MA'], franja: 'Electivo 1', nombre: 'Teatro' }]);
  await login('utp');
  await page.goto('./#/mantenimiento/asignacion');
  await page.getByRole('button', { name: 'Nueva asignación' }).click();
  const dlg = page.getByRole('dialog', { name: 'Nueva asignación' });
  await dlg.getByLabel('Docente').selectOption('stt_ana');
  await dlg.getByLabel('Horas', { exact: true }).fill('3');
  const saldo = dlg.getByRole('status');
  const [antes, despues] = (await saldo.innerText()).match(/(\d+) h\s*→\s*(\d+) h/)!.slice(1).map(Number);
  expect(antes! - despues!).toBe(3);
  await dlg.getByLabel(/^Franja/).fill('electivo  1');
  await expect(dlg.getByText('Ya existe «Electivo 1».')).toBeVisible();
  await dlg.getByRole('button', { name: 'Usar esa franja' }).click();
  await expect(dlg.getByLabel(/^Franja/)).toHaveValue('Electivo 1');
});

test('el menú de Mantenimiento se puede contraer', async ({ page, login, isMobile }) => {
  test.skip(!!isMobile || (page.viewportSize()?.width ?? 0) < 800, 'En el celular el menú es un panel que se abre y se cierra.');
  await login('utp');
  await goTo(page, 'Docentes y carga');
  await page.getByRole('button', { name: 'Contraer panel lateral' }).click();
  await expect(page.locator('.shell')).toHaveClass(/collapsed/);
  await expect(page.getByRole('heading', { name: 'Docentes y carga' })).toBeVisible();
});
