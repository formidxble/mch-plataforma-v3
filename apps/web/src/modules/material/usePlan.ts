/** «Mi planificación» compartida entre el banco, el buscador, la vista previa y el menú (solo esta pestaña). */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { EMPTY_PLAN, loadPlan, PLAN_KEY, savePlan, togglePlanItem, type LessonPlan } from '../../lib/miPlanificacion';
import type { Rec } from '../../lib/sync';

const store = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

let plan: LessonPlan | null = null;
let lastRaw: string | null = null;
const listeners = new Set<() => void>();
const raw = (): string | null => {
  try {
    return store()?.getItem(PLAN_KEY) ?? null;
  } catch {
    return null;
  }
};

/** Se relee si la pestaña cambió (p. ej. al cerrar sesión se vacía el `sessionStorage`). */
function current(): LessonPlan {
  const r = raw();
  if (plan === null || r !== lastRaw) {
    plan = loadPlan(store());
    lastRaw = raw();
  }
  return plan;
}

export function setPlan(next: LessonPlan): void {
  plan = next;
  savePlan(store(), next);
  lastRaw = raw();
  for (const l of listeners) l();
}

export interface PlanStore {
  plan: LessonPlan;
  has: (id: string) => boolean;
  toggle: (m: Rec, courseLabel?: string) => boolean;
  update: (patch: Partial<LessonPlan>) => void;
  clear: () => void;
}

export function usePlan(): PlanStore {
  const subscribe = useCallback((cb: () => void) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, []);
  const p = useSyncExternalStore(subscribe, current);
  return useMemo(
    () => ({
      plan: p,
      has: (id: string) => p.items.some((x) => x.materialId === id),
      toggle: (m: Rec, courseLabel?: string) => {
        const next = togglePlanItem(current(), m, courseLabel);
        setPlan(next);
        return next.items.some((x) => x.materialId === m.id);
      },
      update: (patch: Partial<LessonPlan>) => setPlan({ ...current(), ...patch }),
      clear: () => setPlan(EMPTY_PLAN),
    }),
    [p],
  );
}
