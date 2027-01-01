/** Datos y editor que comparten las páginas de «Planes de Acompañamiento». */
import { useState, type ReactNode } from 'react';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { str, useApp, useTables } from '../../../../ui/context';
import { Status } from '../../../../ui/kit';
import { useBase } from '../cartas/comun';
import { EditorPlan, type TitularPlan } from './EditorPlan';

const SIN: Rec[] = [];
export type Abierto = { plan: Rec | null; titular: TitularPlan };
export const titularDe = (p: Rec): TitularPlan => (p.scope_type === 'course' ? { scope: 'course', id: str(p.scope_id), courseId: str(p.scope_id) } : { scope: 'student', id: str(p.student_id) || str(p.scope_id), courseId: str(p.course_id) });

export function usePlanes() {
  const { user } = useApp();
  const base = useBase();
  const libro = useTables(['plans', 'evidences', 'student_events'], { enabled: can(user, 'libro.view_fichas') });
  const { plans = SIN, evidences = SIN, student_events: events = SIN } = libro.data;
  const [abierto, abrir] = useState<Abierto | null>(null);
  const estado: ReactNode = <Status loading={libro.loading || base.loading} error={libro.error ?? base.error} onRetry={() => (void libro.refresh(), base.refresh())} />;
  const editor: ReactNode = abierto ? <EditorPlan base={base} plan={abierto.plan} titular={abierto.titular} onClose={() => abrir(null)} /> : null;
  return { base, plans, evidences, events, abrir, estado, editor };
}
