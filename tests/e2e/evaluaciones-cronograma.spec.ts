/** Reglas del calendario de evaluaciones (docs/11, mejora 24a) y cronograma anual (mejora 25). */
import { expect, goTo, test } from './fixtures';

// Lunes 8 de marzo de 2027.
test.use({ momento: { today: '2027-03-08', activeYear: 2027 } });

test.describe('reglas de evaluaciones', () => {
  test('UTP bloquea un día; el docente no puede agendar ahí y queda marcado lo que ya estaba', async ({ page, login, backend }) => {
    backend.seed('DB_LIBRO', 'evaluations', [{ id: 'evl_previa', date: '2027-03-15', course_id: 'crs_1a', asignatura: 'matematica', tipo: 'prueba', titulo: 'Sumas', author_id: 'usr_docente' }]);
    await login('utp');
    await page.goto('/#/evaluaciones');
    await page.getByRole('link', { name: 'Reglas y días bloqueados' }).click();
    await expect(page.getByRole('tab', { name: 'Reglas de evaluaciones' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Días de anticipación')).toHaveValue('5');
    await page.getByLabel('Máximo de evaluaciones sumativas por día').fill('0');
    await expect(page.getByRole('button', { name: 'Guardar reglas' })).toBeDisabled();
    await page.getByLabel('Máximo de evaluaciones sumativas por día').fill('1');
    await page.getByRole('button', { name: 'Agregar bloqueo' }).click();
    await expect(page.getByRole('button', { name: 'Guardar reglas' })).toBeDisabled();
    await page.getByLabel('Desde').fill('2027-03-15');
    await page.getByLabel('Motivo').fill('Consejo de profesores');
    await page.getByRole('button', { name: 'Guardar reglas' }).click();
    await expect(page.getByText('Reglas de evaluaciones guardadas.')).toBeVisible();
    expect(backend.rows('DB_CORE', 'libro_config').find((r) => r.id === 'lcf_evaluaciones')).toMatchObject({ max_diario: 1, anticipacion: 5, bloqueos: [{ desde: '2027-03-15', hasta: '2027-03-15', cursos: [], motivo: 'Consejo de profesores' }] });

    // UTP puede, como excepción.
    await page.goto('/#/evaluaciones');
    await page.getByRole('button', { name: 'Agendar evaluación' }).click();
    await page.getByLabel('Fecha', { exact: true }).fill('2027-03-15');
    await expect(page.getByText(/Consejo de profesores\..*como excepción de UTP/)).toBeVisible();
  });

  test('el docente parte en la primera fecha libre y no puede agendar fuera de las reglas', async ({ page, login, backend }) => {
    backend.seed('DB_CORE', 'libro_config', [{ id: 'lcf_evaluaciones', clave: 'evaluaciones', max_diario: 1, anticipacion: 5, bloqueos: [{ id: 'b1', desde: '2027-03-15', hasta: '2027-03-15', cursos: [], motivo: 'Consejo de profesores' }] }]);
    backend.seed('DB_LIBRO', 'evaluations', [
      { id: 'evl_previa', date: '2027-03-15', course_id: 'crs_1a', asignatura: 'matematica', tipo: 'prueba', titulo: 'Sumas', author_id: 'usr_docente' },
      { id: 'evl_ajena', date: '2027-03-16', course_id: 'crs_1a', asignatura: 'ciencias-naturales', tipo: 'trabajo', titulo: 'Maqueta de animales', author_id: 'usr_utp' },
    ]);
    await login('docente');
    await goTo(page, 'Calendario Evaluaciones');
    await expect(page.getByRole('link', { name: 'Reglas y días bloqueados' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Agendar evaluación' }).click();
    const fecha = page.getByLabel('Fecha', { exact: true });
    // Sábado 13 → lunes 15 bloqueado → martes 16 completo → miércoles 17.
    await expect(fecha).toHaveValue('2027-03-17');
    await page.getByRole('combobox', { name: 'Asignatura', exact: true }).selectOption({ label: 'Matemática' });
    await page.getByLabel('Título / OA evaluado').fill('Prueba de números');
    const agendar = page.getByRole('button', { name: 'Agendar', exact: true });
    await expect(agendar).toBeEnabled();
    await fecha.fill('2027-03-15');
    await expect(page.getByText(/Ese día no se agendan evaluaciones: Consejo de profesores\..*Elija otra fecha/)).toBeVisible();
    await expect(agendar).toBeDisabled();
    const alternativas = page.locator('.row').filter({ hasText: 'Fechas disponibles' }).getByRole('button');
    await expect(alternativas).toHaveCount(2);
    await alternativas.first().click();
    await expect(fecha).toHaveValue('2027-03-17');
    await fecha.fill('2027-03-16');
    await expect(page.getByText(/ya tiene 1 evaluación sumativa \(máximo 1\)/)).toBeVisible();
    await expect(agendar).toBeDisabled();
    await fecha.fill('2027-03-10');
    await expect(page.getByText(/desde el 13\/03/)).toBeVisible();
    await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('formativa');
    await expect(agendar).toBeEnabled();
    await page.getByRole('combobox', { name: 'Tipo', exact: true }).selectOption('prueba');
    await fecha.fill('2027-03-18');
    await agendar.click();
    await expect(page.getByText('Evaluación guardada.')).toBeVisible();
    expect(backend.rows('DB_LIBRO', 'evaluations').find((e) => e.titulo === 'Prueba de números')).toMatchObject({ date: '2027-03-18', author_id: 'usr_docente' });

    // Lo agendado antes del bloqueo queda marcado; corregir su título no exige cambiar la fecha, moverla sí revisa.
    await expect(page.getByText('Hay 1 evaluación agendada en días sin clases o bloqueados')).toBeVisible();
    await page.getByRole('button', { name: 'Sumas', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Editar evaluación' });
    await editor.getByLabel('Título / OA evaluado').fill('Sumas y restas');
    await expect(editor.getByRole('button', { name: 'Guardar' })).toBeEnabled();
    await editor.getByLabel('Fecha', { exact: true }).fill('2027-03-16');
    await expect(editor.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await editor.getByLabel('Fecha', { exact: true }).fill('2027-03-19');
    await editor.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText(/agendada en días sin clases/)).toHaveCount(0);

    // La de otra persona se ve sin poder editarla.
    await page.getByRole('button', { name: 'Maqueta de animales', exact: true }).click();
    const ajena = page.getByRole('dialog', { name: 'Maqueta de animales' });
    await expect(ajena.getByText('Trabajo / proyecto')).toBeVisible();
    await expect(ajena.getByRole('button', { name: 'Guardar' })).toHaveCount(0);
  });
});

test.describe('cronograma anual', () => {
  test('el docente marca meses y clases, la unidad aparece en el planificador y UTP la consulta', async ({ page, login, backend }) => {
    backend.seed('DB_MATERIAL', 'unit_plannings', [{ id: 'upl_2027', title: 'Contar hasta 20', curso: '1b', asignatura: 'matematica', unidad: '1', anio: 2027, oas: [], status: 'borrador', author_id: 'usr_docente', lessons: [{ numero: 1, fecha_estimada: '', objetivo: 'Contar', actividades: '', evaluacion: '', material_ids: [] }], observations: 'Nota propia' }]);
    await login('docente');
    await goTo(page, 'Cronograma anual');
    // Solo los niveles de sus cursos.
    await expect(page.getByRole('combobox', { name: 'Curso' }).getByRole('option')).toHaveText(['1° Básico']);
    await page.getByRole('combobox', { name: 'Asignatura' }).selectOption({ label: 'Matemática' });
    const guardar = page.getByRole('button', { name: 'Guardar cronograma' });
    await expect(guardar).toBeDisabled();
    await page.getByRole('button', { name: 'Contar hasta 20, marzo' }).click();
    await page.getByRole('button', { name: 'Contar hasta 20, abril' }).click();
    await page.getByLabel('Clases previstas de Contar hasta 20').fill('14');
    await page.getByRole('button', { name: 'Unidad 2, mayo' }).click();
    await page.getByLabel('Clases previstas de Unidad 2').fill('10');
    await page.getByRole('button', { name: 'Agregar unidad propia' }).click();
    await page.getByRole('button', { name: 'Unidad nueva, junio' }).click();
    await expect(guardar).toBeDisabled();
    await page.getByLabel('Nombre de la unidad').fill('Repaso');
    await expect(page.getByText('3 unidades sin guardar')).toBeVisible();

    // Cambiar de asignatura con cambios pide confirmar; al cancelar no se pierde nada.
    page.once('dialog', (d) => void d.dismiss());
    await page.getByRole('combobox', { name: 'Asignatura' }).selectOption({ label: 'Ciencias Naturales' });
    await expect(page.getByText('3 unidades sin guardar')).toBeVisible();

    await guardar.click();
    await expect(page.getByText('Cronograma guardado.')).toBeVisible();
    await expect(guardar).toBeDisabled();
    const filas = backend.rows('DB_MATERIAL', 'unit_plannings').filter((r) => r.anio === 2027);
    expect(filas).toHaveLength(3);
    expect(filas.find((r) => r.id === 'upl_2027')).toMatchObject({ meses: [3, 4], sesiones: 14, observations: 'Nota propia', lessons: [{ objetivo: 'Contar' }] });
    expect(filas.find((r) => r.unidad === '2')).toMatchObject({ curso: '1b', asignatura: 'matematica', meses: [5], sesiones: 10, status: 'borrador', author_id: 'usr_docente' });
    expect(filas.find((r) => r.title === 'Repaso')).toMatchObject({ meses: [6], unidad: '' });

    // En la hoja impresa se ven los meses marcados y no los botones.
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.mt-cro-marca:visible')).toHaveCount(4);
    await page.emulateMedia({ media: 'screen' });

    // Guardar en el planificador conserva lo del cronograma.
    await page.getByRole('row', { name: /Contar hasta 20/ }).getByRole('link', { name: 'Abrir en el planificador' }).click();
    await expect(page.getByRole('heading', { name: 'Clases (1 de 14 previstas)' })).toBeVisible();
    await expect(page.getByText('marzo, abril')).toBeVisible();
    await page.getByRole('button', { name: '+ Clase' }).click();
    await page.getByRole('button', { name: 'Guardar planificación' }).click();
    await expect(page.getByText('Planificación guardada.')).toBeVisible();
    expect(backend.rows('DB_MATERIAL', 'unit_plannings').find((r) => r.id === 'upl_2027')).toMatchObject({ meses: [3, 4], sesiones: 14, lessons: [{}, {}] });

    // Una unidad propia sin clases se puede quitar.
    await goTo(page, 'Cronograma anual');
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Quitar Repaso' }).click();
    await expect(page.getByText('Unidad quitada.')).toBeVisible();
    await expect(page.getByLabel('Nombre de la unidad')).toHaveCount(0);
  });

  test('UTP ve los cronogramas de los docentes sin poder cambiarlos', async ({ page, login, backend }) => {
    backend.seed('DB_MATERIAL', 'unit_plannings', [{ id: 'upl_x', title: 'Contar hasta 20', curso: '1b', asignatura: 'matematica', unidad: '1', anio: 2027, oas: [], status: 'borrador', author_id: 'usr_docente', lessons: [], observations: '', meses: [3], sesiones: 12 }]);
    await login('utp');
    await goTo(page, 'Cronograma anual');
    await page.getByRole('tab', { name: 'De los docentes' }).click();
    await page.getByRole('button', { name: /Ver cronograma de .*1° Básico, Matemática/ }).click();
    const fila = page.getByRole('row', { name: /Contar hasta 20/ });
    await expect(fila.getByRole('cell', { name: '12' })).toBeVisible();
    await expect(fila.getByLabel('marzo')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guardar cronograma' })).toHaveCount(0);
    await expect(page.getByRole('spinbutton')).toHaveCount(0);
  });
});
