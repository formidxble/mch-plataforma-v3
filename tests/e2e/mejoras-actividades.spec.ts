/** Interfaz «línea marina» · Actividades: mover sin arrastrar, alternativas de espacio y corregir en contexto. */
import { expect, goTo, test } from './fixtures';

const HOY = '2026-05-06';
test.use({ momento: { today: HOY, activeYear: 2026 } });

const lunes = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  const n = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + (n > 5 ? 8 - n : 1 - n));
  return d.toISOString().slice(0, 10);
};
const mas = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

test('Semana: Mover elige día y hora, y conserva sección y visibilidad', async ({ page, login, backend }) => {
  const l = lunes(HOY);
  backend.seed('DB_GESTION', 'calendar_events', [{ id: 'cal_t', title: 'Taller de prueba', date: mas(l, 2), time: '09:00', section: 'UTP', monthly: true, web: false, detail_lines: [] }]);
  await login('utp');
  await goTo(page, 'Semana');
  await page.getByRole('button', { name: 'Taller de prueba' }).first().click();
  await page.getByRole('dialog', { name: 'Editar evento' }).getByRole('button', { name: 'Mover…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Mover actividad' });
  await expect(dlg.getByRole('button', { name: 'Mover', exact: true })).toBeDisabled();
  await dlg.getByRole('button', { name: /^Jue/ }).click();
  await expect(dlg.getByRole('status')).toContainText('Solo esta fecha');
  await dlg.getByRole('button', { name: 'Mover', exact: true }).click();
  await expect.poll(() => backend.rows('DB_GESTION', 'calendar_events').find((e) => e.id === 'cal_t')).toMatchObject({ date: mas(l, 3), time: '09:00', section: 'UTP', monthly: true });
});

test('Horarios: mover un bloque muestra el alcance anual y los cruces', async ({ page, login, backend }) => {
  backend.seed('DB_GESTION', 'schedule_blocks', [
    { id: 'blk_a', user_id: 'usr_docente', course_id: 'crs_1a', day: 1, start: '08:00', end: '08:45', type: 'clase', subject: 'Lenguaje' },
    { id: 'blk_b', user_id: 'usr_docente', course_id: 'crs_2a', day: 2, start: '08:00', end: '08:45', type: 'clase', subject: 'Historia' },
  ]);
  await login('utp');
  await goTo(page, 'Horarios');
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  await page.getByRole('button', { name: /Lenguaje/ }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Editar bloque' });
  await expect(dlg).toContainText('El cambio rige todas las semanas del año');
  await dlg.getByLabel('Día de destino').selectOption('2');
  await expect(dlg.getByRole('group', { name: 'Mover a' })).toContainText(/Cruces:/);
  await dlg.getByLabel('Bloque de destino').selectOption('M3');
  await expect(dlg.getByRole('group', { name: 'Mover a' })).toContainText('todo el año. Sin cruces.');
  await dlg.getByRole('group', { name: 'Mover a' }).getByRole('button', { name: 'Mover' }).click();
  await expect.poll(() => backend.rows('DB_GESTION', 'schedule_blocks').find((b) => b.id === 'blk_a')).toMatchObject({ day: 2, start: '09:45', end: '10:30' });
});

test('Revisión de datos: corrige en el lugar, en el campo que falta, y sigue con el siguiente', async ({ page, login, backend }) => {
  const curso = backend.rows('DB_CORE', 'courses').find((c) => c.id === 'crs_1a')!;
  backend.seed('DB_CORE', 'courses', [{ ...curso, id: 'crs_x', name: '7° Básico X', ciclo: '' }, { ...curso, id: 'crs_y', name: '8° Básico Y', ciclo: '' }]);
  await login('admin');
  await goTo(page, 'Datos y nóminas');
  await page.getByRole('button', { name: /^Cursos/ }).click();
  const fila = (t: string) => page.locator('.rev-l li').filter({ hasText: t });
  await fila('7° Básico X: sin ciclo').getByRole('button', { name: 'Corregir' }).click();
  const dlg = page.getByRole('dialog', { name: 'Editar curso' });
  await expect(dlg.getByLabel('Ciclo')).toBeFocused();
  await dlg.getByLabel('Ciclo').selectOption('Segundo-Ciclo');
  await dlg.getByRole('button', { name: 'Guardar' }).click();
  await expect(fila('7° Básico X: sin ciclo')).toHaveCount(0);
  await expect(page.locator('.rev-l li button:focus')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Cursos/ })).toHaveAttribute('aria-pressed', 'true');
});
