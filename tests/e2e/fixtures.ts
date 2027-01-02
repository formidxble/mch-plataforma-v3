import { test as base, expect, type Page } from '@playwright/test';
import { createBackend, idTokenFor, seedSchool, type Backend } from './backend';

const SERVICE_BY_PATH: Record<string, 'API_CORE' | 'API_LIBRO' | 'API_MATERIAL'> = { core: 'API_CORE', libro: 'API_LIBRO', material: 'API_MATERIAL' };

/** Stub de Google Identity Services: un botón que entrega el "ID token" fijado por la prueba. */
const GIS_STUB = `
window.google = { accounts: { id: {
  initialize: function (cfg) { window.__gisCfg = cfg; },
  renderButton: function (el) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Ingresar con Google (prueba)';
    b.onclick = function () { window.__gisCfg.callback({ credential: window.__e2eToken }); };
    el.replaceChildren(b);
  },
  disableAutoSelect: function () {}
} } };`;

export function todayParts(at = new Date()): { today: string; weekday: number } {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const [y, m, d] = today.split('-').map(Number);
  const wd = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  return { today, weekday: wd === 0 ? 7 : wd };
}

/** Fecha simulada (navegador y servidor) y año activo, para probar el cambio de año: `test.use({ momento: … })`. */
export interface Momento {
  today: string;
  activeYear: number;
}

/** Conecta una página con el backend simulado. Otra sesión a la vez: `conectar(await (await browser.newContext()).newPage(), backend)`. */
export async function conectar(page: Page, backend: Backend): Promise<void> {
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({ status: 200, contentType: 'application/javascript', body: GIS_STUB }));
  await page.route(/^https:\/\/e2e\.invalid\/(core|libro|material)(\?.*)?$/, async (route) => {
    const url = new URL(route.request().url());
    const service = SERVICE_BY_PATH[url.pathname.slice(1)]!;
    const res = route.request().method() === 'GET' ? backend.handleGet(service, Object.fromEntries(url.searchParams)) : backend.handle(service, route.request().postData() ?? undefined);
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
}

/** Ingresa con la cuenta ficticia `who`. */
export async function ingresar(page: Page, who: string): Promise<void> {
  await page.addInitScript((token) => ((window as unknown as { __e2eToken: string }).__e2eToken = token), idTokenFor(`${who}@example.cl`));
  await page.goto('/');
  await page.getByRole('button', { name: 'Ingresar con Google (prueba)' }).click();
  await expect(page.getByRole('heading', { name: /^(Hoy|Mi día)$/ })).toBeVisible();
}

/** `simulador`: `now` fija la fecha del servidor y del navegador (que avanza); `separate`, un juego de propiedades por servicio. */
export const test = base.extend<{ momento: Momento | null; simulador: { now?: number; separate?: boolean }; backend: Backend; login: (who: string) => Promise<void> }>({
  momento: [null, { option: true }],
  simulador: [{}, { option: true }],
  backend: async ({ page, momento, simulador }, use) => {
    const fixed = momento ? Date.parse(`${momento.today}T10:00:00-03:00`) : undefined;
    const backend = createBackend(fixed && momento ? { ...simulador, now: fixed, activeYear: momento.activeYear } : simulador);
    const { today, weekday } = momento ? { today: momento.today, weekday: new Date(`${momento.today}T12:00:00Z`).getUTCDay() || 7 } : todayParts(new Date(simulador.now ?? Date.now()));
    if (fixed) await page.clock.setFixedTime(fixed);
    else if (simulador.now) await page.clock.install({ time: simulador.now });
    seedSchool(backend, today, weekday);
    await conectar(page, backend);
    await use(backend);
  },
  login: async ({ page, backend }, use) => {
    void backend;
    await use(async (who: string) => {
      await ingresar(page, who);
    });
  },
});

export { expect };

/** Aplicación de la barra superior a la que pertenece cada sección del menú. */
const APP_OF: Record<string, string> = {
  Asistencia: 'Libro de Clases',
  Hoy: 'Actividades',
  Semana: 'Actividades',
  Calendario: 'Actividades',
  'Plan de trabajo': 'Actividades',
  Ausencias: 'Actividades',
  'Datos y nóminas': 'Actividades',
  Espacios: 'Actividades',
  'Seguimiento del Libro': 'Libro de Clases',
  Horarios: 'Actividades',
  'Actividades permanentes': 'Actividades',
  'Mi día': 'Actividades',
  'Pedir espacio': 'Actividades',
  Cursos: 'Libro de Clases',
  Estudiantes: 'Libro de Clases',
  Acuerdos: 'Libro de Clases',
  Monitoreo: 'Libro de Clases',
  PIE: 'Libro de Clases',
  Convivencia: 'Libro de Clases',
  UTP: 'Libro de Clases',
  'Plan de Gestión de Convivencia': 'Actividades',
  'Mis apuntes': 'Libro de Clases',
  'Retiros, salidas y enfermería': 'Libro de Clases',
  'Avisos a familias': 'Libro de Clases',
  Talleres: 'Libro de Clases',
  'Informe al hogar': 'Libro de Clases',
  'Panel directivo': 'Actividades',
  Noticias: 'Actividades',
  Planificación: 'Clases y Material',
  'Calendario Evaluaciones': 'Clases y Material',
  'Enviar material a copiar': 'Clases y Material',
  'Banco docente': 'Clases y Material',
  '1° Ciclo': 'Clases y Material',
  '2° Ciclo': 'Clases y Material',
  'Enseñanza Media': 'Clases y Material',
  Profesores: 'Clases y Material',
  'Buscador global': 'Clases y Material',
  'Estándares SIMCE': 'Clases y Material',
  'Trayectorias SIMCE': 'Clases y Material',
  'Resultados del colegio': 'Clases y Material',
  'Cobertura OA': 'Clases y Material',
  'Revisión docente': 'Clases y Material',
  'Aportes y reubicaciones': 'Clases y Material',
  'Usuarios y accesos': 'Mantenimiento',
  Matrícula: 'Actividades',
  'Importar planillas': 'Mantenimiento',
  'Año, respaldo y plataforma': 'Mantenimiento',
  'Docentes y carga': 'Mantenimiento',
  'Asignación (SR)': 'Mantenimiento',
  'PIE (decreto 170)': 'Mantenimiento',
  'Cursos, sedes y bloques': 'Mantenimiento',
  'Reglas del horario': 'Mantenimiento',
  'Horarios de Mantenimiento': 'Mantenimiento',
  'Entrega de carga': 'Mantenimiento',
};

/** Secciones que comparten una entrada del menú: entrada y vista. */
const VISTA_DE: Record<string, [string, string]> = {
  'Mi semana': ['Mi día', 'Semana'],
  'Alertas de mis cursos': ['Seguimiento del Libro', 'Alertas de mis cursos'],
  'Lo que registré': ['Seguimiento del Libro', 'Lo que registré'],
  'Casos de convivencia': ['Convivencia', 'Casos'],
  Retiros: ['Retiros, salidas y enfermería', 'Retiros'],
  'Salidas pedagógicas': ['Retiros, salidas y enfermería', 'Salidas pedagógicas'],
  Enfermería: ['Retiros, salidas y enfermería', 'Enfermería'],
  'Mis notas': ['Mis apuntes', 'Notas'],
  Leccionario: ['Mis apuntes', 'Leccionario'],
  'Mi planificación': ['Planificación', 'Clase'],
  'Cronograma anual': ['Planificación', 'Año'],
  'Historial de planificaciones': ['Planificación', 'Años anteriores'],
  'Horarios por curso': ['Horarios de Mantenimiento', 'Por curso'],
  'Horario del docente': ['Horarios de Mantenimiento', 'Por docente'],
  'Ocupación de espacios': ['Horarios de Mantenimiento', 'Por sala'],
  'Actividades no lectivas': ['Reglas del horario', 'Actividades no lectivas'],
  'Cierre y paso de curso': ['Año, respaldo y plataforma', 'Cierre y paso de curso'],
  'Estado de la plataforma': ['Año, respaldo y plataforma', 'Estado de la plataforma'],
  'Usuarios y permisos': ['Usuarios y accesos', 'Personas y permisos'],
};

const EN_BANCO = new Set(['1° Ciclo', '2° Ciclo', 'Enseñanza Media', 'Profesores', 'Buscador global']);

/**
 * Abre una sección: en escritorio elige la aplicación en la barra superior y luego la sección del menú
 * lateral; en móvil despliega el menú, elige la aplicación y luego la sección. Mantenimiento no está en la barra:
 * se entra por el enlace al pie del menú de Actividades.
 */
export async function goTo(page: Page, seccion: string): Promise<void> {
  // El banco es una sola entrada del menú: el ciclo y el buscador se eligen dentro.
  if (EN_BANCO.has(seccion)) {
    await goTo(page, 'Banco docente');
    if (seccion === 'Buscador global') return page.getByRole('link', { name: 'Buscar en todo el banco' }).click();
    return page.getByRole('group', { name: 'Ciclo', exact: true }).getByRole('button', { name: new RegExp(`^${seccion}`) }).click();
  }
  const [entrada, vista] = VISTA_DE[seccion] ?? [seccion, ''];
  let label = entrada;
  const app = APP_OF[label];
  if (!app) throw new Error(`Sección sin aplicación conocida: ${label}`);
  const toggle = page.getByRole('button', { name: 'Menú' });
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  // Tras recargar una sesión, la interfaz llega en un módulo diferido.
  await expect(nav).toBeAttached();
  if (app === 'Mantenimiento') {
    const mobile = await toggle.isVisible();
    if (mobile) await toggle.click();
    // Dentro de Mantenimiento el menú ya es el suyo.
    if (!(await nav.getByRole('link', { name: 'Volver a la plataforma' }).count())) {
      if (mobile) {
        const actividades = nav.getByRole('button', { name: 'Actividades', exact: true });
        if (await actividades.count()) await actividades.click();
      } else await page.getByRole('navigation', { name: 'Aplicaciones' }).getByRole('link', { name: 'Actividades', exact: true }).click();
      await nav.getByRole('link', { name: 'Mantenimiento', exact: true }).click();
      if (mobile) await toggle.click();
    }
  } else if (await toggle.isVisible()) {
    await toggle.click();
    const switcher = nav.getByRole('button', { name: app, exact: true });
    if (await switcher.count()) await switcher.click();
  } else {
    // El menú corto del docente no necesita elegir aplicación.
    const enlace = page.getByRole('navigation', { name: 'Aplicaciones' }).getByRole('link', { name: app, exact: true });
    if (await enlace.count()) await enlace.click();
  }
  if (label === 'Horarios de Mantenimiento') label = 'Horarios';
  label = await abrirMas(page, label);
  // Quien puede abrir una sola vista del grupo la ve en el menú con su propio nombre.
  await nav.getByRole('link', { name: label, exact: true }).or(nav.getByRole('link', { name: seccion, exact: true })).first().click();
  if (vista) await elegirVista(page, vista);
}

/** Vista de una página que comparte su entrada del menú (selector bajo el título); si es la única, ya está abierta. */
export async function elegirVista(page: Page, vista: string): Promise<void> {
  const enlace = page.getByRole('navigation', { name: /^Vistas de / }).getByRole('link', { name: vista, exact: true });
  // Se espera la vista misma: el selector de la página anterior puede seguir un instante. Quien tiene una sola no ve ninguno.
  await enlace.waitFor({ timeout: 4000 }).catch(() => undefined);
  if (!(await enlace.count())) return;
  await enlace.click();
  await expect(enlace).toHaveAttribute('aria-current', 'page');
}

/** Comprueba qué vista está abierta: el título de la página es el del grupo. */
export async function enVista(page: Page, vista: string): Promise<void> {
  await expect(page.getByRole('navigation', { name: /^Vistas de / }).getByRole('link', { name: vista, exact: true })).toHaveAttribute('aria-current', 'page');
}

/** Nombres del menú corto del docente para secciones que en el menú completo se llaman de otra forma. */
const CORTO: Record<string, string> = { Cursos: 'Mis cursos', 'Banco docente': 'Material' };

/** El menú corto del docente guarda el resto de las secciones en «Más». Devuelve el nombre con que aparece la sección. */
export async function abrirMas(page: Page, label: string): Promise<string> {
  const nav = page.getByRole('navigation', { name: 'Navegación principal' });
  const mas = nav.getByRole('button', { name: 'Más', exact: true });
  if (!(await mas.count())) return label;
  const corto = CORTO[label] ?? label;
  if ((await mas.getAttribute('aria-expanded')) === 'false' && !(await nav.getByRole('link', { name: corto, exact: true }).count())) await mas.click();
  return corto;
}

/** Abre una pestaña de la ficha del curso o del estudiante: a la vista o dentro de «Más». */
export async function abrirPestana(page: Page, nombre: string): Promise<void> {
  const lista = page.getByRole('tablist', { name: /^Secciones (de la ficha|del curso)$/ });
  await expect(lista).toBeVisible();
  const tab = lista.getByRole('tab', { name: nombre, exact: true });
  if (!(await tab.count())) await lista.getByRole('button', { name: 'Más' }).click();
  await tab.click();
}
