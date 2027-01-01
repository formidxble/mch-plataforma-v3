/** Control de asistencia (`/control-asistencia`): segunda vista de Hoy para quien gestiona el día. */
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { Page, Status } from '../../ui';
import '../../libro.css';
import { useDatos } from './comun';
import { Control } from './Control';
import { BotonSuspensiones } from './Suspensiones';

export default function PaginaControl() {
  const { user } = useApp();
  const d = useDatos();
  return (
    <Page title="Control de asistencia" actions={can(user, 'libro.view_fichas') ? <BotonSuspensiones d={d} /> : undefined}>
      <Status loading={d.loading} error={d.error} onRetry={() => void d.refresh()} />
      <Control d={d} />
    </Page>
  );
}
