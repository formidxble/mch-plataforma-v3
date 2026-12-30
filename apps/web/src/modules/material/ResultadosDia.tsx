/** Resultados DIA en Material: la misma vista del Libro (carga diferida), para quien puede ver los resultados de sus cursos. */
import { lazy, Suspense } from 'react';
import { can } from '../../lib/nav';
import { useApp } from '../../ui/context';
import { Empty, Page } from '../../ui/kit';

const Resultados = lazy(() => import('../libro/areas/resultados').then((m) => ({ default: m.Resultados })));

export function ResultadosDia() {
  const { user } = useApp();
  if (can(user, 'libro.view_fichas')) {
    return (
      <Suspense fallback={<p className="muted">Cargando resultados…</p>}>
        <Resultados tipo="dia" />
      </Suspense>
    );
  }
  return (
    <Page title="Resultados DIA" subtitle="Diagnóstico Integral de Aprendizajes">
      <Empty>Los resultados de los cursos los ven quienes tienen acceso a las fichas del Libro. Si los necesita, pídalo a administración.</Empty>
    </Page>
  );
}
