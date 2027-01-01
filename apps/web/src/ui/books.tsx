/**
 * Lectura de Actividades por fecha: cada día usa el libro de SU año y lo que tiene fecha se suma entre libros
 * (reglas en `lib/anios.ts`). Reemplaza a `useTables` en toda pantalla que mire días, semanas o meses.
 */
import { CalendarClock } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { bookPlan, isClosedYear, isDay, isMerged, mergeYears, weekRows, yearOf, yearsFor } from '../lib/anios';
import { ApiError } from '../lib/api';
import { mondayOf } from '../lib/dates';
import type { Rec } from '../lib/sync';
import { useApp, useTables } from './context';
import { EnPieMenu } from './PieMenu';
import './anios.css';

/** `none`: el libro de ese año no existe (respuesta del servidor), así que no hay nada que mostrar de él. */
export type BookStatus = 'ok' | 'loading' | 'none' | 'error';

export interface Books {
  active: number;
  /** Años de las fechas que se miran. */
  years: number[];
  /** Tablas para las fechas pedidas (un día o una semana de lunes a viernes). */
  data: Record<string, Rec[]>;
  /** Tablas para una fecha: útil si el rango cubre más de una semana. */
  on: (date: string) => Record<string, Rec[]>;
  /** Una tabla tal como está en el libro de un año. */
  book: (table: string, year: number) => Rec[];
  status: (year: number) => BookStatus;
  /** Los libros de todas las fechas pedidas respondieron: solo entonces un vacío o un cero significa «no hay». */
  ready: boolean;
  /** Años que solo aportan lo que cruza (el anterior o el activo) y no respondieron. */
  missing: number[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useBooks(tables: string[], dates: string[], opts: { enabled?: boolean } = {}): Books {
  const { sync, info } = useApp();
  const enabled = opts.enabled ?? true;
  const active = info.activeYear;
  const g = useTables(tables, { enabled });
  const tablesKey = tables.join(',');
  const datesKey = dates.join(',');
  const archivedKey = (info.archivedYears ?? []).join(',');
  const [failed, setFailed] = useState<Record<number, 'none' | 'error'>>({});
  const [busy, setBusy] = useState(0);

  const { years, plan, planKey } = useMemo(() => {
    const y = yearsFor(datesKey.split(','));
    const p = bookPlan(tablesKey.split(','), y, active, archivedKey ? archivedKey.split(',').map(Number) : []);
    return { years: y, plan: p, planKey: [...p.keys()].join(',') };
  }, [tablesKey, datesKey, active, archivedKey]);

  const otherEntries = useMemo(() => [...plan.entries()].filter(([y]) => y !== active).map(([year, ts]) => ({ year, tables: ts })), [plan, active]);
  const otherVersion = useSyncExternalStore(
    useCallback((cb) => (enabled && otherEntries.length ? sync.subscribeBookTables(otherEntries, cb) : () => {}), [sync, enabled, otherEntries]),
    useCallback(() => (enabled && otherEntries.length ? sync.getBookTablesVersion(otherEntries) : ''), [sync, enabled, otherEntries]),
  );
  const lastVisLoad = useRef(0);

  /** Trae los libros que no son el activo. Los cerrados no cambian: basta una vez por sesión. */
  const loadOthers = useCallback(
    async (force = false) => {
      const list = [...plan.entries()].filter(([y, t]) => y !== active && (force || !isClosedYear(y, active) || t.some((x) => !sync.wasFetched(x, y))));
      if (!list.length) return;
      setBusy((n) => n + 1);
      await Promise.all(
        list.map(([y, t]) =>
          sync.sync(t, { year: y }).then(
            () => setFailed(({ [y]: _ok, ...rest }) => rest),
            (err: unknown) => setFailed((f) => ({ ...f, [y]: err instanceof ApiError && err.code === 'VALIDATION_ERROR' ? 'none' : 'error' })),
          ),
        ),
      );
      setBusy((n) => n - 1);
    },
    // `planKey` resume el plan: cambia solo si cambian los años o las tablas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sync, active, planKey, tablesKey],
  );
  useEffect(() => {
    if (!enabled) return;
    void loadOthers();
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastVisLoad.current < 15_000) return;
      lastVisLoad.current = now;
      void loadOthers();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [enabled, loadOthers]);

  const view = useMemo(() => {
    const list = tablesKey.split(',');
    const synced = (y: number) => (plan.get(y) ?? list).every((t) => sync.isSynced(t, y));
    const status = (y: number): BookStatus => (synced(y) ? 'ok' : y === active ? (g.error ? 'error' : 'loading') : (failed[y] ?? 'loading'));
    const book = (t: string, y: number) => (enabled ? sync.select(t, y) : []);
    const merged: Record<string, Rec[]> = {};
    if (enabled) for (const t of list) if (isMerged(t)) merged[t] = mergeYears(new Map([...plan].filter(([, ts]) => ts.includes(t)).map(([y]) => [y, sync.selectAll(t, y)])), active);
    const pick = (ds: string[]): Record<string, Rec[]> => {
      const out: Record<string, Rec[]> = {};
      const valid = ds.filter(isDay);
      for (const t of list) out[t] = isMerged(t) ? (merged[t] ?? []) : !valid.length ? [] : t === 'school_weeks' ? book(t, yearOf(mondayOf(valid[0]!))) : weekRows((y) => book(t, y), valid);
      return out;
    };
    const cache = new Map<string, Record<string, Rec[]>>();
    const on = (d: string) => {
      const hit = cache.get(d) ?? pick([d]);
      cache.set(d, hit);
      return hit;
    };
    const others = [...plan.keys()].filter((y) => !years.includes(y));
    return {
      data: pick(datesKey.split(',')),
      on,
      book,
      status,
      ready: years.every((y) => ['ok', 'none'].includes(status(y))),
      missing: others.filter((y) => status(y) === 'error'),
    };
    // `g.data` cambia cuando muta el año activo; `otherVersion` cuando muta algún otro año.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.data, otherVersion, sync, enabled, active, tablesKey, datesKey, planKey, failed, g.error]);

  const { refresh: refreshActive } = g;
  const refresh = useCallback(async () => {
    await Promise.all([refreshActive(), loadOthers(true)]);
  }, [refreshActive, loadOthers]);

  return { active, years, ...view, loading: g.loading || busy > 0, error: g.error, refresh };
}

/**
 * Avisos sobre los años que se miran. Lo que solo informa (año cerrado o sin libro) va al pie del menú, sobre el nombre;
 * lo que impide ver datos (cargando o sin respuesta) queda en la página, donde faltan. `children`: qué hacer en un año
 * cerrado. `aqui`: todo en la página, si el aviso reemplaza al contenido.
 */
export function YearNotice({ g, children, aqui }: { g: Books; children?: ReactNode; aqui?: boolean }) {
  const retry = (
    <button type="button" className="lnk" onClick={() => void g.refresh()}>
      Reintentar
    </button>
  );
  const pendiente = (y: number): ReactNode => {
    const st = g.status(y);
    if (st === 'loading') return <>Cargando datos de {y}…</>;
    // El error del año activo ya lo muestra `Status`.
    return st === 'error' && y !== g.active ? <>No se pudieron consultar los datos de {y}. {retry}</> : null;
  };
  /** Título y detalle del aviso de un año que se puede mirar, pero no como el activo. */
  const informa = (y: number): [string, ReactNode] | null => {
    const st = g.status(y);
    if (st === 'none') return y > g.active ? [`${y} todavía no tiene libro:`, `se crea al cerrar ${g.active}. Solo se ve lo ya registrado.`] : [`No hay datos de ${y}.`, null];
    if (st !== 'ok' || !isClosedYear(y, g.active)) return null;
    return [`${y} está cerrado:`, <>se puede consultar, pero no editar.{children ? <> {children}</> : null}</>];
  };
  const avisos = g.years.flatMap((y) => {
    const a = informa(y);
    return a
      ? [
          <div key={y} className="alert warn year-note" role="status" title={a[0].replace(/[:.]$/, '')}>
            <CalendarClock size={15} aria-hidden="true" />
            <span>
              <b>{a[0]}</b> {a[1]}
            </span>
          </div>,
        ]
      : [];
  });
  return (
    <>
      {g.years.map((y) => {
        const text = pendiente(y);
        return text ? (
          <div key={y} className="alert info year-note" role="status">
            <span>{text}</span>
          </div>
        ) : null;
      })}
      {aqui ? avisos : avisos.length ? <EnPieMenu>{avisos}</EnPieMenu> : null}
      {g.missing.length ? (
        <div className="alert warn year-note" role="status">
          <span>
            No se pudo consultar {g.missing.join(' ni ')}: pueden faltar ausencias o actividades que vienen de ese año. {retry}
          </span>
        </div>
      ) : null}
    </>
  );
}
