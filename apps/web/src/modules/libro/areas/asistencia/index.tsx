/** Área Asistencia del Libro: panel, planilla mensual y justificaciones. Las suspensiones son un botón; el control está en Hoy. */
import { ClipboardCheck } from 'lucide-react';
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { useParametro } from '../../../../ui/recordar';
import { navigate } from '../../../../ui/router';
import { Page, Status } from '../../ui';
import { useDatos } from './comun';
import { Justificaciones } from './Justificaciones';
import { Panel } from './Panel';
import { Planilla } from './Planilla';
import { BotonSuspensiones } from './Suspensiones';
import { Pestanas } from '../../../../ui/elegir';

const BASE = '/libro/asistencia';

export default function Area({ path }: { path: string }) {
  const { user } = useApp();
  const d = useDatos();
  const fichas = can(user, 'libro.view_fichas');
  const tabs = [
    { id: 'panel', label: 'Panel' },
    { id: 'planilla', label: 'Planilla' },
    ...(fichas || d.editable ? [{ id: 'justificaciones', label: 'Justificaciones' }] : []),
  ];
  const [curso] = useParametro('curso', '');
  const [, , , seg, id] = path.split('/');
  // Un enlace con curso («Mi día») va directo a su planilla.
  const tab = tabs.some((t) => t.id === seg) ? seg! : curso ? 'planilla' : 'panel';
  // Quien gestiona el día tiene el control en Hoy; Convivencia e inspectoría lo abren desde aquí.
  const conControl = d.editable && !can(user, 'core.gestion_edit');
  return (
    <Page
      title="Asistencia"
      actions={
        fichas || conControl ? (
          <>
            {fichas ? <BotonSuspensiones d={d} pedido={seg === 'suspensiones'} onCerrar={() => seg === 'suspensiones' && navigate(BASE)} /> : null}
            {conControl ? (
              <button type="button" className="btn" onClick={() => navigate('/control-asistencia')}>
                <ClipboardCheck size={15} aria-hidden="true" /> Control
              </button>
            ) : null}
          </>
        ) : undefined
      }
    >
      <div className="asis-np">
        <Pestanas label="Secciones de asistencia" opciones={tabs} value={tab} onChange={(t) => navigate(`${BASE}/${t}`)} />
      </div>
      <Status loading={d.loading} error={d.error} onRetry={() => void d.refresh()} />
      {tab === 'panel' ? <Panel d={d} studentId={id ? decodeURIComponent(id) : ''} /> : null}
      {tab === 'planilla' ? <Planilla d={d} /> : null}
      {tab === 'justificaciones' ? <Justificaciones d={d} /> : null}
    </Page>
  );
}
