import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ApiClient, friendlyError, type Transport } from '../lib/api';
import { loadSession, saveSession, type Session } from '../lib/session';
import type { KvStore } from '../lib/store';
import { SyncClient, type MutateOp, type Precarga } from '../lib/sync';
import { resetVista } from '../lib/vista';
import { ErrorBoundary } from './ErrorBoundary';
import { AppProvider, makeRun, useToasts, type AppCtx, type BootstrapInfo, type Toast } from './context';
import { Login } from './Login';

const cargarShell = () => import('./Shell');
const Shell = lazy(() => cargarShell().then(({ Shell }) => ({ default: Shell })));

/** Lo que toda persona necesita en la primera pantalla: viaja en la misma respuesta del ingreso (docs/03 §2.1). */
const PRECARGA = [
  { tables: ['users', 'courses', 'spaces', 'libro_config', 'plan_tasks'] },
  { tables: ['schedule_blocks', 'weekly_matrix', 'absences', 'calendar_events', 'school_weeks', 'class_suspensions', 'leave_requests', 'space_bookings'] },
];
const PRECARGA_VIGENTE_MS = 20_000;

export interface AppProps {
  transport: Transport;
  store: KvStore;
  storage?: Storage;
}

const fallbackYear = () => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric' }).format(new Date()));

/** Año activo confirmado por el servidor en esta sesión: evita partir en el año equivocado al recargar. */
const YEAR_KEY = 'mch:anio-activo';
const BOOTSTRAP_RETRY_MS = 5_000;
/** Tiempo máximo que espera la salida para terminar de guardar. */
const LOGOUT_FLUSH_MS = 8_000;

function rememberedYear(storage: Storage): number | null {
  try {
    const y = Number(storage.getItem(YEAR_KEY));
    return Number.isInteger(y) && y > 2000 ? y : null;
  } catch {
    return null;
  }
}

/** Guardado de un formulario ya cerrado que el servidor no aceptó. */
interface Rejected {
  id: number;
  label: string;
  reason: string;
  ops: MutateOp[];
}

/** Nombre reconocible de lo que no se guardó, para el aviso. */
function labelOf(ops: MutateOp[]): string {
  const d = ops[0]?.data ?? {};
  const name = [d.title, d.nombre, d.name, d.subject, d.reason].find((x) => typeof x === 'string' && x.trim() !== '') as string | undefined;
  return name ? `«${name.trim().slice(0, 60)}»` : 'un cambio';
}

const cambios = (n: number) => (n === 1 ? '1 cambio' : `${n} cambios`);

function initialBootstrapInfo(): BootstrapInfo | null {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim();
  if (!clientId) return null;
  const domain = import.meta.env.VITE_ALLOWED_DOMAIN?.trim();
  return {
    googleClientId: clientId,
    ...(domain ? { allowedDomain: domain } : {}),
    activeYear: fallbackYear(),
  };
}

export function App({ transport, store, storage = window.sessionStorage }: AppProps) {
  const [session, setSession] = useState<Session | null>(() => loadSession(storage, Date.now()));
  const [info, setInfo] = useState<BootstrapInfo | null>(initialBootstrapInfo);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { toasts, push, quitar } = useToasts();
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const syncRef = useRef<SyncClient | null>(null);
  const precarga = useRef<{ userId: string; at: number; datos: Precarga[] } | null>(null);
  const bootstrapError = useRef<string | null>(null);
  /** Año activo confirmado: sin él no se muestra la plataforma. */
  const [year, setYear] = useState<number | null>(() => rememberedYear(storage));
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);

  const [rejected, setRejected] = useState<Rejected[]>([]);
  const rejectedSeq = useRef(0);

  const closeSession = useCallback(
    (reason?: string) => {
      leavingRef.current = false;
      setLeaving(false);
      setRejected([]);
      const token = sessionRef.current?.token;
      sessionRef.current = null;
      precarga.current = null;
      syncRef.current?.cancelPending();
      setSession(null);
      storage.clear();
      resetVista();
      void store.clear();
      // En equipos compartidos, la siguiente persona parte en «Mi día», no en la última sección abierta.
      window.history.replaceState(null, '', '#/hoy');
      if (reason) setLoginError(reason);
      if (token) {
        // Registro del cierre en la bitácora; si falla, la sesión local ya está cerrada.
        const body = JSON.stringify({ action: 'auth.logout', token, payload: {} });
        void transport('API_CORE', body).catch(() => {});
      }
    },
    [storage, store, transport],
  );

  /** Antes de salir termina de guardar lo pendiente; si no se puede, lo dice en vez de perderlo en silencio. */
  const logout = useCallback(
    (reason?: string) => {
      const sync = syncRef.current;
      if (leavingRef.current) return;
      if (!sync || !sessionRef.current || sync.pendingWrites() === 0) return closeSession(reason);
      leavingRef.current = true;
      setLeaving(true);
      let timer: ReturnType<typeof setTimeout>;
      void Promise.race([sync.flush(), new Promise((r) => (timer = setTimeout(r, LOGOUT_FLUSH_MS)))]).finally(() => {
        clearTimeout(timer);
        // La sesión pudo vencer mientras se guardaba: ya está cerrada.
        if (!leavingRef.current) return;
        const left = sync.pendingWrites();
        if (left === 0) return closeSession(reason);
        if (!reason && !window.confirm(`No se pudo guardar ${cambios(left)} por falta de conexión. Si sale ahora, se perderán. ¿Salir de todos modos?`)) {
          leavingRef.current = false;
          setLeaving(false);
          return;
        }
        closeSession(`${reason ?? 'Sesión cerrada.'} Sin guardar por falta de conexión: ${cambios(left)}.`);
      });
    },
    [closeSession],
  );

  const onAuthError = useCallback(() => {
    if (!sessionRef.current) return;
    const left = syncRef.current?.pendingWrites() ?? 0;
    closeSession(`Su sesión expiró o fue revocada. Ingrese nuevamente.${left ? ` Sin guardar: ${cambios(left)}.` : ''}`);
  }, [closeSession]);

  const api = useMemo(() => new ApiClient(transport, () => sessionRef.current?.token ?? null, onAuthError), [transport, onAuthError]);

  // El año activo lo dice el servidor. Si no responde, se reintenta: con el año del equipo se guardaría en otro libro.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const load = () =>
      api
        .call<BootstrapInfo>('API_CORE', 'auth.bootstrap')
        .then(({ data }) => {
          if (stopped) return;
          setYear(data.activeYear || fallbackYear());
          setInfo((prev) => ({
            ...prev,
            ...data,
            googleClientId: data.googleClientId || prev?.googleClientId || '',
            allowedDomain: data.allowedDomain || prev?.allowedDomain,
            activeYear: data.activeYear || fallbackYear(),
          }));
          setLoginError((prev) => (prev === bootstrapError.current ? null : prev));
        })
        .catch((err) => {
          if (stopped) return;
          bootstrapError.current = friendlyError(err);
          if (!import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim()) setLoginError((prev) => prev ?? bootstrapError.current);
          timer = setTimeout(() => void load(), BOOTSTRAP_RETRY_MS);
        });
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [api]);

  useEffect(() => {
    if (!session || year === null) return;
    try {
      storage.setItem(YEAR_KEY, String(year));
    } catch {
      /* sin sessionStorage */
    }
  }, [session, year, storage]);

  const onCredential = useCallback(
    async (idToken: string) => {
      setBusy(true);
      setLoginError(null);
      try {
        // La interfaz se descarga mientras el servidor verifica la cuenta. Antes de esto no se baja nada de ella.
        void cargarShell().catch(() => {});
        const { data: res } = await api.call<Session & { precarga?: Precarga[] }>('API_CORE', 'auth.loginGoogle', { idToken, precarga: PRECARGA });
        const { precarga: datos, ...data } = res;
        await store.clear();
        precarga.current = datos?.length ? { userId: data.user.id, at: Date.now(), datos } : null;
        saveSession(storage, data);
        setSession(data);
      } catch (err) {
        setLoginError(friendlyError(err));
      } finally {
        setBusy(false);
      }
    },
    [api, storage, store],
  );

  const updateSession = useCallback(
    (s: Session) => {
      saveSession(storage, s);
      setSession(s);
    },
    [storage],
  );

  const activeYear = year ?? fallbackYear();
  const userId = session?.user.id;
  // Un cliente de sincronización por usuario: al cambiar de cuenta no se mezcla la caché.
  const sync = useMemo(() => {
    const client = new SyncClient(api, store, () => activeYear, userId);
    const p = precarga.current;
    if (p && p.userId === userId && Date.now() - p.at < PRECARGA_VIGENTE_MS) client.sembrar(p.datos);
    return client;
  }, [api, store, activeYear, userId]);
  syncRef.current = sync;

  const ready = !!session && year !== null;
  useEffect(() => {
    const cleanup = sync.installLifecycle();
    return () => {
      cleanup();
      sync.dispose();
    };
  }, [sync]);

  useEffect(() => {
    if (ready) void sync.restoreQueue((err) => push(friendlyError(err), 'error'));
  }, [sync, push, ready]);

  const commit = useCallback(
    (ops: MutateOp[], okText?: string) => {
      const client = syncRef.current;
      if (!client || ops.length === 0) return;
      client
        .queueMutate(ops, {
          delayMs: 0,
          onError: (err) => setRejected((list) => [...list, { id: ++rejectedSeq.current, label: labelOf(ops), reason: friendlyRejection(err), ops }]),
        })
        .then(
          () => okText && push(okText, 'ok'),
          () => {},
        );
    },
    [push],
  );

  const ctx = useMemo<AppCtx | null>(
    () =>
      session && year !== null
        ? {
            api,
            sync,
            session,
            user: session.user,
            info: { ...info, activeYear: year },
            logout,
            toast: push,
            run: makeRun(push),
            queue: (ops, opts) =>
              sync
                .queueMutate(ops, {
                  ...(opts?.year !== undefined ? { year: opts.year } : {}),
                  ...(opts?.delayMs !== undefined ? { delayMs: opts.delayMs } : {}),
                  onError: (err) => push(friendlyError(err), 'error'),
                })
                .then(
                  (res) => {
                    if (opts?.okText && res.some((r) => r.status === 'applied')) push(opts.okText, 'ok', opts.deshacer ? { label: 'Deshacer', hacer: opts.deshacer } : undefined);
                    return res;
                  },
                  () => undefined,
                ),
            commit,
            call: async (service, action, payload = {}) => (await api.call(service, action, payload)).data as never,
          }
        : null,
    [api, sync, session, info, year, logout, push, commit],
  );

  if (session && !ctx) {
    return (
      <main className="login">
        <p role="status">{loginError ? `${loginError} Reintentando…` : 'Conectando con el servidor…'}</p>
      </main>
    );
  }

  if (!ctx) {
    return (
      <>
        <Login info={info} error={loginError} busy={busy} onCredential={onCredential} />
        <Toasts toasts={toasts} quitar={quitar} />
      </>
    );
  }

  return (
    <AppProvider value={ctx}>
      <ErrorBoundary>
        <Suspense fallback={<p role="status">Cargando plataforma…</p>}>
          <Shell onSession={updateSession} />
        </Suspense>
      </ErrorBoundary>
      <div className="bars">
        <RejectedBar
          items={rejected}
          onDiscard={(r) => setRejected((list) => list.filter((x) => x.id !== r.id))}
          onRetry={(r) => {
            setRejected((list) => list.filter((x) => x.id !== r.id));
            // Se guarda sobre lo vigente: la persona ya vio que alguien lo cambió y decidió dejar su versión.
            const ops = r.ops.map((o) => ({ ...o, expectedRev: sync.get(o.table, o.id)?.rev ?? o.expectedRev }));
            commit(ops, 'Guardado.');
          }}
        />
        <StalledBar sync={sync} />
      </div>
      {leaving ? (
        <div className="leaving" role="status">
          Guardando sus últimos cambios antes de salir…
        </div>
      ) : null}
      <Toasts toasts={toasts} quitar={quitar} />
    </AppProvider>
  );
}

function friendlyRejection(err: unknown): string {
  const generic = friendlyError(err);
  return generic.startsWith('Otra persona modificó') ? 'Otra persona lo modificó mientras usted lo editaba.' : generic;
}

/** Lo que el servidor rechazó después de cerrar el formulario: nada de lo escrito se pierde sin decidirlo. */
function RejectedBar({ items, onRetry, onDiscard }: { items: Rejected[]; onRetry: (r: Rejected) => void; onDiscard: (r: Rejected) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="stalled rejected" role="alert">
      {items.map((r) => (
        <div key={r.id} className="rejected-row">
          <span>
            <strong>No se guardó {r.label}.</strong> {r.reason}
          </span>
          <button onClick={() => onRetry(r)}>Guardar mi versión</button>
          <button className="ghost" onClick={() => onDiscard(r)}>
            Descartar
          </button>
        </div>
      ))}
    </div>
  );
}

/** Barra visible en toda la plataforma mientras haya cambios que no se han podido enviar. */
function StalledBar({ sync }: { sync: SyncClient }) {
  useSyncExternalStore(
    useCallback((cb) => sync.subscribeActivity(cb), [sync]),
    useCallback(() => sync.getActivityVersion(), [sync]),
  );
  const stalled = sync.stalledWrites();
  if (!stalled) return null;
  return (
    <div className="stalled" role="status">
      <span>Sin conexión: {cambios(stalled.count)} en espera. Se guardará{stalled.count === 1 ? '' : 'n'} al reconectar.</span>
      <button onClick={() => sync.retryNow()}>Reintentar</button>
      <button className="ghost" onClick={() => window.confirm(`¿Descartar ${cambios(stalled.count)} sin guardar?`) && sync.discardPending()}>
        Descartar
      </button>
    </div>
  );
}

function Toasts({ toasts, quitar }: { toasts: Toast[]; quitar: (id: number) => void }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          {t.text}
          {t.accion ? (
            <button
              type="button"
              onClick={() => {
                quitar(t.id);
                t.accion!.hacer();
              }}
            >
              {t.accion.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
