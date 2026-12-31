/**
 * Hoy (perfil UTP), como en la plataforma publicada: planeación de la semana, ausencias con las propuestas de
 * reemplazo de cada tramo, actividades del día y parte diario.
 */
import { AlertTriangle, Check as CheckIcon, GanttChart, Mail, Pencil, Plus, User, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  absenceKind,
  assignCover,
  blockCode,
  candidates,
  cicloKey,
  cicloSharedBlocks,
  type Candidate,
  type Cover,
  type CoverageData,
  coverLabel,
  daySummary,
  GROUPS,
  jornadaText,
  modeOf,
  noClassesReason,
  personConflicts,
  setNote,
  toMin,
  type Tramo,
  tramosOf,
  unitOf,
  visibleCandidates,
  weekDays,
} from '../../lib/cobertura';
import { isClosedDate } from '../../lib/anios';
import { shortList } from '../../lib/choques';
import { dayName, sameWeekday } from '../../lib/dates';
import { itemText, parseDetail, SECTION_CLASS, sectionRank, startMinutes } from '../../lib/detalle';
import { birthdaysBetween } from '../../lib/gestionDiaria';
import { can, canAny } from '../../lib/nav';
import { courseShort } from '../../lib/parteDiario';
import { corta, dimensionDe, dimensionLabel, estadoDe, type PlanTask, tablero, terminar, toData, toTask } from '../../lib/planUtp';
import { shortName } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables, type TablesState } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { DayBar } from './DayBar';
import { EventBubble } from './EventBubble';
import './hoy.css';
import { MuroNoticias } from './Noticias';

const ActividadForm = lazy(() => import('./ActividadForm').then((m) => ({ default: m.ActividadForm })));
const AbsenceEditor = lazy(() => import('./Ausencia').then((m) => ({ default: m.AbsenceEditor })));
const ParteDiarioModal = lazy(() => import('./ParteDiarioModal').then((m) => ({ default: m.ParteDiarioModal })));
const Resolve = lazy(() => import('./Permisos').then((m) => ({ default: m.Resolve })));

export { shortName };


const GESTION_TABLES = ['schedule_blocks', 'calendar_events', 'absences', 'weekly_matrix', 'class_suspensions', 'space_bookings', 'school_weeks', 'leave_requests'];

export function HoyUtp({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const { user } = useApp();
  const core = useTables(['users', 'courses', 'spaces']);
  const g = useBooks(GESTION_TABLES, [date]);
  // Se pide en paralelo con `users`/`courses`/`spaces` para evitar waterfall al cargar `WeekPlan`.
  const canPlan = canAny(user, ['core.pme_view', 'core.pme_edit']);
  const plan = useTables(['plan_tasks'], { enabled: canPlan });
  const closed = isClosedDate(date, g.active);
  const users = useMemo(() => byId(core.data.users ?? []), [core.data.users]);
  const courses = useMemo(() => byId(core.data.courses ?? []), [core.data.courses]);
  const spaces = useMemo(() => byId(core.data.spaces ?? []), [core.data.spaces]);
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
  const summary = useMemo(() => daySummary(data, date), [data, date]);
  const pendingRequests = useMemo(() => (g.data.leave_requests ?? []).filter((r) => r.status === 'pendiente' && r.user_id !== user.id), [g.data.leave_requests, user.id]);

  return (
    <section className="page hoy">
      <DayBar date={date} onChange={setDate} weeks={g.data.school_weeks ?? []} />
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g}>
        Una ausencia de {date.slice(0, 4)} que falte se registra en <a href="#/licencias">Licencias médicas</a> o <a href="#/permisos-adm">Permisos administrativos</a>: queda guardada en {g.active}.
      </YearNotice>
      <MuroNoticias />
      {pendingRequests.length ? (
        <div className="card g-card sol-card">
          <div className="g-ch">
            <h3>
              Solicitudes de permiso <span className="ch-meta">{pendingRequests.length} pendiente{pendingRequests.length > 1 ? 's' : ''}</span>
            </h3>
            <a className="btn sm" href="#/permisos-adm">
              Ver todas
            </a>
          </div>
          <div className="sol-list">
            {pendingRequests.slice(0, 5).map((r) => (
              <div key={r.id} className="sol-item">
                <span>
                  <b>{shortName(users.get(str(r.user_id))) || 'Funcionario'}</b> · {absenceKind(r.kind)} · {dayMonth(str(r.date_from))}
                  {str(r.date_to) && str(r.date_to) !== str(r.date_from) ? ` al ${dayMonth(str(r.date_to))}` : ''}
                </span>
                <button type="button" className="btn sm dark" onClick={() => setResolveReq(r)}>
                  Resolver
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {g.ready ? (
        <>
      {canPlan ? <WeekPlan date={date} readOnly={closed} plan={plan} /> : null}
      <div className="hoy-grid">
        <div className="card g-card">
          <div className="g-ch">
            <h3>
              Ausencias y cobertura
              {summary.affected ? (
                <span className="ch-meta">
                  {summary.covered}/{summary.affected} cubiertos
                </span>
              ) : null}
            </h3>
            <div className="ch-acts">
              {summary.affected - summary.covered > 0 ? <span className="tag pink">{summary.affected - summary.covered} sin cubrir</span> : summary.affected ? <span className="tag green">Cubierto</span> : null}
              {closed ? null : (
                <button className="btn sm dark" onClick={() => setEditAbs('new')}>
                  <Plus size={15} aria-hidden="true" /> Ausencia
                </button>
              )}
            </div>
          </div>
          {summary.needing.length ? (
            summary.needing.map((a) => <AbsenceCard key={a.id} a={a} date={date} data={data} users={users} courses={courses} spaces={spaces} readOnly={closed} onEdit={() => setEditAbs(a)} />)
          ) : (
            <div className="okbox">
              <CheckIcon size={18} aria-hidden="true" />
              <p>{summary.noAction.length || summary.withoutClasses.length ? 'Sin ausencias que requieran reemplazo hoy.' : 'Sin ausencias registradas para este día.'}</p>
            </div>
          )}
          {summary.noAction.length ? (
            <p className="muted sm sin-accion">
              También ausentes, sin acción:{' '}
              {summary.noAction.map((a, i) => (
                <span key={a.id}>
                  {i ? ' · ' : ''}
                  <button className="lnk" disabled={closed} onClick={() => setEditAbs(a)}>
                    {shortName(users.get(str(a.user_id))) || str(a.name)}
                  </button>{' '}
                  <span>({modeOf(a) === 'full_period' ? `reemplazo contratado: ${shortName(users.get(str(a.replacement_user_id))) || str(a.replacement_name)}` : 'no requiere reemplazo'})</span>
                </span>
              ))}
            </p>
          ) : null}
        </div>
        <div className="col">
          <DayActivities date={date} events={g.data.calendar_events ?? []} suspensions={g.data.class_suspensions ?? []} withoutClasses={summary.withoutClasses} users={core.data.users ?? []} courses={courses} readOnly={closed} onAbsence={setEditAbs} />
          <div className="card g-card parte-row">
            <div>
              <h3>Parte diario</h3>
              <p className="muted sm">Listo para Gmail o WhatsApp.</p>
            </div>
            <button className="btn sm dark" onClick={() => setParte(true)}>
              <Mail size={15} aria-hidden="true" /> Generar 08:00
            </button>
          </div>
        </div>
      </div>
        </>
      ) : null}
      {parte ? (
        <Suspense fallback={null}>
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
        </Suspense>
      ) : null}
      {editAbs ? (
        <Suspense fallback={null}>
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
        </Suspense>
      ) : null}
      {resolveReq ? (
        <Suspense fallback={null}>
          <Resolve request={resolveReq} onClose={() => setResolveReq(null)} />
        </Suspense>
      ) : null}
    </section>
  );
}

/** Tareas que se muestran de entrada en Hoy: el resto se despliega, para no alejar las ausencias del día. */
const PLAN_VISIBLES = 5;

/** Lo que vence, parte o está en manos de alguien esta semana en la Carta Gantt (plan UTP). */
function WeekPlan({ date, readOnly, plan }: { date: string; readOnly: boolean; plan: TablesState }) {
  const { user, sync, queue } = useApp();
  const days = useMemo(() => weekDays(date), [date]);
  const mon = days[0]!;
  const fri = days[4]!;
  const [who, setWho] = useState('');
  const [undo, setUndo] = useState<PlanTask | null>(null);
  const [todas, setTodas] = useState(false);
  const editable = !readOnly && can(user, 'core.pme_edit');
  const b = useMemo(() => {
    const years = [Number(mon.slice(0, 4)), Number(fri.slice(0, 4))];
    const all = (plan.data.plan_tasks ?? []).map(toTask).filter((t) => !t.trashed && years.includes(t.anio));
    return tablero(all, mon, true);
  }, [plan.data.plan_tasks, mon, fri]);
  const owners = useMemo(() => [...new Set(b.activas.flatMap((t) => [t.owner, t.delegate_to]).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'es')), [b.activas]);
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
        <small>
          {t.owner} · {estadoDe(t, date)} · hasta el {corta(t.date_end)} · {dimensionLabel(dimensionDe(t))}
        </small>
      </div>
    </li>
  );

  return (
    <div className="card g-card">
      <div className="g-ch">
        <h3>
          Planeación de la semana{' '}
          <span className="ch-meta">
            {dayMonth(mon)} – {dayMonth(fri)}
          </span>
        </h3>
        <div className="ch-acts">
          <select className="sel-sm" aria-label="Responsable" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">Todos</option>
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
          <a className="btn sm" href="#/plan-utp">
            <GanttChart size={15} aria-hidden="true" /> Carta Gantt
          </a>
        </div>
      </div>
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
    </div>
  );
}

const LEGEND = (
  <div className="cob-ley">
    <span className="g-verde">PIE en el curso</span>
    <span className="g-amarillo">PIE en aula de recursos</span>
    <span className="g-celeste">Equipo de convivencia</span>
    <span className="g-rojo">Curso sin clases o PIE del curso</span>
    <span className="ley-ens">
      <span className="dot-ens" />
      Le hace clases al curso
    </span>
  </div>
);

interface CardProps {
  a: Rec;
  date: string;
  data: CoverageData;
  users: Map<string, Rec>;
  courses: Map<string, Rec>;
  spaces: Map<string, Rec>;
  /** Día de un año cerrado: se ve quién cubrió, sin asignar ni editar. */
  readOnly: boolean;
  onEdit: () => void;
}

function AbsenceCard({ a, date, data, users, courses, spaces, readOnly, onEdit }: CardProps) {
  const tramos = tramosOf(data, a, date);
  const jor = jornadaText(a.jornada);
  const until = str(a.date_to) && str(a.date_to) !== str(a.date_from) ? ` · hasta ${dayMonth(str(a.date_to))}` : '';
  return (
    <div className="aus">
      <button className="aus-h" disabled={readOnly} onClick={onEdit}>
        <span className="avatar pink">
          <User size={18} aria-hidden="true" />
        </span>
        <span>
          <b>{shortName(users.get(str(a.user_id))) || str(a.name)}</b>
          <small>
            {absenceKind(a.kind)}
            {jor ? ` · ${jor}` : ''}
            {until}
          </small>
        </span>
      </button>
      {tramos.length ? (
        <>
          {readOnly ? null : LEGEND}
          {tramos.map((t) => (
            <TramoRow key={t.block.id} a={a} t={t} date={date} data={data} users={users} courses={courses} spaces={spaces} readOnly={readOnly} />
          ))}
        </>
      ) : (
        <p className="muted sm pad">{noClassesReason(data, a, date)}</p>
      )}
    </div>
  );
}

function TramoRow({ a, t, date, data, users, courses, spaces, readOnly }: Omit<CardProps, 'onEdit'> & { t: Tramo }) {
  const { sync, queue } = useApp();
  const [more, setMore] = useState(false);
  const [other, setOther] = useState(false);
  const [note, setNoteOpen] = useState(false);
  const [ciclo, setCiclo] = useState(false);
  const course = courses.get(str(t.block.course_id));
  const unit = unitOf(t.block);
  const room = str(spaces.get(str(t.block.space_id) || str(course?.sala_id))?.name);
  const nameOf = (id: string) => shortName(users.get(id));

  const save = (build: (latest: Rec) => unknown, okText: string) => {
    const latest = sync.get('absences', a.id) ?? a;
    const block_coverages = build(latest);
    void queue([{ table: 'absences', op: 'upsert', id: a.id, expectedRev: latest.rev, data: { ...latest, replacement_mode: modeOf(latest), block_coverages } }], { okText });
  };
  const cover = (c: Cover | null) => save((latest) => assignCover(latest, date, t.blocks, c), c ? 'Reemplazo asignado.' : 'Reemplazo quitado.');

  const all = t.cover || readOnly ? [] : candidates(data, date, t.start, t.end, unit, a.id);
  const { shown, rest } = visibleCandidates(all);

  return (
    <div className={t.cover ? 'afe ok' : 'afe'}>
      <div className="afe-i">
        <span className="blk">{t.code || blockCode(t.start, t.end)}</span>
        <div>
          <b>{str(course?.name) || unit || str(t.block.subject)}</b>
          {course ? ` · ${str(t.block.subject)}` : ''}
          <small>
            {t.start}–{t.end} · {room || 'Sala por definir'} ·{' '}
            <button type="button" className="lnk" onClick={() => setCiclo(true)}>
              ver el ciclo
            </button>
          </small>
        </div>
      </div>
      {t.cover ? (
        <div className="cubre">
          <span className={t.cover.special === 'no_requiere' ? 'tag gray' : 'tag green'}>
            <CheckIcon size={13} aria-hidden="true" /> {t.cover.special === 'no_requiere' ? 'No requiere reemplazo' : coverLabel(t.cover, nameOf)}
          </span>
          {readOnly ? null : (
            <button className="ibtn sm" aria-label="Quitar reemplazo" onClick={() => cover(null)}>
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      ) : readOnly ? (
        <div className="chips">
          <span className="tag pink">{t.partial ? 'Cubierto en parte' : 'Sin reemplazo registrado'}</span>
        </div>
      ) : (
        <div className="chips">
          {shown.map((c) => (
            <CandidateChip key={c.id} c={c} users={users} onPick={() => cover({ user_id: c.id })} />
          ))}
          {rest > 0 ? (
            <button className="chip g-rojo otros" onClick={() => setMore(true)}>
              Otros ({rest})
            </button>
          ) : null}
          {!all.length ? <span className="muted sm">Nadie disponible · </span> : null}
          <button className="chip dark" onClick={() => cover({ special: 'inspectoria' })}>
            Inspectoría + Guía
          </button>
          <button className="chip g-gris" title="No aparecerá en el parte diario" onClick={() => cover({ special: 'no_requiere' })}>
            No requiere
          </button>
          <button className="chip" onClick={() => setOther(true)}>
            Otro nombre…
          </button>
          {t.partial ? <span className="tag pink">Cubierto en parte</span> : null}
        </div>
      )}
      <div className="nota-cob">
        {t.note ? (
          <span className="tag amber nota-t">
            <Pencil size={12} aria-hidden="true" /> {t.note}
          </span>
        ) : null}
        {readOnly ? null : (
          <button type="button" className="lnk" onClick={() => setNoteOpen(true)}>
            {t.note ? 'Editar nota' : '+ Nota'}
          </button>
        )}
      </div>
      {more ? (
        <Modal title="¿Quién puede cubrir?" onClose={() => setMore(false)}>
          <p className="modal-intro">
            {str(course?.name) || unit || str(t.block.subject)} · {t.start}–{t.end} · en cada grupo, primero quien tiene menos reemplazos en el mes ·{' '}
            <button
              type="button"
              className="lnk"
              onClick={() => {
                setMore(false);
                setCiclo(true);
              }}
            >
              ver el ciclo
            </button>
          </p>
          {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((k) => {
            const items = all.filter((c) => c.group === k);
            return items.length ? (
              <div key={k} className="cob-grupo">
                <h4 className={`cob-g ${GROUPS[k].cls}`}>{GROUPS[k].label}</h4>
                <p>{GROUPS[k].hint}</p>
                <div className="cob-lista">
                  {items.map((c) => (
                    <CandidateRow
                      key={c.id}
                      c={c}
                      users={users}
                      onPick={() => {
                        setMore(false);
                        cover({ user_id: c.id });
                      }}
                    />
                  ))}
                </div>
              </div>
            ) : null;
          })}
        </Modal>
      ) : null}
      {other ? <OtherName users={data.users} date={date} start={t.start} end={t.end} data={data} exceptAbsenceId={a.id} onClose={() => setOther(false)} onPick={(c) => (setOther(false), cover(c))} /> : null}
      {note ? (
        <NoteEditor
          value={t.note}
          onClose={() => setNoteOpen(false)}
          onSave={(v) => {
            setNoteOpen(false);
            save((latest) => setNote(latest, date, t.block, v), 'Nota guardada.');
          }}
        />
      ) : null}
      {ciclo ? <CicloModal block={t.block} date={date} start={t.start} end={t.end} data={data} users={users} courses={courses} spaces={spaces} onClose={() => setCiclo(false)} /> : null}
    </div>
  );
}

function CandidateChip({ c, users, onPick }: { c: Candidate; users: Map<string, Rec>; onPick: () => void }) {
  const g = GROUPS[c.group];
  const titular = users.get(c.replaces);
  const title = [g.hint, c.profPie ? 'Profesor/a PIE titular' : '', c.teaches ? 'le hace clases a este curso' : '', titular ? `reemplaza a ${shortName(titular)} (toma su horario)` : '', `${c.count} reemplazo${c.count === 1 ? '' : 's'} este mes`].filter(Boolean).join(' · ');
  return (
    <button className={`chip ${g.cls}`} title={title} onClick={onPick}>
      {c.teaches ? <span className="dot-ens" aria-label="Le hace clases al curso" /> : null}
      {c.profPie ? <small className="lib prof-pie">Prof. PIE</small> : null}
      {c.freed ? <small className="lib">curso sin clases</small> : null}
      {c.pieOfCourse ? <small className="lib">PIE del curso · {c.where}</small> : null}
      {shortName(users.get(c.id))}
      {titular ? <small className="reem">x {shortName(titular)}</small> : null}
      <i>{c.count}</i>
    </button>
  );
}

/** Fila de «¿Quién puede cubrir?»: etiquetas y nombre a la izquierda; grupo y reemplazos del mes a la derecha. */
function CandidateRow({ c, users, onPick }: { c: Candidate; users: Map<string, Rec>; onPick: () => void }) {
  const g = GROUPS[c.group];
  const titular = users.get(c.replaces);
  return (
    <button type="button" className={`cob-fila ${g.cls}`} onClick={onPick}>
      {c.teaches ? <span className="dot-ens" aria-label="Le hace clases al curso" /> : null}
      {c.profPie ? <small className="prof-pie">Prof. PIE</small> : null}
      {c.freed ? <small>curso sin clases</small> : null}
      {c.pieOfCourse ? <small>PIE del curso · {c.where}</small> : null}
      <span className="cob-n">
        {shortName(users.get(c.id))}
        {titular ? <small> x {shortName(titular)}</small> : null}
      </span>
      <span className="cob-g">{g.label}</span>
      <i>{c.count}</i>
    </button>
  );
}

function OtherName({
  users,
  date,
  start,
  end,
  data,
  exceptAbsenceId,
  onClose,
  onPick,
}: {
  users: Rec[];
  date: string;
  start: string;
  end: string;
  data: CoverageData;
  exceptAbsenceId: string;
  onClose: () => void;
  onPick: (c: Cover) => void;
}) {
  const [v, setV] = useState('');
  const active = users.filter((u) => u.status !== 'inactive');
  const match = active.find((u) => shortName(u).toLowerCase() === v.trim().toLowerCase() || `${str(u.nombres)} ${str(u.apellidos)}`.toLowerCase() === v.trim().toLowerCase());
  const conflicts = useMemo(() => (match ? personConflicts(data, match.id, date, start, end, { exceptAbsenceId }) : []), [match, data, date, start, end, exceptAbsenceId]);
  return (
    <Modal title="Asignar reemplazo" onClose={onClose}>
      <div className="form">
        <label className="field-lbl">
          <span>Nombre de quien cubre</span>
          <input autoFocus list="dl-func" value={v} onChange={(e) => setV(e.target.value)} placeholder="Cualquier funcionario o reemplazante externo" />
        </label>
        <datalist id="dl-func">
          {active.map((u) => (
            <option key={u.id} value={shortName(u)} />
          ))}
        </datalist>
        {v.trim() ? <p className="muted sm">{match ? 'Funcionario de la nómina.' : 'No está en la nómina: queda como texto libre.'}</p> : null}
        {conflicts.length ? (
          <div className="alert warn" role="status">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              <b>Conflicto horario en {start}–{end}:</b> {shortList(conflicts).join(' · ')}
            </span>
          </div>
        ) : null}
        <div className="modal-foot">
          <button className="btn dark" disabled={!v.trim()} onClick={() => onPick(match ? { user_id: match.id } : { name: v.trim() })}>
            Asignar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function NoteEditor({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <Modal title="Nota del reemplazo" onClose={onClose}>
      <div className="form">
        <p className="modal-intro">Una línea que verán quienes revisen este reemplazo (y quien reemplaza, en su vista). Ej.: «deja guía en UTP», «llevar notebook».</p>
        <label className="field-lbl">
          <span>Nota</span>
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => (e.key === 'Enter' ? onSave(v) : undefined)} />
        </label>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn dark" onClick={() => onSave(v)}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Qué tiene cada curso del ciclo en ese tramo (para decidir quién cubre). */
function CicloModal({
  block,
  date,
  start,
  end,
  data,
  users,
  courses,
  spaces,
  onClose,
}: {
  block: Rec;
  date: string;
  start: string;
  end: string;
  data: CoverageData;
  users: Map<string, Rec>;
  courses: Map<string, Rec>;
  spaces: Map<string, Rec>;
  onClose: () => void;
}) {
  const ciclo = cicloKey(courses.get(str(block.course_id))?.ciclo) || (unitOf(block).startsWith('E') ? 'media' : '');
  const A = toMin(start);
  const B = toMin(end);
  const list = data.courses.filter((c) => cicloKey(c.ciclo) === ciclo).sort((x, y) => Number(x.orden ?? 0) - Number(y.orden ?? 0));
  const at = (c: Rec) => data.blocks.filter((b) => b.course_id === c.id && sameWeekday(b.day, date) && toMin(b.start) < B && toMin(b.end) > A);
  const shared = useMemo(() => cicloSharedBlocks(data, date, start, end, ciclo, spaces), [data, date, start, end, ciclo, spaces]);
  const day = dayName(date);
  return (
    <Modal title={`${str(courses.get(str(block.course_id))?.ciclo) || 'Ciclo'} · ${day.charAt(0).toUpperCase()}${day.slice(1)} ${start}–${end}`} onClose={onClose} wide>
      <p className="modal-intro">Qué clases tiene cada curso del ciclo en este bloque y con quién están.</p>
      <div className="ciclo-lista">
        {list.map((c) => {
          const bs = at(c);
          const classes = [...new Map(bs.filter((b) => b.type === 'clase').map((b) => [`${str(b.subject)}|${str(b.user_id)}`, b])).values()];
          const pie = [...new Set(bs.filter((b) => b.type === 'codocencia').map((b) => shortName(users.get(str(b.user_id)))))].filter(Boolean);
          return (
            <div key={c.id} className={c.id === block.course_id ? 'ciclo-fila sel' : 'ciclo-fila'}>
              <b>{str(c.name)}</b>
              <div>
                {classes.length ? (
                  classes.map((b) => (
                    <div key={b.id}>
                      <b>{str(b.subject) || 'Clase'}</b> · {shortName(users.get(str(b.user_id))) || <small>sin docente</small>}
                    </div>
                  ))
                ) : (
                  <span className="muted">Sin clases en este bloque</span>
                )}
                {pie.length ? <small>PIE: {pie.join(', ')}</small> : null}
              </div>
            </div>
          );
        })}
      </div>
      {shared.length ? (
        <div className="ciclo-shared">
          <h4>Electivos y bloques compartidos</h4>
          <table className="ciclo-tbl">
            <thead>
              <tr>
                <th>Grupo</th>
                <th>Docentes</th>
                <th>PIE</th>
                <th>Sala</th>
              </tr>
            </thead>
            <tbody>
              {shared.map((row) => {
                const isSel = row.label === unitOf(block) || row.detail === str(block.subject);
                return (
                  <tr key={row.key} className={isSel ? 'sel' : ''}>
                    <td>
                      <b>{row.label}</b>
                      {row.detail && row.detail !== row.label ? <small className="muted"> · {row.detail}</small> : null}
                    </td>
                    <td>{row.teacherIds.map((id) => shortName(users.get(id))).filter(Boolean).join(', ') || '—'}</td>
                    <td>{row.pieIds.map((id) => shortName(users.get(id))).filter(Boolean).join(', ') || '—'}</td>
                    <td>{row.room || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </Modal>
  );
}

function DayActivities({ date, events, suspensions, withoutClasses, users, courses, readOnly, onAbsence }: { date: string; readOnly: boolean; events: Rec[]; suspensions: Rec[]; withoutClasses: Rec[]; users: Rec[]; courses: Map<string, Rec>; onAbsence: (a: Rec) => void }) {
  const byUser = byId(users);
  const [adding, setAdding] = useState(false);
  const list = events.filter((e) => e.date === date).sort((a, b) => sectionRank(a.section) - sectionRank(b.section) || startMinutes(a) - startMinutes(b));
  const susp = suspensions.filter((x) => str(x.date_from) <= date && date <= (str(x.date_to) || str(x.date_from)));
  const bdays = birthdaysBetween(users, date, date);
  return (
    <div className="card g-card">
      <div className="g-ch">
        <h3>Actividades del día</h3>
        <div className="ch-acts">
          {readOnly ? null : (
            <button type="button" className="btn sm" onClick={() => setAdding(true)}>
              <Plus size={15} aria-hidden="true" /> Actividad
            </button>
          )}
        </div>
      </div>
      {adding ? (
        <Suspense fallback={null}>
          <ActividadForm record={null} defaults={{ date, monthly: false }} onClose={() => setAdding(false)} />
        </Suspense>
      ) : null}
      {list.length ? list.map((e) => <EventBubble key={e.id} e={e} />) : <p className="muted sm">Sin actividades.</p>}
      {susp.length ? (
        <>
          <h4>Cursos sin clases</h4>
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
        </>
      ) : null}
      {withoutClasses.length ? (
        <>
          <h4>Ausentes sin clases que cubrir</h4>
          <div className="chips">
            {withoutClasses.map((a) => (
              <button key={a.id} className="chip" title={absenceKind(a.kind)} disabled={readOnly} onClick={() => onAbsence(a)}>
                {shortName(byUser.get(str(a.user_id))) || str(a.name)} <small>{absenceKind(a.kind)}</small>
              </button>
            ))}
          </div>
        </>
      ) : null}
      {bdays.length ? (
        <>
          <h4>🎂 Cumpleaños</h4>
          <div className="chips">
            {bdays.map((b) => (
              <span key={b.user.id} className="chip cum">
                {shortName(b.user)}
              </span>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
