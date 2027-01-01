/** Página del equipo PIE: sus planes, documentos y atenciones por curso, y el registro oficial. */
import { navigate } from '../../../../ui/router';
import { Page } from '../../../../ui/kit';
import { Pestanas } from '../../../../ui/elegir';
import { usePlanes } from './comun';
import { PorCurso } from './PorCurso';
import { RegistroOficial } from './RegistroOficial';

export default function Pie({ path }: { path: string }) {
  const { base, plans, evidences, events, abrir, estado, editor } = usePlanes();
  const registro = path.split('/')[3] === 'registro';
  return (
    <Page title="PIE">
      {estado}
      <Pestanas
        label="Secciones de PIE"
        value={registro ? 'registro' : 'curso'}
        onChange={(t) => navigate(t === 'registro' ? '/libro/pie/registro' : '/libro/pie')}
        opciones={[
          { id: 'curso', label: 'Por curso' },
          { id: 'registro', label: 'Registro PIE' },
        ]}
      />
      {registro ? <RegistroOficial base={base} plans={plans} events={events} /> : <PorCurso pie base={base} plans={plans} evidences={evidences} events={events} abrir={abrir} />}
      {editor}
    </Page>
  );
}
