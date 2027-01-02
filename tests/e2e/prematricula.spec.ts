/**
 * Prematrícula familiar y convivencia 2027–2028 (V3.2, docs/15g) contra el backend real simulado, en escritorio y a 390 px.
 * Datos 100 % ficticios.
 */
import type { Page } from '@playwright/test';
import { DOMAIN, idTokenFor, type Backend } from './backend';
import { expect, test } from './fixtures';

const ACTIVO = 2027;
const ANIO = 2028;
const DIA = 86_400_000;

test.use({ momento: { today: `${ACTIVO}-11-03`, activeYear: ACTIVO } });

const habilitar = (b: Backend) => b.env.props.set('PREMATRICULA_FAMILIAR_ANIO', String(ANIO));
const post = (b: Backend, action: string, payload: object, token?: string) => b.handle('API_CORE', JSON.stringify({ action, payload, ...(token ? { token } : {}) })) as { ok: boolean; data: never; error?: { code: string } };
const sesion = (b: Backend, quien = 'secretaria') => (post(b, 'auth.loginGoogle', { idToken: idTokenFor(`${quien}@${DOMAIN}`) }).data as { token: string }).token;
const invitar = (b: Backend, student_id: string, extra: object = {}) => post(b, 'enrollment.inviteCreate', { student_id, anio: ANIO, anterior: '', ...extra }, sesion(b)).data as { id: string; codigo: string; vence: number };

function seed(b: Backend) {
  b.seed('DB_CORE', 'users', [{ id: 'usr_secretaria', email: `secretaria@${DOMAIN}`, role: 'paradocente', status: 'active', nombres: 'Sofía', apellidos: 'Prueba', assigned_courses: [] }]);
  const s = b.rows('DB_CORE', 'students').find((x) => x.id === 'stu_1')!;
  b.edit('DB_CORE', 'students', 'stu_1', { ...s, nombres: 'Camila Ficticia', apellido_paterno: 'Ejemplo', rut: 'rut-ficticio-e2e-01', rut_norm: 'rutficticioe2e01', status: 'activo', contacto: { titular: { nombre: 'Titular Vigente', telefono: '000' } } });
}

async function entrarSecretaria(page: Page) {
  await page.addInitScript((token) => ((window as unknown as { __e2eToken: string }).__e2eToken = token), idTokenFor(`secretaria@${DOMAIN}`));
  await page.goto('/#/matricula');
  await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
  await expect(page.getByRole('heading', { name: 'Matrícula' })).toBeVisible();
}

async function abrirEstudiante(page: Page) {
  await page.getByRole('button', { name: String(ANIO), exact: true }).click();
  await page.getByLabel('Buscar estudiante').fill('Camila Ficticia');
  await page.getByRole('button', { name: /Camila Ficticia/ }).click();
  await expect(page.getByRole('heading', { name: /Camila Ficticia/ })).toBeVisible();
}

async function entrarFamilia(page: Page, codigo: string) {
  await page.goto('/#/prematricula');
  await page.getByLabel('Código de invitación').fill(codigo);
  await page.getByRole('button', { name: 'Continuar' }).click();
}

async function completar(page: Page) {
  await page.getByLabel('Dirección', { exact: true }).first().fill('Pasaje Declarado 7');
  await page.getByLabel('Comuna', { exact: true }).first().fill('Comuna Ficticia');
  const titular = page.getByRole('group', { name: 'Apoderado titular' });
  await titular.getByLabel('Nombre completo').fill('Persona Declarada');
  await titular.getByLabel('Parentesco').fill('Tía');
  await titular.getByLabel('Teléfono', { exact: true }).fill('111');
  await page.getByRole('button', { name: 'Agregar contacto' }).click();
  const contacto = page.getByRole('group', { name: 'Contactos de emergencia 1' });
  await contacto.getByLabel('Nombre').fill('Contacto Declarado');
  await contacto.getByLabel('Teléfono').fill('222');
  await page.getByLabel(/reglamento interno/).check();
  await page.getByLabel(/Compromiso del apoderado/).check();
}

const sinDesborde = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test('apagada por defecto: ni la web la muestra ni el servidor responde', async ({ page, backend }) => {
  seed(backend);
  await page.goto('/#/prematricula');
  await expect(page.getByText('La prematrícula en línea no está disponible.')).toBeVisible();
  await expect(page.getByLabel('Código de invitación')).toHaveCount(0);
  for (const a of ['family.status', 'family.open', 'family.save', 'family.submit']) expect(post(backend, a, { codigo: '0'.repeat(25) }).error?.code).toBe('FORBIDDEN');
  expect(post(backend, 'enrollment.inviteCreate', { student_id: 'stu_1', anio: ANIO, anterior: '' }, sesion(backend)).error?.code).toBe('FORBIDDEN');

  await entrarSecretaria(page);
  await abrirEstudiante(page);
  await expect(page.getByRole('tab', { name: 'Ficha' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Prematrícula' })).toHaveCount(0);
});

test('flujo completo: invitar, declarar, devolver, corregir y aceptar, sin dejar rastro del código', async ({ page, backend, context }) => {
  test.slow();
  seed(backend);
  habilitar(backend);
  const antes = backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_1')!;
  await entrarSecretaria(page);
  await abrirEstudiante(page);
  await page.getByRole('tab', { name: 'Prematrícula' }).click();
  await page.getByRole('button', { name: 'Crear invitación' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Crear código' }).click();
  const codigo = (await page.locator('.sec-codigo').textContent())!;
  expect(codigo).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
  await sinDesborde(page);
  await page.getByRole('button', { name: 'Ya lo copié' }).click();
  await expect(page.getByText(codigo)).toHaveCount(0);

  // La familia, en otra pestaña sin sesión.
  const fam = await context.newPage();
  const urls: string[] = [];
  const consola: string[] = [];
  fam.on('request', (r) => urls.push(`${r.url()} ${r.headers().referer ?? ''}`));
  fam.on('console', (m) => consola.push(m.text()));
  await fam.clock.setFixedTime(backend.env.clock.now());
  await fam.route(/^https:\/\/e2e\.invalid\/core/, async (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(backend.handle('API_CORE', route.request().postData() ?? undefined)) }));
  await entrarFamilia(fam, codigo.toLowerCase());
  await expect(fam.getByText('Camila Ficticia E.')).toBeVisible();
  await expect(fam.locator('main')).not.toContainText(/Ejemplo|rut-ficticio|Titular Vigente|Básico/);
  await expect(fam.getByRole('group', { name: 'Apoderado titular' }).getByLabel('Nombre completo')).toHaveValue('');
  await sinDesborde(fam);

  await fam.getByRole('button', { name: 'Enviar a Inspectoría' }).click();
  await expect(fam.getByRole('alert')).toContainText('Falta completar');
  await completar(fam);
  await fam.getByRole('button', { name: 'Guardar avance' }).click();
  await expect(fam.getByText('Avance guardado.')).toBeVisible();

  // Nada queda en el equipo ni en la dirección; recargar pide el código y recupera lo guardado.
  const rastro = await fam.evaluate(async () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, history.state, (await indexedDB.databases()).map((d) => d.name)]));
  expect(rastro).not.toMatch(/Declarad|Ficticia/);
  expect(rastro).not.toContain(codigo);
  await fam.reload();
  await expect(fam.getByText('Camila Ficticia E.')).toHaveCount(0);
  await entrarFamilia(fam, codigo);
  await expect(fam.getByRole('group', { name: 'Apoderado titular' }).getByLabel('Nombre completo')).toHaveValue('Persona Declarada');
  await fam.getByRole('button', { name: 'Enviar a Inspectoría' }).click();
  await expect(fam.getByText('Su declaración está en revisión.')).toBeVisible();
  await expect(fam.getByRole('button', { name: 'Enviar a Inspectoría' })).toHaveCount(0);

  // Inspectoría la devuelve con un mensaje.
  await page.getByRole('button', { name: 'Volver al panel' }).click();
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await page.getByRole('list', { name: 'Declaraciones por revisar' }).getByRole('button', { name: 'Abrir' }).click();
  await page.getByRole('tab', { name: 'Prematrícula' }).click();
  await expect(page.getByRole('cell', { name: 'Persona Declarada' })).toBeVisible();
  await page.getByRole('button', { name: 'Devolver a la familia' }).click();
  await page.getByRole('dialog').getByLabel(/Qué debe corregir/).fill('Agregue un segundo teléfono.');
  await page.getByRole('dialog').getByRole('button', { name: 'Devolver' }).click();
  await expect(page.getByText('Se pidió a la familia: Agregue un segundo teléfono.')).toBeVisible();

  await fam.reload();
  await entrarFamilia(fam, codigo);
  await expect(fam.getByText('Agregue un segundo teléfono.')).toBeVisible();
  await fam.getByRole('group', { name: 'Apoderado titular' }).getByLabel('Segundo teléfono').fill('333');
  await fam.getByRole('button', { name: 'Enviar a Inspectoría' }).click();
  await expect(fam.getByText('Su declaración está en revisión.')).toBeVisible();

  await page.getByRole('button', { name: 'Volver al panel' }).click();
  await page.getByRole('button', { name: 'Actualizar' }).click();
  await page.getByRole('list', { name: 'Declaraciones por revisar' }).getByRole('button', { name: 'Abrir' }).click();
  await page.getByRole('tab', { name: 'Prematrícula' }).click();
  await expect(page.getByText('versión 2')).toBeVisible();
  await sinDesborde(page);
  await page.getByRole('button', { name: 'Aceptar declaración' }).click();
  await expect(page.locator('.sec-cabecera').getByText('Enviada', { exact: true })).toBeVisible();

  // Aceptar no formaliza ni toca la ficha vigente.
  expect(backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_1')).toEqual(antes);
  expect(backend.rows('DB_CORE', 'enrollments').filter((e) => e.anio === ANIO)).toMatchObject([{ student_id: 'stu_1', status: 'enviada', numero: '', course_id: '' }]);
  // El código no viajó en ninguna dirección ni quedó en la consola o en la planilla.
  const limpio = codigo.replace(/-/g, '');
  const hojas = JSON.stringify([...backend.env.sheets.books.values()]);
  for (const t of [urls.join('\n'), consola.join('\n'), hojas]) {
    expect(t).not.toContain(codigo);
    expect(t).not.toContain(limpio);
  }
  await fam.close();
});

test('código vencido, revocado, ajeno o desconocido: el mismo mensaje; una familia nunca ve a otra', async ({ page, backend }) => {
  seed(backend);
  habilitar(backend);
  const uno = invitar(backend, 'stu_1');
  const dos = invitar(backend, 'stu_2');
  const error = page.getByText('El código no es válido o ya no está vigente.');

  await entrarFamilia(page, uno.codigo);
  await expect(page.getByText('Camila Ficticia E.')).toBeVisible();
  const otro = backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_2')!;
  await expect(page.locator('main')).not.toContainText(String(otro.nombres));
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.getByLabel('Código de invitación').fill(dos.codigo);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page.getByText('Camila Ficticia E.')).toHaveCount(0);
  await expect(page.getByText(String(otro.nombres))).toBeVisible();
  await page.getByRole('button', { name: 'Salir' }).click();

  // El código no es una sesión, y una sesión no es un código.
  expect(post(backend, 'enrollment.list', { anio: ANIO }, uno.codigo).ok).toBe(false);
  expect(post(backend, 'sync', { book: 'DB_CORE' }, uno.codigo).ok).toBe(false);
  expect(post(backend, 'family.open', { codigo: sesion(backend) }).ok).toBe(false);
  expect(JSON.stringify(post(backend, 'sync', { since: 0 }, sesion(backend)))).not.toMatch(/inv_|edc_|localizador/);

  // Reemplazado, revocado, desconocido y vencido.
  const nuevo = invitar(backend, 'stu_1', { anterior: uno.id });
  const probar = async (codigo: string) => {
    await page.getByLabel('Código de invitación').fill(codigo);
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(error).toBeVisible();
    await page.getByLabel('Código de invitación').fill('');
  };
  await probar(uno.codigo);
  post(backend, 'enrollment.inviteRevoke', { id: dos.id, expectedRev: backend.rows('DB_CORE', 'enrollment_invites').find((i) => i.id === dos.id)!.rev }, sesion(backend));
  await probar(dos.codigo);
  await probar('AAAAA-BBBBB-CCCCC-DDDDD-EEEEE');
  backend.env.clock.t += 15 * DIA;
  await probar(nuevo.codigo);
});

test('dos dispositivos: el segundo no pisa al primero sin decidir', async ({ page, backend }) => {
  seed(backend);
  habilitar(backend);
  const { codigo } = invitar(backend, 'stu_1');
  await entrarFamilia(page, codigo);
  await page.getByLabel('Vive con').fill('Mi versión');
  expect(post(backend, 'family.save', { codigo, requestId: 'otro-equipo', expectedRev: 0, datos: { vive_con: 'La otra versión' }, aceptaciones: [] }).ok).toBe(true);
  await page.getByRole('button', { name: 'Guardar avance' }).click();
  await expect(page.getByText('El formulario cambió desde otro dispositivo.')).toBeVisible();
  await page.getByRole('button', { name: 'Ver lo último guardado' }).click();
  await expect(page.getByLabel('Vive con')).toHaveValue('La otra versión');
  await page.getByLabel('Vive con').fill('Versión final');
  await page.getByRole('button', { name: 'Guardar avance' }).click();
  await expect(page.getByText('Avance guardado.')).toBeVisible();
  expect(backend.rows('DB_CORE', 'enrollment_declarations')).toMatchObject([{ datos: { vive_con: 'Versión final' } }]);
});

test('ciclo 2027–2028 en pantalla: preparar y formalizar 2028, seguir en 2027 y pasar la nómina', async ({ page, backend }) => {
  seed(backend);
  const ficha = () => backend.rows('DB_CORE', 'students').find((s) => s.id === 'stu_1')!;
  const antes = ficha();
  const cursoHoy = String(backend.rows('DB_CORE', 'courses').find((c) => c.id === antes.course_id)!.name);
  await entrarSecretaria(page);
  await page.getByRole('button', { name: String(ANIO), exact: true }).click();
  await page.getByRole('button', { name: /Por continuar en 2028/ }).click();
  await page.getByRole('button', { name: /Camila Ficticia/ }).click();
  await expect(page.locator('.sec-cabecera').getByText(`En ${ACTIVO}: ${cursoHoy}`)).toBeVisible();
  await page.getByRole('button', { name: /Usar el nivel que sigue/ }).click();
  const nivel = await page.getByLabel('Nivel').inputValue();
  expect(nivel).not.toBe('');
  // Un curso distinto del actual, para que el traspaso se note.
  const destino = backend.rows('DB_CORE', 'courses').find((c) => c.id !== antes.course_id && c.status !== 'inactivo')!;
  await page.getByLabel('Curso (letra)').selectOption(String(destino.id));
  await page.getByRole('button', { name: 'Formalizar matrícula' }).click();
  await expect(page.getByText(`N° ${ANIO}-001`)).toBeVisible();
  const identidad = ({ course_id, status, contacto, historial_cursos }: Record<string, unknown>) => ({ course_id, status, contacto, historial_cursos });
  expect(identidad(ficha())).toEqual(identidad(antes));

  // Cambio de año y traspaso.
  backend.addYear(ANIO);
  backend.env.props.set('ACTIVE_YEAR', String(ANIO));
  await page.clock.setFixedTime(Date.parse(`${ANIO}-03-01T10:00:00-03:00`));
  backend.env.clock.t = Date.parse(`${ANIO}-03-01T10:00:00-03:00`);
  const ingresar = async () => {
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
    await expect(page.getByRole('heading', { name: 'Matrícula' })).toBeVisible();
  };
  // Inspectoría no activa el año: lo hace Administración.
  await ingresar();
  await expect(page.getByRole('button', { name: 'Nuevo ingreso' })).toBeVisible();
  await expect(page.getByRole('button', { name: `Revisar nómina ${ANIO}` })).toHaveCount(0);
  const u = backend.rows('DB_CORE', 'users').find((x) => x.id === 'usr_secretaria')!;
  backend.edit('DB_CORE', 'users', u.id, { ...u, role: 'admin' });
  await ingresar();
  await expect(page.getByText(/todavía no figura/)).toBeVisible();
  await page.getByRole('button', { name: `Revisar nómina ${ANIO}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Pasar a la nómina (1)' }).click();
  await expect(page.getByText('Nómina al día.')).toBeVisible();
  await expect(page.getByText(/todavía no figura/)).toHaveCount(0);
  expect(ficha()).toMatchObject({ course_id: destino.id, status: 'activo', historial_cursos: [{ anio: ACTIVO, curso: antes.course_id }] });
});
