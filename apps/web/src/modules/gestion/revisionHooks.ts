/**
 * Claves de sesión y lectura compartida de hallazgos de Revisión de datos.
 * Separado de `RevisionDatos.tsx` para evitar importaciones estáticas del chunk de la vista.
 */
import { useMemo } from 'react';
import { type Finding, reviewData } from '../../lib/revisionDatos';
import type { Rec } from '../../lib/sync';
import { useTables } from '../../ui/context';

/** Tipo de dato que el panel «Acciones pendientes» pide mostrar al abrir la revisión. */
export const REVIEW_GROUP_KEY = 'mch:revision-grupo';
/** Pestaña que «Corregir» abre en Datos y nóminas. */
export const DATOS_TAB_KEY = 'mch:datos-tab';

/** Hallazgos de la revisión con los datos sincronizados (solo gestión los usa). */
export function useFindings(enabled = true): {
  findings: Finding[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
  data: Record<'absences' | 'users' | 'courses' | 'spaces' | 'schedule_blocks' | 'weekly_matrix' | 'calendar_events' | 'school_weeks', Rec[]>;
} {
  const core = useTables(['users', 'courses', 'spaces'], { enabled });
  const g = useTables(['schedule_blocks', 'weekly_matrix', 'absences', 'calendar_events', 'school_weeks'], { enabled });
  const findings = useMemo(
    () =>
      enabled
        ? reviewData({
            users: core.data.users ?? [],
            courses: core.data.courses ?? [],
            spaces: core.data.spaces ?? [],
            blocks: g.data.schedule_blocks ?? [],
            matrix: g.data.weekly_matrix ?? [],
            absences: g.data.absences ?? [],
            events: g.data.calendar_events ?? [],
            weeks: g.data.school_weeks ?? [],
          })
        : [],
    [enabled, core.data, g.data],
  );
  return {
    findings,
    loading: core.loading || g.loading,
    error: core.error ?? g.error,
    refresh: () => void Promise.all([core.refresh(), g.refresh()]),
    data: {
      absences: g.data.absences ?? [],
      users: core.data.users ?? [],
      courses: core.data.courses ?? [],
      spaces: core.data.spaces ?? [],
      schedule_blocks: g.data.schedule_blocks ?? [],
      weekly_matrix: g.data.weekly_matrix ?? [],
      calendar_events: g.data.calendar_events ?? [],
      school_weeks: g.data.school_weeks ?? [],
    },
  };
}
