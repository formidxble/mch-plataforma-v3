/**
 * Conciliación de matrícula anual (V3.1 R3A) contra el backend real simulado: vista previa sin escrituras, decisiones por fila,
 * corte a mitad de lote y reanudación tras recargar, 409 por corrección ajena y celdas vacías. Datos 100 % ficticios.
 */
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { digitoVerificador, runFormato } from '../../apps/web/src/lib/libroPlanillas';
import type { Backend } from './backend';
import { expect, test } from './fixtures';

test.use({ momento: { today: '2026-12-21', activeYear: 2026 } });

const cuerpo = (n: number) => String(5_000_000 + n);
const run = (n: number) => `${cuerpo(n)}${digitoVerificador(cuerpo(n))}`;
const letras = (n: number) => String(n).split('').map((d) => 'abcdefghij'[Number(d)]).join('');
const nombre = (n: number) => `Nombre${letras(n)}`;
const apellido = (n: number) => `Prueba${letras(n)}`;
const CAB = ['N° matrícula', 'Estado', 'RUN', 'Nombres', 'Apellido paterno', 'Apellido materno', 'Nivel 2027', 'Letra', 'Fecha matrícula', 'Fecha ingreso', 'Dirección', 'Alergias'];
const fila = (n: number, x: Record<string, string> = {}) => {
  const base: Record<string, string> = { 'N° matrícula': String(100 + n), Estado: 'Matriculada', RUN: runFormato(run(n)), Nombres: nombre(n), 'Apellido paterno': apellido(n), 'Apellido materno': 'Ficticia', 'Nivel 2027': '1° Básico', Letra: 'A', 'Fecha matrícula': '15/12/2026', ...x };
  return CAB.map((c) => base[c] ?? '');
};
const csv = (rows: string[][]) => ({ name: 'fichas.csv', mimeType: 'text/csv', buffer: Buffer.from(`\uFEFF${[CAB, ...rows].map((r) => r.join(';')).join('\r\n')}`) });
const ficha = (n: number, extra: Record<string, unknown> = {}) => ({ id: `stu_m${n}`, course_id: 'crs_1a', status: 'activo', nombres: nombre(n), apellido_paterno: apellido(n), apellido_materno: 'Ficticia', rut: runFormato(run(n)), rut_norm: run(n), ...extra });
const sinDesborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const enServidor = (b: Backend) => b.rows('DB_CORE', 'enrollments');
const tarjeta = (page: Page, n: number) => page.getByRole('list', { name: 'Filas del archivo' }).getByRole('listitem').filter({ has: page.getByRole('button', { name: new RegExp(`${nombre(n)} ${apellido(n)} `) }) });

async function abrir(page: Page) {
  await page.goto('/#/libro/cargas/matricula-anual');
  await expect(page.getByLabel('Año de la matrícula')).toHaveValue('2027');
}
const subir = (page: Page, rows: string[][]) => page.getByLabel(/Archivos Excel o CSV/).setInputFiles(csv(rows));

test('revisa fila por fila, bloquea dudosas, muestra el 409 y no borra con celdas vacías', async ({ page, login, backend }, info) => {
  backend.seed('DB_CORE', 'students', [ficha(1, { direccion: 'Calle Vieja 1', matricula: { fecha_ingreso: '2019-03-05' } }), ficha(2, { direccion: 'Calle Vieja 2' }), ficha(3)]);
  const antes = JSON.stringify([backend.rows('DB_CORE', 'students'), enServidor(backend)]);
  await login('admin');
  await page.goto('/#/libro/cargas');
  await page.getByLabel('Tengo este archivo').selectOption('matricula-anual');
  await page.getByRole('link', { name: 'Conciliar matrícula' }).click();
  await subir(page, [
    fila(1),
    fila(2, { Dirección: 'Calle Archivo 9' }),
    // Mismo nombre que la ficha 3 y otro RUN: homónimo.
    fila(3, { RUN: runFormato(run(30)) }),
    fila(4, { Estado: 'En proceso', 'N° matrícula': '', 'Fecha matrícula': '', Alergias: 'ClinicoFicticio' }),
  ]);
  await expect(tarjeta(page, 3)).toContainText('Requiere su decisión');
  await expect(page.getByRole('button', { name: 'Aplicar 0 filas' })).toBeDisabled();
  await expect(page.getByText(/1 fila trae datos de salud/)).toBeVisible();
  await expect(page.getByText('ClinicoFicticio')).toHaveCount(0);
  // Leer el archivo no escribió nada.
  expect(JSON.stringify([backend.rows('DB_CORE', 'students'), enServidor(backend)])).toBe(antes);

  await page.getByRole('button', { name: 'Aprobar filas sin observaciones' }).click();
  await expect(page.getByText(/3 filas aprobadas, aún sin aplicar/)).toBeVisible();
  await expect(tarjeta(page, 3)).toContainText('Requiere su decisión');

  // La dirección ya guardada no se cambia sola: la marca la persona.
  await tarjeta(page, 2).getByRole('button').first().click();
  const direccion = tarjeta(page, 2).getByRole('checkbox', { name: /Dirección: Calle Vieja 2 → Calle Archivo 9/ });
  await expect(direccion).not.toBeChecked();
  await direccion.check();
  await tarjeta(page, 2).getByRole('button', { name: 'Aprobar fila' }).click();

  // El homónimo no trae nada elegido y exige confirmación.
  await tarjeta(page, 3).getByRole('button').first().click();
  for (const r of await tarjeta(page, 3).getByRole('radio').all()) await expect(r).not.toBeChecked();
  await tarjeta(page, 3).getByRole('radio', { name: /Es un estudiante nuevo/ }).check();
  await expect(tarjeta(page, 3).getByRole('button', { name: 'Aprobar fila' })).toBeDisabled();
  expect(await sinDesborde(page)).toBe(true);
  await page.screenshot({ path: info.outputPath('detalle.png'), fullPage: true });
  await tarjeta(page, 3).getByLabel(/Revisé las observaciones/).check();
  await tarjeta(page, 3).getByRole('button', { name: 'Aprobar fila' }).click();

  // Otra persona corrige la ficha 2 antes de aplicar.
  const dos = backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_m2')!;
  backend.edit('DB_CORE', 'students', 'stu_m2', { ...dos, direccion: 'Calle Corregida 3' });
  await page.getByRole('button', { name: 'Aplicar 4 filas' }).click();
  await expect(page.getByText(/3 filas aplicadas\. 1 sin aplicar/)).toBeVisible();
  await expect(tarjeta(page, 2)).toContainText('Cambió en la plataforma');
  const stu = (id: string) => backend.rows('DB_CORE', 'students').find((s) => s.id === id)!;
  expect(stu('stu_m2').direccion).toBe('Calle Corregida 3');
  expect(stu('stu_m1')).toMatchObject({ direccion: 'Calle Vieja 1', matricula: { fecha_ingreso: '2019-03-05' } });
  expect(enServidor(backend).map((m) => m.status).sort()).toEqual(['matriculada', 'matriculada', 'pendiente']);

  // Vuelve a compararla: la corrección ajena no queda marcada para reemplazo.
  await tarjeta(page, 2).getByRole('button').first().click();
  await expect(tarjeta(page, 2).getByRole('checkbox', { name: /Dirección: Calle Corregida 3/ })).not.toBeChecked();
  await tarjeta(page, 2).getByLabel(/Revisé las observaciones/).check();
  await tarjeta(page, 2).getByRole('button', { name: 'Aprobar fila' }).click();
  await page.getByRole('button', { name: 'Aplicar 1 fila' }).click();
  await expect(page.getByText('1 fila aplicada.')).toBeVisible();
  expect(stu('stu_m2').direccion).toBe('Calle Corregida 3');
  expect(enServidor(backend)).toHaveLength(4);

  const [bajada] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Descargar reporte CSV' }).click()]);
  const texto = await readFile(await bajada.path(), 'utf8');
  expect(texto.trim().split('\r\n')).toHaveLength(5);
  expect(texto).toContain('Enfermería');
  expect(texto).not.toMatch(/ClinicoFicticio|Nombre[a-j]/);
  expect(await sinDesborde(page)).toBe(true);
});

test('un corte a mitad de lote se reanuda tras recargar, sin altas adicionales, y salir borra el avance', async ({ page, login, backend }) => {
  const N = 55;
  const rows = Array.from({ length: N }, (_, i) => fila(i + 10));
  let lotes = 0;
  await login('admin');
  await page.route('https://e2e.invalid/core', async (route) => {
    const body = route.request().postData() ?? '';
    if (!body.includes('"enrollment.applyBatch"') || ++lotes !== 2) return route.fallback();
    // El segundo lote llega al servidor y la respuesta se pierde.
    backend.handle('API_CORE', body);
    return route.abort();
  });
  await abrir(page);
  await subir(page, rows);
  await page.getByRole('button', { name: 'Aprobar filas sin observaciones' }).click();
  await expect(page.getByText(/55 filas aprobadas/)).toBeVisible();
  // Una fila omitida a mano también se recuerda.
  await tarjeta(page, 10).getByRole('button').first().click();
  await tarjeta(page, 10).getByRole('radio', { name: 'Omitir esta fila' }).check();
  await tarjeta(page, 10).getByRole('button', { name: 'Omitir fila' }).click();
  await page.getByRole('button', { name: 'Aplicar 54 filas' }).click();
  await expect(page.getByText(/Se interrumpió: 50 de 54 confirmadas/)).toBeVisible();
  expect(enServidor(backend)).toHaveLength(54);
  const numeros = enServidor(backend).map((m) => `${m.id}|${m.numero}|${m.rev}`).sort();

  const enLocal = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  for (const x of [run(11), nombre(11), 'stu_', 'enr_']) expect(enLocal).not.toContain(x);

  await page.reload();
  await abrir(page);
  await expect(page.getByText(/Hay una conciliación de 2027 empezada/)).toBeVisible();
  await subir(page, rows);
  await expect(page.getByLabel('Mostrar')).toContainText('Aplicada (54)');
  await expect(page.getByLabel('Mostrar')).toContainText('Omitida (1)');
  await expect(page.getByRole('button', { name: 'Aplicar 0 filas' })).toBeDisabled();
  expect(enServidor(backend).map((m) => `${m.id}|${m.numero}|${m.rev}`).sort()).toEqual(numeros);

  const guardado = () =>
    page.evaluate(
      () =>
        new Promise<number>((ok) => {
          const r = indexedDB.open('mch-plataforma');
          r.onsuccess = () => {
            const c = r.result.transaction('kv').objectStore('kv').count('conciliacion-matricula');
            c.onsuccess = () => (r.result.close(), ok(c.result));
          };
        }),
    );
  expect(await guardado()).toBe(1);
  await page.getByRole('button', { name: /Cerrar sesión|Salir/i }).first().click();
  await expect(page.getByRole('button', { name: 'Ingresar con Google (prueba)' })).toBeVisible();
  await expect.poll(guardado).toBe(0);
});

test('la carga no está disponible sin permiso de importar', async ({ page, login }) => {
  await login('utp');
  await page.goto('/#/libro/cargas/matricula-anual');
  await expect(page.getByText(/Esta carga la hace/)).toBeVisible();
});
