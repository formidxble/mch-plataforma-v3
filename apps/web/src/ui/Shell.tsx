import { ArrowLeft, ChevronDown, ChevronLeft, Cloud, LogOut, Menu, Search, ShieldCheck, Wrench } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { instalarImpresion } from './imprimirAbierto';
import { type AppId, appOf, APPS, appsFor, can, effectiveProfile, entradaDe, entradasDe, forProfile, grupoDe, menuCorto, navFor, type NavItem, nombreDe, searchNav, vistaDe } from '../lib/nav';
import { DOCENTE_BASE, docenteElegido, docentesVigentes, sesionDocente } from '../lib/docenteVisto';
import { useVerComo, useViewProfile } from '../lib/vista';
import { displayName, firstLastName, IdleTracker, needsRefresh, type Session } from '../lib/session';
import type { NavBadge } from '../modules/material/navBadges';
import { useApp, useTables } from './context';
import { ErrorBoundary } from './ErrorBoundary';
import { AppIcon, NavIcon } from './icons';
import { Brand, Modal, VersionTag } from './kit';
import { PieMenu } from './PieMenu';
import { useHistorial, useOrigen } from './recordar';
import { match, navigate, useRoute } from './router';
import { VistasProvider } from './vistas';
import './shell.css';

const Hoy = lazy(() => import('../modules/gestion/Hoy').then((m) => ({ default: m.Hoy })));
const PendingActionsBtn = lazy(() => import('../modules/gestion/PendingActionsBtn'));
const MaterialNavBadges = lazy(() => import('../modules/material/MaterialNavBadges'));

const Calendario = lazy(() => import('../modules/gestion/Calendario').then((m) => ({ default: m.Calendario })));
const Espacios = lazy(() => import('../modules/gestion/Espacios').then((m) => ({ default: m.Espacios })));
const Horarios = lazy(() => import('../modules/gestion/Horarios').then((m) => ({ default: m.Horarios })));
const Permanentes = lazy(() => import('../modules/gestion/Permanentes').then((m) => ({ default: m.Permanentes })));
const MiPerfil = lazy(() => import('../modules/gestion/docente/MiPerfil').then((m) => ({ default: m.MiPerfil })));
const MiSemana = lazy(() => import('../modules/gestion/docente/Docente').then((m) => ({ default: m.MiSemana })));
const PedirEspacio = lazy(() => import('../modules/gestion/docente/Docente').then((m) => ({ default: m.PedirEspacio })));
const HojaSemanal = lazy(() => import('../modules/gestion/HojaSemanal').then((m) => ({ default: m.HojaSemanal })));
const Datos = lazy(() => import('../modules/gestion/Datos').then((m) => ({ default: m.Datos })));
const Ausencias = lazy(() => import('../modules/gestion/Tramites').then((m) => ({ default: m.Ausencias })));
const Plan = lazy(() => import('../modules/gestion/plan/Plan').then((m) => ({ default: m.Plan })));
const PlanGestion = lazy(() => import('../modules/gestion/plan/PlanGestion').then((m) => ({ default: m.PlanGestion })));
const Semana = lazy(() => import('../modules/gestion/Semana').then((m) => ({ default: m.Semana })));
const PanelDirectivo = lazy(() => import('../modules/gestion/PanelDirectivo').then((m) => ({ default: m.PanelDirectivo })));
const Noticias = lazy(() => import('../modules/gestion/Noticias').then((m) => ({ default: m.Noticias })));
const Libro = lazy(() => import('../modules/libro/Libro'));
const ControlAsistencia = lazy(() => import('../modules/libro/areas/asistencia/PaginaControl'));
const VistaDocente = lazy(() => import('../modules/libro/VistaDocente'));
const Material = lazy(() => import('../modules/material/Material'));
const Dotacion = lazy(() => import('../modules/dotacion/Dotacion'));
const Admin = lazy(() => import('../modules/admin/Admin'));
const Secretaria = lazy(() => import('../modules/secretaria/Secretaria'));
const Mantenimiento = lazy(() => import('../modules/dotacion/Mantenimiento'));

const ATAJO = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administración',
  directivo_utp: 'Directivo / UTP',
  convivencia: 'Convivencia',
  pie: 'PIE',
  docente: 'Docente',
  asistente_enfermeria: 'Enfermería',
  paradocente: 'Paradocente / Inspectoría',
  secretaria: 'Secretaría',
};

function routeView(path: string, items: NavItem[], profile: 'utp' | 'docente'): ReactNode {
  const allowed = (p: string) => items.some((i) => i.path === p);
  if (path === '/hoy') return <Hoy />;
  if (path === '/control-asistencia' && allowed(path)) return <ControlAsistencia />;
  if (path === '/semana') return <Semana />;
  if (path === '/calendario') return <Calendario />;
  const hoja = match('/semana/hoja/:lunes', path);
  if (hoja) return <HojaSemanal lunes={hoja.lunes!} />;
  if (path === '/datos' && allowed('/datos')) return <Datos />;
  // La dirección anterior de los permisos lleva a cada quien a lo suyo.
  if (path === '/mi-perfil' || ((path === '/permisos' || path === '/permisos-adm') && (profile === 'docente' || !allowed('/permisos-adm')))) return <MiPerfil />;
  if (path === '/permisos-adm' || path === '/permisos') return <Ausencias />;
  if (path === '/espacios') return <Espacios />;
  if (path === '/horarios') return <Horarios />;
  if (path === '/permanentes') return <Permanentes />;
  if (path === '/mi-semana') return <MiSemana />;
  if (path === '/pedir-espacio') return <PedirEspacio />;
  if (path === '/panel-directivo' && allowed('/panel-directivo')) return <PanelDirectivo />;
  if (path === '/noticias' && allowed('/noticias')) return <Noticias />;
  if (path === '/plan-utp' && allowed('/plan-utp')) return <Plan />;
  if (path === '/plan-gestion' && allowed('/plan-gestion')) return <PlanGestion />;
  if (path === '/libro' && (allowed('/libro') || allowed('/libro/enfermeria'))) return <Libro path={allowed('/libro') ? path : '/libro/enfermeria'} />;
  if ((path === '/libro/panel' && allowed('/libro/panel')) || (path === '/acuerdos' && allowed('/acuerdos'))) return <Libro path={path} />;
  // Casos: también entra quien recibió acceso a uno; la página muestra solo lo que el servidor le entrega.
  if ((path === '/libro/casos' || match('/libro/casos/:id', path)) && allowed('/libro')) return <Libro path={path} />;
  // Áreas del Libro: «/libro/<área>» y sus subrutas; el permiso es el del ítem del menú.
  if (path.startsWith('/libro/') && items.some((i) => i.path.startsWith('/libro/') && (path === i.path || path.startsWith(`${i.path}/`)))) return <Libro path={path} />;
  if ((path === '/cursos' || match('/cursos/:id', path)) && allowed('/cursos')) return <Libro path={path} />;
  if ((path === '/estudiantes' && allowed('/estudiantes')) || (match('/estudiantes/:id', path) && (allowed('/estudiantes') || allowed('/cursos')))) return <Libro path={path} />;
  // Clases y Material: cada ítem del menú abre su vista (el permiso lo decide `allowed`).
  if (items.some((i) => i.app === 'material' && i.path === path)) return <Material path={path} />;
  if (match('/planificador/:id', path) && allowed('/planificador')) return <Material path={path} />;
  if (path === '/matricula' && allowed('/matricula')) return <Secretaria />;
  if (path === '/dotacion' && allowed('/dotacion')) return <Dotacion />;
  if (path.startsWith('/mantenimiento/') && allowed(path)) return <Mantenimiento path={path} />;
  if (path.startsWith('/admin/') && items.some((i) => i.path === path)) return <Admin path={path} />;
  return (
    <section className="page">
      <h1>Página no disponible</h1>
      <p className="muted">La dirección no existe o su perfil no tiene acceso.</p>
      <button onClick={() => navigate('/hoy')}>Ir a Hoy</button>
    </section>
  );
}

export function Shell({ onSession }: { onSession: (s: Session) => void }) {
  const { user, info, logout, api, session, toast } = useApp();
  const path = useRoute();
  useHistorial();
  useEffect(instalarImpresion, []);
  const propios = useMemo(() => navFor(user, info.activeYear), [user, info.activeYear]);
  const canUtp = can(user, 'core.gestion_edit');
  const [profile, setProfile] = useViewProfile();
  const viewProfile = effectiveProfile(user, profile);
  // El Libro se puede mirar como un docente si se ve completo: con un alcance menor, la vista previa quedaría incompleta.
  const puedeVerLibro = canUtp && can(user, 'libro.edit_fichas') && user.courses.includes('*');
  const libroDocente = puedeVerLibro && viewProfile === 'docente';
  const [personaId, setPersona] = useVerComo();
  const personas = useTables(['users', 'courses'], { enabled: libroDocente });
  const docentes = useMemo(() => docentesVigentes(personas.data.users ?? []), [personas.data.users]);
  const visto = useMemo(() => {
    const p = docenteElegido(docentes, personaId);
    return p ? sesionDocente(p, personas.data.users ?? [], personas.data.courses ?? []) : null;
  }, [docentes, personaId, personas.data.users, personas.data.courses]);
  const items = useMemo(
    () => (libroDocente ? [...propios.filter((i) => i.app !== 'libro'), ...navFor(visto ?? DOCENTE_BASE, info.activeYear).filter((i) => i.app === 'libro')] : propios),
    [propios, libroDocente, visto, info.activeYear],
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => sessionStorage.getItem('mch.menu') === 'contraido');
  useEffect(() => sessionStorage.setItem('mch.menu', collapsed ? 'contraido' : 'abierto'), [collapsed]);
  const [palette, setPalette] = useState(false);
  const idle = useRef(new IdleTracker(() => Date.now()));

  // Renovación del token antes de que expire (solo con uso activo).
  useEffect(() => {
    const timer = setInterval(async () => {
      if (!needsRefresh(session, Date.now()) || idle.current.state() !== 'active') return;
      try {
        const { data } = await api.call<Session>('API_CORE', 'auth.refresh');
        onSession(data);
      } catch {
        /* AUTH_* ya cierra la sesión; otros errores se reintentan en el siguiente ciclo */
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [api, session, onSession]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => setMenuOpen(false), [path]);

  const currentApp = appOf(path);
  const apps = useMemo(() => appsFor(items), [items]);
  // En el menú móvil se puede mirar otra aplicación sin salir de la página actual.
  const [drawerApp, setDrawerApp] = useState<AppId>(currentApp);
  useEffect(() => setDrawerApp(currentApp), [currentApp]);
  const shownApp = menuOpen ? drawerApp : currentApp;
  const appDef = APPS.find((a) => a.id === shownApp) ?? APPS[0]!;

  const menuItems = useMemo(() => forProfile(items, viewProfile), [items, viewProfile]);
  const sections = useMemo(() => {
    const g = new Map<string, NavItem[]>();
    for (const i of entradasDe(menuItems, viewProfile).filter((x) => x.app === shownApp)) g.set(i.section, [...(g.get(i.section) ?? []), i]);
    return [...g.entries()];
  }, [menuItems, shownApp, viewProfile]);

  /** Enfermería entra al Libro por su propia página. */
  const firstOf = (app: AppId) => (app === 'libro' && !items.some((i) => i.path === '/libro') && items.some((i) => i.path === '/libro/enfermeria') ? '/libro/enfermeria' : (menuItems.find((i) => i.app === app && !i.hidden)?.path ?? '/hoy'));
  // Sección activa: la ruta del menú más larga que contiene la actual (así «/libro/panel» no marca también «/libro»).
  const activePath = items.reduce<string>((best, i) => ((path === i.path || (i.path !== '/hoy' && path.startsWith(`${i.path}/`))) && i.path.length > best.length ? i.path : best), '');
  // El banco tiene una sola entrada: sus ciclos y el buscador son vistas de ella.
  const enBanco = /^\/(banco-|buscador)/.test(activePath);
  const entrada = entradaDe(activePath, menuItems, viewProfile);
  const active = (p: string) => p === entrada || (enBanco && p === '/banco');

  const corto = useMemo(() => menuCorto(user, menuItems), [user, menuItems]);
  const enCorto = (c: { path: string }) => active(c.path);
  const [mas, setMas] = useState(() => sessionStorage.getItem('mch.mas') === '1');
  useEffect(() => sessionStorage.setItem('mch.mas', mas ? '1' : ''), [mas]);
  // Si la página abierta está en «Más», el menú la muestra marcada.
  const enMas = !!corto && !corto.principal.some(enCorto) && corto.mas.some(([, l]) => l.some((i) => active(i.path)));
  const masAbierto = mas || enMas;

  const roleLabel = ROLE_LABELS[user.role] ?? user.role;
  // Mantenimiento se abre solo desde el panel UTP de Actividades (o desde Actividades, si la persona no tiene ese panel).
  const showAdmin = shownApp === 'actividades' && (viewProfile === 'utp' || !canUtp) && items.some((i) => i.app === 'admin');
  const [badges, setBadges] = useState<Record<string, NavBadge | undefined>>({});
  const grupo = useMemo(() => grupoDe(vistaDe(path), menuItems, viewProfile), [path, menuItems, viewProfile]);
  const mainView = useMemo(() => routeView(path, items, viewProfile), [path, items, viewProfile]);

  return (
    <div className={`shell app-${currentApp} ${menuOpen ? 'menu-open' : ''} ${collapsed ? 'collapsed' : ''}`}>
      {/* Solo en el celular (≤ 900 px): en el computador todo esto vive en el menú lateral. */}
      <header className="topbar">
        <button className="icon menu-toggle" aria-label="Menú" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
          <Menu size={20} aria-hidden="true" />
        </button>
        <a className="brand" href="#/hoy">
          <Brand />
          <span className="brand-text">Colegio Marina de Chile</span>
          <VersionTag />
        </a>
        <div className="top-actions">
          <a className="user-chip" href="#/mi-perfil" title={`Mi perfil · ${roleLabel}`}>
            <ShieldCheck size={15} aria-hidden="true" />
            <span className="user-name">{firstLastName(user)}</span>
          </a>
          <button className="logout" aria-label="Salir" onClick={() => logout()}>
            <LogOut size={15} aria-hidden="true" />
            <span>Salir</span>
          </button>
        </div>
      </header>
      <div className="frame">
        <nav className={`sidebar side-${shownApp}`} aria-label="Navegación principal">
          <div className="side-cab">
            <div className="side-marca">
              <a href="#/hoy" title="Colegio Marina de Chile">
                <Brand />
                <strong>Marina de Chile</strong>
              </a>
              <VersionTag />
              <button className="icon collapse-toggle" aria-label={collapsed ? 'Expandir panel lateral' : 'Contraer panel lateral'} aria-pressed={collapsed} onClick={() => setCollapsed((c) => !c)}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
            </div>
            <button
              className="side-buscar"
              title={`Buscar sección (${ATAJO})`}
              onClick={() => {
                setMenuOpen(false);
                setPalette(true);
              }}
            >
              <Search size={15} aria-hidden="true" />
              <span>Buscar sección</span>
              <kbd aria-hidden="true">{ATAJO}</kbd>
            </button>
            {apps.length > 1 && !corto ? (
              <nav className="app-sel" aria-label="Aplicaciones">
                {apps.map((a) => (
                  <a key={a.id} href={`#${firstOf(a.id)}`} title={a.label} aria-label={a.label} className={a.id === currentApp ? 'active' : ''} aria-current={a.id === currentApp ? 'page' : undefined}>
                    <AppIcon app={a.id} size={17} />
                    <span>{a.corto ?? a.label}</span>
                  </a>
                ))}
              </nav>
            ) : null}
          </div>
          <div className="side-head">
            <span className={appDef.id === 'material' || appDef.id === 'libro' ? 'side-icon' : 'side-icon crest'}>{appDef.id === 'material' || appDef.id === 'libro' ? <AppIcon app={appDef.id} size={18} /> : <Brand />}</span>
            <span className="side-title">
              <strong>{appDef.label}</strong>
              <small>{(appDef.id === 'actividades' && viewProfile === 'docente') || (appDef.id === 'libro' && libroDocente) ? 'Portal docente' : appDef.subtitle}</small>
            </span>
          </div>
          <div className="side-body">
            {apps.length > 1 && !corto ? (
              <div className="side-apps" role="group" aria-label="Aplicación">
                {apps.map((a) => (
                  <button key={a.id} className={a.id === shownApp ? 'active' : ''} aria-pressed={a.id === shownApp} onClick={() => setDrawerApp(a.id)}>
                    <AppIcon app={a.id} size={15} />
                    {a.label}
                  </button>
                ))}
              </div>
            ) : null}
            {corto ? (
              <div className="nav-group">
                {corto.principal.map((c) => (
                  <a key={c.path} href={`#${c.path}`} onClick={() => setMenuOpen(false)} className={enCorto(c) ? 'active' : ''} aria-current={enCorto(c) ? 'page' : undefined} title={c.label}>
                    <NavIcon name={c.icon} />
                    <span>{c.label}</span>
                  </a>
                ))}
                <button type="button" className="nav-mas" aria-expanded={masAbierto} onClick={() => setMas(!masAbierto)} title="Más">
                  <NavIcon name="mas" />
                  <span>Más</span>
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
              </div>
            ) : null}
            {(corto ? (masAbierto ? corto.mas : []) : sections).map(([section, list]) => (
              <div key={section || 'menu'} className="nav-group">
                {section ? <h3>{section}</h3> : null}
                {list.map((i) => (
                  <a key={i.path} href={`#${i.path}`} onClick={() => setMenuOpen(false)} className={active(i.path) ? 'active' : ''} aria-current={active(i.path) ? 'page' : undefined} title={i.label}>
                    <NavIcon name={i.icon} />
                    <span>{i.label}</span>
                    {i.badge && badges[i.badge] ? <span className={`nav-badge ${badges[i.badge]!.tone}`} aria-hidden="true">{badges[i.badge]!.text}</span> : null}
                  </a>
                ))}
              </div>
            ))}
            <div className="side-foot">
              {shownApp === 'actividades' ? (
                <SyncIndicator showPending={canUtp} />
              ) : (
                <>
                  {shownApp === 'admin' ? (
                    <div className="side-saved">
                      <Cloud size={15} aria-hidden="true" />
                      <span className="side-label">
                        <strong>
                          Guardado en la plataforma
                        </strong>
                        <small>Uso interno de UTP. Los datos se guardan en la base de la plataforma, con su sesión.</small>
                      </span>
                    </div>
                  ) : null}
                  <div className={shownApp === 'admin' ? 'side-status admin-hide' : 'side-status'}>
                    <span className="side-sync" title="Datos al día">
                      <span className="dot" aria-hidden="true" />
                      <span className="side-label">{shownApp === 'material' && badges['ciclo:'] ? `${badges['ciclo:'].text} recursos` : `Año escolar ${info.activeYear}`}</span>
                    </span>
                  </div>
                </>
              )}
              {(shownApp === 'actividades' && canUtp) || (shownApp === 'libro' && puedeVerLibro) ? (
                <div className="side-profile" role="group" aria-label="Perfil de vista">
                  {(['utp', 'docente'] as const).map((p) => (
                    <button
                      key={p}
                      className={profile === p ? 'active' : ''}
                      aria-pressed={profile === p}
                      onClick={() => {
                        setProfile(p);
                        if (shownApp !== 'libro') return navigate('/hoy');
                        // En el Libro se compara la misma página; si el docente no la tiene, se parte por su inicio.
                        setMenuOpen(false);
                        if (currentApp !== 'libro' || (p === 'docente' && !navFor(DOCENTE_BASE, info.activeYear).some((i) => i.path === activePath))) navigate('/libro');
                      }}
                    >
                      {p === 'utp' ? 'UTP' : 'Docente'}
                    </button>
                  ))}
                </div>
              ) : null}
              {shownApp === 'admin' ? (
                <a className="side-link" href="#/hoy" title="Volver a la plataforma">
                  <ArrowLeft size={14} aria-hidden="true" />
                  <span>Volver a la plataforma</span>
                </a>
              ) : showAdmin ? (
                <a className="side-link" href={`#${firstOf('admin')}`} title="Mantenimiento">
                  <Wrench size={14} aria-hidden="true" />
                  <span>Mantenimiento</span>
                </a>
              ) : null}
            </div>
          </div>
          <PieMenu />
          <div className="side-cuenta">
            <a className={path === '/mi-perfil' ? 'side-perfil active' : 'side-perfil'} href="#/mi-perfil" title={`Mi perfil: ${displayName(user)} · ${roleLabel}`} aria-label="Mi perfil" onClick={() => setMenuOpen(false)}>
            <span className="side-avatar" aria-hidden="true">
              {`${user.nombres.trim()[0] ?? ''}${user.apellidos.trim()[0] ?? ''}`.toUpperCase()}
            </span>
            <span className="side-quien">
              <strong>{firstLastName(user)}</strong>
              <small>{roleLabel} · Mi perfil</small>
            </span>
            </a>
            <button className="icon side-salir" aria-label="Salir" title="Salir" onClick={() => logout()}>
              <LogOut size={16} aria-hidden="true" />
            </button>
          </div>
        </nav>
        <main className="content" id="contenido">
          <ErrorBoundary resetKey={path}>
            <Volver items={menuItems} path={path} profile={profile} />
            <VistasProvider grupo={grupo} path={vistaDe(path)}>
              <Suspense fallback={<p className="muted">Cargando módulo…</p>}>
                {libroDocente && currentApp === 'libro' ? (
                  <VistaDocente docentes={docentes} visto={visto} cargando={personas.loading} onElegir={setPersona} onSalir={() => setProfile('utp')}>
                    {mainView}
                  </VistaDocente>
                ) : (
                  mainView
                )}
              </Suspense>
            </VistasProvider>
          </ErrorBoundary>
        </main>
      </div>
      <Suspense fallback={null}>{shownApp === 'material' ? <MaterialNavBadges user={user} onChange={setBadges} /> : null}</Suspense>
      {palette ? <Palette items={menuItems} onClose={() => setPalette(false)} /> : null}
      <IdleGuard idle={idle} logout={logout} toast={toast} />
    </div>
  );
}

/** Quien llegó pulsando algo dentro de una pantalla vuelve a esa misma fila, con sus filtros. */
function Volver({ items, path, profile }: { items: NavItem[]; path: string; profile: 'utp' | 'docente' }) {
  const origen = useOrigen();
  if (!origen || origen === path) return null;
  const item = items.reduce<NavItem | undefined>((best, i) => ((origen === i.path || origen.startsWith(`${i.path}/`)) && i.path.length > (best?.path.length ?? 0) ? i : best), undefined);
  const nombre = match('/cursos/:id', origen) ? 'la ficha del curso' : match('/estudiantes/:id', origen) ? 'la ficha del estudiante' : item && nombreDe(item, items, profile);
  if (!nombre) return null;
  return (
    <button type="button" className="lnk volver" onClick={() => window.history.back()}>
      <ArrowLeft size={14} aria-hidden="true" /> Volver a {nombre}
    </button>
  );
}

/** Indicador liviano de sincronización (0 tablas suscritas); el botón de acciones pendientes se carga aparte. */
function SyncIndicator({ showPending }: { showPending: boolean }) {
  const { sync } = useApp();
  useSyncExternalStore(
    useCallback((cb: () => void) => sync.subscribeActivity(cb), [sync]),
    useCallback(() => sync.getActivityVersion(), [sync]),
  );
  const state = sync.pendingWrites() > 0 ? 'saving' : sync.pendingRequests() > 0 ? 'syncing' : 'idle';
  const label = state === 'saving' ? 'Guardando…' : state === 'syncing' ? 'Sincronizando…' : 'Sincronizado';
  return (
    <div className="side-status act-status">
      <span className={`side-sync${state !== 'idle' ? ' busy' : ''}`} title={state !== 'idle' ? 'Guardando o trayendo cambios' : 'Datos al día'} role="status">
        <span className="dot" aria-hidden="true" />
        <span className="side-label">{label}</span>
      </span>
      {showPending ? (
        <Suspense fallback={null}>
          <PendingActionsBtn />
        </Suspense>
      ) : null}
    </div>
  );
}

/** Aísla el temporizador de 1 s para que la cuenta regresiva no re-renderice el Shell ni `<main>`. */
function IdleGuard({ idle, logout, toast }: { idle: React.MutableRefObject<IdleTracker>; logout: (reason?: string) => void; toast: (msg: string, kind?: 'ok' | 'error' | 'info') => void }) {
  const [warnLeft, setWarnLeft] = useState<number | null>(null);
  useEffect(() => {
    const touch = () => idle.current.touch();
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, touch, { passive: true });
    const timer = setInterval(() => {
      const st = idle.current.state();
      if (st === 'expired') logout('Sesión cerrada por inactividad.');
      else setWarnLeft(st === 'warning' ? idle.current.secondsLeft() : null);
    }, 1000);
    return () => {
      for (const e of events) window.removeEventListener(e, touch);
      clearInterval(timer);
    };
  }, [idle, logout]);
  if (warnLeft === null) return null;
  return (
    <Modal title="¿Sigue ahí?" onClose={() => idle.current.touch()}>
      <p>Por seguridad, la sesión se cerrará en {warnLeft} segundos por inactividad.</p>
      <div className="row end">
        <button className="ghost" onClick={() => logout()}>
          Cerrar sesión
        </button>
        <button
          onClick={() => {
            idle.current.touch();
            setWarnLeft(null);
            toast('Sesión extendida.', 'ok');
          }}
        >
          Seguir trabajando
        </button>
      </div>
    </Modal>
  );
}

function Palette({ items, onClose }: { items: NavItem[]; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const results = searchNav(items, q);
  const go = (i: NavItem | undefined) => {
    if (!i) return;
    navigate(i.path);
    onClose();
  };
  return (
    <Modal title="Búsqueda rápida" onClose={onClose}>
      <input
        autoFocus
        className="palette-input"
        placeholder="Escriba una sección (p. ej. «permisos», «banco», «cursos»)"
        value={q}
        aria-label="Buscar sección"
        onChange={(e) => {
          setQ(e.target.value);
          setSel(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setSel((s) => Math.min(s + 1, results.length - 1));
          else if (e.key === 'ArrowUp') setSel((s) => Math.max(s - 1, 0));
          else if (e.key === 'Enter') {
            // Al cerrar, el foco vuelve al botón «Buscar sección»: sin esto, el mismo Enter lo pulsaría de nuevo.
            e.preventDefault();
            go(results[sel]);
          }
        }}
      />
      <ul className="palette-list" role="listbox">
        {results.map((r, i) => (
          <li key={r.path} role="option" aria-selected={i === sel}>
            <button className={i === sel ? 'selected' : ''} onClick={() => go(r)}>
              <span>{r.label}</span> <span className="muted small">{APPS.find((a) => a.id === r.app)?.label}</span>
            </button>
          </li>
        ))}
        {results.length === 0 ? <li className="muted">Sin resultados.</li> : null}
      </ul>
    </Modal>
  );
}

