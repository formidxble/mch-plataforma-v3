/** Acuerdos a mi cargo que vencen pronto: sección de «Mi día». La lista completa está en el Libro. */
import { Circle } from 'lucide-react';
import { useMemo } from 'react';
import { addDays, todayIso } from '../../../lib/dates';
import { isOpen } from '../../../lib/libroDiario';
import { opAcuerdo } from '../../../lib/libroRegistro';
import { can } from '../../../lib/nav';
import { dayMonth } from '../../../lib/semanas';
import type { Rec } from '../../../lib/sync';
import { byId, str, studentName, useApp, useTables } from '../../../ui/context';

const FALTA_PLAZO = 14;

export function PorVencer({ me, courses }: { me: string; courses: Map<string, Rec> }) {
  const { user, sync, queue } = useApp();
  const canLibro = can(user, 'libro.view_fichas');
  const libro = useTables(['agreements'], { enabled: canLibro });
  const studentsT = useTables(['students'], { enabled: canLibro });
  const students = useMemo(() => byId(studentsT.data.students ?? []), [studentsT.data.students]);
  const today = todayIso();
  const mios = (libro.data.agreements ?? [])
    .filter((a) => isOpen(a) && a.kind !== 'entrevista' && str(a.responsible_id) === me)
    .sort((a, b) => (str(a.due_date) || '9999').localeCompare(str(b.due_date) || '9999'));
  const limite = addDays(today, FALTA_PLAZO);
  const porVencer = mios.filter((a) => str(a.due_date) && str(a.due_date) <= limite);
  const visibles = (porVencer.length ? porVencer : mios).slice(0, 5);
  const late = porVencer.filter((a) => str(a.due_date) < today).length;
  const canComplete = (a: Rec) => str(a.responsible_id) === user.id || can(user, 'libro.edit_fichas');
  const markDone = (a: Rec) => {
    const latest = sync.get('agreements', a.id) ?? a;
    const deshacer = () => {
      const ahora = sync.get('agreements', a.id);
      if (ahora?.status === 'cumplido') void queue([opAcuerdo(ahora, 'pendiente', user.id, Date.now())], { okText: 'Acuerdo reabierto.' });
    };
    void queue([opAcuerdo(latest, 'cumplido', user.id, Date.now())], { okText: 'Acuerdo cumplido.', deshacer });
  };


  if (!canLibro || (libro.loading && !mios.length)) return null;
  return (
    <section className="seccion">
      <header className="seccion-h">
        <h2>
          Por vencer{' '}
          <span className="ch-meta">
            {porVencer.length}
            {late ? ` · ${late} con plazo vencido` : ''}
          </span>
        </h2>
        <a href="#/libro">Seguimiento del Libro</a>
      </header>
      {visibles.length ? (
        <ul className="lista-filas">
          {visibles.map((a) => {
            const st = a.scope_type === 'student' ? students.get(str(a.scope_id)) : undefined;
            const course = a.scope_type === 'course' ? courses.get(str(a.scope_id)) : undefined;
            const vencido = !!str(a.due_date) && str(a.due_date) < today;
            return (
              <li key={a.id} className="dc-acuerdo">
                {canComplete(a) ? (
                  <button type="button" className="dc-check-btn" aria-label="Marcar como cumplido" title="Marcar como cumplido" onClick={() => markDone(a)}>
                    <Circle size={18} aria-hidden="true" />
                  </button>
                ) : (
                  <span />
                )}
                <span>{str(a.text)}</span>
                <span>
                  {st ? <a href={`#/estudiantes/${encodeURIComponent(st.id)}`}>{studentName(st) || 'Estudiante'}</a> : course ? <a href={`#/cursos/${encodeURIComponent(course.id)}?ver=acuerdos`}>{str(course.name)}</a> : 'Estudiante'}
                </span>
                <span className={vencido ? 'num dc-late-inline' : 'num'}>{a.due_date ? `${vencido ? 'Venció el' : 'Plazo'} ${dayMonth(str(a.due_date))}` : 'Sin plazo'}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted sm">No tienes acuerdos pendientes.</p>
      )}
      {mios.length > visibles.length ? (
        <a href="#/acuerdos">Ver los {mios.length} acuerdos a tu cargo</a>
      ) : null}
    </section>
  );
}
