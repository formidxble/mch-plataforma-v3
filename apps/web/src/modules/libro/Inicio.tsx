/**
 * Inicio del Libro de Clases, «Por hacer»: lo que está a mi cargo, lo que quedó a cargo de otras personas y los cursos
 * donde faltan registros. «Alertas de mis cursos» conserva los indicadores y las alertas preventivas.
 */
import { Adhesivas } from '../../ui/Adhesivas';
import { MuroNoticias } from '../gestion/Noticias';
import { CalendarClock, Circle, ClipboardPlus } from 'lucide-react';
import { lazy, Suspense, useMemo } from 'react';
import { formatDate, longDate, todayIso } from '../../lib/dates';
import { absenceAlerts, dueSoon, interviewAgenda, isOpen, negativeStreaks, nursingStats, overdueAgreements } from '../../lib/libroDiario';
import { can } from '../../lib/nav';
import { enNomina } from '../../lib/pasoCurso';
import type { Rec } from '../../lib/sync';
import { byId, personName, str, studentName, useApp, useTables } from '../../ui/context';
import { esTramite, adjuntosPorRegistro, anulado, etiquetaEvento, fechaCorta, nombreLista, opAcuerdo, PERFIL, pendientesDe, RAPIDOS, registros30, seguimientoEv, TIPO, tiposDisponibles } from '../../lib/libroRegistro';
import { navigate } from '../../ui/router';
import { sinReportes } from '../../lib/libroSinReportes';
import { agruparAcuerdos } from './RegistroCard';
import { useLibro } from './RegistroModal';
import { Badge, Card, Empty, Page, Status } from './ui';


/** Entrevistas, secciones del traspaso, firmas y acciones de planes que faltan. */
const Pendientes = lazy(() => import('./areas/mis-acciones/Pendientes'));
const CasosEnMano = lazy(() => import('./areas/casos/EnMano'));

export function Inicio() {
  const { user, info, sync, queue } = useApp();
  const { nuevo, puede } = useLibro();
  const libro = useTables(['student_events', 'agreements', 'attendance', 'evidences']);
  const studentsT = useTables(['students']);
  const core = useTables(['courses', 'users']);
  const today = todayIso();
  const events = libro.data.student_events ?? [];
  const agreements = libro.data.agreements ?? [];
  const students = useMemo(() => byId(studentsT.data.students ?? []), [studentsT.data.students]);
  const evidences = libro.data.evidences;
  const ctx = useMemo(
    () => ({ students, courses: byId(core.data.courses ?? []), users: byId(core.data.users ?? []), acuerdos: agruparAcuerdos(agreements), adjuntos: adjuntosPorRegistro(evidences ?? []) }),
    [students, core.data.courses, core.data.users, agreements, evidences],
  );
  const pendientes = pendientesDe(agreements, user.id);
  const vencidos = pendientes.filter((a) => str(a.due_date) !== '' && str(a.due_date) < today).length;
  const r30 = registros30(events, libro.data.attendance ?? [], today);
  const disponibles = tiposDisponibles(user).map((t) => t.id);
  const rapidos = RAPIDOS.filter((id) => disponibles.includes(id));
  const mios = useMemo(() => events.filter((e) => e.author_id === user.id && e.status !== 'anulado' && !esTramite(e)).sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev), [events, user.id]);
  // Lo que registré y quedó a cargo de otra persona: se sigue desde aquí, pero no es una tarea propia.
  const delegados = useMemo(() => {
    const propios = new Set(mios.map((e) => e.id));
    return agreements.filter((a) => isOpen(a) && a.kind !== 'entrevista' && a.responsible_id !== user.id && propios.has(str(a.event_id))).sort((a, b) => (str(a.due_date) || '9999').localeCompare(str(b.due_date) || '9999'));
  }, [agreements, mios, user.id]);
  const faltan = useMemo(() => {
    const cursos = (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') ? str(c.profesor_jefe_id) === user.id : user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0));
    const activos = (studentsT.data.students ?? []).filter((s) => enNomina(s, info.activeYear));
    return sinReportes(cursos, activos, events, { desde: `${info.activeYear}-01-01`, hasta: `${info.activeYear}-12-31` }).filter((x) => x.sinRegistros.length);
  }, [core.data.courses, studentsT.data.students, events, user, info.activeYear]);
  const n = user.courses.filter((c) => c !== '*').length;
  const alcance = user.courses.includes('*') ? 'todos los cursos' : n === 1 ? '1 curso' : `${n} cursos`;
  const cumplir = (a: Rec) => {
    const deshacer = () => {
      const ahora = sync.get('agreements', a.id);
      if (ahora?.status === 'cumplido') void queue([opAcuerdo(ahora, 'pendiente', user.id, Date.now())], { okText: 'Acuerdo reabierto.' });
    };
    void queue([opAcuerdo(a, 'cumplido', user.id, Date.now())], { okText: 'Acuerdo cumplido.', deshacer });
  };
  const de = (a: Rec) => {
    const st = students.get(str(a.scope_id));
    return a.scope_type === 'student' && st ? <a href={`#/estudiantes/${encodeURIComponent(st.id)}`}>{nombreLista(st)}</a> : <a href={`#/cursos/${encodeURIComponent(str(a.scope_id))}?ver=acuerdos`}>{str(ctx.courses.get(str(a.scope_id))?.name)}</a>;
  };
  const plazo = (a: Rec) => (a.due_date ? <span className={str(a.due_date) < today ? 'error-text' : ''}> · plazo {fechaCorta(a.due_date)}</span> : null);

  return (
    <Page
      title="Seguimiento del Libro"
      subtitle={`${PERFIL[user.role] ?? user.role} · ${alcance}`}
      actions={
        puede ? (
          <button className="lib-primary" onClick={() => nuevo()}>
            <ClipboardPlus size={17} aria-hidden="true" /> Nuevo registro
          </button>
        ) : null
      }
    >
      <Status loading={libro.loading} error={libro.error ?? studentsT.error} onRetry={() => void libro.refresh()} />
      <Suspense fallback={null}>
        <CasosEnMano />
      </Suspense>
      <MuroNoticias />
      <div className="lib-resumen">
        <p>
          <b>{pendientes.length}</b> a mi cargo{vencidos ? <span className="error-text"> ({vencidos} con plazo vencido)</span> : null} · <b>{r30.total}</b> registros en 30 días{' '}
          <span className="muted">
            ({r30.atrasos} atraso · {r30.inasistencias} inasistencia · {r30.negativas} anotación negativa)
          </span>
        </p>
        {rapidos.length ? (
          <div className="lib-rapidos" role="group" aria-label="Registro rápido">
            {rapidos.map((id) => (
              <button key={id} className="lib-btn sm" onClick={() => nuevo({ tipo: id })}>
                {TIPO[id].label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="lib-grid2">
        <section className="lib-card">
          <h2 className="lib-ch">
            <CalendarClock size={18} aria-hidden="true" /> A mi cargo ({pendientes.length})
          </h2>
          {pendientes.length === 0 ? (
            <p className="muted">No tiene acuerdos pendientes.</p>
          ) : (
            <ul className="lib-pend">
              {pendientes.slice(0, 12).map((a) => (
                <li key={a.id}>
                  <button type="button" className="reg-check-btn" aria-label="Marcar como cumplido" title="Marcar como cumplido" onClick={() => cumplir(a)}>
                    <Circle size={18} aria-hidden="true" />
                  </button>
                  <span>
                    {str(a.text)}
                    <small className="muted">
                      {de(a)}
                      {plazo(a)}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {pendientes.length > 12 && can(user, 'libro.view_fichas') ? <a href="#/acuerdos?de=mios">Ver los {pendientes.length} acuerdos a mi cargo</a> : null}
          {faltan.length ? (
            <>
              <h2 className="lib-ch lib-falta">Faltan registros ({faltan.length === 1 ? '1 curso' : `${faltan.length} cursos`})</h2>
              <ul className="lib-pend">
                {faltan.slice(0, 8).map((x) => (
                  <li key={x.course.id}>
                    <span>
                      <a href={`#/cursos/${encodeURIComponent(x.course.id)}`}>{str(x.course.name)}</a>
                      <small className="muted">
                        {x.sinRegistros.length} de {x.matricula} estudiantes sin registros en {info.activeYear}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
              {can(user, 'libro.view_fichas') ? <a href="#/libro/sin-reportes">Ver quiénes faltan</a> : null}
            </>
          ) : null}
        </section>
        <div>
          <Suspense fallback={null}>
            <Pendientes sinAcuerdos />
          </Suspense>
          <section className="lib-card">
            {delegados.length ? (
              <>
                <h2 className="lib-ch">Acuerdos que registré a cargo de otras personas ({delegados.length})</h2>
                <ul className="lib-pend">
                  {delegados.slice(0, 8).map((a) => (
                    <li key={a.id}>
                      <span>
                        {str(a.text)}
                        <small className="muted">
                          {de(a)} · {personName(ctx.users.get(str(a.responsible_id))) || str(a.responsible_name) || 'Sin responsable'}
                          {plazo(a)}
                        </small>
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <p>
              <a href="#/libro/mis-acciones">Ver todo lo que he registrado</a>
            </p>
          </section>
        </div>
        <Adhesivas />
      </div>
    </Page>
  );
}

/** Indicadores y alertas preventivas de los cursos. Las entrevistas se cierran en su propia agenda. */
export function Alertas() {
  const { info } = useApp();
  const libro = useTables(['student_events', 'agreements', 'attendance']);
  const studentsT = useTables(['students']);
  const core = useTables(['courses']);
  const today = todayIso();
  const students = byId(studentsT.data.students ?? []);
  const courses = byId(core.data.courses ?? []);
  const events = (libro.data.student_events ?? []).filter((e) => !e.restricted);
  const agreements = libro.data.agreements ?? [];
  const attendance = libro.data.attendance ?? [];
  const month = today.slice(0, 7);
  const overdue = overdueAgreements(agreements, today);
  const soon = dueSoon(agreements, today);
  const negatives = negativeStreaks(events, today);
  const absences = absenceAlerts(attendance, month);
  const nursing = nursingStats(events, today);
  const agenda = interviewAgenda(agreements, today);
  const seguimiento = events.filter((e) => seguimientoEv(e) && !anulado(e)).sort((a, b) => str(b.date).localeCompare(str(a.date)));
  // Cada alerta abre la pestaña donde se resuelve; al volver, la fila recupera el foco.
  const who = (id: string, ver = '') => {
    const st = students.get(id);
    return (
      <a href={`#/estudiantes/${encodeURIComponent(id)}${ver ? `?ver=${ver}` : ''}`}>
        {studentName(st) || 'Estudiante'} <span className="muted small">{str(courses.get(str(st?.course_id))?.name)}</span>
      </a>
    );
  };
  const donde = (a: Rec) => (a.scope_type === 'student' ? who(str(a.scope_id), 'registros') : <a href={`#/cursos/${encodeURIComponent(str(a.scope_id))}?ver=acuerdos`}>{str(courses.get(str(a.scope_id))?.name)}</a>);
  return (
    <Page title="Alertas de mis cursos" subtitle={`${longDate(today)} · Indicadores y alertas preventivas de sus cursos`}>
      <Status loading={libro.loading} error={libro.error ?? studentsT.error} onRetry={() => void libro.refresh()} />
          <div className="stats">
            <div className="stat">
              <strong>{(studentsT.data.students ?? []).filter((s) => enNomina(s, info.activeYear)).length}</strong>
              <span>Estudiantes</span>
            </div>
            <div className="stat green">
              <strong>{events.filter((e) => str(e.date).startsWith(month)).length}</strong>
              <span>Registros del mes</span>
            </div>
            <div className="stat blue">
              <strong>{agreements.filter(isOpen).length}</strong>
              <span>Acuerdos abiertos</span>
            </div>
            <div className="stat red">
              <strong>{overdue.length}</strong>
              <span>Acuerdos vencidos</span>
            </div>
            <div className="stat yellow">
              <strong>{absences.length}</strong>
              <span>Con 4+ inasistencias en el mes</span>
            </div>
            <div className="stat pink">
              <strong>{nursing.mes}</strong>
              <span>Atenciones de enfermería del mes</span>
            </div>
          </div>
          <div className="grid two">
            <Card title="Alertas preventivas">
              {overdue.length + negatives.length + absences.length + seguimiento.length === 0 ? <Empty>Sin alertas por ahora.</Empty> : null}
              {seguimiento.length ? (
                <div className="alert-group">
                  <h3>Marcados para seguimiento</h3>
                  <ul className="plain-list">
                    {seguimiento.slice(0, 8).map((e) => (
                      <li key={e.id}>
                        <Badge tone="info">{formatDate(e.date)}</Badge> {etiquetaEvento(e).label} · {who(str(e.student_id), 'registros')}
                      </li>
                    ))}
                  </ul>
                  {seguimiento.length > 8 ? <p className="muted small">Y {seguimiento.length - 8} más.</p> : null}
                </div>
              ) : null}
              {overdue.length ? (
                <div className="alert-group">
                  <h3>Acuerdos vencidos</h3>
                  <ul className="plain-list">
                    {overdue.slice(0, 8).map((a) => (
                      <li key={a.id}>
                        <Badge tone="danger">{formatDate(a.due_date)}</Badge> {str(a.text)} · {donde(a)}
                      </li>
                    ))}
                  </ul>
                  {overdue.length > 8 ? (
                    <button className="link" data-volver="acuerdos-vencidos" onClick={() => navigate('/acuerdos?de=cursos&estado=vencidos')}>
                      Ver los {overdue.length} acuerdos vencidos
                    </button>
                  ) : null}
                </div>
              ) : null}
              {negatives.length ? (
                <div className="alert-group">
                  <h3>3 o más anotaciones negativas en 30 días</h3>
                  <ul className="plain-list">
                    {negatives.slice(0, 8).map((n) => (
                      <li key={n.studentId}>
                        <Badge tone="warn">{n.count}</Badge> {who(n.studentId, 'registros')}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {absences.length ? (
                <div className="alert-group">
                  <h3>Inasistencias reiteradas este mes</h3>
                  <ul className="plain-list">
                    {absences.slice(0, 8).map((a) => (
                      <li key={a.studentId}>
                        <Badge tone="warn">{a.ausentes}</Badge> {who(a.studentId, 'asistencia')} {a.justificados ? <span className="muted small">({a.justificados} justificadas)</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
            <Card title="Próximos días">
              {soon.length === 0 && agenda.upcoming.length === 0 ? <Empty>Sin acuerdos ni entrevistas en los próximos días.</Empty> : null}
              <ul className="plain-list">
                {agenda.upcoming.slice(0, 5).map((a) => (
                  <li key={a.id}>
                    <Badge tone="info">
                      {formatDate(a.due_date)} {str(a.time)}
                    </Badge>{' '}
                    Entrevista · {who(str(a.scope_id))}
                  </li>
                ))}
                {soon.slice(0, 6).map((a) => (
                  <li key={a.id}>
                    <Badge tone="warn">{formatDate(a.due_date)}</Badge> {str(a.text)} · {donde(a)}
                  </li>
                ))}
              </ul>
              <p>
                <a href="#/libro/entrevistas?vista=proximas">Ver las próximas entrevistas ({agenda.upcoming.length})</a>
              </p>
            </Card>
          </div>
    </Page>
  );
}
