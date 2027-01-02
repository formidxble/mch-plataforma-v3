/**
 * Matrícula de Inspectoría (V3.1 Ronda 2, C1–C6): flujo completo contra el backend real simulado
 * (permisos de Inspectoría, ingreso con búsqueda previa, borrador, formalización con correlativo e idempotencia,
 * asignación de curso y vacantes, conflicto 409 concurrente, retiro/reincorporación, comprobante y cierre de sesión).
 * Datos 100 % ficticios (sin RUT reales).
 */
import type { Page } from '@playwright/test';
import { DOMAIN, idTokenFor, type Backend } from './backend';
import { expect, test } from './fixtures';

const ANIO = 2027;

test.use({ momento: { today: `${ANIO}-03-04`, activeYear: ANIO } });

function seedSecretaria(b: Backend) {
  b.seed('DB_CORE', 'users', [
    { id: 'usr_secretaria', email: `secretaria@${DOMAIN}`, role: 'paradocente', status: 'active', nombres: 'Sofía', apellidos: 'Prueba', assigned_courses: [] },
  ]);
  const crs1a = b.rows('DB_CORE', 'courses').find((c) => c.id === 'crs_1a')!;
  b.edit('DB_CORE', 'courses', 'crs_1a', { ...crs1a, capacity: 2 });
  const stu1 = b.rows('DB_CORE', 'students').find((s) => s.id === 'stu_1')!;
  b.edit('DB_CORE', 'students', 'stu_1', { ...stu1, rut: 'rut-ficticio-e2e-01', rut_norm: 'rutficticioe2e01' });
}

async function entrarSecretaria(page: Page) {
  await page.addInitScript((token) => ((window as unknown as { __e2eToken: string }).__e2eToken = token), idTokenFor(`secretaria@${DOMAIN}`));
  await page.goto('/#/matricula');
  await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
  await expect(page.getByRole('heading', { name: 'Matrícula' })).toBeVisible();
}

test.describe('matrícula de Inspectoría (Ronda 2)', () => {
  test('Secretaría consulta e imprime, pero no modifica', async ({ page, backend }) => {
    seedSecretaria(backend);
    const u = backend.rows('DB_CORE', 'users').find((x) => x.id === 'usr_secretaria')!;
    backend.edit('DB_CORE', 'users', u.id, { ...u, role: 'secretaria' });
    backend.seed('DB_CORE', 'enrollments', [{ id: 'enr_ana', student_id: 'stu_1', anio: ANIO, numero: `${ANIO}-001`, nivel: '1° Básico', course_id: 'crs_1a', status: 'matriculada', fecha_matricula: '2026-12-15', movimientos: [] }]);
    await entrarSecretaria(page);
    await expect(page.getByText('1 estudiante', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nuevo ingreso' })).toHaveCount(0);
    await page.locator('.sec-lista').getByRole('button').first().click();
    await expect(page.locator('.sec-cabecera')).toContainText(`N° ${ANIO}-001`);
    await expect(page.getByLabel('Dirección').first()).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Guardar corrección' })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Movimientos' }).click();
    for (const name of ['Asignar o cambiar curso', /Retirar/, /Anular/]) await expect(page.getByRole('button', { name })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Documentos' }).click();
    await expect(page.getByRole('button', { name: 'Imprimir o guardar como PDF' })).toBeVisible();
  });

  test('flujo completo: permisos, alta, formalización, asignación, vacantes, 409, retiro, reincorporación, comprobante y logout', async ({ page, backend }) => {
    seedSecretaria(backend);
    await entrarSecretaria(page);

    // 1. Inspectoría ve Matrícula y NO ve Importar planillas ni Casos.
    await expect(page.getByRole('link', { name: 'Importar planillas' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Casos/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Nuevo ingreso' })).toBeVisible();

    // 2. Ingreso individual: búsqueda previa obligatoria + borrador + formalización.
    await page.getByRole('button', { name: 'Nuevo ingreso' }).click();
    await page.getByLabel('Nombre o RUN a ingresar').fill('IPE-2027-E2E-02');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page.getByText('Nadie coincide con')).toBeVisible();
    await page.getByRole('button', { name: 'No está: crear estudiante nuevo' }).click();

    await page.getByLabel('Nombres').fill('Diego Ficticio');
    await page.getByLabel('Apellido paterno').fill('Ejemplo');
    await page.getByLabel('Apellido materno').fill('Prueba');
    await page.getByLabel('Nivel').selectOption('1° Básico');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();

    await expect(page.getByText('Borrador', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Diego Ficticio Ejemplo Prueba/ })).toBeVisible();

    // Formalizar (sin letra primero) -> asigna correlativo automático 2027-001.
    await page.getByRole('button', { name: 'Formalizar matrícula' }).click();
    await expect(page.getByText(`N° ${ANIO}-001`)).toBeVisible();
    await expect(page.getByText('Sin letra', { exact: true })).toBeVisible();

    // 3. Asignar curso en Movimientos y verificar vacantes.
    await page.getByRole('tab', { name: 'Movimientos' }).click();
    await page.getByRole('button', { name: 'Asignar o cambiar curso' }).click();
    const dlgAsig = page.getByRole('dialog');
    await dlgAsig.getByLabel('Curso').selectOption('crs_1a');
    await dlgAsig.getByRole('button', { name: 'Asignar o cambiar curso' }).click();
    await expect(page.locator('.sec-cabecera').getByText('1° Básico A')).toBeVisible();

    // 4. Comprobante imprimible (permiso core.enrollment_export) sin datos clínicos.
    await page.getByRole('tab', { name: 'Documentos' }).click();
    await expect(page.getByRole('button', { name: 'Imprimir o guardar como PDF' })).toBeVisible();
    await expect(page.locator('.sec-doc').getByText(`N° ${ANIO}-001`)).toBeVisible();

    // 5. Conflicto 409 concurrente al guardar corrección de ficha.
    await page.getByRole('tab', { name: 'Ficha' }).click();
    const stu = backend.rows('DB_CORE', 'students').find((s) => s.rut === 'IPE-2027-E2E-02')!;
    backend.edit('DB_CORE', 'students', stu.id, { ...stu, comuna: 'Concepción' });
    await page.getByLabel('Dirección').first().fill('Calle Ficticia 456');
    await page.getByRole('button', { name: 'Guardar corrección' }).click();
    await expect(page.getByRole('alert')).toContainText(/modificad|actualice|choca/i);
    await page.getByRole('button', { name: 'Recargar estado del servidor y comparar' }).click();
    await expect(page.getByText('Concepción').first()).toBeVisible();
    await page.getByRole('button', { name: 'Conservar mis cambios y revisar' }).click();
    await page.getByRole('button', { name: 'Guardar corrección' }).click();
    await expect.poll(() => backend.rows('DB_CORE', 'students').find((s) => s.id === stu.id)?.direccion).toBe('Calle Ficticia 456');
    expect(backend.rows('DB_CORE', 'students').find((s) => s.id === stu.id)?.comuna).toBe('Concepción');

    // 6. Retiro de matrícula y reincorporación.
    await page.getByRole('tab', { name: 'Movimientos' }).click();
    await page.getByRole('button', { name: 'Retirar o trasladar' }).click();
    const dlgRet = page.getByRole('dialog');
    await expect(dlgRet.getByText(/baja de la matrícula/i)).toBeVisible();
    await dlgRet.getByLabel(/Motivo/).fill('Cambio de ciudad ficticio');
    await dlgRet.getByRole('button', { name: 'Retirar o trasladar' }).click();
    await expect(page.locator('.sec-cabecera').getByText('Retirada')).toBeVisible();

    await page.getByRole('button', { name: 'Reincorporar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Reincorporar' }).click();
    await expect(page.locator('.sec-cabecera').getByText('Matriculada')).toBeVisible();
    await expect(page.locator('.sec-cabecera').getByText(`N° ${ANIO}-001`)).toBeVisible();

    // 7. Volver al panel y verificar vacantes (2 - 1 matriculada en crs_1a = 1 vacante).
    await page.getByRole('button', { name: 'Volver al panel' }).click();
    await expect(page.getByText('1 vacantes')).toBeVisible();

    // 8. Cierre de sesión limpia sessionStorage.
    await page.getByRole('button', { name: /Cerrar sesión|Salir/i }).click();
    await expect.poll(() => page.evaluate(() => sessionStorage.length)).toBe(0);
  });

  test('docente no ve Matrícula y el servidor rechaza enrollment.list con FORBIDDEN', async ({ page, backend, login }) => {
    seedSecretaria(backend);
    await login('docente');
    await expect(page.getByRole('link', { name: 'Matrícula' })).toHaveCount(0);

    const tokenRes = backend.handle('API_CORE', JSON.stringify({ action: 'auth.loginGoogle', payload: { idToken: idTokenFor(`docente@${DOMAIN}`) } })) as { ok: true; data: { token: string } };
    const denied = backend.handle('API_CORE', JSON.stringify({ action: 'enrollment.list', token: tokenRes.data.token, payload: { anio: ANIO } })) as { ok: false; error: { code: string } };
    expect(denied.ok).toBe(false);
    expect(denied.error.code).toBe('FORBIDDEN');
  });
});
