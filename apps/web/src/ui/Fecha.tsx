/**
 * El tiempo de una pantalla va siempre junto a su título (`EnTitulo`), nunca bajo las pestañas: primero qué página es,
 * después de cuándo. Un día, una semana o un mes se recorren con flechas (`NavFecha`, `NavMes`, `NavLista`); un período
 * con pocas opciones, como los dos semestres, se muestra entero en botones (`Periodos`).
 */
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { todayIso } from '../lib/dates';
import { monthLabel, shiftMonth } from '../lib/evaluaciones';
import './fecha.css';

let hueco: HTMLElement | null = null;
const oyentes = new Set<() => void>();
const ponerHueco = (e: HTMLElement | null) => {
  hueco = e;
  for (const f of oyentes) f();
};

/** Título de la página con el lugar del tiempo al lado. Lo usan todos los encabezados. */
export function TituloTiempo({ children }: { children: ReactNode }) {
  return (
    <div className="tit-fila">
      {children}
      <div className="tit-tiempo" ref={ponerHueco} />
    </div>
  );
}

/** Lleva un control de tiempo junto al título, aunque lo dibuje una parte interior de la página. */
export function EnTitulo({ children }: { children: ReactNode }) {
  const destino = useSyncExternalStore(
    (f) => (oyentes.add(f), () => oyentes.delete(f)),
    () => hueco,
  );
  return destino ? createPortal(children, destino) : null;
}

interface Props {
  /** Fecha que se mira (AAAA-MM-DD). */
  date: string;
  /** Lo que se lee al centro: el día, la semana o el mes. */
  children: ReactNode;
  onChange: (d: string) => void;
  prev: { label: string; date: string };
  next: { label: string; date: string };
  /** Último día que se puede mirar. */
  max?: string;
  /** A dónde lleva «Hoy» (cada pantalla decide qué hace con el fin de semana). */
  hoy: string;
  /** Ya se mira el período de hoy: el botón queda en su lugar, pero sin acción. */
  esHoy: boolean;
  className?: string;
}

export function NavFecha({ date, children, onChange, prev, next, hoy, esHoy, max, className }: Props) {
  return (
    <div className={`navfecha ${className ?? ''}`} role="group" aria-label="Cambiar fecha">
      <button type="button" className="nf-paso" aria-label={prev.label} title={prev.label} onClick={() => onChange(prev.date)}>
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <span className="nf-centro">
        {children}
        <CalendarDays size={15} aria-hidden="true" />
        <input
          type="date"
          aria-label="Ir a una fecha"
          title="Ir a una fecha"
          value={date}
          max={max}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker();
            } catch {
              /* Navegador sin calendario propio: se escribe la fecha. */
            }
          }}
          onChange={(e) => /^2\d{3}-\d{2}-\d{2}$/.test(e.target.value) && onChange(e.target.value)}
        />
      </span>
      <button type="button" className="nf-paso" aria-label={next.label} title={next.label} disabled={!!max && next.date > max} onClick={() => onChange(next.date)}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      <button type="button" className="nf-hoy" disabled={esHoy} title={esHoy ? 'Ya está en hoy' : 'Volver a hoy'} onClick={() => onChange(hoy)}>
        Hoy
      </button>
    </div>
  );
}

/** Mes a mes: ‹ Octubre 2026 › Hoy. `ym` es AAAA-MM. */
export function NavMes({ ym, onChange }: { ym: string; onChange: (ym: string) => void }) {
  const hoy = todayIso();
  const esHoy = ym === hoy.slice(0, 7);
  return (
    <NavFecha date={esHoy ? hoy : `${ym}-01`} onChange={(d) => onChange(d.slice(0, 7))} prev={{ label: 'Mes anterior', date: `${shiftMonth(ym, -1)}-01` }} next={{ label: 'Mes siguiente', date: `${shiftMonth(ym, 1)}-01` }} hoy={hoy} esHoy={esHoy}>
      {monthLabel(ym)}
    </NavFecha>
  );
}

export interface OpcionTiempo<T extends string = string> {
  id: T;
  label: string;
}

/** Recorre una lista cerrada (los meses del año escolar, las semanas del plan): ‹ elegido ▾ ›. */
export function NavLista<T extends string>({ label, opciones, value, onChange, pasos, hoy }: { label: string; opciones: readonly OpcionTiempo<T>[]; value: T; onChange: (id: T) => void; pasos: [string, string]; hoy?: { label: string; id: T } }) {
  const i = opciones.findIndex((o) => o.id === value);
  const paso = (n: -1 | 1) => {
    // Desde «Todos», avanzar lleva al período de hoy y no al primero de la lista.
    const o = value === '' && n > 0 && hoy ? opciones.find((x) => x.id === hoy.id) : i < 0 ? undefined : opciones[i + n];
    const rotulo = pasos[n < 0 ? 0 : 1];
    return (
      <button type="button" className="nf-paso" aria-label={rotulo} title={rotulo} disabled={!o} onClick={() => o && onChange(o.id)}>
        {n < 0 ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
      </button>
    );
  };
  return (
    <div className="navfecha" role="group" aria-label={`Cambiar ${label.toLowerCase()}`}>
      {paso(-1)}
      <select className="nf-lista" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {paso(1)}
      {hoy ? (
        <button type="button" className="nf-hoy" disabled={value === hoy.id} onClick={() => onChange(hoy.id)}>
          {hoy.label}
        </button>
      ) : null}
    </div>
  );
}

/** Pocos períodos (semestres, años): todos a la vista, como botones. Desde cinco, lista con flechas. `mas`: otros, en una lista al final. */
export function Periodos<T extends string>({ label, opciones, value, onChange, mas }: { label: string; opciones: readonly OpcionTiempo<T>[]; value: T; onChange: (id: T) => void; mas?: { label: string; opciones: readonly OpcionTiempo<T>[] } }) {
  if (opciones.length > 4) return <NavLista label={label} opciones={opciones} value={value} onChange={onChange} pasos={['Anterior', 'Siguiente']} />;
  const otro = mas?.opciones.some((o) => o.id === value);
  return (
    <div className="periodos" role="group" aria-label={label}>
      {opciones.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === value} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
      {mas ? (
        <select aria-label={mas.label} className={otro ? 'on' : ''} value={otro ? value : ''} onChange={(e) => e.target.value && onChange(e.target.value as T)}>
          <option value="">{mas.label}…</option>
          {mas.opciones.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

/** Año que se mira. Con uno solo no aparece. */
export function PeriodoAnio({ year, years, onChange, label = 'Año' }: { year: number; years: readonly number[]; onChange: (y: number) => void; label?: string }) {
  const lista = [...new Set([...years, year])].sort((a, b) => a - b);
  return lista.length < 2 ? null : <Periodos label={label} opciones={lista.map((y) => ({ id: String(y), label: String(y) }))} value={String(year)} onChange={(y) => onChange(Number(y))} />;
}
