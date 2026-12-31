/** Pantallas de Mantenimiento (planificación del año siguiente), cada una con carga diferida. */
import { lazy, Suspense } from 'react';
import './mantenimiento.css';

const Asignacion = lazy(() => import('./Asignacion').then((m) => ({ default: m.Asignacion })));
const CursosSedes = lazy(() => import('./CursosSedes').then((m) => ({ default: m.CursosSedes })));
const Entrega = lazy(() => import('./Entrega').then((m) => ({ default: m.Entrega })));
const HorarioDocente = lazy(() => import('./HorarioDocente').then((m) => ({ default: m.HorarioDocente })));
const HorariosCurso = lazy(() => import('./HorariosCurso').then((m) => ({ default: m.HorariosCurso })));
const NoLectivas = lazy(() => import('./NoLectivas').then((m) => ({ default: m.NoLectivas })));
const Ocupacion = lazy(() => import('./Ocupacion').then((m) => ({ default: m.Ocupacion })));
const ParametrosFet = lazy(() => import('./ParametrosFet').then((m) => ({ default: m.ParametrosFet })));
const Pie = lazy(() => import('./Pie').then((m) => ({ default: m.Pie })));
const Resumen = lazy(() => import('./Resumen').then((m) => ({ default: m.Resumen })));

export const MANT_SCREENS = ['resumen', 'asignacion', 'pie', 'cursos', 'no-lectivas', 'fet', 'fet-archivo', 'horarios', 'horario-docente', 'ocupacion', 'entrega'] as const;

export default function Mantenimiento({ path }: { path: string }) {
  const screen = path.replace(/^\/mantenimiento\//, '');
  let view;
  if (screen === 'asignacion') view = <Asignacion />;
  else if (screen === 'pie') view = <Pie />;
  else if (screen === 'cursos') view = <CursosSedes />;
  else if (screen === 'no-lectivas') view = <NoLectivas />;
  else if (screen === 'fet') view = <ParametrosFet key="reglas" />;
  else if (screen === 'fet-archivo') view = <ParametrosFet key="archivo" archivo />;
  else if (screen === 'horarios') view = <HorariosCurso />;
  else if (screen === 'ocupacion') view = <Ocupacion />;
  else if (screen === 'horario-docente') view = <HorarioDocente />;
  else if (screen === 'entrega') view = <Entrega />;
  else view = <Resumen />;
  return <Suspense fallback={<p className="muted">Cargando…</p>}>{view}</Suspense>;
}
