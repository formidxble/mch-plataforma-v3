/** Cambio de paralelo con dos docentes conectados a la vez (V3.1 Ronda 3B). Datos 100 % ficticios. */
import type { Page } from '@playwright/test';
import { signJwt } from '../../backends/shared/jwt_auth';
import { sesion } from '../unit/apoyo';
import { TEST_SECRET } from '../unit/simulator';
import type { Backend } from './backend';
import { conectar, expect, ingresar, test } from './fixtures';

const ANIO = 2027;
const HOY = `${ANIO}-05-10`;
test.use({ momento: { today: HOY, activeYear: ANIO } });

/** Una acción de Inspectoría en el servidor real (su pantalla se prueba en `matricula-secretaria.spec.ts`). */
function secretaria(b: Backend, accion: string, extra: Record<string, unknown>) {
  const token = signJwt(sesion('usr_secretaria', 'paradocente'), { secret: TEST_SECRET, hmac: b.env.hmac, nowMs: b.env.clock.now() });
  const student = b.rows('DB_CORE', 'students').find((s) => s.id === 'stu_1')!;
  const previa = b.rows('DB_CORE', 'enrollments').find((m) => m.student_id === 'stu_1');
  const payload = { requestId: `e2e-nomina-${accion}`, anio: ANIO, accion, student_id: 'stu_1', expectedRev: previa?.rev ?? 0, expectedStudentRev: student.rev, ...(previa ? { id: previa.id } : {}), ...extra };
  const res = b.handle('API_CORE', JSON.stringify({ action: 'enrollment.save', token, payload }));
  expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
}

async function registrar(page: Page, buscar: string, texto: string) {
  await page.getByRole('main').getByRole('button', { name: 'Nuevo registro' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nuevo registro' });
  await dialog.getByLabel('Tipo', { exact: true }).selectOption('anotacion_pos');
  if (buscar) {
    await dialog.getByLabel('Buscar estudiante').fill(buscar);
    await dialog.getByRole('button', { name: /Ficticia Uno Ana/ }).click();
  }
  await dialog.getByLabel('Detalle').fill(texto);
  return dialog;
}

const sinDesborde = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test('cambio de paralelo: el docente anterior pierde al estudiante y el nuevo lo ve una sola vez', async ({ page, browser, backend, login }) => {
  backend.seed('DB_CORE', 'courses', [{ id: 'crs_1b', name: '1° Básico B', ciclo: 'Primer ciclo', orden: 1.5, status: 'activo', anio: ANIO, profesor_jefe_id: 'usr_docente_b' }]);
  backend.seed('DB_CORE', 'users', [{ id: 'usr_docente_b', email: 'docente_b@example.cl', role: 'docente', status: 'active', nombres: 'Benita', apellidos: 'Prueba', assigned_courses: ['crs_1b'] }]);
  secretaria(backend, 'formalizar', { nivel: '1° Básico', course_id: 'crs_1a', fecha: `${ANIO}-03-01` });

  const contexto = await browser.newContext();
  const otra = await contexto.newPage();
  await otra.clock.setFixedTime(Date.parse(`${HOY}T10:00:00-03:00`));
  await conectar(otra, backend);
  await login('docente');
  await ingresar(otra, 'docente_b');

  // Antes: Ana está en 1° A y su docente le deja un registro.
  await page.goto('/#/cursos/crs_1a');
  await expect(page.getByText(/^2 estudiantes/)).toBeVisible();
  await otra.goto('/#/cursos/crs_1b');
  await expect(otra.getByText(/^0 estudiantes/)).toBeVisible();
  const primero = await registrar(page, 'ana', 'Registro en el curso de origen.');
  await primero.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(primero).toHaveCount(0);
  await expect.poll(() => backend.rows('DB_LIBRO', 'student_events').length).toBe(1);

  // Inspectoría la cambia mientras el docente de 1° A tiene otro registro a medio escribir: el servidor no lo acepta.
  const tarde = await registrar(page, 'ana', 'Registro posterior al cambio.');
  secretaria(backend, 'asignar', { course_id: 'crs_1b', motivo: 'Cambio de paralelo ficticio' });
  await tarde.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText(/ya no está en uno de sus cursos/).first()).toBeVisible();
  expect(backend.rows('DB_LIBRO', 'student_events')).toHaveLength(1);

  // Al volver a entrar, el docente anterior ya no la tiene, ni en la lista ni por enlace directo.
  await page.reload();
  await expect(page.getByText(/^1 estudiantes/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ficticia Uno Ana' })).toHaveCount(0);
  await sinDesborde(page);
  await page.goto('/#/estudiantes/stu_1');
  await expect(page.getByText('No se encontró el estudiante o no está en sus cursos.')).toBeVisible();

  // El nuevo la ve una sola vez y registra en su curso; lo anterior no se traslada.
  await otra.reload();
  await expect(otra.getByText(/^1 estudiantes/)).toBeVisible();
  await expect(otra.getByRole('table').getByRole('link', { name: 'Ficticia Uno Ana' })).toHaveCount(1);
  await sinDesborde(otra);
  await otra.goto('/#/estudiantes/stu_1?ver=registros');
  await expect(otra.getByRole('heading', { name: 'Ficticia Uno Ana' })).toBeVisible();
  await expect(otra.getByText('Registro en el curso de origen.')).toHaveCount(0);
  const nuevo = await registrar(otra, '', 'Registro en el curso nuevo.');
  await nuevo.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(nuevo).toHaveCount(0);
  await expect.poll(() => backend.rows('DB_LIBRO', 'student_events').map((e) => e.course_id).sort()).toEqual(['crs_1a', 'crs_1b']);
  await contexto.close();
});

test('quien está matriculado sin letra no aparece en las listas, pero UTP puede ubicarlo', async ({ page, backend, login }) => {
  const s = backend.rows('DB_CORE', 'students').find((x) => x.id === 'stu_2')!;
  backend.edit('DB_CORE', 'students', 'stu_2', { ...s, course_id: '' });
  backend.seed('DB_CORE', 'students', [{ id: 'stu_pre', course_id: '', status: 'prematricula', nombres: 'Futura', apellido_paterno: 'Ficticia' }]);
  await login('utp');
  await page.goto('/#/estudiantes');
  await expect(page.getByText('2 en la matrícula')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Egresados y retirados' }).check();
  await expect(page.getByRole('link', { name: /Ficticio Dos Bruno/ })).toContainText('Sin curso');
  await expect(page.getByRole('link', { name: /Futura/ })).toHaveCount(0);
  await sinDesborde(page);
});
