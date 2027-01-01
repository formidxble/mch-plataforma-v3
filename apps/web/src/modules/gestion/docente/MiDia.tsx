/**
 * Vista «Mi día» del portal docente: horario del día, coberturas asignadas con material/adjuntos descargables,
 * actividades del día, cumpleaños y accesos rápidos a permisos y espacios.
 */
import { MapPin, NotebookPen, User } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { apoyosDe } from '../../../lib/apoyosClase';
import { TABLA } from '../../../lib/apuntes';
import { absenceOn, coverOf, inJornada, suspensionFor, toMin } from '../../../lib/cobertura';
import { dayMonth, weekLabel } from '../../../lib/semanas';
import { addDays, isoWeekday, longDate, sameWeekday, todayIso } from '../../../lib/dates';
import { birthdaysBetween } from '../../../lib/gestionDiaria';
import { blockKind, claseBloque, mergeBlocks, myCourses, spaceOfBlock } from '../../../lib/horarios';
import { clasesDe } from '../../../lib/leccionario';
import { can, veApuntes } from '../../../lib/nav';
import { shortName } from '../../../lib/semana';
import type { Rec } from '../../../lib/sync';
import { Adhesivas } from '../../../ui/Adhesivas';
import { YearNotice } from '../../../ui/books';
import { byId, str, studentName, useApp, useTables } from '../../../ui/context';
import { ExternalLink, Status } from '../../../ui/kit';
import { nextWorkday, stepWorkday } from '../DayBar';
import { AttachmentChips, attachmentsOf } from '../leaveAttachments';
import { MuroNoticias } from '../Noticias';
import { PHead } from '../PHead';
import { NavFecha } from '../../../ui/Fecha';
import { byEventOrder, DocEvent, idsFor, KIND_LABEL, periodText, StatusTag, useDocenteData, useMe, VerComo } from './comun';
import { PorVencer } from './PorVencer';
import './docente.css';

const FormClase = lazy(() => import('../../libro/areas/leccionario/FormClase').then((m) => ({ default: m.FormClase })));

export function MiDia({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const { user, info } = useApp();
  const { me } = useMe();
  const d = useDocenteData([date], false);
  const users = useMemo(() => byId(d.users), [d.users]);
  const courses = useMemo(() => byId(d.courses), [d.courses]);
  const spaces = useMemo(() => byId(d.spaces), [d.spaces]);
  const conLeccionario = me === user.id && date.startsWith(String(info.activeYear)) && veApuntes(user, info.activeYear);
  const apuntes = useTables([TABLA], { enabled: conLeccionario });
  // Los planes de apoyo son personales: solo en la vista propia, no en «Ver como».
  const conApoyos = me === user.id && date.startsWith(String(info.activeYear)) && can(user, 'libro.view_fichas');
  const planes = useTables(['plans'], { enabled: conApoyos });
  const alumnos = useTables(['students'], { enabled: conApoyos });
  const [anotar, setAnotar] = useState<Rec | null>(null);
  const anotada = (b: Rec) => (apuntes.data[TABLA] ?? []).some((r) => r.kind === 'clases' && r.author_id === me && r.course_id === b.course_id && clasesDe(r).some((c) => c.fecha === date && c.bloque === b.start));
  const person = users.get(me);
  const wd = isoWeekday(date);
  const mine = useMemo(() => myCourses(d.blocks, d.courses, me), [d.blocks, d.courses, me]);
  const blocks = useMemo(() => {
    const ids = idsFor(me, user);
    return mergeBlocks(d.blocks.filter((b) => ids.includes(str(b.user_id)) && sameWeekday(b.day, date) && b.type !== 'colacion'));
  }, [d.blocks, me, user, date]);
  const bookings = useMemo(() => d.bookings.filter((r) => r.date === date && r.user_id === me).sort((a, b) => toMin(a.start) - toMin(b.start)), [d.bookings, date, me]);
  const covers = useMemo(
    () =>
      d.absences
        .filter((a) => absenceOn(a, date))
        .flatMap((a) =>
          d.blocks
            .filter((b) => b.user_id === a.user_id && sameWeekday(b.day, date) && b.type === 'clase' && inJornada(a.jornada, b.start, b.end))
            .map((b) => ({ a, b, c: coverOf(a, date, b) }))
            .filter((x) => x.c?.user_id === me),
        )
        .sort((x, y) => toMin(x.b.start) - toMin(y.b.start)),
    [d.absences, d.blocks, date, me],
  );
  const susp = useMemo(() => d.suspensions.filter((x) => absenceOn(x, date) && (Array.isArray(x.courses) ? (x.courses as string[]) : []).some((c) => mine.includes(c))), [d.suspensions, date, mine]);
  const mineEv = (e: Rec) => Array.isArray(e.courses) && (e.courses as string[]).some((c) => mine.includes(c));
  const list = useMemo(() => {
    const events = d.events.filter((e) => e.date === date);
    const isMine = (e: Rec) => Array.isArray(e.courses) && (e.courses as string[]).some((c) => mine.includes(c));
    return [...events].sort((a, b) => Number(isMine(b)) - Number(isMine(a)) || byEventOrder(a, b));
  }, [d.events, date, mine]);
  const bdays = useMemo(() => birthdaysBetween(d.users, date, date), [d.users, date]);
  const today = todayIso();
  const recent = useMemo(() => d.requests.filter((r) => r.user_id === me && (r.status === 'pendiente' || str(r.date_from) >= addDays(today, -7))), [d.requests, me, today]);
  const proximas = d.bookings.filter((r) => r.user_id === me && str(r.date) >= today && r.date !== date).sort((a, b) => `${str(a.date)}${str(a.start)}`.localeCompare(`${str(b.date)}${str(b.start)}`));
  const year = Number(date.slice(0, 4)) || undefined;

  return (
    <section className="page org docente">
      <PHead
        title="Mi día"
        sub={[weekLabel(d.weeks, date), person ? shortName(person) : ''].filter(Boolean).join(' · ')}
        tiempo={<NavFecha date={date} onChange={setDate} prev={{ label: 'Día anterior', date: stepWorkday(date, -1) }} next={{ label: 'Día siguiente', date: stepWorkday(date, 1) }} hoy={nextWorkday()} esHoy={date === nextWorkday()}>{longDate(date).replace(/ de \d{4}$/, '')}</NavFecha>}
      />
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <YearNotice g={d.g} />
      <VerComo users={d.users} />
      {wd > 5 ? (
        <div className="card empty-card">
          <p>Fin de semana.</p>
        </div>
      ) : !d.ready ? null : (
        <>
          {susp.length ? (
            <div className="alert info">
              <b>Sin clases hoy:</b>{' '}
              {susp
                .map((x) => {
                  const ids = (x.courses as string[]).filter((c) => mine.includes(c));
                  return `${ids.map((c) => str(courses.get(c)?.name) || c).join(', ')}${x.reason ? ` (${str(x.reason)})` : ''}`;
                })
                .join(' · ')}
            </div>
          ) : null}
          {covers.length ? (
            <div className="card g-card dc-cubre">
              <h3>Hoy cubres a otro docente</h3>
              {covers.map(({ a, b }) => {
                const cov = (Array.isArray(a.block_coverages) ? (a.block_coverages as Rec[]) : []).find((c) => c.date === date && c.block_id === b.id);
                const rawMat =
                  cov?.material && typeof cov.material === 'object'
                    ? (cov.material as Record<string, unknown>)
                    : Array.isArray(a.block_materials)
                      ? ((a.block_materials as Rec[]).find((m) => str(m.block_id) === str(b.id) && (!str(m.date) || str(m.date) === date)) ?? null)
                      : null;
                const mat = rawMat && typeof rawMat === 'object' ? (rawMat as Record<string, unknown>) : null;
                const matText = mat ? str(mat.instructions) || str(mat.text) : '';
                const matLink = mat ? mat.link ?? mat.url : undefined;
                const atts = attachmentsOf(mat);
                return (
                  <div key={`${a.id}${b.id}`} className="md-it g-rojo">
                    <b>
                      {str(b.start)}–{str(b.end)}
                    </b>
                    <div>
                      <strong>
                        {str(courses.get(str(b.course_id))?.name) || str(b.course_id)} · {str(b.subject)}
                      </strong>
                      <small>
                        en lugar de {shortName(users.get(str(a.user_id)))} · {str(spaces.get(spaceOfBlock(b, courses))?.name) || 'sala por definir'}
                      </small>
                      {cov?.note ? (
                        <small className="dc-nota">
                          <b>Nota:</b> {str(cov.note)}
                        </small>
                      ) : null}
                      {matText ? (
                        <small className="dc-nota">
                          <b>Material:</b> {matText}
                        </small>
                      ) : null}
                      {matLink ? (
                        <small className="dc-nota">
                          <ExternalLink href={matLink}>Abrir enlace de material</ExternalLink>
                        </small>
                      ) : null}
                      <AttachmentChips items={atts} year={year} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
          <div className="dc-grid">
            <div className="col">
            <div className="card g-card">
              <h3>Mi horario</h3>
              {blocks.length ? (
                blocks.map((b) => {
                  const k = blockKind(b.type);
                  const sin = b.type === 'clase' && !!suspensionFor(d, b.course_id, date, b.start, b.end);
                  const course = courses.get(str(b.course_id));
                  const apoyos = conApoyos && course && blockKind(b.type).label !== 'Colación' ? apoyosDe(planes.data.plans ?? [], alumnos.data.students ?? [], course.id, str(b.subject)) : [];
                  const title = b.type === 'clase' ? `${course ? `${str(course.name)} · ` : ''}${str(b.subject)}` : `${k.label}${course ? ` · ${str(course.name)}` : ''}`;
                  return (
                    <div key={b.id} className={`md-it ${claseBloque(b, courses)} ${sin ? 'sin' : ''}`}>
                      <b>
                        {str(b.start)}–{str(b.end)}
                      </b>
                      <div>
                        <strong>{title}</strong>
                        {!sin && me === user.id && b.type === 'clase' && course && date.startsWith(String(info.activeYear)) && user.courses.some((id) => id === '*' || id === course.id) && (can(user, 'libro.attendance_edit') || can(user, 'libro.view_fichas')) ? (
                          <a href={`#/libro/asistencia?curso=${encodeURIComponent(course.id)}&mes=${date.slice(0, 7)}`}>
                            {can(user, 'libro.attendance_edit') ? 'Registrar asistencia' : 'Ver asistencia'}
                          </a>
                        ) : null}
                        <small>
                          {sin ? 'Curso sin clases · ' : ''}
                          {str(spaces.get(spaceOfBlock(b, courses))?.name)}
                          {b.user_id !== me ? ' · horario del titular' : ''}
                        </small>
                        {apoyos.length && !sin ? (
                          <details className="dc-apoyos">
                            <summary>
                              {apoyos.length === 1 ? '1 estudiante con apoyos' : `${apoyos.length} estudiantes con apoyos`}
                            </summary>
                            <ul>
                              {apoyos.map((x) => (
                                <li key={x.student.id}>
                                  <a href={`#/estudiantes/${encodeURIComponent(x.student.id)}`}>{studentName(x.student)}</a>
                                  <ul>
                                    {x.estrategias.map((e) => (
                                      <li key={e}>{e}</li>
                                    ))}
                                  </ul>
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : null}
                      </div>
                      {conLeccionario && b.type === 'clase' && course && user.courses.some((c) => c === '*' || c === course.id) ? (
                        <button type="button" className="btn ghost sm" aria-label={`${anotada(b) ? 'Ver lo anotado' : 'Anotar clase'}: ${title}, ${str(b.start)}`} onClick={() => setAnotar(b)}>
                          <NotebookPen size={14} aria-hidden="true" /> {anotada(b) ? 'Anotada' : 'Anotar'}
                        </button>
                      ) : null}
                    </div>
                  );
                })
              ) : (
                <p className="muted">No tienes horas registradas este día.</p>
              )}
              {bookings.length ? (
                <>
                  <h4>Mis reservas de espacios</h4>
                  {bookings.map((r) => (
                    <div key={r.id} className="md-it k-col">
                      <b>
                        {str(r.start)}–{str(r.end)}
                      </b>
                      <div>
                        <strong>{str(spaces.get(str(r.space_id))?.name)}</strong>
                        <small>{[str(courses.get(str(r.course_id))?.name), str(r.group), str(r.activity) || str(r.subject)].filter(Boolean).join(' · ')}</small>
                      </div>
                    </div>
                  ))}
                </>
              ) : null}
            </div>
            {date === today ? <PorVencer me={me} courses={courses} /> : null}
            </div>
            <div className="col">
              <MuroNoticias />
              {me === user.id ? <Adhesivas /> : null}
              <div className="card g-card">
                <h3>Actividades del día</h3>
                {list.length ? (
                  <ul className="dc-ev">
                    {list.map((e) => (
                      <DocEvent key={e.id} e={e} mine={mineEv(e)} spaces={spaces} />
                    ))}
                  </ul>
                ) : (
                  <p className="muted sm">Sin actividades registradas.</p>
                )}
                {bdays.length ? (
                  <>
                    <h4>🎂 Cumpleaños</h4>
                    <div className="g-chips">
                      {bdays.map((x) => (
                        <span key={x.user.id} className="chip cum">
                          {shortName(x.user)}
                        </span>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
              <div className="card g-card">
                <h3>Mis permisos y reservas</h3>
                {recent.length || proximas.length ? (
                  <>
                    {recent.slice(0, 3).map((r) => (
                      <div key={r.id} className="md-it">
                        <b>{periodText(r)}</b>
                        <div>
                          <strong>{KIND_LABEL[str(r.kind)] ?? str(r.kind)}</strong>
                          {r.resolution ? <small>{str(r.resolution)}</small> : null}
                        </div>
                        <StatusTag r={r} />
                      </div>
                    ))}
                    {proximas.slice(0, 4).map((r) => (
                      <div key={r.id} className="md-it k-col">
                        <b>{dayMonth(str(r.date))}</b>
                        <div>
                          <strong>{str(spaces.get(str(r.space_id))?.name)}</strong>
                          <small>
                            {str(r.start)}–{str(r.end)}
                          </small>
                        </div>
                      </div>
                    ))}
                  </>
                ) : (
                  <p className="muted sm">Sin permisos en curso ni reservas próximas.</p>
                )}
                <div className="row wrap">
                  <a className="btn dark" href="#/pedir-espacio">
                    <MapPin size={15} aria-hidden="true" /> Pedir espacio
                  </a>
                  <a className="btn" href="#/mi-perfil?solicitar=1">
                    <User size={15} aria-hidden="true" /> Solicitar permiso
                  </a>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
      {anotar ? (
        <Suspense fallback={null}>
          <FormClase curso={courses.get(str(anotar.course_id))!} fecha={date} bloque={str(anotar.start)} materia={str(anotar.subject)} onClose={() => setAnotar(null)} />
        </Suspense>
      ) : null}
    </section>
  );
}
