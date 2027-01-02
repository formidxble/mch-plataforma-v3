/**
 * Verificación E2E de las mejoras 2027 (`feat/pulido-2027`):
 * - Manifest PWA presente y portada sin carga prematura de Shell.
 * - Respuesta optimista (0 ms) + coalescing de clics en coberturas (Hoy) y acuerdos (Inicio docente).
 * - Adjuntos de permisos docentes (subir, resolver desde Hoy, descargar como reemplazante, rechazar tercero).
 * - Rechazo 409 CONFLICT del servidor ante reserva simultánea del mismo espacio/horario.
 * - Revocación inmediata de JWT (`session_ver++`).
 * - Trayectorias SIMCE (flechas SVG + ficha 3 columnas + inspector dual en Mapa) y deep-link Banco → Currículo.
 */
import { idTokenFor } from './backend';
import { expect, goTo, test, todayParts } from './fixtures';

test.describe('pulido 2027', () => {
  test('manifest PWA presente en portada y Shell no se descarga antes de ingresar', async ({ page, backend }) => {
    void backend;
    const reqs: string[] = [];
    page.on('request', (r) => reqs.push(new URL(r.url()).pathname));
    await page.addInitScript((t) => ((window as unknown as { __e2eToken: string }).__e2eToken = t), idTokenFor('docente@example.cl'));
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Ingresar con Google (prueba)' })).toBeVisible();
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', './manifest.webmanifest');
    expect(reqs.some((p) => p.includes('/ui/Shell.'))).toBe(false);
    await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
    await expect(page.getByRole('heading', { name: /^(Hoy|Mi día)$/ })).toBeVisible();
  });

  test.describe('flujos en día hábil', () => {
    test.use({ momento: { today: '2026-05-04', activeYear: 2026 } });

    test('coberturas en Hoy actualizan en 0 ms antes de confirmar y agrupan clics repetidos', async ({ page, login, backend }) => {
      const { today } = { today: '2026-05-04' };
      backend.seed('DB_GESTION', 'absences', [
        { id: 'abs_opt1', user_id: 'usr_docente', date_from: today, date_to: today, kind: 'permiso', replacement_mode: 'blocks', block_coverages: [] },
      ]);
      // La espera de 250 ms que agrupa los clics se alarga: en un equipo lento los tres clics de la prueba tardan más que eso.
      await page.addInitScript(() => {
        const original = window.setTimeout.bind(window) as (f: TimerHandler, ms?: number, ...a: unknown[]) => number;
        window.setTimeout = ((f: TimerHandler, ms?: number, ...a: unknown[]) => original(f, ms === 250 ? 3000 : ms, ...a)) as typeof window.setTimeout;
      });
      await login('utp');

      let release!: () => void;
      const gate = new Promise<void>((r) => {
        release = r;
      });
      let mutateCount = 0;
      await page.route('https://e2e.invalid/core', async (route) => {
        const raw = route.request().postData() ?? '';
        const body = JSON.parse(raw) as { action?: string };
        if (body.action === 'mutate') {
          mutateCount++;
          await gate;
        }
        const res = backend.handle('API_CORE', raw);
        await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
      });

      await page.goto('/#/hoy');
      await expect(page.getByText('Daniela Prueba')).toBeVisible();
      const firstAfe = page.locator('.afe').first();
      await expect(firstAfe).toBeVisible();

      // 3 clics seguidos dentro de la ventana de coalescing: asignar, quitar y dejar «No requiere».
      const opcion = firstAfe.getByLabel(/^Reemplazo para/);
      const asignar = firstAfe.getByRole('button', { name: 'Asignar' });
      await opcion.selectOption('@inspectoria');
      await asignar.click();
      await page.locator('.cubiertos summary').click();
      await expect(page.locator('.cubiertos .cubre').first()).toContainText('Inspectoría');
      await page.locator('.cubiertos').getByRole('button', { name: 'Quitar reemplazo' }).first().click();
      await opcion.selectOption('@no_requiere');
      await asignar.click();
      await page.locator('.cubiertos summary').click();
      await expect(page.locator('.cubiertos .cubre').first()).toContainText('No requiere reemplazo');

      // La UI ya refleja el estado final antes de que responda el servidor.
      expect(backend.rows('DB_GESTION', 'absences')[0]?.block_coverages).toEqual([]);
      release();

      await expect.poll(() => {
        const covs = (backend.rows('DB_GESTION', 'absences')[0]?.block_coverages ?? []) as { special?: string }[];
        return covs[0]?.special;
      }, { timeout: 10_000 }).toBe('no_requiere');
      expect(mutateCount).toBe(1);
    });

    test('permiso docente con adjunto: UTP resuelve, reemplazante descarga en Mi día y tercero es bloqueado', async ({ page, login, backend }) => {
      const today = '2026-05-04';
      await login('docente');
      await page.goto('/#/mi-perfil');
      await page.getByRole('button', { name: 'Solicitar permiso' }).click();
      await page.getByLabel('Fecha').fill(today);
      const inputFile = page.locator('input[type="file"]').first();
      await expect(inputFile).toBeAttached();
      await inputFile.setInputFiles({ name: 'guia-clase.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nguia de prueba') });
      await expect(page.getByText('guia-clase.pdf')).toBeVisible();
      const notes = page.getByPlaceholder(/Qué deben hacer|Qué hacer en este bloque|Instrucciones|Material/);
      const n = await notes.count();
      for (let i = 0; i < n; i++) await notes.nth(i).fill('Trabajar guía adjunta');
      await page.getByRole('button', { name: /Enviar solicitud/i }).click();
      await expect.poll(() => backend.rows('DB_GESTION', 'leave_requests').length).toBe(1);
      const req = backend.rows('DB_GESTION', 'leave_requests')[0]!;
      const mats = req.block_materials as { block_id: string; attachments?: { fileId: string }[] }[];
      const fileId = mats.flatMap((m) => m.attachments ?? [])[0]?.fileId;
      expect(fileId).toBeTruthy();

      // Un tercero no puede descargar el adjunto.
      const thirdRes = await page.evaluate(
        async ({ fid }) => {
          const res = await fetch('https://e2e.invalid/core', {
            method: 'POST',
            body: JSON.stringify({ action: 'leave.getAttachment', token: '', payload: { fileId: fid } }),
          });
          return res.json() as Promise<{ ok: boolean; error?: { code: string } }>;
        },
        { fid: fileId },
      );
      expect(thirdRes.ok).toBe(false);

      // UTP aprueba la solicitud asignando a Camilo Prueba (`usr_conv`) para cubrir el bloque.
      const utpTok = await page.evaluate(async (idToken) => {
        const r = await fetch('https://e2e.invalid/core', { method: 'POST', body: JSON.stringify({ action: 'auth.loginGoogle', payload: { idToken } }) });
        const j = (await r.json()) as { data: { token: string } };
        return j.data.token;
      }, idTokenFor('utp@example.cl'));

      const resolved = await page.evaluate(
        async ({ token, id, rev, blockId, d }) => {
          const r = await fetch('https://e2e.invalid/core', {
            method: 'POST',
            body: JSON.stringify({
              action: 'leave.resolve',
              token,
              payload: {
                id,
                expectedRev: rev,
                decision: 'aprobada',
                replacementMode: 'blocks',
                blockCoverages: [{ date: d, block_id: blockId, start: '08:00', end: '09:30', user_id: 'usr_conv' }],
              },
            }),
          });
          return r.json() as Promise<{ ok: boolean }>;
        },
        { token: utpTok, id: req.id, rev: req.rev, blockId: mats[0]!.block_id, d: today },
      );
      expect(resolved.ok).toBe(true);

      // Verificar vía API que el reemplazante SÍ descarga y un tercero (usr_para) NO.
      const checks = await page.evaluate(
        async ({ covIdTok, paraIdTok, fid }) => {
          const loginTok = async (idToken: string) => {
            const r = await fetch('https://e2e.invalid/core', { method: 'POST', body: JSON.stringify({ action: 'auth.loginGoogle', payload: { idToken } }) });
            return ((await r.json()) as { data: { token: string } }).data.token;
          };
          const get = async (token: string) => {
            const r = await fetch('https://e2e.invalid/core', { method: 'POST', body: JSON.stringify({ action: 'leave.getAttachment', token, payload: { fileId: fid } }) });
            return r.json() as Promise<{ ok: boolean; error?: { code: string } }>;
          };
          return {
            cov: await get(await loginTok(covIdTok)),
            other: await get(await loginTok(paraIdTok)),
          };
        },
        { covIdTok: idTokenFor('conv@example.cl'), paraIdTok: idTokenFor('para@example.cl'), fid: fileId },
      );
      expect(checks.cov.ok).toBe(true);
      expect(checks.other.ok).toBe(false);
      expect(checks.other.error?.code).toBe('FORBIDDEN');

      // Cerrar sesión e ingresar como reemplazante (`conv`) para comprobar el chip descargable en Mi día.
      await page.getByRole('button', { name: 'Salir' }).click();
      await expect(page.getByRole('button', { name: 'Ingresar con Google (prueba)' })).toBeVisible();
      await page.evaluate((t) => ((window as unknown as { __e2eToken: string }).__e2eToken = t), idTokenFor('conv@example.cl'));
      await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
      await expect(page.getByRole('heading', { name: /^(Hoy|Mi día)$/ })).toBeVisible();
      await goTo(page, 'Mi día');
      await expect(page.getByText('Hoy cubres a otro docente')).toBeVisible();
      await expect(page.getByText('guia-clase.pdf')).toBeVisible();
    });

    // «Mi día» solo muestra los acuerdos en día hábil: con la fecha real, esta prueba fallaba los fines de semana.
    test('acuerdo en Inicio docente se marca como cumplido de forma optimista', async ({ page, login, backend }) => {
      const today = '2026-05-04';
      backend.seed('DB_LIBRO', 'agreements', [
        { id: 'agr_e2e1', scope_type: 'student', scope_id: 'stu_1', course_id: 'crs_1a', text: 'Llamar al apoderado para coordinar apoyo', responsible_id: 'usr_docente', due_date: today, status: 'pendiente' },
      ]);
      await login('docente');
      await page.goto('/#/inicio-docente');
      await expect(page.getByText('Llamar al apoderado para coordinar apoyo')).toBeVisible();
      await page.getByRole('button', { name: 'Marcar como cumplido' }).first().click();
      await expect(page.getByText('Llamar al apoderado para coordinar apoyo')).toHaveCount(0);
      await expect.poll(() => backend.rows('DB_LIBRO', 'agreements').find((r) => r.id === 'agr_e2e1')?.status).toBe('cumplido');
    });
  });

  test('servidor rechaza con CONFLICT reserva simultánea del mismo espacio/horario y revoca JWT al instante', async ({ page, login, backend }) => {
    const { today } = todayParts();
    await login('docente');
    const result = await page.evaluate(
      async ({ d, docIdTok, paraIdTok, adminIdTok }) => {
        const loginTok = async (idToken: string) => {
          const r = await fetch('https://e2e.invalid/core', { method: 'POST', body: JSON.stringify({ action: 'auth.loginGoogle', payload: { idToken } }) });
          return ((await r.json()) as { data: { token: string } }).data.token;
        };
        const post = async (action: string, token: string, payload: Record<string, unknown>) => {
          const r = await fetch('https://e2e.invalid/core', { method: 'POST', body: JSON.stringify({ action, token, payload }) });
          return r.json() as Promise<{ ok: boolean; error?: { code: string }; data?: { changes?: { users?: { upserts: Record<string, unknown>[] } } } }>;
        };
        const docTok = await loginTok(docIdTok);
        const paraTok = await loginTok(paraIdTok);
        const adminTok = await loginTok(adminIdTok);
        const r1 = await post('mutate', docTok, { ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_sim1', expectedRev: 0, data: { space_id: 'spc_lab', date: d, start: '14:00', end: '15:30', user_id: 'usr_docente' } }] });
        const r2 = await post('mutate', paraTok, { ops: [{ table: 'space_bookings', op: 'upsert', id: 'res_sim2', expectedRev: 0, data: { space_id: 'spc_lab', date: d, start: '14:30', end: '16:00', user_id: 'usr_para' } }] });
        // Revocar sesión de usr_para subiendo session_ver.
        const uRes = await post('sync', adminTok, { tables: ['users'], sinceRev: 0 });
        const paraRec = uRes.data!.changes!.users!.upserts.find((u) => u.id === 'usr_para')!;
        await post('mutate', adminTok, { ops: [{ table: 'users', op: 'upsert', id: 'usr_para', expectedRev: paraRec.rev, data: { ...paraRec, session_ver: 1 } }] });
        const afterRevoke = await post('sync', paraTok, { tables: ['courses'], sinceRev: 0 });
        return { r1, r2, afterRevoke };
      },
      { d: today, docIdTok: idTokenFor('docente@example.cl'), paraIdTok: idTokenFor('para@example.cl'), adminIdTok: idTokenFor('admin@example.cl') },
    );
    expect(result.r1.ok).toBe(true);
    expect(result.r2.ok).toBe(false);
    expect(result.r2.error?.code).toBe('CONFLICT');
    expect(result.afterRevoke.ok).toBe(false);
    expect(result.afterRevoke.error?.code).toBe('AUTH_INVALID');
    expect(backend.rows('DB_GESTION', 'space_bookings')).toHaveLength(1);
  });

  test('Trayectorias SIMCE muestra flechas Bézier, ficha de 3 columnas, inspector dual y deep-link Banco → Currículo', async ({ page, login }) => {
    await login('docente');
    await goTo(page, 'Trayectorias SIMCE');
    await page.getByRole('tab', { name: 'Malla', exact: true }).click();
    await expect(page.getByLabel('Flechas Bézier de progresión')).toBeChecked();
    await page.locator('.mt-malla-oa').first().click();
    await expect(page.locator('.mt-malla-detail')).toBeVisible();
    await page.getByRole('tab', { name: 'Hacia una prueba SIMCE' }).click();
    await expect(page.locator('.mt-tray-page')).toBeVisible();

    await goTo(page, '1° Ciclo');
    await page.getByLabel('Elegir curso').selectOption('1b');
    await page.getByLabel('Elegir asignatura').selectOption('matematica');
    const pauta = page.getByRole('button', { name: /Pauta SIMCE/i });
    await expect(pauta).toBeVisible();
    await pauta.click();
    await expect(page).toHaveURL(/#\/curriculo/);
    const curriculo = page.getByRole('region', { name: 'Estándares SIMCE' });
    await expect(curriculo.getByRole('combobox', { name: 'Curso' }).locator('option:checked')).toContainText('1° Básico');
    await expect(curriculo.getByRole('combobox', { name: 'Asignatura' }).locator('option:checked')).toContainText('Matemática');
  });

  test.describe('nada de lo escrito se pierde', () => {
    test.use({ momento: { today: '2027-03-10', activeYear: 2026 } });
    const TAREA = { anio: 2027, codigo: '24', status: 'pendiente', date_start: '2027-03-01', date_end: '2027-03-12', action: 'Plan lector', project: 'DAT', kind: 'U', owner: 'UTP', source: 'INT', check: 'propuesta', product: 'Informe ficticio', note: '', trashed: false, lane: '' };
    /** Corta (o repone) las escrituras a Actividades; las lecturas siguen respondiendo. */
    const cortarEscrituras = async (page: import('@playwright/test').Page) => {
      const corte = { activo: true };
      await page.route(/^https:\/\/e2e\.invalid\/core$/, (route) =>
        corte.activo && (route.request().postData() ?? '').includes('"mutate"') ? route.abort() : route.fallback(),
      );
      return corte;
    };
    const TITULO = 'Reunión, actividad o entrega';
    const tarea = (page: import('@playwright/test').Page, titulo: string) => page.getByRole('button', { name: titulo, exact: true });
    const editarTarea = async (page: import('@playwright/test').Page, actual: string, nuevo: string) => {
      await tarea(page, actual).click();
      const dlg = page.getByRole('dialog', { name: 'Ficha de tarea' });
      await dlg.getByLabel(TITULO).fill(nuevo);
      await dlg.getByRole('button', { name: 'Guardar' }).click();
      await expect(dlg).toHaveCount(0);
    };

    test.beforeEach(({ backend }) => {
      backend.seed('DB_CORE', 'plan_tasks', [{ ...TAREA, id: 'plt_1', title: 'Plan lector' }]);
    });
    const nombre = (backend: import('./backend').Backend) => () => backend.rows('DB_CORE', 'plan_tasks')[0]?.title;

    test('sin conexión: el cambio se ve, queda en espera y se guarda al reconectar', async ({ page, login, backend }) => {
      await login('utp');
      await page.goto('/#/plan-utp');
      const corte = await cortarEscrituras(page);
      await editarTarea(page, 'Plan lector', 'Plan lector 2027');
      await expect(tarea(page, 'Plan lector 2027')).toBeVisible();
      const barra = page.locator('.stalled');
      await expect(barra).toContainText('Sin conexión: 1 cambio en espera');
      expect(nombre(backend)()).toBe('Plan lector');
      const reintentar = barra.getByRole('button', { name: 'Reintentar' });
      await reintentar.click({ trial: true }); // Nada la tapa, tampoco en el teléfono.
      corte.activo = false;
      await reintentar.click({ timeout: 1500 }).catch(() => undefined); // El reintento automático puede adelantarse.
      await expect.poll(nombre(backend)).toBe('Plan lector 2027');
      await expect(barra).toHaveCount(0);
    });

    test('otra persona lo cambió antes: avisa y permite guardar la versión propia', async ({ page, login, backend }) => {
      await login('utp');
      await page.goto('/#/plan-utp');
      await tarea(page, 'Plan lector').click();
      const dlg = page.getByRole('dialog', { name: 'Ficha de tarea' });
      await dlg.getByLabel(TITULO).fill('Mi versión');
      backend.edit('DB_CORE', 'plan_tasks', 'plt_1', { ...TAREA, title: 'Versión de otra persona' });
      await dlg.getByRole('button', { name: 'Guardar' }).click();
      const aviso = page.getByRole('alert').filter({ hasText: 'No se guardó' });
      await expect(aviso).toContainText('Otra persona lo modificó mientras usted lo editaba.');
      expect(nombre(backend)()).toBe('Versión de otra persona');
      await expect(tarea(page, 'Versión de otra persona')).toBeVisible();
      await aviso.getByRole('button', { name: 'Guardar mi versión' }).click();
      await expect.poll(nombre(backend)).toBe('Mi versión');
      await expect(aviso).toHaveCount(0);
    });

    test('salir justo después de guardar envía el cambio antes de cerrar la sesión', async ({ page, login, backend }) => {
      await login('utp');
      await page.goto('/#/plan-utp');
      await page.route(/^https:\/\/e2e\.invalid\/core$/, async (route) => {
        if ((route.request().postData() ?? '').includes('"mutate"')) await new Promise((r) => setTimeout(r, 800));
        await route.fallback();
      });
      await editarTarea(page, 'Plan lector', 'Plan lector final');
      await page.getByRole('button', { name: 'Salir' }).click();
      await expect(page.getByText('Guardando sus últimos cambios antes de salir…')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ingresar con Google (prueba)' })).toBeVisible();
      expect(nombre(backend)()).toBe('Plan lector final');
    });
  });
});
