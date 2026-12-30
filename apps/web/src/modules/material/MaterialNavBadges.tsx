/** Carga diferida de los conteos del menú de Clases y Material (no entra en el chunk de Shell). */
import { useEffect } from 'react';
import type { SessionUser } from '../../lib/session';
import { useMaterialBadges, type NavBadge } from './navBadges';

export default function MaterialNavBadges({ user, onChange }: { user: SessionUser; onChange: (badges: Record<string, NavBadge | undefined>) => void }) {
  const badges = useMaterialBadges(true, user);
  useEffect(() => {
    onChange(badges);
  }, [badges, onChange]);
  useEffect(() => () => onChange({}), [onChange]);
  return null;
}
