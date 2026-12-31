/** Botón diferido «Acciones pendientes» del pie de Actividades (no bloquea ni infla el Shell). */
import { AlertTriangle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { affectedBlocks, type CoverageData, daySummary } from '../../lib/cobertura';
import { isClosedDate } from '../../lib/anios';
import { todayIso } from '../../lib/dates';
import { nextWorkdays, pendingActions, type PendingItem, reviewData, shortName, spaceClashesForDay } from '../../lib/revisionDatos';
import { useSelectedDay } from '../../lib/vista';
import { useBooks } from '../../ui/books';
import { str, useApp, useTables } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { REVIEW_GROUP_KEY } from './revisionHooks';
import './accionesPendientes.css';

const PEND_DAYS = 10;
const TABLES = ['schedule_blocks', 'absences', 'class_suspensions', 'weekly_matrix', 'leave_requests', 'space_bookings', 'calendar_events', 'school_weeks'];
const KIND_LABEL: Record<string, string> = { administrativo: 'Día administrativo', admin_medio: '½ día administrativo', permiso: 'Permiso', capacitacion: 'Capacitación', otro: 'Otro permiso', salida_campeonato: 'Salida pedagógica' };

export default function PendingActionsBtn() {
  const { user } = useApp();
  const core = useTables(['users', 'courses', 'spaces']);
  const days = useMemo(() => nextWorkdays(todayIso(), PEND_DAYS), []);
  const daysKey = days.join(',');
  const g = useBooks(TABLES, days);
  const { on, active, book, data: gData } = g;
  const items = useMemo<PendingItem[]>(() => {
    const users = core.data.users ?? [];
    const courses = core.data.courses ?? [];
    const spaces = core.data.spaces ?? [];
    const byId = new Map(users.map((u) => [u.id, u]));
    // Reutiliza los mismos datos ya sincronizados (evita la doble suscripción con `useFindings`).
    const findings = reviewData({
      users,
      courses,
      spaces,
      blocks: book('schedule_blocks', active),
      matrix: book('weekly_matrix', active),
      absences: book('absences', active),
      events: book('calendar_events', active),
      weeks: book('school_weeks', active),
    });
    const dataOf = (day: string): CoverageData => ({
      users,
      blocks: on(day).schedule_blocks ?? [],
      courses,
      absences: gData.absences ?? [],
      suspensions: gData.class_suspensions ?? [],
      matrix: on(day).weekly_matrix ?? [],
      bookings: on(day).space_bookings ?? [],
    });
    const open = daysKey.split(',').filter((d) => !isClosedDate(d, active));
    const uncovered = open.map((date) => {
      const data = dataOf(date);
      const s = daySummary(data, date);
      const names = s.needing.filter((a) => affectedBlocks(data, a, date).some((x) => !x.cover)).map((a) => shortName(byId.get(str(a.user_id))) || str(a.name));
      return { date, missing: s.affected - s.covered, names };
    });
    const spaceClashes = open.map((date) =>
      spaceClashesForDay(date, {
        spaces,
        courses,
        blocks: on(date).schedule_blocks ?? [],
        matrix: on(date).weekly_matrix ?? [],
        bookings: on(date).space_bookings ?? [],
        events: on(date).calendar_events ?? [],
        suspensions: gData.class_suspensions ?? [],
        weeks: on(date).school_weeks ?? [],
      }),
    );
    const requests = (gData.leave_requests ?? [])
      .filter((r) => r.status === 'pendiente' && r.user_id !== user.id)
      .sort((a, b) => str(a.date_from).localeCompare(str(b.date_from)))
      .map((r) => ({ id: r.id, title: `${shortName(byId.get(str(r.user_id)))}: ${KIND_LABEL[str(r.kind)] ?? str(r.kind)}`, detail: `${str(r.date_from)}${r.date_to && r.date_to !== r.date_from ? ` al ${str(r.date_to)}` : ''}` }));
    return pendingActions({ uncovered, requests, spaceClashes, findings });
  }, [core.data, gData, on, book, active, daysKey, user.id]);

  const [open, setOpen] = useState(false);
  const [, setDay] = useSelectedDay();
  if (!items.length) return null;
  const go = (i: PendingItem) => {
    setOpen(false);
    if (i.kind === 'r' && i.date) {
      setDay(i.date);
      navigate('/hoy');
    } else if (i.kind === 'c' && i.date) {
      setDay(i.date);
      navigate('/espacios');
    } else if (i.kind === 's') navigate('/permisos-adm');
    else {
      if (i.reviewGroup) sessionStorage.setItem(REVIEW_GROUP_KEY, i.reviewGroup);
      navigate('/datos?ver=revisar');
    }
  };
  const groups = [...new Set(items.map((i) => i.group))];
  return (
    <>
      <button className="side-pend" title="Acciones pendientes" aria-label={`Acciones pendientes: ${items.length}`} onClick={() => setOpen(true)}>
        <AlertTriangle size={12} aria-hidden="true" /> {items.length}
      </button>
      {open ? (
        <Modal title="Acciones pendientes" onClose={() => setOpen(false)}>
          <div className="pend-list">
            {groups.map((grp) => {
              const list = items.filter((i) => i.group === grp);
              return (
                <section key={grp}>
                  <h3>
                    {grp} <span className="cnt">{list.length}</span>
                  </h3>
                  {list.map((i, k) => (
                    <button key={k} className={`pend-i k-${i.kind}`} onClick={() => go(i)}>
                      <b>{i.title}</b>
                      {i.detail ? <small>{i.detail}</small> : null}
                    </button>
                  ))}
                </section>
              );
            })}
          </div>
        </Modal>
      ) : null}
    </>
  );
}
