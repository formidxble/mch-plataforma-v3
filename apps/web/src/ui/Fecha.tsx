/** Navegación por fecha, igual en toda la plataforma: ‹ período › y «Hoy», que no cambia de lugar. El período abre el calendario. */
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import './fecha.css';

interface Props {
  /** Fecha que se mira (AAAA-MM-DD). */
  date: string;
  /** Lo que se lee al centro: el día, la semana o el mes. */
  children: ReactNode;
  onChange: (d: string) => void;
  prev: { label: string; date: string };
  next: { label: string; date: string };
  /** A dónde lleva «Hoy» (cada pantalla decide qué hace con el fin de semana). */
  hoy: string;
  /** Ya se mira el período de hoy: el botón queda en su lugar, pero sin acción. */
  esHoy: boolean;
  className?: string;
}

export function NavFecha({ date, children, onChange, prev, next, hoy, esHoy, className }: Props) {
  return (
    <div className={`navfecha ${className ?? ''}`} role="group" aria-label="Fecha">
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
      <button type="button" className="nf-paso" aria-label={next.label} title={next.label} onClick={() => onChange(next.date)}>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      <button type="button" className="nf-hoy" disabled={esHoy} title={esHoy ? 'Ya está en hoy' : 'Volver a hoy'} onClick={() => onChange(hoy)}>
        Hoy
      </button>
    </div>
  );
}
