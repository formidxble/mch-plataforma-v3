/** Etapas 3 y 4 del plan de mejoras: trámites, salidas, talleres, familias, panel y apoyos. Datos 100 % ficticios. */
import type { Page } from '@playwright/test';
import { expect, goTo, test } from './fixtures';

const HOY = '2027-05-04'; // martes
const foto = async (page: Page, nombre: string) => {
  if (process.env.CAPTURAS) await page.screenshot({ path: `${process.env.CAPTURAS}/${test.info().project.name}-${nombre}.png`, fullPage: true });
};
/** Lo que se envía a imprimir queda en la página, fuera de pantalla. */
const sinImprimir = (page: Page) => page.addInitScript(() => (window.print = () => {}));
const elegir = async (page: Page, etiqueta: string, texto: string, nombre: RegExp) => {
  await page.getByLabel(etiqueta, { exact: true }).fill(texto);
  await page.getByRole('button', { name: nombre }).click();
};

test.describe('etapas 3 y 4', () => {
  test.use({ momento: { today: HOY, activeYear: 2027 } });

  test('retiros: UTP autoriza a una persona; inspectoría registra el retiro y el regreso', async ({ page, login, backend }) => {
    await login('utp');
    await goTo(page, 'Retiros');
    await elegir(page, 'Consultar estudiante', 'Bruno', /Ficticio Dos/);
    await page.getByRole('button', { name: 'Editar personas autorizadas' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Nombre 1').fill('Tía Ficticia');
    await d.getByLabel('Relación 1').fill('Tía');
    await d.getByLabel('Restricción de retiro (si existe)').fill('Solo con llamada previa');
    await d.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Ficha actualizada.')).toBeVisible();
    await page.getByRole('button', { name: 'Salir' }).click();

    await login('para');
    await goTo(page, 'Retiros');
    await page.getByRole('button', { name: 'Registrar retiro' }).click();
    await elegir(page, 'Buscar estudiante', 'Bruno', /Ficticio Dos/);
    await expect(d.getByText('Solo con llamada previa')).toBeVisible();
    await d.getByRole('button', { name: 'Lo retira Tía Ficticia' }).click();
    await d.getByLabel('Motivo').fill('Control médico');
    await foto(page, 'retiro');
    await d.getByRole('button', { name: 'Guardar retiro' }).click();
    await expect(d.getByRole('alert').last()).toContainText('Anote quién autorizó el retiro.');
    await d.getByLabel('Observación').fill('Autorizó inspectoría general por teléfono');
    await d.getByRole('button', { name: 'Guardar retiro' }).click();
    await expect(page.getByText('Retiro registrado.')).toBeVisible();
    await page.getByRole('button', { name: /Anotar que volvió/ }).click();
    await expect(page.getByText(/Volvió a las/)).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'student_events').find((e) => e.kind === 'salida')).toMatchObject({ student_id: 'stu_2', details: { autorizado: true, retira_nombre: 'Tía Ficticia' } });
    await page.getByRole('button', { name: 'Salir' }).click();

    // El docente lo ve en la ficha, sin el texto de la restricción ni como anotación.
    await login('docente');
    await page.goto('/#/estudiantes/stu_2');
    await page.getByRole('tab', { name: 'Retiros y certificados' }).click();
    await expect(page.getByText('Hay una restricción de retiro.')).toBeVisible();
    await expect(page.getByText('Solo con llamada previa')).toHaveCount(0);
    await expect(page.getByText(/con Tía Ficticia\. Control médico/)).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Registros (0)' })).toBeVisible();
  });

  test('salud: enfermería completa y confirma; el docente solo ve qué hacer', async ({ page, login }) => {
    await login('enf');
    await page.goto('/#/libro/enfermeria/salud');
    await page.getByRole('button', { name: /Abrir la ficha de salud de Ficticio Dos/ }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel(/^Qué hacer/).fill('Sentarlo y avisar a enfermería');
    await d.getByRole('button', { name: 'Agregar condición' }).click();
    await d.getByLabel('Detalle de la condición 1').fill('Detalle reservado de prueba');
    await foto(page, 'salud');
    await d.getByRole('button', { name: 'Guardar y confirmar' }).click();
    await expect(page.getByText('Ficha confirmada.')).toBeVisible();
    await page.getByRole('button', { name: 'Salir' }).click();
    await login('docente');
    await page.goto('/#/estudiantes/stu_2');
    await expect(page.getByText('Sentarlo y avisar a enfermería')).toBeVisible();
    const cache = await page.evaluate(async () => {
      const out: unknown[] = [];
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise<IDBDatabase>((r) => (indexedDB.open(name!).onsuccess = (e) => r((e.target as IDBOpenDBRequest).result)));
        for (const s of Array.from(db.objectStoreNames)) out.push(await new Promise((r) => (db.transaction(s).objectStore(s).getAll().onsuccess = (e) => r((e.target as IDBRequest).result))));
      }
      return JSON.stringify(out);
    });
    expect(cache).toContain('Sentarlo y avisar');
    expect(cache).not.toContain('Detalle reservado de prueba');
  });

  test('certificado con folio: se emite, se reimprime y se anula', async ({ page, login, backend }) => {
    await sinImprimir(page);
    await login('utp');
    await page.goto('/#/libro/cartas/certificados');
    await elegir(page, 'Buscar estudiante', 'Ana', /Ficticia Uno/);
    await page.getByLabel('Firma', { exact: true }).fill('Dirección Ficticia');
    await expect(page.locator('.ca-previa')).toContainText('Ana Ficticia Uno es estudiante regular de 1° Básico A');
    await foto(page, 'certificado');
    await page.getByRole('button', { name: 'Emitir e imprimir' }).click();
    await expect(page.getByText('Certificado emitido.')).toBeVisible();
    await page.getByRole('button', { name: /^Anular folio/ }).click();
    await page.getByRole('dialog').getByLabel('Motivo').fill('Error de emisión');
    await page.getByRole('dialog').getByRole('button', { name: 'Anular', exact: true }).click();
    await expect(page.getByText('Certificado anulado.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'student_events').filter((e) => e.kind === 'certificado')).toMatchObject([{ status: 'anulado', anulado_motivo: 'Error de emisión' }]);
  });

  test('salida pedagógica: el docente la pide, UTP la aprueba y el curso queda sin clases', async ({ page, login, backend }) => {
    await login('docente');
    await goTo(page, 'Salidas pedagógicas');
    await page.getByRole('button', { name: 'Nueva salida' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Nombre de la salida').fill('Museo ficticio');
    await d.getByLabel('Curso').selectOption('crs_1a');
    await d.getByLabel('Fecha').fill('2027-05-20');
    await d.getByLabel('Destino').fill('Museo');
    await d.getByLabel('Hora de salida').fill('09:00');
    await d.getByLabel('Hora de regreso').fill('13:00');
    await foto(page, 'salida');
    await d.getByRole('button', { name: /Solicitar|Enviar/ }).click();
    await expect(page.getByText('Salida enviada a UTP.')).toBeVisible();
    await page.getByRole('button', { name: 'Autorizaciones de Museo ficticio' }).click();
    await d.getByRole('group', { name: /Ficticia Uno/ }).getByRole('button', { name: 'Autorizado' }).click();
    await d.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Autorizaciones guardadas.')).toBeVisible();
    await page.getByRole('button', { name: 'Salir' }).click();
    await login('utp');
    await goTo(page, 'Salidas pedagógicas');
    await page.getByRole('button', { name: 'Aprobar Museo ficticio' }).click();
    await d.getByRole('button', { name: 'Aprobar' }).click();
    await expect(page.getByText('Salida aprobada.')).toBeVisible();
    await expect.poll(() => backend.rows('DB_GESTION', 'class_suspensions').map((s) => [s.date_from, s.jornada, s.courses])).toEqual([['2027-05-20', 'manana', ['crs_1a']]]);
    expect(backend.rows('DB_LIBRO', 'course_events')[0]).toMatchObject({ status: 'aprobada', details: { autorizados: ['stu_1'] } });
  });

  test('taller: UTP lo abre e inscribe; el responsable pasa lista', async ({ page, login, backend }) => {
    backend.seed('DB_GESTION', 'weekly_matrix', [{ id: 'mtx_ajedrez', category: 'TALLER_ACLE', title: 'Ajedrez', day: 2, start: '15:30', end: '17:00', user_id: 'usr_docente' }]);
    await login('utp');
    await goTo(page, 'Talleres');
    await page.getByRole('button', { name: /Abrir|inscrip/i }).first().click();
    await expect(page.getByRole('heading', { name: 'Ajedrez' })).toBeVisible();
    await page.getByRole('tab', { name: /^Inscritos/ }).click();
    await page.getByRole('button', { name: 'Inscribir', exact: false }).first().click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Buscar estudiante').fill('Carla');
    await d.getByRole('button', { name: /Ficticia Tres/ }).click();
    await d.getByRole('button', { name: /^Inscribir/ }).last().click();
    await expect(page.getByText('Estudiante inscrito.')).toBeVisible();
    await page.getByRole('button', { name: 'Salir' }).click();
    // Carla es de 2° A, un curso que el docente no tiene: la ve solo en su taller.
    await login('docente');
    await goTo(page, 'Talleres');
    await page.getByRole('link', { name: 'Abrir Ajedrez' }).click();
    await page.getByRole('group', { name: /Asistencia de .*Tres/ }).getByRole('button', { name: 'Ausente' }).click();
    await foto(page, 'taller');
    await page.getByRole('button', { name: /^Guardar/ }).click();
    await expect(page.getByText('Asistencia guardada.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'workshops')[0]).toMatchObject({ sesiones: [{ fecha: HOY, ausentes: ['stu_3'] }] });
  });

  test('informe al hogar, avisos a familias y nombre social', async ({ page, login, backend }) => {
    await sinImprimir(page);
    backend.edit('DB_CORE', 'students', 'stu_1', { id: 'stu_1', course_id: 'crs_1a', status: 'activo', nombres: 'Ana', apellido_paterno: 'Ficticia', apellido_materno: 'Uno', flags: { pie: true }, contacto: { titular: { nombre: 'Rosa Prueba', email: 'rosa@example.cl' } } });
    await login('docente');
    await goTo(page, 'Informe al hogar');
    await page.getByRole('button', { name: /^Escribir el informe de .*Uno/ }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Comentario').fill('Participa con entusiasmo.');
    await d.getByRole('button', { name: 'Listo y seguir' }).click();
    await expect(page.getByText('Informe listo.')).toBeVisible();
    await expect(d).toContainText('Ficticio Dos');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Imprimir los listos (1)' })).toBeEnabled();
    await foto(page, 'informe');

    await goTo(page, 'Avisos a familias');
    await page.getByLabel('1° Básico A').check();
    await page.getByLabel('Asunto').fill('Reunión de curso');
    await page.getByLabel('Texto').fill('Estimadas familias: los esperamos.');
    await expect(page.getByText('1 sin correo en la ficha')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Abrir en Gmail' })).toHaveAttribute('href', /bcc=rosa%40example\.cl/);
    await foto(page, 'avisos');
    await page.getByRole('button', { name: 'Salir' }).click();

    await login('utp');
    await page.goto('/#/estudiantes/stu_1');
    await page.getByRole('tab', { name: 'Ficha', exact: true }).click();
    await page.getByRole('button', { name: 'Registrar', exact: true }).click();
    await d.getByLabel(/Nombre con que se le llama/).fill('Anita');
    await d.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Anita');
    await expect(page.getByText('Ana Ficticia Uno', { exact: true })).toBeVisible();
  });

  test('plano de sala: ubicar a todos y registrar desde un puesto', async ({ page, login, backend }) => {
    await login('docente');
    await page.goto('/#/cursos/crs_1a');
    await page.getByRole('tab', { name: 'Plano de sala' }).click();
    await page.getByRole('button', { name: 'Editar plano' }).click();
    await page.getByRole('button', { name: 'Ubicar a todos por lista' }).click();
    await page.getByRole('button', { name: /Uno.*fila 1, columna 1/ }).click();
    await page.getByRole('button', { name: 'Puesto libre, fila 2, columna 3' }).click();
    await page.getByRole('button', { name: 'Terminar' }).click();
    await foto(page, 'plano');
    await expect.poll(() => (backend.rows('DB_LIBRO', 'teacher_records').find((r) => r.kind === 'plano')?.puestos as unknown[])?.length).toBe(2);
    await page.getByRole('button', { name: /Nuevo registro de .*Uno/ }).click();
    await expect(page.getByRole('dialog')).toContainText('Uno');
  });

  test('Mi día: recordatorios propios, noticias de UTP y apoyos PIE del bloque', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'plans', [{ id: 'pln_1', course_id: 'crs_1a', type: 'pai', area: 'pie', status: 'vigente', scope_type: 'student', scope_id: 'stu_1', strategies: ['Sentar cerca de la pizarra'], details: {}, responsible_id: 'usr_pie', author_id: 'usr_pie' }]);
    await login('utp');
    await goTo(page, 'Noticias');
    await page.getByRole('button', { name: 'Publicar noticia' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('Título').fill('Jornada de reflexión');
    await d.getByLabel('Texto').fill('Escribir a persona@example.cl');
    await d.getByRole('button', { name: 'Publicar' }).click();
    await expect(d.getByRole('alert')).toContainText('Quite los datos personales');
    await d.getByLabel('Texto').fill('Viernes a las 15:00 en biblioteca.');
    await d.getByRole('button', { name: 'Publicar' }).click();
    await expect(page.getByText('Noticia publicada.')).toBeVisible();
    await page.getByRole('button', { name: 'Salir' }).click();

    await login('docente');
    await expect(page.getByRole('region', { name: 'Noticias' })).toContainText('Jornada de reflexión');
    await page.getByText('1 estudiante con apoyos').first().click();
    await expect(page.getByText('Sentar cerca de la pizarra').first()).toBeVisible();
    const notas = page.getByRole('region', { name: 'Mis notas adhesivas' });
    await notas.getByRole('button', { name: 'Nota' }).click();
    await d.getByLabel('Texto').fill('Llevar guías impresas');
    await d.getByRole('button', { name: 'Guardar' }).click();
    await expect(notas).toContainText('Llevar guías impresas');
    await foto(page, 'mi-dia');
    await notas.getByRole('checkbox').click();
    await expect(notas.getByText('Llevar guías impresas')).toHaveCount(0);
    await expect.poll(() => backend.rows('DB_LIBRO', 'teacher_records').map((r) => [r.kind, r.hecha])).toEqual([['adhesiva', true]]);
  });

  test('planificación: copiar con fechas del horario y correr las clases', async ({ page, login, backend }) => {
    await login('docente');
    await page.goto('/#/planificador');
    await page.getByRole('button', { name: 'Copiar Fracciones' }).click();
    const d = page.getByRole('dialog');
    await expect(d.getByRole('status')).toContainText('1 de 1 clases con fecha según su horario');
    await foto(page, 'copiar');
    await d.getByRole('button', { name: 'Copiar' }).click();
    await expect(page.getByRole('heading', { name: 'Editar unidad' })).toBeVisible();
    await expect(page.getByLabel('Fecha estimada')).toHaveValue(HOY);
    await page.getByRole('button', { name: 'Correr clases desde la 1' }).click();
    await d.getByRole('button', { name: 'Correr clases' }).click();
    await expect(page.getByLabel('Fecha estimada')).toHaveValue('2027-05-11');
    await page.getByRole('button', { name: 'Guardar planificación' }).click();
    await expect(page.getByText('Planificación guardada.')).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'unit_plannings').find((p) => p.copiada_de === 'upl_fracciones')).toMatchObject({ anio: 2027, author_id: 'usr_docente', status: 'borrador' });
  });

  test('lo enseñado sale del leccionario', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'teacher_records', [{ id: 'trc_clases_1a_matematica_2027-05_docente', kind: 'clases', course_id: 'crs_1a', asignatura: 'matematica', periodo: '2027-05', author_id: 'usr_docente', visibility: 'propio', clases: [{ fecha: HOY, bloque: '10:00', objetivo: 'Sumar', hecho: 'Guía', pendiente: '', oas: ['oa_1b_matematica_5'] }] }]);
    await login('docente');
    await page.goto('/#/cobertura');
    await page.getByRole('tab', { name: 'Lo enseñado' }).click();
    await expect(page.getByRole('row', { name: /1° Básico A.*Matemática/ })).toContainText('OA 5 (1)');
    await foto(page, 'ensenado');
  });

  test('panel directivo: cifras con enlace; convivencia solo con su permiso', async ({ page, login }) => {
    await login('utp');
    await goTo(page, 'Panel directivo');
    await expect(page.getByRole('region', { name: 'Hoy en el colegio' }).getByRole('link', { name: /Funcionarios ausentes hoy/ })).toContainText('0');
    await expect(page.getByRole('region', { name: 'PIE y planes' }).getByRole('link', { name: /Estudiantes PIE/ })).toContainText('1');
    await expect(page.getByRole('region')).toHaveCount(7);
    await expect(page.getByRole('region', { name: 'Convivencia' })).toHaveCount(0);
    await foto(page, 'panel');
  });
});

test.describe('evaluaciones para las familias', () => {
  test.use({ momento: { today: HOY, activeYear: 2027 } });
  test('sin cuenta: elige el curso y ve solo fecha, asignatura y tipo', async ({ page, backend }) => {
    backend.seed('DB_LIBRO', 'evaluations', [
      { id: 'evl_1', date: '2027-05-10', course_id: 'crs_1a', asignatura: 'matematica', tipo: 'prueba', titulo: 'Título interno', notas: 'Nota interna', oas: [], author_id: 'usr_docente' },
      { id: 'evl_2', date: '2027-04-10', course_id: 'crs_1a', asignatura: 'matematica', tipo: 'prueba', titulo: 'Pasada', notas: '', oas: [], author_id: 'usr_docente' },
    ]);
    const pedidos: string[] = [];
    page.on('request', (r) => pedidos.push(r.url()));
    const respuestas: string[] = [];
    page.on('response', async (r) => r.url().includes('e2e.invalid') && respuestas.push(await r.text()));
    await page.goto('/#/evaluaciones-curso');
    await page.getByLabel('Curso').selectOption({ label: '1° Básico A' });
    await expect(page.getByRole('main')).toContainText('Matemática');
    await expect(page.getByRole('listitem').filter({ hasText: 'Prueba' }).first()).toBeVisible();
    await foto(page, 'familias');
    await page.getByRole('button', { name: 'Ver las anteriores' }).click();
    expect(respuestas.join()).not.toMatch(/interno|interna|usr_docente/);
    expect(pedidos.some((u) => /accounts\.google|Shell/.test(u))).toBe(false);
  });
});
