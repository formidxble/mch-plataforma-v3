/** Módulo Clases y Material: cada sección se descarga bajo demanda (code-splitting por ruta). */
import { lazy, Suspense } from 'react';
import { cicloDePath } from '../../lib/bancoCiclos';
import { match } from '../../ui/router';

const BancoCiclo = lazy(() => import('./BancoCiclo').then((m) => ({ default: m.BancoCiclo })));
const Buscador = lazy(() => import('./Buscador').then((m) => ({ default: m.Buscador })));
const MiPlanificacion = lazy(() => import('./MiPlanificacion').then((m) => ({ default: m.MiPlanificacion })));
const HistorialPlanificacion = lazy(() => import('./HistorialPlanificacion').then((m) => ({ default: m.HistorialPlanificacion })));
const ResultadosDia = lazy(() => import('./ResultadosDia').then((m) => ({ default: m.ResultadosDia })));
const Reubicaciones = lazy(() => import('./Reubicaciones').then((m) => ({ default: m.Reubicaciones })));
const Cobertura = lazy(() => import('./Cobertura').then((m) => ({ default: m.Cobertura })));
const Cronograma = lazy(() => import('./Cronograma').then((m) => ({ default: m.Cronograma })));
const Curriculo = lazy(() => import('./Curriculo').then((m) => ({ default: m.Curriculo })));
const Evaluaciones = lazy(() => import('./Evaluaciones').then((m) => ({ default: m.Evaluaciones })));
const Trayectorias = lazy(() => import('./Trayectorias').then((m) => ({ default: m.Trayectorias })));
const Copias = lazy(() => import('./Copias').then((m) => ({ default: m.Copias })));
const RevisionDocente = lazy(() => import('./RevisionDocente').then((m) => ({ default: m.RevisionDocente })));
const Planificador = lazy(() => import('./Planificador').then((m) => ({ default: m.Planificador })));
const PlanEditor = lazy(() => import('./Planificador').then((m) => ({ default: m.PlanEditor })));

export default function Material({ path }: { path: string }) {
  const plan = match('/planificador/:id', path);
  let view;
  if (plan) view = <PlanEditor id={plan.id!} />;
  else if (path === '/planificador') view = <Planificador />;
  else if (path === '/curriculo') view = <Curriculo />;
  else if (path === '/cobertura') view = <Cobertura />;
  else if (path === '/trayectorias') view = <Trayectorias />;
  else if (path === '/copias') view = <Copias />;
  else if (path === '/revision-material') view = <RevisionDocente />;
  else if (path === '/cronograma') view = <Cronograma />;
  else if (path === '/evaluaciones') view = <Evaluaciones />;
  else if (path === '/mi-planificacion') view = <MiPlanificacion />;
  else if (path === '/historial-planificacion') view = <HistorialPlanificacion />;
  else if (path === '/buscador') view = <Buscador />;
  else if (path === '/resultados-dia') view = <ResultadosDia />;
  else if (path === '/reubicaciones') view = <Reubicaciones />;
  else view = <BancoCiclo key={path} ciclo={cicloDePath(path)} />;
  return <Suspense fallback={<p className="muted">Cargando…</p>}>{view}</Suspense>;
}
