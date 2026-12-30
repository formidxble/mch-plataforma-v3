import { lazy, Suspense } from 'react';
import { can } from '../../lib/nav';
import { useSelectedDay, useViewProfile } from '../../lib/vista';
import { useApp } from '../../ui/context';

const HoyUtp = lazy(() => import('./HoyUtp').then((m) => ({ default: m.HoyUtp })));
const MiDia = lazy(() => import('./docente/MiDia').then((m) => ({ default: m.MiDia })));

export function Hoy() {
  const { user } = useApp();
  const [date, setDate] = useSelectedDay();
  const [profile] = useViewProfile();
  return (
    <Suspense fallback={<p className="muted">Cargando…</p>}>
      {can(user, 'core.gestion_edit') && profile === 'utp' ? <HoyUtp date={date} setDate={setDate} /> : <MiDia date={date} setDate={setDate} />}
    </Suspense>
  );
}
