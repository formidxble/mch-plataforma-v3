/** Datos del año planificado para las pantallas de Mantenimiento (dotación, cursos, PIE, asignación). */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { aniosConDatos, scheduleUnits, configData, planConfig, tablaOf, teacherCodes, type PlanConfig, type Unit } from '../../lib/mantenimiento';
import { staffCourses, type StaffCourse } from '../../lib/dotacion';
import { actividadesOf, establecimientoOf, fetOf, sessionsOf, type Actividad, type Establecimiento, type FetReglas, type Sesion } from '../../lib/horarioDocente';
import type { MutateOp, Rec } from '../../lib/sync';
import { str, useApp, useTables } from '../../ui/context';

export interface Staffing {
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  years: number[];
  /** Años con datos: a estos no se puede copiar otro año. */
  yearsWithData: number[];
  anio: number;
  setYear: (y: number) => void;
  cfg: Rec | undefined;
  plan: PlanConfig;
  tbl: Record<string, number>;
  teachers: Rec[];
  teacherById: Map<string, Rec>;
  codes: Map<string, string>;
  assignments: Rec[];
  courses: StaffCourse[];
  units: Unit[];
  users: Rec[];
  usersById: Map<string, Rec>;
  /** Bloques ubicados en los horarios por curso del año. */
  sessions: Sesion[];
  actividades: Actividad[];
  est: Establecimiento;
  fet: FetReglas;
  /** Guarda cambios de la configuración del año (en orden, siempre sobre la revisión vigente). */
  saveConfig: (change: (p: PlanConfig) => PlanConfig, okText?: string) => Promise<boolean>;
  /** Guarda otros campos de la configuración del año (actividades, establecimiento, FET), sobre la revisión vigente. */
  saveConfigFields: (change: (cfg: Rec | undefined) => Record<string, unknown>, okText?: string) => Promise<boolean>;
  /** Cambios de asignaciones o docentes en una sola operación. */
  mutate: (ops: MutateOp[], okText?: string) => Promise<boolean>;
  /** Para ventanas que se cierran en el acto (ver `AppCtx.commit`). */
  commit: (ops: MutateOp[], okText?: string) => void;
}

/** Año de trabajo, elegido arriba en cualquier página de Mantenimiento. Es uno solo para todas y dura la sesión. */
const YEAR_KEY = 'mch.mant.anio';
const oyentes = new Set<() => void>();
const suscribir = (cb: () => void) => {
  oyentes.add(cb);
  return () => void oyentes.delete(cb);
};
const anioElegido = () => {
  const v = Number(sessionStorage.getItem(YEAR_KEY));
  return Number.isInteger(v) && v > 2000 ? v : null;
};
const setYear = (y: number) => {
  sessionStorage.setItem(YEAR_KEY, String(y));
  for (const f of oyentes) f();
};

/** Año de trabajo y años con datos, para el selector de arriba. */
export function useAnioMant(): { anio: number; conDatos: number[]; listo: boolean; setYear: (y: number) => void } {
  const t = useTables(['staffing_config', 'staffing_teachers', 'staffing_assignments']);
  const ts = useTables(['staffing_sessions']);
  const sel = useSyncExternalStore(suscribir, anioElegido);
  const conDatos = useMemo(() => aniosConDatos(t.data.staffing_config ?? [], t.data.staffing_teachers ?? [], t.data.staffing_assignments ?? [], ts.data.staffing_sessions ?? []), [t.data, ts.data]);
  return { anio: sel ?? conDatos[0] ?? new Date().getFullYear() + 1, conDatos, listo: !t.loading && !t.error, setYear };
}

export function useStaffing(): Staffing {
  const { sync, queue, commit } = useApp();
  const t = useTables(['staffing_config', 'staffing_teachers', 'staffing_assignments', 'users']);
  // Aparte: si API_CORE aún no tiene la tabla (antes de 0.9.0), las demás pantallas siguen funcionando.
  const ts = useTables(['staffing_sessions']);
  const configs = t.data.staffing_config ?? [];
  const teachersAll = t.data.staffing_teachers ?? [];
  const assignmentsAll = t.data.staffing_assignments ?? [];
  const years = useMemo(() => [...new Set([...configs, ...teachersAll].map((r) => Number(r.anio)).filter(Number.isInteger))].sort((a, b) => b - a), [configs, teachersAll]);
  const yearSel = useSyncExternalStore(suscribir, anioElegido);
  const sessionsAll = ts.data.staffing_sessions ?? [];
  const yearsWithData = useMemo(() => aniosConDatos(configs, teachersAll, assignmentsAll, sessionsAll), [configs, teachersAll, assignmentsAll, sessionsAll]);
  const anio = yearSel ?? yearsWithData[0] ?? years[0] ?? new Date().getFullYear() + 1;
  const cfg = configs.find((c) => Number(c.anio) === anio);
  const plan = useMemo(() => planConfig(cfg, anio), [cfg, anio]);
  const teachers = useMemo(() => teachersAll.filter((x) => Number(x.anio) === anio), [teachersAll, anio]);
  const assignments = useMemo(() => assignmentsAll.filter((x) => Number(x.anio) === anio), [assignmentsAll, anio]);
  const users = t.data.users ?? [];
  const usersById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const teacherById = useMemo(() => new Map(teachers.map((x) => [x.id, x])), [teachers]);
  const codes = useMemo(() => teacherCodes(teachers), [teachers]);
  const courses = useMemo(() => staffCourses(cfg), [cfg]);
  const units = useMemo(() => scheduleUnits(assignments, plan.asignaturas), [assignments, plan.asignaturas]);
  const sessions = useMemo(() => sessionsOf(sessionsAll, anio), [sessionsAll, anio]);
  const actividades = useMemo(() => actividadesOf(cfg), [cfg]);
  const est = useMemo(() => establecimientoOf(cfg), [cfg]);
  const fet = useMemo(() => fetOf(cfg), [cfg]);

  // Mutaciones optimistas (0 ms percibidos): `queue` delega en `sync.queueMutate` con coalescing, encadenamiento de `expectedRev` y rollback ante 409.
  const saveConfig = useCallback(
    async (change: (p: PlanConfig) => PlanConfig, okText?: string) => {
      const id = `stc_${anio}`;
      const current = sync.get('staffing_config', id);
      const data = configData(current, change(planConfig(current, anio)));
      const res = await queue([{ table: 'staffing_config', op: 'upsert', id, expectedRev: current?.rev ?? 0, data }], okText ? { okText } : undefined);
      return res !== undefined;
    },
    [anio, sync, queue],
  );
  const saveConfigFields = useCallback(
    async (change: (cfg: Rec | undefined) => Record<string, unknown>, okText?: string) => {
      const id = `stc_${anio}`;
      const current = sync.get('staffing_config', id);
      const data = { ...configData(current, planConfig(current, anio)), ...change(current) };
      const res = await queue([{ table: 'staffing_config', op: 'upsert', id, expectedRev: current?.rev ?? 0, data }], okText ? { okText } : undefined);
      return res !== undefined;
    },
    [anio, sync, queue],
  );
  const mutate = useCallback(
    async (ops: MutateOp[], okText?: string) => {
      if (ops.length === 0) return true;
      const res = await queue(ops, okText ? { okText } : undefined);
      return res !== undefined;
    },
    [queue],
  );

  const { refresh: refreshMain } = t;
  const { refresh: refreshSessions } = ts;
  const refresh = useCallback(async () => {
    await Promise.all([refreshMain(), refreshSessions()]);
  }, [refreshMain, refreshSessions]);

  return { loading: t.loading, error: t.error, refresh, years, yearsWithData, anio, setYear, cfg, plan, tbl: tablaOf(plan), teachers, teacherById, codes, assignments, courses, units, users, usersById, sessions, actividades, est, fet, saveConfig, saveConfigFields, mutate, commit };
}

/** Nombre completo del docente (o «Sin docente»). */
export const teacherName = (s: Pick<Staffing, 'teacherById'>, id: unknown) => {
  const t = s.teacherById.get(str(id));
  return t ? str(t.nombre) || t.id : 'Sin docente';
};
