/** Barra de Hoy y de Semana: el título, ‹ Miércoles 14 de octubre › Hoy, la semana de clases y las acciones a la derecha. */
import type { ReactNode } from 'react';
import { addDays, isoWeekday, longDate, mondayOf, todayIso } from '../../lib/dates';
import { dayMonth, weekLabel } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { Encabezado } from '../../ui/Encabezado';
import { NavFecha } from '../../ui/Fecha';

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

/** «12 al 16 de octubre» o, entre dos meses, «28 Sep al 2 Oct». */
function tramoSemana(monday: string): string {
  const friday = addDays(monday, 4);
  if (monday.slice(0, 7) !== friday.slice(0, 7)) return `${dayMonth(monday)} al ${dayMonth(friday)}`;
  return `${Number(monday.slice(8, 10))} al ${longDate(friday).replace(/^\S+ /, '').replace(/ de \d{4}$/, '')}`;
}

interface BarProps {
  date: string;
  onChange: (d: string) => void;
  weeks: Rec[];
  /** Acciones, arriba a la derecha. */
  children?: ReactNode;
}

export function DayBar({ date, onChange, weeks, children }: BarProps) {
  const hoy = nextWorkday();
  const nav = (
    <NavFecha date={date} onChange={onChange} prev={{ label: 'Día anterior', date: stepWorkday(date, -1) }} next={{ label: 'Día siguiente', date: stepWorkday(date, 1) }} hoy={hoy} esHoy={date === hoy}>
      {longDate(date).replace(/ de \d{4}$/, '')}
    </NavFecha>
  );
  return (
    <Encabezado titulo="Hoy" tiempo={nav} linea={weekLabel(weeks, date)} acciones={children} />
  );
}

export function WeekBar({ date, onChange, weeks, children }: BarProps) {
  const hoy = nextWorkday();
  const monday = mondayOf(date);
  const nav = (
    <NavFecha date={date} onChange={onChange} prev={{ label: 'Semana anterior', date: addDays(date, -7) }} next={{ label: 'Semana siguiente', date: addDays(date, 7) }} hoy={hoy} esHoy={monday === mondayOf(hoy)}>
      {tramoSemana(monday)}
    </NavFecha>
  );
  return (
    <Encabezado titulo="Semana" tiempo={nav} linea={weekLabel(weeks, monday)} acciones={children} />
  );
}
