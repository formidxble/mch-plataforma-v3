/**
 * Perfil docente de Actividades (portal docente de la plataforma publicada): inicio y pendientes, mi semana,
 * pedir espacio y solicitar permiso con material y adjuntos para los reemplazos.
 * `MiDia` y el estado compartido viven en `./MiDia.tsx` y `./comun.tsx` para evitar importaciones estáticas.
 */
import { BookOpen, CalendarClock, Check, Circle, CircleCheck, MapPin, Paperclip } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { isClosedDate, isDay } from '../../../lib/anios';
import { BLOQUES, type CoverageData, inJornada, personConflicts, suspensionFor, toMin } from '../../../lib/cobertura';
import { addDays, isoWeekday, longDate, sameWeekday, todayIso } from '../../../lib/dates';
import { blockKind, buildingLabel, bySpaceOrder, cellsOf, dayUses, DIAS, myCourses, rowsFor, selectionRange, slotsOf, spaceOfBlock, weekLabel, weekOf, weekRange } from '../../../lib/horarios';
import { isOpen } from '../../../lib/libroDiario';
import { etiquetaEvento, fechaCorta, opAcuerdo, registros30 } from '../../../lib/libroRegistro';
import { can, canAny } from '../../../lib/nav';
import { shortName } from '../../../lib/semana';
import { dayMonth } from '../../../lib/semanas';
import { newId, type Rec } from '../../../lib/sync';
import { useSelectedDay } from '../../../lib/vista';
import { YearNotice } from '../../../ui/books';
import { byId, str, studentName, useApp, useOnce, useTables } from '../../../ui/context';
import { fileToBase64, MAX_UPLOAD_BYTES, Status } from '../../../ui/kit';
import { DayBar, stepWorkday } from '../DayBar';
import { allRequestAttachments, AttachmentChips, formatBytes, type LeaveAttachment } from '../leaveAttachments';
import { DateNav, PHead } from '../PHead';
import { workdays } from '../common';
import { byEventOrder, DocEvent, Field, idsFor, KIND_LABEL, periodText, setVerComo, StatusTag, useDocenteData, useMe, VerComo } from './comun';
import { MiDia } from './MiDia';
import './docente.css';

export { MiDia, setVerComo, useMe };

// ---------- inicio y pendientes ----------

export function InicioDocente() {
  const { user, sync, queue } = useApp();
  const { me } = useMe();
  const core = useTables(['users', 'courses']);
  const canLibro = canAny(user, ['libro.view_fichas']);
  const libro = useTables(['agreements', 'student_events', 'attendance'], { enabled: canLibro });
  const studentsT = useTables(['students'], { enabled: canLibro });
  const students = useMemo(() => byId(studentsT.data.students ?? []), [studentsT.data.students]);
  const courses = useMemo(() => byId(core.data.courses ?? []), [core.data.courses]);
  const today = todayIso();
  const agreements = libro.data.agreements ?? [];
  const events = libro.data.student_events ?? [];
  const pending = agreements
    .filter((a) => isOpen(a) && a.kind !== 'entrevista' && str(a.responsible_id) === me)
    .sort((a, b) => (str(a.due_date) || '9999').localeCompare(str(b.due_date) || '9999'));
  const late = pending.filter((a) => str(a.due_date) && str(a.due_date) < today).length;
  const r30 = useMemo(() => registros30(events, libro.data.attendance ?? [], today), [events, libro.data.attendance, today]);
  const latestEvents = useMemo(
    () =>
      events
        .filter((e) => str(e.author_id) === me && e.status !== 'anulado')
        .sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev)
        .slice(0, 8),
    [events, me],
  );
  const canComplete = (a: Rec) => str(a.responsible_id) === user.id || can(user, 'libro.edit_fichas');
  const markDone = (a: Rec) => {
    const latest = sync.get('agreements', a.id) ?? a;
    void queue([opAcuerdo(latest, 'cumplido', user.id, Date.now())], { okText: 'Acuerdo cumplido.' });
  };

  return (
    <section className="page org docente">
      <PHead
        title="Inicio y pendientes"
        sub="Libro de Clases · acuerdos y registros recientes"
        actions={
          <a className="btn dark sm" href="#/libro">
            <BookOpen size={15} aria-hidden="true" /> Abrir Libro de Clases
          </a>
        }
      />
      <VerComo users={core.data.users ?? []} />
      {canLibro ? (
        <>
          <Status loading={libro.loading || studentsT.loading} error={libro.error ?? studentsT.error} onRetry={() => void libro.refresh()} />
          <div className="dc-kpis">
            <div className="card dc-kpi">
              <span>Pendientes</span>
              <strong>{pending.length}</strong>
              {late ? <small className="dc-late">{late} con plazo vencido</small> : <small className="muted">Acuerdos a tu cargo</small>}
            </div>
            <div className="card dc-kpi">
              <span>Registros (30 días)</span>
              <strong>{r30.total}</strong>
              <small className="muted">
                {r30.atrasos} atraso · {r30.inasistencias} inasistencia · {r30.negativas} anotación negativa
              </small>
            </div>
          </div>
          <div className="dc-grid">
            <div className="card g-card">
              <div className="g-ch">
                <h3>
                  <CalendarClock size={16} aria-hidden="true" /> Acuerdos pendientes
                </h3>
                <span className={pending.length ? 'tag amber' : 'tag green'}>{pending.length}</span>
              </div>
              {pending.length ? (
                <ul className="dc-tray-list">
                  {pending.slice(0, 12).map((a) => {
                    const st = a.scope_type === 'student' ? students.get(str(a.scope_id)) : undefined;
                    const course = a.scope_type === 'course' ? courses.get(str(a.scope_id)) : undefined;
                    const isLate = !!str(a.due_date) && str(a.due_date) < today;
                    return (
                      <li key={a.id} className={isLate ? 'dc-tray-it is-venc' : 'dc-tray-it'}>
                        <div className="dc-tray-row">
                          {canComplete(a) ? (
                            <button
                              type="button"
                              className="dc-check-btn"
                              aria-label="Marcar como cumplido"
                              title="Marcar como cumplido"
                              onClick={() => markDone(a)}
                            >
                              <Circle size={18} aria-hidden="true" />
                            </button>
                          ) : null}
                          <div className="dc-tray-body">
                            <div>{str(a.text)}</div>
                            <small className="muted">
                              {st ? (
                                <a href={`#/estudiantes/${encodeURIComponent(st.id)}`}>{studentName(st) || 'Estudiante'}</a>
                              ) : course ? (
                                str(course.name)
                              ) : a.scope_type === 'student' ? (
                                'Estudiante'
                              ) : (
                                'Curso'
                              )}
                              {a.due_date ? <span className={isLate ? 'dc-late-inline' : ''}> · plazo {dayMonth(str(a.due_date))}</span> : ''}
                            </small>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="muted sm">No tienes acuerdos pendientes.</p>
              )}
            </div>
            <div className="col">
              <div className="card g-card">
                <div className="g-ch">
                  <h3>
                    <CircleCheck size={16} aria-hidden="true" /> Sus últimos registros
                  </h3>
                </div>
                {latestEvents.length ? (
                  <ul className="dc-tray-list">
                    {latestEvents.map((e) => {
                      const tag = etiquetaEvento(e);
                      const st = students.get(str(e.student_id));
                      const course = courses.get(str(e.course_id) || str(st?.course_id));
                      return (
                        <li key={e.id} className="dc-tray-it">
                          <div className="dc-ev-head">
                            <span className="tag blue">{tag.label}</span>
                            <small className="muted">{fechaCorta(e.date)}</small>
                          </div>
                          {st ? (
                            <div className="dc-ev-who">
                              <a href={`#/estudiantes/${encodeURIComponent(st.id)}`}>{studentName(st) || 'Estudiante'}</a>
                              {course ? <small className="muted"> · {str(course.name)}</small> : null}
                            </div>
                          ) : null}
                          {str(e.summary) ? <small className="muted dc-ev-sum">{str(e.summary)}</small> : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="muted sm">Aún no hay registros recientes.</p>
                )}
              </div>
              <div className="card g-card">
                <div className="g-ch">
                  <h3>Accesos rápidos</h3>
                </div>
                <div className="row wrap">
                  <a className="btn sm" href="#/hoy">
                    Mi día
                  </a>
                  <a className="btn sm" href="#/pedir-espacio">
                    <MapPin size={15} aria-hidden="true" /> Pedir espacio
                  </a>
                  <a className="btn sm dark" href="#/cursos">
                    <BookOpen size={15} aria-hidden="true" /> Cursos
                  </a>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="card empty-card">
          <h2>Pendientes de Libro de Clases</h2>
          <p>Los acuerdos y registros de tus cursos están en Libro de Clases.</p>
          <a className="btn dark" href="#/libro">
            Ir a Libro de Clases
          </a>
        </div>
      )}
    </section>
  );
}

// ---------- mi semana ----------

export function MiSemana() {
  const { user } = useApp();
  const { me } = useMe();
  const [date, setDate] = useSelectedDay();
  const days = weekOf(date);
  const d = useDocenteData(days);
  const users = byId(d.users);
  const courses = byId(d.courses);
  const spaces = byId(d.spaces);
  const blocks = d.blocks.filter((b) => idsFor(me, user).includes(str(b.user_id)) && b.type !== 'colacion');
  const rows = rowsFor(
    blocks.flatMap((b) => slotsOf(b.start, b.end)),
    'ambas',
  );
  const cells = cellsOf(blocks);
  const mine = d.bookings.filter((r) => r.user_id === me);
  const today = todayIso();
  const w = weekLabel(d.weeks, days[0]!);
  const person = users.get(me);

  return (
    <section className="page org docente">
      <DayBar date={date} onChange={setDate} weeks={d.weeks} />
      <PHead
        title="Mi semana"
        sub={[w, weekRange(days), person ? shortName(person) : ''].filter(Boolean).join(' · ')}
        actions={<DateNav label="Semana actual" prevLabel="Semana anterior" nextLabel="Semana siguiente" onPrev={() => setDate(addDays(date, -7))} onNext={() => setDate(addDays(date, 7))} onToday={() => setDate(todayIso())} />}
      />
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <YearNotice g={d.g} />
      <VerComo users={d.users} />
      {d.ready ? (
        <>
          <div className="card nopad scrollx">
            <div className="hg" role="table" aria-label="Mi horario semanal">
              <div className="hg-c" />
              {days.map((f, i) => (
                <div key={f} className={f === today ? 'hg-d today' : 'hg-d'} role="columnheader">
                  <b>{DIAS[i + 1]}</b>
                  <span>{dayMonth(f)}</span>
                </div>
              ))}
              {rows.map((r) => (
                <div key={r.code} className="hg-row" role="row">
                  <div className="hg-b" role="rowheader">
                    <b>{r.code}</b>
                    <small>
                      {r.start}
                      <br />
                      {r.end}
                    </small>
                  </div>
                  {days.map((f, i) => {
                    const list = (cells.get(`${r.code}|${i + 1}`) ?? []).slice().sort((a, b) => Number(a.type !== 'clase') - Number(b.type !== 'clase'));
                    const res = mine.filter((x) => x.date === f && toMin(x.start) < BLOQUES.find((k) => k.code === r.code)!.b && toMin(x.end) > BLOQUES.find((k) => k.code === r.code)!.a);
                    return (
                      <div key={f} className="hg-cell" role="cell">
                        {list.map((b) => {
                          const k = blockKind(b.type);
                          const sin = b.type === 'clase' && !!suspensionFor(d, b.course_id, f, b.start, b.end);
                          const course = courses.get(str(b.course_id));
                          return (
                            <div key={b.id} className={`hb ${k.cls} ${sin ? 'aus' : ''}`} title={`${k.label} · ${str(b.start)}–${str(b.end)}`}>
                              <b>{course ? str(course.name) : k.label}</b>
                              <small>
                                {b.type === 'clase' ? str(b.subject) : str(b.subject) || str(b.detail)}
                                {sin ? ' · sin clases' : ''}
                              </small>
                            </div>
                          );
                        })}
                        {res.map((x) => (
                          <div key={x.id} className="hb pink mini">
                            <b>Reserva</b> <small>{str(spaces.get(str(x.space_id))?.name)}</small>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="card g-card">
            <h3>Actividades de la semana</h3>
            <div className="dc-sem">
              {days.map((f, i) => {
                const ev = d.events.filter((e) => e.date === f).sort(byEventOrder);
                return (
                  <div key={f} className="dc-dia">
                    <h4>
                      {DIAS[i + 1]} {dayMonth(f)}
                    </h4>
                    {ev.length ? (
                      <ul className="dc-ev">
                        {ev.map((e) => (
                          <DocEvent key={e.id} e={e} spaces={spaces} />
                        ))}
                      </ul>
                    ) : (
                      <p className="muted sm">—</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

// ---------- pedir espacio ----------

const isReservable = (x: Rec) => x.reservable === true || x.reservable === 'true' || x.reservable === 'SI' || x.reservable === 1;

export function PedirEspacio() {
  const { user, sync, run, toast, queue } = useApp();
  const { me } = useMe();
  const [date, setDate] = useSelectedDay();
  const d = useDocenteData([date]);
  const courses = byId(d.courses);
  const spaces = d.spaces.filter((x) => !x.deleted_at && isReservable(x)).sort(bySpaceOrder);
  const [spaceId, setSpaceId] = useState('');
  const [sel, setSel] = useState<string[]>([]);
  const [selKey, setSelKey] = useState('');
  const [form, setForm] = useState({ course: '', group: '', subject: '', activity: '', resources: '' });
  const [warned, setWarned] = useState('');
  // Id fijo hasta que se confirma: un doble clic o un reintento no duplica la reserva.
  const [bookingId, setBookingId] = useState(() => newId('res_'));
  const [sending, once] = useOnce();
  const space = spaces.find((x) => x.id === spaceId) ?? spaces[0];
  // Al cambiar de sala se mantienen los bloques y se revisa su disponibilidad.
  const key = date;
  if (key !== selKey) {
    setSelKey(key);
    setSel([]);
    setWarned('');
  }
  const today = todayIso();
  const past = date < today;
  /** Año cerrado: se ve la ocupación, sin reservar ni anular. */
  const closed = isClosedDate(date, d.active);
  const weekend = isoWeekday(date) > 5;
  const uses = useMemo(() => (space ? dayUses(space.id, date, { ...d }, me) : []), [space, date, d, me]);
  const rows = BLOQUES.map((b) => {
    const o = uses.filter((x) => x.a < b.b && x.b > b.a);
    return { b, o, free: !o.length && !past && !weekend && !closed && d.ready };
  });
  const ocupados = rows.filter(({ b, free }) => !free && sel.includes(b.code));
  const range = selectionRange(sel);
  const mineCourses = myCourses(d.blocks, d.courses, me);
  const myBookings = d.bookings.filter((x) => x.user_id === me && str(x.date) >= today).sort((a, b) => `${str(a.date)}${str(a.start)}`.localeCompare(`${str(b.date)}${str(b.start)}`));

  const cancel = (r: Rec) => window.confirm('¿Anular la reserva?') && void queue([{ table: 'space_bookings', op: 'delete', id: r.id, expectedRev: r.rev }], { okText: 'Reserva anulada.' });
  const reserve = async () => {
    if (!space || !range || 'error' in range) return;
    if (!form.course) return toast('Elige el curso', 'error');
    if (form.course === '__grupo' && !form.group.trim()) return toast('Escribe el nombre del grupo', 'error');
    if (!form.activity.trim()) return toast('Cuéntanos qué van a hacer', 'error');
    const a = toMin(range.start);
    const b = toMin(range.end);
    const clash = dayUses(space.id, date, d, me).find((x) => x.a < b && x.b > a);
    if (clash) {
      setSel([]);
      return toast(`Ese horario ya no está libre: ${clash.txt}`, 'error');
    }
    const covData: CoverageData = {
      users: d.users,
      blocks: d.blocks,
      courses: d.courses,
      absences: d.absences,
      suspensions: d.suspensions,
      matrix: d.matrix,
      bookings: d.bookings,
    };
    const busy = personConflicts(covData, me, date, range.start, range.end, { blockUserIds: idsFor(me, user) });
    const sign = busy.join('|');
    if (busy.length && warned !== sign) {
      setWarned(sign);
      return;
    }
    const data = {
      date,
      start: range.start,
      end: range.end,
      space_id: space.id,
      course_id: form.course === '__grupo' ? '' : form.course,
      group: form.course === '__grupo' ? form.group.trim() : '',
      subject: form.subject.trim(),
      activity: form.activity.trim(),
      resources: form.resources.trim(),
      user_id: me,
    };
    const ok = await run(() => sync.mutate([{ table: 'space_bookings', op: 'upsert', id: bookingId, expectedRev: 0, data }]), 'Reserva guardada.');
    if (ok) {
      setBookingId(newId('res_'));
      setSel([]);
      setForm({ course: '', group: '', subject: '', activity: '', resources: '' });
      setWarned('');
    }
  };
  const busyNow = warned ? warned.split('|') : [];

  return (
    <section className="page org docente">
      <PermisosYEspacios actual="/pedir-espacio" />
      <PHead
        title="Pedir espacio"
        sub="Elige el día, el espacio y los bloques que necesitas"
        actions={<DateNav label="Hoy" prevLabel="Día anterior" nextLabel="Día siguiente" onPrev={() => setDate(addDays(date, -1))} onNext={() => setDate(addDays(date, 1))} onToday={() => setDate(today)} />}
      />
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <YearNotice g={d.g} />
      <VerComo users={d.users} />
      {spaces.length ? (
        <>
          <div className="pills scroll" role="group" aria-label="Espacio">
            {spaces.map((x) => (
              <button key={x.id} className={x.id === space?.id ? 'pill on' : 'pill'} aria-pressed={x.id === space?.id} title={str(x.ubicacion)} onClick={() => { setSpaceId(x.id); setWarned(''); }}>
                {str(x.name)}
              </button>
            ))}
          </div>
          {space && (space.edificio || space.ubicacion) ? (
            <p className="muted sm pe-ubic">
              <MapPin size={15} aria-hidden="true" /> {[space.edificio ? buildingLabel(space.edificio) : '', str(space.ubicacion)].filter(Boolean).join(' · ')}
            </p>
          ) : null}
        </>
      ) : (
        <div className="card empty-card">
          <p>La Jefatura de UTP aún no habilitó espacios para pedir.</p>
        </div>
      )}
      {space ? (
        <div className="card nopad">
          <div className="pe-tab" aria-label={`Bloques de ${str(space.name)} el ${longDate(date)}`}>
            {past ? <p className="pe-nota">Esa fecha ya pasó.</p> : closed ? <p className="pe-nota">{date.slice(0, 4)} ya está cerrado: elige una fecha de {d.active}.</p> : weekend ? <p className="pe-nota">Elige un día de lunes a viernes.</p> : null}
            {rows.map(({ b, o, free }) => {
              const on = sel.includes(b.code);
              const own = o.find((x) => x.mine && x.id);
              return (
                <div key={b.code} className={`pe-row ${on ? 'on' : ''} ${free ? '' : 'oc'}`}>
                  <span className="pe-b">
                    <b>{b.code}</b> {b.start}–{b.end}
                  </span>
                  {free ? (
                    <button className="pe-bt" aria-pressed={on} onClick={() => setSel(on ? sel.filter((c) => c !== b.code) : [...sel, b.code])}>
                      {on ? '✓ Elegido' : 'Libre · elegir'}
                    </button>
                  ) : (
                    <>
                      <span className={own ? 'pe-oc mia' : 'pe-oc'}>{o.map((x) => x.txt).join(' · ') || '—'}</span>
                      {own && !closed ? (
                        <button className="pe-bt anular" onClick={() => cancel(d.bookings.find((x) => x.id === own.id)!)}>
                          Anular
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      {ocupados.length ? (
        <div role="alert" className="alert warn">
          No disponibles en esta sala: {ocupados.map(({ b }) => b.code).join(', ')}. Elige otra sala o
          <button className="lnk" onClick={() => setSel(sel.filter((code) => !ocupados.some(({ b }) => b.code === code)))}>quitar bloques no disponibles</button>
        </div>
      ) : null}
      {range && 'error' in range ? <div className="alert error">{range.error}</div> : null}
      {space && range && !('error' in range) ? (
        <div className="card g-card pe-form">
          <h3>Datos de la reserva</h3>
          <p>
            <b>{str(space.name)}</b> · {DIAS[isoWeekday(date)]} {dayMonth(date)} · <b>{range.start}–{range.end}</b>
          </p>
          <div className="form">
            <label className="fld">
              <span>Curso</span>
              <select aria-label="Curso" value={form.course} onChange={(e) => setForm((f) => ({ ...f, course: e.target.value }))}>
                <option value="">— Elige el curso —</option>
                {mineCourses.length ? (
                  <optgroup label="Mis cursos">
                    {mineCourses.map((c) => (
                      <option key={c} value={c}>
                        {str(courses.get(c)?.name) || c}
                      </option>
                    ))}
                  </optgroup>
                ) : null}
                <optgroup label="Otros cursos">
                  {d.courses
                    .filter((c) => !mineCourses.includes(c.id))
                    .sort((a, b) => (Number(a.orden) || 999) - (Number(b.orden) || 999))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {str(c.name) || c.id}
                      </option>
                    ))}
                </optgroup>
                <option value="__grupo">Otro grupo (electivo, taller, reunión…)</option>
              </select>
            </label>
            {form.course === '__grupo' ? <Field label="Grupo" value={form.group} max={60} placeholder="Ej.: Electivo 3, Taller de teatro" onChange={(v) => setForm((f) => ({ ...f, group: v }))} /> : null}
            <Field label="Asignatura" value={form.subject} max={60} placeholder="Ej.: Lenguaje" onChange={(v) => setForm((f) => ({ ...f, subject: v }))} />
            <Field label="¿Qué van a hacer?" value={form.activity} max={120} placeholder="Ej.: Elaboración de disertación" onChange={(v) => setForm((f) => ({ ...f, activity: v }))} />
            <Field label="Recursos que necesitas (opcional)" value={form.resources} max={120} placeholder="Ej.: 20 Chromebooks, proyector" onChange={(v) => setForm((f) => ({ ...f, resources: v }))} />
            {busyNow.length ? (
              <div className="alert error">
                <b>Estás ocupado/a en ese horario</b>
                <ul className="ocup-l">
                  {busyNow.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <small>Si quieres reservar igual, vuelve a pulsar el botón.</small>
              </div>
            ) : null}
            <button className="btn dark wide" disabled={sending || !!ocupados.length} onClick={() => void once(reserve)}>
              <Check size={15} aria-hidden="true" /> Reservar
            </button>
          </div>
        </div>
      ) : null}
      <div className="card g-card">
        <h3>Mis reservas próximas</h3>
        {myBookings.length ? (
          myBookings.map((x) => (
            <div key={x.id} className="md-it pink">
              <b>
                {dayMonth(str(x.date))} {str(x.start)}–{str(x.end)}
              </b>
              <div>
                <strong>{str(d.spaces.find((s) => s.id === x.space_id)?.name)}</strong>
                <small>{[str(courses.get(str(x.course_id))?.name), str(x.group), str(x.activity) || str(x.subject)].filter(Boolean).join(' · ')}</small>
              </div>
              {isClosedDate(str(x.date), d.active) ? null : (
                <button className="btn sm" onClick={() => cancel(x)}>
                  Anular
                </button>
              )}
            </div>
          ))
        ) : (
          <p className="muted sm">No tienes reservas próximas.</p>
        )}
      </div>
    </section>
  );
}

// ---------- solicitar permiso ----------

interface Tramo {
  key: string;
  date: string;
  start: string;
  end: string;
  blocks: Rec[];
}

/** Clases que deja el período (por día, unidas en tramos seguidos del mismo curso y asignatura). `blocksOn`: horario de esa fecha. */
export function tramosPeriodo(blocksOn: (date: string) => Rec[], ids: string[], from: string, to: string, jornada: string): Tramo[] {
  const out: Tramo[] = [];
  for (const date of workdays(from, to)) {
    const day = blocksOn(date)
      .filter((b) => ids.includes(str(b.user_id)) && sameWeekday(b.day, date) && b.type === 'clase' && inJornada(jornada, b.start, b.end))
      .sort((a, b) => toMin(a.start) - toMin(b.start));
    for (const b of day) {
      const t = out[out.length - 1];
      const prev = t?.blocks[t.blocks.length - 1];
      if (t && prev && t.date === date && str(prev.course_id) === str(b.course_id) && str(prev.subject) === str(b.subject) && toMin(b.start) <= toMin(t.end) + 15) {
        t.blocks.push(b);
        t.end = str(b.end);
        continue;
      }
      out.push({ key: `${date}|${b.id}`, date, start: str(b.start), end: str(b.end), blocks: [b] });
    }
  }
  return out;
}

interface MatEntry {
  t: string;
  l: string;
  atts: LeaveAttachment[];
}
const EMPTY_MAT: MatEntry = { t: '', l: '', atts: [] };

export function PermisoDocente() {
  const { user, sync, run, call, toast, queue } = useApp();
  const { me } = useMe();
  const today = todayIso();
  const next = stepWorkday(today, 1);
  const [f, setF] = useState({ kind: 'administrativo', date: next, to: '', jornada: 'manana', reason: '' });
  const d = useDocenteData([today, f.date, f.to].filter(isDay));
  const courses = byId(d.courses);
  const spaces = byId(d.spaces);
  const [mat, setMat] = useState<Record<string, MatEntry>>({});
  const [uploads, setUploads] = useState<ReadonlySet<string>>(new Set());
  const [requestId, setRequestId] = useState(() => newId('req_'));
  const [sending, once] = useOnce();
  const [dupOk, setDupOk] = useState('');
  const set = (k: keyof typeof f) => (v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    setDupOk('');
  };
  const jornada = f.kind === 'admin_medio' ? f.jornada : 'completa';
  const to = f.kind === 'permiso' && f.to > f.date ? f.to : '';
  const list = tramosPeriodo((day) => (d.g.on(day).schedule_blocks ?? []).filter((b) => !suspensionFor(d, b.course_id, day, b.start, b.end)), idsFor(me, user), f.date, to || f.date, jornada);
  const hasMat = (k: string) => !!(mat[k]?.t.trim() || mat[k]?.l.trim() || mat[k]?.atts.length);
  const ready = list.filter((t) => hasMat(t.key)).length;
  const mine = d.requests.filter((r) => r.user_id === me).sort((a, b) => str(b.date_from).localeCompare(str(a.date_from)));
  const year = today.slice(0, 4);
  const used = mine.filter((r) => r.status === 'aprobada' && str(r.date_from).startsWith(year)).reduce((n, r) => n + (r.kind === 'administrativo' ? 1 : r.kind === 'admin_medio' ? 0.5 : 0), 0);
  const fail = (msg: string) => toast(msg, 'error');

  const uploadFile = async (tramoKey: string, file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) return fail(`El archivo supera el máximo permitido (${formatBytes(MAX_UPLOAD_BYTES)}).`);
    setUploads((x) => new Set(x).add(tramoKey));
    try {
      const dataBase64 = await fileToBase64(file);
      const uploaded = await run(
        () =>
          call<LeaveAttachment>('API_CORE', 'leave.uploadAttachment', {
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            dataBase64,
          }),
        'Archivo adjuntado.',
      );
      if (uploaded) {
        setMat((prev) => {
          const cur = prev[tramoKey] ?? EMPTY_MAT;
          return { ...prev, [tramoKey]: { ...cur, atts: [...cur.atts, uploaded] } };
        });
      }
    } finally {
      setUploads((x) => new Set([...x].filter((k) => k !== tramoKey)));
    }
  };

  const removeAtt = (tramoKey: string, fileId: string) => {
    setMat((prev) => {
      const cur = prev[tramoKey] ?? EMPTY_MAT;
      return { ...prev, [tramoKey]: { ...cur, atts: cur.atts.filter((a) => a.fileId !== fileId) } };
    });
  };

  const submit = async () => {
    if (!d.ready) return fail('Espera a que carguen los datos del período');
    if (uploads.size) return fail('Espera a que termine la subida del archivo');
    if (!f.date || f.date < today) return fail('Elige una fecha desde hoy en adelante');
    if (f.kind === 'permiso' && !f.reason.trim()) return fail('Cuéntanos el motivo del permiso');
    const missing = list.filter((t) => !hasMat(t.key));
    if (missing.length) return fail(`Falta el material de ${missing.length} bloque${missing.length > 1 ? 's' : ''}`);
    const dup = mine.find((r) => r.status !== 'rechazada' && str(r.date_from) <= (to || f.date) && (str(r.date_to) || str(r.date_from)) >= f.date);
    if (dup && dupOk !== dup.id) {
      setDupOk(dup.id);
      return fail(`Ya tienes una solicitud para ${periodText(dup)}. Pulsa de nuevo para enviar igual.`);
    }
    const block_materials = list.flatMap((t) => {
      const entry = mat[t.key] ?? EMPTY_MAT;
      return t.blocks.map((b) => ({
        block_id: b.id,
        date: t.date,
        instructions: entry.t.trim().slice(0, 600),
        link: entry.l.trim().slice(0, 400),
        ...(entry.atts.length ? { attachments: entry.atts } : {}),
      }));
    });
    const data = { user_id: me, status: 'pendiente', kind: f.kind, date_from: f.date, date_to: to || f.date, jornada, reason: f.reason.trim().slice(0, 200), block_materials };
    const ok = await run(() => sync.mutate([{ table: 'leave_requests', op: 'upsert', id: requestId, expectedRev: 0, data }]), 'Solicitud enviada a UTP.');
    if (ok) {
      setRequestId(newId('req_'));
      setF({ kind: 'administrativo', date: next, to: '', jornada: 'manana', reason: '' });
      setMat({});
      window.scrollTo(0, 0);
    }
  };
  const withdraw = (r: Rec) => window.confirm('¿Retirar la solicitud?') && void queue([{ table: 'leave_requests', op: 'delete', id: r.id, expectedRev: r.rev }], { okText: 'Solicitud retirada.' });

  return (
    <section className="page org docente">
      <PermisosYEspacios actual="/permisos" />
      <PHead title="Solicitar permiso" sub={`Días administrativos y otros permisos${used ? ` · has usado ${String(used).replace('.', ',')} día${used === 1 ? '' : 's'} administrativo${used === 1 ? '' : 's'} en ${year}` : ''}`} />
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <YearNotice g={d.g} />
      <VerComo users={d.users} />
      <div className="card g-card sp-form">
        <h3>Nueva solicitud</h3>
        <div className="sp-grid">
          <label className="fld">
            <span>Tipo</span>
            <select value={f.kind} onChange={(e) => set('kind')(e.target.value)}>
              {Object.entries(KIND_LABEL).map(([k, n]) => (
                <option key={k} value={k}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="fld">
            <span>{f.kind === 'permiso' ? 'Desde' : 'Fecha'}</span>
            <input type="date" min={today} value={f.date} onChange={(e) => set('date')(e.target.value)} />
          </label>
          {f.kind === 'permiso' ? (
            <label className="fld">
              <span>Hasta (opcional)</span>
              <input type="date" min={f.date} value={f.to} onChange={(e) => set('to')(e.target.value)} />
            </label>
          ) : null}
          {f.kind === 'admin_medio' ? (
            <label className="fld">
              <span>Jornada</span>
              <select value={f.jornada} onChange={(e) => set('jornada')(e.target.value)}>
                <option value="manana">Mañana</option>
                <option value="tarde">Tarde (desde 14:00)</option>
              </select>
            </label>
          ) : null}
        </div>
        <Field label={`Motivo${f.kind === 'permiso' ? '' : ' (opcional)'}`} value={f.reason} max={200} placeholder={f.kind === 'permiso' ? 'Ej.: trámite médico, matrimonio' : 'Solo si quieres contarlo'} onChange={set('reason')} />
        <h4 className="sp-h4">
          Material para tus reemplazos <span className={list.length && ready === list.length ? 'tag green' : 'tag amber'}>{`${ready}/${list.length}`}</span>
        </h4>
        {list.length ? (
          <>
            <p className="muted sm">
              Deja indicaciones, un enlace o adjunta archivos (máx. 10 MB) para <b>cada bloque</b>: lo verá quien te reemplace.
            </p>
            {list.map((t) => {
              const b = t.blocks[0]!;
              const m = mat[t.key] ?? EMPTY_MAT;
              const upd = (patch: Partial<MatEntry>) => setMat((x) => ({ ...x, [t.key]: { ...(x[t.key] ?? EMPTY_MAT), ...patch } }));
              const sala = str(spaces.get(spaceOfBlock(b, courses))?.name);
              const label = `${DIAS[isoWeekday(t.date)]} ${dayMonth(t.date)} · ${t.start}–${t.end}`;
              return (
                <div key={t.key} className={hasMat(t.key) ? 'sp-b ok' : 'sp-b'}>
                  <div className="sp-bh">
                    <span className="sp-n" aria-hidden="true">
                      {hasMat(t.key) ? <Check size={13} /> : null}
                    </span>
                    <div>
                      <b>{label}</b>
                      <small>
                        {str(courses.get(str(b.course_id))?.name)} · {str(b.subject)}
                        {sala ? ` · ${sala}` : ''}
                      </small>
                    </div>
                  </div>
                  <textarea aria-label={`Indicaciones para ${label}`} rows={2} maxLength={600} placeholder="¿Qué deben hacer? Ej.: guía págs. 34–36, en parejas; entregar al final" value={m.t} onChange={(e) => upd({ t: e.target.value })} />
                  <input aria-label={`Enlace para ${label}`} className="sp-link" maxLength={400} placeholder="o pega un enlace (Drive, Classroom…)" value={m.l} onChange={(e) => upd({ l: e.target.value })} />
                  <div className="sp-att-row">
                    <label className={`btn sm sp-file-btn${uploads.has(t.key) ? ' busy' : ''}`}>
                      <Paperclip size={13} aria-hidden="true" />
                      <span>{uploads.has(t.key) ? 'Subiendo…' : 'Adjuntar archivo'}</span>
                      <input
                        type="file"
                        aria-label={`Adjuntar archivo para ${label}`}
                        disabled={uploads.has(t.key)}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void uploadFile(t.key, file);
                        }}
                      />
                    </label>
                    <small className="muted">PDF, guía o imagen (máx. 10 MB)</small>
                  </div>
                  {(m.t.trim() || m.l.trim()) && ready < list.length ? (
                    <button className="btn sm" disabled={uploads.size > 0} onClick={() => setMat((prev) => {
                      const next = { ...prev };
                      for (const tramo of list) {
                        if (!hasMat(tramo.key)) next[tramo.key] = { t: m.t, l: m.l, atts: [] };
                      }
                      return next;
                    })}>Copiar indicaciones y enlace {list.length - ready === 1 ? 'al tramo vacío' : `a los ${list.length - ready} tramos vacíos`}</button>
                  ) : null}
                  <AttachmentChips items={m.atts} onRemove={(fileId) => removeAtt(t.key, fileId)} />
                </div>
              );
            })}
          </>
        ) : (
          <p className="muted sm">No tienes clases en ese período: no hay bloques que cubrir.</p>
        )}
        <button className={ready < list.length ? 'btn dark wide falta' : 'btn dark wide'} disabled={uploads.size > 0 || sending} onClick={() => void once(submit)}>
          <Check size={15} aria-hidden="true" /> {sending ? 'Enviando…' : 'Enviar solicitud a UTP'}
        </button>
      </div>
      <div className="card g-card">
        <h3>Mis solicitudes</h3>
        {mine.length ? (
          mine.map((r) => {
            const n = Array.isArray(r.block_materials) ? r.block_materials.length : 0;
            const atts = allRequestAttachments(r);
            const reqYear = Number(str(r.date_from).slice(0, 4)) || undefined;
            const extra: ReactNode[] = [r.reason ? str(r.reason) : '', n ? `material para ${n} bloque${n > 1 ? 's' : ''}` : '', r.resolution ? `UTP: ${str(r.resolution)}` : ''].filter(Boolean);
            return (
              <div key={r.id} className="md-it">
                <b>{periodText(r)}</b>
                <div>
                  <strong>{KIND_LABEL[str(r.kind)] ?? str(r.kind)}</strong>
                  {extra.length ? <small>{extra.join(' · ')}</small> : null}
                  <AttachmentChips items={atts} year={reqYear} />
                </div>
                <StatusTag r={r} />
                {r.status === 'pendiente' ? (
                  <button className="btn sm" onClick={() => withdraw(r)}>
                    Retirar
                  </button>
                ) : null}
              </div>
            );
          })
        ) : (
          <p className="muted sm">Aún no has enviado solicitudes.</p>
        )}
      </div>
    </section>
  );
}

/** El menú corto del docente tiene una sola entrada para ambos trámites. */
function PermisosYEspacios({ actual }: { actual: string }) {
  return (
    <nav className="dc-tramites" aria-label="Permisos y espacios">
      {[
        ['/permisos', 'Permiso'],
        ['/pedir-espacio', 'Espacio'],
      ].map(([path, label]) => (
        <a key={path} className={path === actual ? 'btn dark' : 'btn ghost'} href={`#${path}`} aria-current={path === actual ? 'page' : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}
