/**
 * Utilidades compartidas entre Semana y PDF carta (`HojaSemanal`).
 * Separado de `Semana.tsx` para evitar acoplar ambos chunks.
 */
import { useMemo } from 'react';
import { addDays } from '../../lib/dates';
import type { Rec } from '../../lib/sync';
import { byId, str, useTables } from '../../ui/context';
import type { Names } from './SemanaCards';

export const CRONO_KEY = 'mch:sem-crono';

/** Orden cronológico (se recuerda en la pestaña y lo usa también el PDF carta). */
export function readChrono(): boolean {
  try {
    return sessionStorage.getItem(CRONO_KEY) === '1';
  } catch {
    return false;
  }
}

export const WEEK_TABLES = ['calendar_events', 'weekly_matrix', 'absences', 'school_weeks', 'class_suspensions'];
/** Lunes a viernes de la semana: cada día usa el libro de su año. */
export const workWeek = (monday: string): string[] => [0, 1, 2, 3, 4].map((i) => addDays(monday, i));

export function useNames(): Names & { users: Map<string, Rec> } {
  const core = useTables(['users', 'courses', 'spaces']);
  return useMemo(() => {
    const spaces = byId(core.data.spaces ?? []);
    const courses = byId(core.data.courses ?? []);
    return {
      space: (id: string) => str(spaces.get(id)?.name),
      course: (id: string) => str(courses.get(id)?.name) || id,
      users: byId(core.data.users ?? []),
    };
  }, [core.data]);
}
