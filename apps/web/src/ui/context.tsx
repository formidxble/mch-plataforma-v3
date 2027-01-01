import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { friendlyError, type ApiClient, type Service } from '../lib/api';
import { sinSoloLectura } from '../lib/lectura';
import type { Session, SessionUser } from '../lib/session';
import { OPEN_FRESH_MS, type MutateOp, type MutateResultItem, type Rec, type SyncClient } from '../lib/sync';

export interface BootstrapInfo {
  appName?: string;
  tagline?: string;
  googleClientId?: string;
  allowedDomain?: string;
  activeYear: number;
  archivedYears?: number[];
}

export interface Toast {
  id: number;
  kind: 'ok' | 'error' | 'info';
  text: string;
  /** Acción del aviso («Deshacer»). */
  accion?: { label: string; hacer: () => void };
}

export interface AppCtx {
  api: ApiClient;
  sync: SyncClient;
  session: Session;
  user: SessionUser;
  /** La ficha abierta es de un curso que la persona solo puede leer. */
  lectura?: boolean;
  info: BootstrapInfo;
  logout: (reason?: string) => void;
  toast: (text: string, kind?: Toast['kind'], accion?: Toast['accion']) => void;
  /** Ejecuta una acción mostrando el error amigable si falla. Devuelve `undefined` en error. */
  run: <T>(fn: () => Promise<T>, okText?: string) => Promise<T | undefined>;
  /** Mutación optimista (0 ms percibidos) con rollback y toast si falla o hay conflicto `409`. */
  queue: (ops: MutateOp[], opts?: { year?: number; okText?: string; delayMs?: number; deshacer?: () => void }) => Promise<MutateResultItem[] | undefined>;
  /**
   * Guarda desde un formulario que se cierra en el acto. Si el servidor lo rechaza, el contenido no se pierde: queda un
   * aviso con «Guardar mi versión» y «Descartar».
   */
  commit: (ops: MutateOp[], okText?: string) => void;
  call: <T = Record<string, unknown>>(service: Service, action: string, payload?: Record<string, unknown>) => Promise<T>;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ value, children }: { value: AppCtx; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp fuera de AppProvider');
  return c;
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const push = useCallback((text: string, kind: Toast['kind'] = 'info', accion?: Toast['accion']) => {
    const id = ++seq.current;
    // El mismo aviso no se apila: reemplaza al anterior.
    setToasts((t) => [...t.filter((x) => x.text !== text || x.kind !== kind).slice(-3), { id, kind, text, ...(accion ? { accion } : {}) }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), accion ? 10_000 : kind === 'error' ? 8000 : 4000);
  }, []);
  const quitar = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  return { toasts, push, quitar };
}

export function makeRun(toast: AppCtx['toast']): AppCtx['run'] {
  return async (fn, okText) => {
    try {
      const out = await fn();
      if (okText) toast(okText, 'ok');
      return out;
    } catch (err) {
      toast(friendlyError(err), 'error');
      return undefined;
    }
  };
}

/** Evita envíos repetidos en lo que debe esperar al servidor: mientras corre, otra llamada no hace nada. */
export function useOnce(): [boolean, (fn: () => Promise<unknown>) => Promise<void>] {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const once = useCallback(async (fn: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return [busy, once];
}

export interface TablesState {
  data: Record<string, Rec[]>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

/**
 * Tablas de un mismo libro: pinta desde la caché local, se suscribe solo a sus tablas y comparte
 * el polling de 2 minutos por libro entre todos los componentes montados.
 */
export function useTables(tables: string[], opts: { year?: number; enabled?: boolean } = {}): TablesState {
  const { sync, user } = useApp();
  const ajenos = user.readCourses;
  const enabled = opts.enabled ?? true;
  const key = tables.join(',');
  const tablesVersion = useSyncExternalStore(
    useCallback((cb) => (enabled ? sync.subscribeTables(key ? key.split(',') : [], cb, opts.year) : () => {}), [sync, key, opts.year, enabled]),
    useCallback(() => (enabled ? sync.getTablesVersion(key ? key.split(',') : [], opts.year) : ''), [sync, key, opts.year, enabled]),
  );
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (maxAgeMs: number) => {
    if (!enabled || !key) return;
    setLoading(true);
    try {
      await sync.sync(key.split(','), { maxAgeMs, ...(opts.year !== undefined ? { year: opts.year } : {}) });
      setError(null);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [sync, key, opts.year, enabled]);
  const refresh = useCallback(() => load(0), [load]);

  useEffect(() => {
    if (!enabled || !key) return;
    const list = key.split(',');
    void sync.warm(list, opts.year !== undefined ? { year: opts.year } : {});
    void load(OPEN_FRESH_MS);
    return sync.watch(list, {
      ...(opts.year !== undefined ? { year: opts.year } : {}),
      onError: (err) => setError(friendlyError(err)),
      onOk: () => setError(null),
    });
  }, [load, sync, key, opts.year, enabled]);

  const data = useMemo(() => {
    const out: Record<string, Rec[]> = {};
    if (enabled && key) for (const t of key.split(',')) out[t] = sinSoloLectura(t, sync.select(t, opts.year), ajenos);
    else if (key) for (const t of key.split(',')) out[t] = [];
    return out;
    // `tablesVersion` cambia solo cuando cambia alguna tabla suscrita.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tablesVersion, key, opts.year, enabled, sync, ajenos]);

  return { data, loading, error, refresh };
}

/** Mapa id → registro. */
export function byId(list: Rec[]): Map<string, Rec> {
  return new Map(list.map((r) => [r.id, r]));
}

export const str = (v: unknown): string => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));

export function personName(u: Rec | undefined): string {
  if (!u) return '';
  const n = `${str(u.nombres)} ${str(u.apellidos)}`.trim();
  return n || str(u.email);
}

export function studentName(s: Rec | undefined): string {
  if (!s) return '';
  // Nombre social si está registrado; los documentos oficiales usan `nombreLegal` (docs/05).
  return `${str(s.nombre_social).trim() || str(s.nombres)} ${str(s.apellido_paterno)} ${str(s.apellido_materno)}`.replace(/\s+/g, ' ').trim() || s.id;
}
