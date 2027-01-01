/** Convivencia: casos con plazos, faltas del reglamento y Plan de Gestión. Datos 100 % ficticios. */
import { expect, goTo, test } from './fixtures';

const HOY = '2027-05-05';
const SECRETO = 'Conflicto inventado en el recreo';
const conCaso = (over: Record<string, unknown> = {}) => ({
  id: 'cas_2027_0001', status: 'recepcion', date: HOY, recibido_el: '2027-05-03', materia: SECRETO, relato: 'Relato inventado', responsible_id: 'usr_conv', shared_with: ['usr_conv'], author_id: 'usr_conv',
  student_ids: ['stu_1'], course_ids: ['crs_1a'], participantes: [{ student_id: 'stu_1', course_id: 'crs_1a', rol: 'afectado' }], etapas: [{ etapa: 'recepcion', fecha: HOY }], ...over,
});

test.describe('casos de convivencia', () => {
  test.use({ momento: { today: HOY, activeYear: 2027 } });

  test('abre un caso, ve sus vencimientos, agrega medidas y archivos, y prepara el expediente', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'libro_config', [{ id: 'lcf_faltas', clave: 'faltas', faltas: [{ id: 'flt_1', nombre: 'Falta inventada', gravedad: 'grave', medidas: ['Medida del reglamento'] }] }]);
    backend.seed('DB_LIBRO', 'student_events', [{ id: 'sev_e', student_id: 'stu_1', course_id: 'crs_1a', date: '2027-05-04', area: 'convivencia', kind: 'entrevista', author_id: 'usr_conv', confidentiality: 'normal', summary: 'Entrevista inventada', details: {}, flags: {} }]);
    // El 0001 ya existe, pero es posterior a la copia local: el número siguiente lo resuelve el servidor.
    await login('conv');
    await goTo(page, 'Casos de convivencia');
    await expect(page.getByText('No hay casos abiertos.')).toBeVisible();
    backend.seed('DB_LIBRO', 'cases', [conCaso({ status: 'cerrado' })]);
    await page.getByRole('button', { name: 'Abrir caso' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Materia').fill('Caso inventado');
    await dlg.getByLabel('Falta del reglamento').selectOption('Grave · Falta inventada');
    await dlg.getByLabel('Cuándo se recibió').fill('2027-05-03');
    await dlg.getByLabel('Cómo se recibió').selectOption('En persona');
    await dlg.getByLabel('Agregar estudiante').fill('Ana');
    await dlg.getByRole('button', { name: /Ficticia Uno/ }).click();
    await dlg.getByLabel(/^Participación de/).selectOption('afectado');
    await dlg.getByLabel('Relato de los hechos').fill('Relato inventado');
    await dlg.getByRole('button', { name: 'Abrir caso' }).click();
    await expect(page.getByRole('heading', { name: 'Caso 2027-0002' })).toBeVisible();
    await expect(page.getByText('Vence el 03-07-2027')).toBeVisible();

    await page.getByLabel('Cambiar etapa').selectOption('investigacion');
    await expect(page.getByText('Vence el 05-07-2027')).toBeVisible();
    await page.getByRole('button', { name: 'Agregar medida' }).click();
    await page.getByLabel('Tipo de medida').selectOption('suspension');
    await page.getByLabel('Según el reglamento').selectOption('Medida del reglamento');
    await page.getByLabel('Hasta (opcional)').fill('2027-06-30');
    await page.getByRole('button', { name: 'Guardar medida' }).click();
    await expect(page.getByText('Suspensión de resguardo sobre el máximo')).toBeVisible();
    await page.getByLabel('Qué se hizo').fill('Se habló con la familia');
    await page.getByRole('button', { name: 'Agregar gestión' }).click();
    await page.getByLabel('Enlazar un registro de sus estudiantes').selectOption('sev_e');
    await expect(page.getByRole('link', { name: /Entrevista inventada/ })).toBeVisible();
    await page.getByLabel('Agregar archivo').setInputFiles({ name: 'acta-inventada.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 inventado') });
    await expect(page.getByRole('button', { name: 'Descargar acta-inventada.pdf' })).toBeVisible();
    await page.getByLabel('Dar acceso a').selectOption('usr_docente');
    await expect(page.getByRole('button', { name: 'Quitar acceso a Daniela Prueba' })).toBeVisible();
    const caso = backend.rows('DB_LIBRO', 'cases').find((c) => c.id === 'cas_2027_0002')!;
    expect(caso).toMatchObject({ status: 'investigacion', course_ids: ['crs_1a'], student_ids: ['stu_1'], falta: 'Grave · Falta inventada', vinculos: ['sev_e'], shared_with: ['usr_conv', 'usr_docente'] });

    // La impresión se arma fuera de pantalla.
    await page.evaluate(() => ((window as unknown as { __impreso: string }).__impreso = ''));
    await page.evaluate(() => (window.print = () => ((window as unknown as { __impreso: string }).__impreso = document.querySelector('.ca-hojas')?.textContent ?? '')));
    await page.getByRole('button', { name: 'Imprimir expediente' }).click();
    const impreso = () => page.evaluate(() => (window as unknown as { __impreso: string }).__impreso);
    await expect.poll(impreso).toContain('Expediente de convivencia');
    for (const x of ['2027-0002', 'Relato inventado', 'Medida del reglamento', 'Se habló con la familia', 'Entrevista inventada', 'acta-inventada.pdf']) expect(await impreso()).toContain(x);
  });

  test('quien recibe acceso lo lee sin editar; los demás no encuentran rastro', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'cases', [conCaso({ shared_with: ['usr_conv', 'usr_docente'] })]);
    await login('docente');
    await page.goto('/#/libro');
    await page.getByRole('link', { name: `2027-0001 · ${SECRETO}` }).click();
    await expect(page.getByText('Relato inventado')).toBeVisible();
    for (const n of ['Editar datos', 'Agregar medida', 'Guardar resolución']) await expect(page.getByRole('button', { name: n })).toHaveCount(0);
    await expect(page.getByLabel('Cambiar etapa')).toHaveCount(0);
    for (const quien of ['utp', 'admin', 'pie']) {
      await page.getByRole('button', { name: 'Salir' }).click();
      await login(quien);
      await page.goto('/#/libro');
      await expect(page.getByRole('heading', { name: 'Seguimiento del Libro' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Casos de convivencia' })).toHaveCount(0);
      await page.goto('/#/libro/casos/cas_2027_0001');
      await expect(page.getByText('Este caso no existe o usted no tiene acceso.')).toBeVisible();
      await expect(page.getByText(SECRETO)).toHaveCount(0);
    }
  });

  test('UTP carga las faltas del reglamento y se eligen en una anotación negativa', async ({ page, login, backend }) => {
    await login('utp');
    await page.goto('/#/libro/configuracion/faltas');
    await page.getByRole('button', { name: 'Pegar un listado' }).click();
    await page.getByRole('textbox', { name: 'Listado' }).fill('Leve; Falta uno; Conversación\nGrave; Falta dos');
    await page.getByRole('button', { name: 'Agregar 2 faltas' }).click();
    await expect(page.getByText('Falta dos', { exact: true })).toBeVisible();
    await page.getByLabel('Meses para terminar la investigación').fill('1');
    await page.getByRole('button', { name: 'Guardar plazos' }).click();
    await expect.poll(() => backend.rows('DB_CORE', 'libro_config').find((c) => c.id === 'lcf_faltas')).toMatchObject({ plazos: { investigacion_meses: 1, suspension_dias: 15 } });
    expect(backend.rows('DB_CORE', 'libro_config').find((c) => c.id === 'lcf_faltas')!.faltas).toHaveLength(2);
    await page.goto('/#/libro');
    await page.getByRole('button', { name: 'Anotación negativa' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Falta del reglamento').selectOption('Grave · Falta dos');
    await dlg.getByLabel('Buscar estudiante').fill('Ana');
    await dlg.getByRole('button', { name: /Ficticia Uno/ }).click();
    await dlg.getByLabel('Detalle').fill('Detalle inventado');
    await dlg.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(dlg).toHaveCount(0);
    await page.goto('/#/estudiantes/stu_1?ver=registros');
    await page.locator('.reg-linea > summary').first().click();
    await expect(page.getByText('Grave · Falta dos')).toBeVisible();
  });

  test('Plan de Gestión: Convivencia registra una acción con evidencia y no ve el resto del plan', async ({ page, login, backend }) => {
    const base = { anio: 2027, status: 'pendiente', date_start: '2027-04-01', date_end: '2027-04-01', project: 'CON', kind: 'C', owner: 'UTP', source: 'INT', product: 'Acta' };
    backend.seed('DB_CORE', 'plan_tasks', [{ ...base, id: 'plt_ce', codigo: '50', title: 'Sesión del consejo', action: 'Sesión del consejo' }, { ...base, id: 'plt_utp', codigo: '24', title: 'Tarea ajena', action: 'Tarea ajena' }]);
    await login('conv');
    await goTo(page, 'Plan de Gestión de Convivencia');
    await expect(page.getByText('Sesión del consejo')).toBeVisible();
    await expect(page.getByText('Atrasada')).toBeVisible();
    await expect(page.getByText('Tarea ajena')).toHaveCount(0);
    await page.getByRole('button', { name: 'Agregar acción' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByLabel('Código de trabajo').locator('option')).toHaveCount(2);
    await dlg.getByLabel('Reunión, actividad o entrega').fill('Taller inventado');
    await dlg.getByLabel('Producto, respaldo y destinatario').fill('Lista de asistencia');
    await dlg.getByRole('radio', { name: 'Hecha' }).click();
    await dlg.getByRole('button', { name: 'Agregar enlace' }).click();
    await dlg.getByLabel('Nombre de la evidencia 1').fill('Lista');
    await dlg.getByLabel('Enlace de la evidencia 1').fill('https://example.cl/lista');
    await dlg.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('link', { name: 'Lista' })).toHaveAttribute('href', 'https://example.cl/lista');
    await expect(page.getByText('1 de 2 acciones hechas')).toBeVisible();
    await expect.poll(() => backend.rows('DB_CORE', 'plan_tasks').find((t) => t.title === 'Taller inventado')).toMatchObject({ codigo: '36', evidencias: [{ titulo: 'Lista', url: 'https://example.cl/lista' }] });
  });
});
