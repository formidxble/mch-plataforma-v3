/**
 * Plantillas y configuración del Libro (`libro.edit_fichas`), sobre `libro_config`.
 * Las de otras áreas (correos, metas, traspaso) se cargan al abrirlas.
 */
import { lazy, Suspense, type ComponentType } from 'react';
import { configDe, type ClaveConfig } from '../../../../lib/libroConfig';
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { Empty, Page, Status } from '../../../../ui/kit';
import { navigate } from '../../../../ui/router';
import { useBase, type Base } from '../cartas/comun';
import { Evaluaciones } from './Evaluaciones';
import { Faltas } from './Faltas';
import { Firmantes } from './Firmantes';
import { Normativas } from './Normativas';
import { PlantillasCartas } from './PlantillasCartas';
import { Variables } from './Variables';
import { Pestanas } from '../../../../ui/elegir';

interface Apartado {
  id: string;
  Component: ComponentType<{ base: Base }>;
  clave?: ClaveConfig;
}
/** Cada apartado conserva su dirección anterior (`/libro/configuracion/faltas`), que abre su grupo. */
const GRUPOS: { id: string; label: string; apartados: Apartado[] }[] = [
  {
    id: 'plantillas',
    label: 'Plantillas',
    apartados: [
      { id: 'cartas', Component: PlantillasCartas },
      { id: 'correos', Component: lazy(() => import('../entrevistas/PlantillasCorreos')) },
    ],
  },
  {
    id: 'plazos',
    label: 'Metas y plazos',
    apartados: [
      { id: 'metas', Component: lazy(() => import('../entrevistas/MetasEntrevistas')) },
      { id: 'traspaso', Component: lazy(() => import('../traspaso/ConfigTraspaso')) },
      { id: 'faltas', Component: Faltas, clave: 'faltas' },
    ],
  },
  {
    id: 'firmas',
    label: 'Firmas y normativas',
    apartados: [
      { id: 'firmantes', Component: Firmantes, clave: 'firmantes' },
      { id: 'normativas', Component: Normativas },
    ],
  },
  {
    id: 'reglas',
    label: 'Reglas y variables',
    apartados: [
      { id: 'evaluaciones', Component: Evaluaciones, clave: 'evaluaciones' },
      { id: 'variables', Component: Variables, clave: 'variables' },
    ],
  },
];

/** Un enlace directo a un apartado deja la página en él. */
const irA = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'start' });

export default function Configuracion({ path }: { path: string }) {
  const { user } = useApp();
  const base = useBase();
  if (!can(user, 'libro.edit_fichas'))
    return (
      <Page title="Plantillas y configuración">
        <Empty>Esta sección es de UTP y administración.</Empty>
      </Page>
    );
  const pedido = path.split('/')[3] ?? '';
  const g = GRUPOS.find((x) => x.id === pedido || x.apartados.some((a) => a.id === pedido)) ?? GRUPOS[0]!;
  return (
    <Page title="Plantillas y configuración" subtitle="Lo que el Libro usa para cartas, firmas, planes y avisos">
      <Status loading={base.loading} error={base.error} onRetry={base.refresh} />
      <Pestanas label="Secciones de configuración" opciones={GRUPOS} value={g.id} onChange={(id) => navigate(`/libro/configuracion/${id}`)} />
      {/* `clave`: el formulario se vuelve a montar si otra persona guardó, para no pisar su cambio. */}
      {base.configLista ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          {g.apartados.map((a) => (
            <div key={a.id} id={`conf-${a.id}`} className="conf-apartado" ref={a.id === pedido && a !== g.apartados[0] ? irA : undefined}>
              <a.Component key={a.clave ? configDe(base.config, a.clave)?.rev : a.id} base={base} />
            </div>
          ))}
        </Suspense>
      ) : null}
    </Page>
  );
}
