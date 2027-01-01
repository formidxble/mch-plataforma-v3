/** Monitoreo de los planes de acompañamiento de todos los equipos: por curso y para revisarlos uno a uno. */
import { navigate } from '../../../../ui/router';
import { Page } from '../../../../ui/kit';
import { Pestanas } from '../../../../ui/elegir';
import { usePlanes } from '../pie/comun';
import { ListaPlanes } from '../pie/ListaPlanes';
import { PorCurso } from '../pie/PorCurso';

export default function Monitoreo({ path }: { path: string }) {
  const { base, plans, evidences, events, abrir, estado, editor } = usePlanes();
  const revision = path.split('/')[3] === 'revision';
  return (
    <Page title="Monitoreo">
      {estado}
      <Pestanas
        label="Secciones de Monitoreo"
        value={revision ? 'revision' : 'curso'}
        onChange={(t) => navigate(t === 'revision' ? '/libro/planes/revision' : '/libro/planes')}
        opciones={[
          { id: 'curso', label: 'Por curso' },
          { id: 'revision', label: 'Revisión de planes' },
        ]}
      />
      {revision ? <ListaPlanes base={base} plans={plans} abrir={abrir} /> : <PorCurso base={base} plans={plans} evidences={evidences} events={events} abrir={abrir} />}
      {editor}
    </Page>
  );
}
