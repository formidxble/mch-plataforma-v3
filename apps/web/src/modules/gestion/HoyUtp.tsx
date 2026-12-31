/**
 * Hoy (perfil UTP), como en la plataforma publicada: planeación de la semana, ausencias con las propuestas de
 * reemplazo de cada tramo, actividades del día y parte diario.
 */
import { Check as CheckIcon, Mail, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { absenceKind, type CoverageData, daySummary, jornadaText, weekDays } from '../../lib/cobertura';
import { isClosedDate } from '../../lib/anios';
import { itemText, parseDetail, SECTION_CLASS, sectionRank, startMinutes } from '../../lib/detalle';
import { birthdaysBetween } from '../../lib/gestionDiaria';
import { can, canAny } from '../../lib/nav';
import { courseShort } from '../../lib/parteDiario';
import { corta, dimensionDe, dimensionLabel, estadoDe, type PlanTask, tablero, terminar, toData, toTask } from '../../lib/planUtp';
import { shortName } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { ActividadForm } from './ActividadForm';
import { AbsenceEditor } from './Ausencia';
import { DayBar } from './DayBar';
import './hoy.css';
import { PorCubrir } from './PorCubrir';
import { ParteDiarioModal } from './ParteDiarioModal';
import { MuroNoticias } from './Noticias';
import { Resolve } from './Permisos';

export { shortName };


const GESTION_TABLES = ['schedule_blocks', 'calendar_events', 'absences', 'weekly_matrix', 'class_suspensions', 'space_bookings', 'school_weeks', 'leave_requests'];

export function HoyUtp({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const { user } = useApp();
  const core = useTables(['users', 'courses', 'spaces']);
  const g = useBooks(GESTION_TABLES, [date]);
  const closed = isClosedDate(date, g.active);
  const users = byId(core.data.users ?? []);
  const courses = byId(core.data.courses ?? []);
  const spaces = byId(core.data.spaces ?? []);
  const data: CoverageData = useMemo(
    () => ({
      users: core.data.users ?? [],
      blocks: g.data.schedule_blocks ?? [],
      courses: core.data.courses ?? [],
      absences: g.data.absences ?? [],
      suspensions: g.data.class_suspensions ?? [],
      matrix: g.data.weekly_matrix ?? [],
      bookings: g.data.space_bookings ?? [],
    }),
    [core.data, g.data],
  );
  const [editAbs, setEditAbs] = useState<Rec | 'new' | null>(null);
  const [parte, setParte] = useState(false);
  const [reopenParte, setReopenParte] = useState(false);
  const [resolveReq, setResolveReq] = useState<Rec | null>(null);
  const summary = daySummary(data, date);
  const pendingRequests = (g.data.leave_requests ?? []).filter((r) => r.status === 'pendiente' && r.user_id !== user.id);

  const [adding, setAdding] = useState(false);
  const events = (g.data.calendar_events ?? []).filter((e) => e.date === date);

  return (
    <section className="page hoy">
      <DayBar date={date} onChange={setDate} weeks={g.data.school_weeks ?? []}>
        {g.ready ? (
          <>
            {closed ? null : (
              <>
                <button className="btn sm" onClick={() => setEditAbs('new')}>
                  <Plus size={15} aria-hidden="true" /> Ausencia
                </button>
                <button type="button" className="btn sm" onClick={() => setAdding(true)}>
                  <Plus size={15} aria-hidden="true" /> Actividad
                </button>
              </>
            )}
            <button className="btn sm" onClick={() => setParte(true)}>
              <Mail size={15} aria-hidden="true" /> Generar parte 08:00
            </button>
          </>
        ) : null}
      </DayBar>
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g}>
        Una ausencia de {date.slice(0, 4)} que falte se registra en <a href="#/licencias">Licencias médicas</a> o <a href="#/permisos-adm">Permisos administrativos</a>: queda guardada en {g.active}.
      </YearNotice>
      <MuroNoticias />
      {g.ready ? (
        <div className="con-lado">
          <div>
            <PorCubrir date={date} data={data} summary={summary} users={users} courses={courses} spaces={spaces} readOnly={closed} onAbsence={setEditAbs} />
            {pendingRequests.length ? (
              <section className="seccion">
                <header className="seccion-h">
                  <h2>
                    Solicitudes de permiso <span className="ch-meta">{pendingRequests.length} pendiente{pendingRequests.length > 1 ? 's' : ''}</span>
                  </h2>
                  <a href="#/permisos-adm">Ver todas</a>
                </header>
                <ul className="lista-filas">
                  {pendingRequests.slice(0, 5).map((r) => (
                    <li key={r.id} className="sol-item">
                      <b>{shortName(users.get(str(r.user_id))) || 'Funcionario'}</b>
                      <span>{absenceKind(r.kind)}</span>
                      <span className="num">
                        {dayMonth(str(r.date_from))}
                        {str(r.date_to) && str(r.date_to) !== str(r.date_from) ? ` al ${dayMonth(str(r.date_to))}` : ''}
                      </span>
                      <button type="button" className="btn sm" onClick={() => setResolveReq(r)}>
                        Resolver
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {canAny(user, ['core.pme_view', 'core.pme_edit']) ? <WeekPlan date={date} readOnly={closed} /> : null}
          </div>
          <aside>
            <DayActivities date={date} events={events} suspensions={g.data.class_suspensions ?? []} users={core.data.users ?? []} courses={courses} />
          </aside>
        </div>
      ) : null}
      {adding ? <ActividadForm record={null} defaults={{ date, monthly: false }} onClose={() => setAdding(false)} /> : null}
      {parte ? (
        <ParteDiarioModal
          date={date}
          data={{ ...data, events: g.data.calendar_events ?? [] }}
          weeks={g.data.school_weeks ?? []}
          onClose={() => setParte(false)}
          onAbsence={
            closed
              ? undefined
              : () => {
                  setParte(false);
                  setReopenParte(true);
                  setEditAbs('new');
                }
          }
        />
      ) : null}
      {editAbs ? (
        <AbsenceEditor
          record={editAbs === 'new' ? null : editAbs}
          users={core.data.users ?? []}
          defaultDate={date}
          onClose={() => {
            setEditAbs(null);
            if (reopenParte) {
              setReopenParte(false);
              setParte(true);
            }
          }}
        />
      ) : null}
      {resolveReq ? <Resolve request={resolveReq} onClose={() => setResolveReq(null)} /> : null}
    </section>
  );
}

/** Tareas que se muestran de entrada en Hoy: el resto se despliega, para no alejar las ausencias del día. */
const PLAN_VISIBLES = 5;

/** Lo que vence, parte o está en manos de alguien esta semana en la Carta Gantt (plan UTP). */
function WeekPlan({ date, readOnly }: { date: string; readOnly: boolean }) {
  const { user, sync, queue } = useApp();
  const plan = useTables(['plan_tasks']);
  const days = weekDays(date);
  const mon = days[0]!;
  const fri = days[4]!;
  const [who, setWho] = useState('');
  const [undo, setUndo] = useState<PlanTask | null>(null);
  const [todas, setTodas] = useState(false);
  const editable = !readOnly && can(user, 'core.pme_edit');
  const years = [mon, fri].map((d) => Number(d.slice(0, 4)));
  const all = (plan.data.plan_tasks ?? []).map(toTask).filter((t) => !t.trashed && years.includes(t.anio));
  const b = tablero(all, mon, true);
  const owners = [...new Set(b.activas.flatMap((t) => [t.owner, t.delegate_to]).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'es'));
  const mine = (t: PlanTask) => !who || t.owner === who || t.delegate_to === who;
  const conPlazo = b.conPlazo.filter(mine);
  const late = b.activas.filter((t) => mine(t) && t.date_end < mon);
  const shown = b.activas.filter((t) => mine(t) && t.date_end >= mon && !b.conPlazo.includes(t));

  const ocultas = Math.max(0, shown.length - PLAN_VISIBLES) + Math.max(0, late.length - PLAN_VISIBLES);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(timer);
  }, [undo]);

  const guardar = (t: PlanTask, okText: string) => queue([{ table: 'plan_tasks', op: 'upsert', id: t.id, expectedRev: t.rev, data: toData(t) }], { okText });
  const markDone = (t: PlanTask) => {
    setUndo(t);
    // Un rechazo ya se avisó y la tarea volvió a su versión vigente: no queda nada que deshacer.
    void guardar(terminar(t), 'Tarea marcada como hecha.').then((res) => res || setUndo((u) => (u === t ? null : u)));
  };
  const restoreTask = () => {
    const latest = undo && sync.get('plan_tasks', undo.id);
    setUndo(null);
    // Si alguien la cambió después, su versión se respeta.
    if (latest && latest.status === 'hecha') void guardar({ ...undo, rev: latest.rev }, 'Tarea reabierta.');
  };

  const renderItem = (t: PlanTask) => (
    <li key={t.id} className={`plan-item${t.date_end < date ? ' late' : ''}`}>
      {editable ? (
        <label className="plan-chk" title="Marcar hecha">
          <input type="checkbox" aria-label={`Marcar hecha: ${t.title}`} checked={false} onChange={() => markDone(t)} />
        </label>
      ) : null}
      <div className="plan-body">
        <b>{t.title}</b>
        <span>{t.owner}</span>
        <span title={dimensionLabel(dimensionDe(t))}>{estadoDe(t, date)}</span>
        <span className="num">hasta el {corta(t.date_end)}</span>
      </div>
    </li>
  );

  return (
    <section className="seccion">
      <header className="seccion-h">
        <h2>
          Planeación de la semana{' '}
          <span className="ch-meta">
            {dayMonth(mon)} – {dayMonth(fri)}
          </span>
        </h2>
        <div className="ch-acts">
          <select className="sel-sm" aria-label="Responsable" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Todos</option>
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <a href="#/plan-utp">Carta Gantt</a>
        </div>
      </header>
      <Status loading={plan.loading} error={plan.error} onRetry={() => void plan.refresh()} />
      {undo ? (
        <div className="plan-undo" role="status">
          <span>Completada: {undo.title}</span>
          <button type="button" className="lnk" onClick={restoreTask}>
            Deshacer
          </button>
        </div>
      ) : null}
      {shown.length ? (
        <ul className="plan-list">{(todas ? shown : shown.slice(0, PLAN_VISIBLES)).map(renderItem)}</ul>
      ) : plan.loading || plan.error ? null : (
        <div className="okbox">
          <CheckIcon size={18} aria-hidden="true" />
          <p>Nada vence ni parte esta semana.</p>
        </div>
      )}
      {conPlazo.length ? (
        <p className="muted sm">
          Además, {conPlazo.length === 1 ? 'hay 1 tarea abierta' : `hay ${conPlazo.length} tareas abiertas`} con más plazo en la <a href="#/plan-utp">Carta Gantt</a>.
        </p>
      ) : null}
      {late.length ? (
        <div className="plan-late-wrap">
          <h4 className="plan-late-head">
            Atrasadas de semanas previas <span className="tag pink">{late.length}</span>
          </h4>
          <ul className="plan-list">{(todas ? late : late.slice(0, PLAN_VISIBLES)).map(renderItem)}</ul>
        </div>
      ) : null}
      {ocultas ? (
        <button type="button" className="btn sm" aria-expanded={todas} onClick={() => setTodas((x) => !x)}>
          {todas ? 'Ver menos' : `Ver todas (${ocultas} más)`}
        </button>
      ) : null}
    </section>
  );
}

/** Detalle que se lee de entrada en una actividad; si trae más tramos, se despliegan. */
const DETALLE_VISIBLE = 2;

function DayActivities({ date, events, suspensions, users, courses }: { date: string; events: Rec[]; suspensions: Rec[]; users: Rec[]; courses: Map<string, Rec> }) {
  const list = [...events].sort((a, b) => startMinutes(a) - startMinutes(b) || sectionRank(a.section) - sectionRank(b.section));
  const susp = suspensions.filter((x) => str(x.date_from) <= date && date <= (str(x.date_to) || str(x.date_from)));
  const bdays = birthdaysBetween(users, date, date);
  return (
    <>
      <section className="seccion">
        <header className="seccion-h">
          <h2>
            Actividades del día {list.length ? <span className="ch-meta">{list.length}</span> : null}
          </h2>
          <a href="#/semana">Semana</a>
        </header>
        {list.length ? (
          <ul className="agenda">
            {list.map((e) => {
              const items = parseDetail(e.detail_lines).map((i) => ('sub' in i ? i.sub : `${i.hora ? `${i.hora} ` : ''}${itemText(i)}`));
              return (
                <li key={e.id} className={SECTION_CLASS[str(e.section)] ?? 'k-est'}>
                  <time>{str(e.time).replace('-', '–') || 'Día'}</time>
                  <div>
                    {str(e.title)}
                    {items.length > DETALLE_VISIBLE ? (
                      <details>
                        <summary>{items.length} tramos</summary>
                        {items.map((t, n) => (
                          <small key={n}>{t}</small>
                        ))}
                      </details>
                    ) : (
                      items.map((t, n) => <small key={n}>{t}</small>)
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted sm">Sin actividades.</p>
        )}
      </section>
      {susp.length ? (
        <section className="seccion">
          <header className="seccion-h">
            <h2>Cursos sin clases</h2>
          </header>
          <div className="chips">
            {susp.map((x) => {
              const ids = Array.isArray(x.courses) ? (x.courses as string[]) : [];
              const jt = jornadaText(x.jornada);
              return (
                <a key={x.id} className="chip susp" href="#/sin-clases" title={str(x.reason)}>
                  {ids.map((id) => courseShort(str(courses.get(id)?.name) || id)).join(', ')}
                  {jt ? ` · ${jt}` : ''} <small>{str(x.reason)}</small>
                </a>
              );
            })}
          </div>
          <p className="muted sm">Sus docentes quedan disponibles para reemplazos en esas horas.</p>
        </section>
      ) : null}
      {bdays.length ? (
        <section className="seccion">
          <header className="seccion-h">
            <h2>Cumpleaños</h2>
          </header>
          <div className="chips">
            {bdays.map((b) => (
              <span key={b.user.id} className="chip cum">
                {shortName(b.user)}
              </span>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

/** Burbuja de una actividad: título en mayúscula, hora (o cursos y lugar) y el detalle por hora. */
export function EventBubble({ e }: { e: Rec }) {
  const items = parseDetail(e.detail_lines);
  const time = str(e.time).replace('-', '–');
  return (
    <div className={`ev grp ${SECTION_CLASS[str(e.section)] ?? 'k-est'}`}>
      <b className="gt">{str(e.title)}</b>
      {time ? (
        <div className="gl">
          <b>{time}</b>
        </div>
      ) : null}
      {items.map((i, n) =>
        'sub' in i ? (
          <div key={n} className="gsub">
            {i.sub}
          </div>
        ) : (
          <div key={n} className="gl">
            {i.hora ? <b>{i.hora}</b> : null} {itemText(i)}
          </div>
        ),
      )}
    </div>
  );
}
