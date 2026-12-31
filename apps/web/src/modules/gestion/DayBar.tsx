/** Barra del día (Hoy y Semana): «‹ Miércoles ›», la fecha con la semana de clases y las acciones del día. */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { addDays, dayName, isoWeekday, todayIso } from '../../lib/dates';
import { dayLine } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';

/** Día hábil siguiente o anterior (salta sábado y domingo). */
export function stepWorkday(date: string, dir: 1 | -1): string {
  let d = addDays(date, dir);
  while (isoWeekday(d) > 5) d = addDays(d, dir);
  return d;
}

/** Hoy o, si cae en fin de semana, el lunes siguiente. */
export function nextWorkday(date: string = todayIso()): string {
  return isoWeekday(date) > 5 ? stepWorkday(date, 1) : date;
}

export function DayBar({ date, onChange, weeks, children }: { date: string; onChange: (d: string) => void; weeks: Rec[]; children?: ReactNode }) {
  const today = date === todayIso();
  const name = dayName(date);
  return (
    <div className="daybar">
      <div className="daybar-nav">
        <button className="icon-sq" aria-label="Día anterior" onClick={() => onChange(stepWorkday(date, -1))}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <h1 className="daybar-title">
          <button className="daybar-day" onClick={() => onChange(nextWorkday())} title="Ir a hoy">
            {today ? 'Hoy' : `${name.charAt(0).toUpperCase()}${name.slice(1)}`}
          </button>
        </h1>
        <button className="icon-sq" aria-label="Día siguiente" onClick={() => onChange(stepWorkday(date, 1))}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      <p className="daybar-line">{dayLine(weeks, date)}</p>
      <input className="daybar-fecha" type="date" aria-label="Ir a una fecha" title="Ir a una fecha" value={date} onChange={(e) => /^2\d{3}-\d{2}-\d{2}$/.test(e.target.value) && onChange(e.target.value)} />
      {children ? <div className="daybar-acts">{children}</div> : null}
    </div>
  );
}
