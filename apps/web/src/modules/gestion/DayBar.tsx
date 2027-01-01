/** Barra del día (Hoy y Semana): el título, ‹ Miércoles 14 de octubre › Hoy, la semana de clases y las acciones del día. */
import type { ReactNode } from 'react';
import { addDays, isoWeekday, longDate, todayIso } from '../../lib/dates';
import { weekLabel } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { NavFecha, TituloTiempo } from '../../ui/Fecha';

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
  const hoy = nextWorkday();
  return (
    <div className="daybar">
      <TituloTiempo>
        <h1 className="daybar-title">Hoy</h1>
        <NavFecha date={date} onChange={onChange} prev={{ label: 'Día anterior', date: stepWorkday(date, -1) }} next={{ label: 'Día siguiente', date: stepWorkday(date, 1) }} hoy={hoy} esHoy={date === hoy}>
          {longDate(date).replace(/ de \d{4}$/, '')}
        </NavFecha>
      </TituloTiempo>
      <p className="daybar-line">{weekLabel(weeks, date)}</p>
      {children ? <div className="daybar-acts">{children}</div> : null}
    </div>
  );
}
