/**
 * Calendario Evaluaciones: parte con lo agendado desde hoy, como lista o calendario del mes; el formulario se abre con
 * «Agendar evaluación» o al pulsar un día y queda abierto para agendar varias seguidas. A diferencia de la plataforma anterior (que lo guardaba en cada navegador), queda en el
 * servidor y lo ven UTP y los docentes del curso. El máximo diario, la anticipación y los días bloqueados los define UTP
 * (`lib/reglasEvaluaciones.ts`): un docente no puede agendar fuera de las reglas; UTP sí, como excepción.
 */
import { CalendarDays, CalendarOff, Copy, Info, Link2, Plus, Printer, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { addDays, formatDate, todayIso as today } from '../../lib/dates';
import { claseCursos } from '../../lib/secciones';
import { byDate, calendarText, catalogCourseFor, EVALUATION_TYPES, excesos, MAX_TITULO, monthGrid, monthLabel, subjectsForCourse, typeLabel, typeTone } from '../../lib/evaluaciones';
import { can } from '../../lib/nav';
import { enlacePublico } from '../../lib/publico';
import { cambioPorRevisar, faltasDe, motivoBloqueo, primeraFecha, reglasDe, type ContextoReglas } from '../../lib/reglasEvaluaciones';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Modal, Select, Status, TextArea, TextInput } from '../../ui/kit';
import { PrintDoc } from '../../ui/PrintDoc';
import { useRecordado } from '../../ui/recordar';
import './evaluaciones.css';
import { MtField, MtHead, useCopy } from './bancoComun';
import { Pestanas } from '../../ui/elegir';
import { OaPicker } from './CurriculoFields';
import { useCatalog, type CatalogIndex } from '../../lib/useCatalog';
import { EnTitulo, NavLista, NavMes } from '../../ui/Fecha';
import { nextWorkday } from '../gestion/DayBar';

const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
const ddmm = (d: unknown) => `${str(d).slice(8, 10)}/${str(d).slice(5, 7)}`;
const SIN: Rec[] = [];

/** Reglas vigentes y lo necesario para revisar una fecha. `listas`: ya se sabe qué días están bloqueados. */
function useReglas(evaluaciones: Rec[], evaluacionesListas: boolean): { ctx: ContextoReglas; listas: boolean } {
  const core = useTables(['libro_config', 'variables']);
  const ges = useTables(['class_suspensions']);
  const config = core.data.libro_config ?? SIN;
  const variables = core.data.variables ?? SIN;
  const suspensiones = ges.data.class_suspensions ?? SIN;
  const hoy = today();
  const ctx = useMemo(() => ({ reglas: reglasDe(config), config, variables, suspensiones, evaluaciones, hoy }), [config, variables, suspensiones, evaluaciones, hoy]);
  return { ctx, listas: evaluacionesListas && (!core.loading || config.length > 0) && (!ges.loading || suspensiones.length > 0) };
}

/** Reglas que no cumple la fecha elegida: a un docente le impiden guardar; a UTP solo le avisan. */
function Alternativas({ ctx, date, curso, tipo, id, elegir }: { ctx: ContextoReglas; date: string; curso: string; tipo: string; id?: string; elegir: (date: string) => void }) {
  if (!curso || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const opciones: string[] = [];
  for (let i = 1; i <= 120 && opciones.length < 2; i++) {
    const dia = addDays(date, i);
    if (dia.slice(0, 4) !== date.slice(0, 4)) break;
    if (!faltasDe(ctx, { date: dia, course_id: curso, tipo }, id).length) opciones.push(dia);
  }
  if (!opciones.length) return null;
  return <div className="row wrap">Fechas disponibles {opciones.map((dia) => <button type="button" key={dia} className="mt-btn sm" onClick={() => elegir(dia)}>{formatDate(dia, true)}</button>)}</div>;
}

function Faltas({ faltas, autoriza }: { faltas: string[]; autoriza: boolean }) {
  if (!faltas.length) return null;
  return (
    <div className="mt-warnbox" role="status">
      <span>
        {faltas.join(' ')} {autoriza ? 'Puede guardarla igual, como excepción de UTP.' : 'Elija otra fecha o pida a UTP que la agende como excepción.'}
      </span>
    </div>
  );
}

export function Evaluaciones() {
  const { user } = useApp();
  const copy = useCopy();
  const t = useTables(['evaluations']);
  const core = useTables(['courses', 'users']);
  const { index } = useCatalog();
  const editor = can(user, 'libro.course_events');
  const myCourses = useMemo(
    () => (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name), 'es')),
    [core.data.courses, user.courses],
  );
  const courseName = (id: string) => str(myCourses.find((c) => c.id === id)?.name) || id;
  const colorCurso = (id: string) => claseCursos(myCourses.filter((c) => c.id === id));
  const subjectName = (id: string) => (index ? index.asigName(id) : id);
  const users = byId(core.data.users ?? []);
  const [nueva, setNueva] = useState(() => blank(''));
  const fechaNueva = useRef<HTMLInputElement>(null);
  const [abierto, setAbierto] = useState(false);
  /** Cuántas veces se pidió agendar: lleva el foco a la fecha cuando el formulario ya está en pantalla. */
  const [pedido, setPedido] = useState(0);
  const agendarDia = (date: string) => {
    const otroCurso = course && course !== (nueva.course_id || myCourses[0]?.id);
    if (otroCurso && nueva.oas.length && !window.confirm('El cambio de curso quitará los objetivos elegidos. ¿Continuar?')) return;
    setNueva((prev) => ({ ...prev, date, ...(otroCurso ? { course_id: course, asignatura: '', oas: [] } : {}) }));
    setAbierto(true);
    setPedido((n) => n + 1);
  };
  useEffect(() => {
    if (!pedido) return;
    fechaNueva.current?.focus();
    fechaNueva.current?.scrollIntoView({ block: 'center' });
  }, [pedido]);
  /** La evaluación nueva parte en el mes que se mira: su primer día hábil, si es un mes que viene. */
  const agendar = () => {
    const mes = view === 'calendario' ? mesCal : month;
    if (mes > today().slice(0, 7) && !nueva.date.startsWith(mes)) setNueva((prev) => ({ ...prev, date: nextWorkday(`${mes}-01`) }));
    setAbierto(true);
    setPedido((n) => n + 1);
  };
  const [view, setView] = useRecordado<'lista' | 'calendario'>('material/Evaluaciones.view', 'lista');
  const [month, setMonth] = useRecordado('material/Evaluaciones.month', '');
  /** El calendario siempre está en un mes: va aparte del filtro de la lista. */
  const [mesCal, setMesCal] = useRecordado('material/Evaluaciones.mesCal', () => today().slice(0, 7));
  const [course, setCourse] = useRecordado('material/Evaluaciones.course', '');
  const [editing, setEditing] = useState<Rec | null>(null);

  const all = t.data.evaluations ?? SIN;
  const autoriza = can(user, 'libro.edit_fichas');
  const { ctx, listas } = useReglas(all, !t.loading || all.length > 0);
  const { max_diario: maximo, anticipacion } = ctx.reglas;
  const byCourse = all.filter((e) => !course || e.course_id === course);
  const months = [...new Set([today().slice(0, 7), ...all.map((e) => str(e.date).slice(0, 7)).filter(Boolean)])].sort();
  const shown = byCourse.filter((e) => !month || str(e.date).startsWith(month));
  const calMonth = view === 'calendario' ? mesCal : month || today().slice(0, 7);
  const inCalMonth = byCourse.filter((e) => str(e.date).startsWith(calMonth));
  const exceso = excesos(view === 'lista' ? shown : inCalMonth, maximo);
  const casosExceso = [...exceso].map(([k, n]) => ({ curso: k.split('|')[0]!, fecha: k.split('|')[1]!, n })).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const excede = (e: Rec) => e.tipo !== 'formativa' && exceso.has(`${str(e.course_id)}|${str(e.date)}`);
  const days = byDate(inCalMonth);
  const canEdit = (e: Rec) => editor && (e.author_id === user.id || can(user, 'libro.edit_fichas') || user.role === 'admin');
  const list = shown.slice().sort((a, b) => str(a.date).localeCompare(str(b.date)) || courseName(str(a.course_id)).localeCompare(courseName(str(b.course_id)), 'es'));

  // Sin elegir mes, la lista parte hoy y lo pasado queda plegado. Por mes, abierto el vigente (o el próximo con evaluaciones).
  const pasadas = month ? [] : list.filter((e) => str(e.date) < today());
  const desdeHoy = pasadas.length ? list.filter((e) => str(e.date) >= today()) : list;
  const porMes = [...new Set(desdeHoy.map((e) => str(e.date).slice(0, 7)))].map((m) => [m, desdeHoy.filter((e) => str(e.date).startsWith(m))] as const);
  const mesHoy = today().slice(0, 7);
  const vigente = porMes.find(([m]) => m >= mesHoy)?.[0] ?? porMes[porMes.length - 1]?.[0] ?? '';
  const abiertos = new Set([mesHoy, vigente]);

  /** Agendadas de aquí en adelante en un día que después se bloqueó. */
  const enBloqueo = useMemo(() => new Map(all.filter((e) => str(e.date) >= ctx.hoy).flatMap((e) => ((m) => (m ? [[e.id, m] as const] : []))(motivoBloqueo(ctx, str(e.course_id), str(e.date))))), [all, ctx]);
  const porRevisar = (view === 'lista' ? shown : inCalMonth).filter((e) => enBloqueo.has(e.id)).length;

  return (
    <section className="mt-page" aria-label="Calendario Evaluaciones">
      <MtHead
        title="Calendario Evaluaciones"
        subtitle="Agenda fechas de pruebas, trabajos y controles por curso y asignatura."
        actions={
          <>
            {autoriza ? (
              <a className="mt-btn sm" href="#/libro/configuracion/evaluaciones">
                <SlidersHorizontal size={14} aria-hidden="true" /> Reglas y días bloqueados
              </a>
            ) : null}
            <button className="mt-btn sm" onClick={() => copy(calendarText(inCalMonth, { month: calMonth, courseName, subjectName, ...(course ? { course } : {}) }), 'Calendario copiado.')}>
              <Copy size={14} aria-hidden="true" /> Copiar texto
            </button>
            {import.meta.env.VITE_EVALUACIONES_FAMILIAS === 'si' ? (
              <button className="mt-btn sm" title="Muestra solo fecha, asignatura y tipo de evaluación" onClick={() => copy(enlacePublico(window.location.href, course), course ? `Enlace de ${courseName(course)} copiado.` : 'Enlace copiado: la familia elige el curso.')}>
                <Link2 size={14} aria-hidden="true" /> Enlace para familias
              </button>
            ) : null}
            <button className="mt-btn sm" onClick={() => window.print()}>
              <Printer size={14} aria-hidden="true" /> Imprimir
            </button>
            {editor && !abierto ? (
              <button className="mt-btn primary" onClick={agendar}>
                <Plus size={15} aria-hidden="true" /> Agendar evaluación
              </button>
            ) : null}
          </>
        }
      />
      <EnTitulo>
        {view === 'calendario' ? (
          <NavMes ym={calMonth} onChange={setMesCal} />
        ) : (
          <NavLista label="Mes de las evaluaciones" pasos={['Mes anterior', 'Mes siguiente']} value={month} onChange={setMonth} hoy={{ label: 'Este mes', id: mesHoy }} opciones={[{ id: '', label: 'Todos los meses' }, ...months.map((m) => ({ id: m, label: monthLabel(m) }))]} />
        )}
      </EnTitulo>
      <p className="mt-muted small mt-eva-reglas">
        <Info size={14} aria-hidden="true" />
        <span>UTP y los docentes del curso ven las mismas fechas. Cada curso puede tener hasta {maximo} {maximo === 1 ? 'evaluación sumativa' : 'evaluaciones sumativas'} por día{anticipacion ? `, agendadas con al menos ${anticipacion} ${anticipacion === 1 ? 'día' : 'días'} de anticipación` : ''}. Las formativas no cuentan.</span>
      </p>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />

      {editor && abierto ? <Agendar onCerrar={() => setAbierto(false)} f={nueva} setF={setNueva} fechaNueva={fechaNueva} courses={myCourses} ctx={ctx} listas={listas} autoriza={autoriza} index={index} /> : null}

      <Pestanas label="Vista" value={view} onChange={setView} opciones={[{ id: 'lista', label: 'Lista' }, { id: 'calendario', label: 'Calendario' }]} />
      <div className="mt-panel mt-eva-list">
        <div className="mt-panel-head">
          <h2 className="mt-panel-title">
            <CalendarDays size={17} aria-hidden="true" /> Evaluaciones agendadas ({view === 'lista' ? list.length : inCalMonth.length})
          </h2>
          <div className="mt-panel-tools">
            <select aria-label="Curso de las evaluaciones" value={course} onChange={(e) => setCourse(e.target.value)}>
              <option value="">Todos los cursos</option>
              {myCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {str(c.name)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {casosExceso.length ? <div className="mt-warnbox mt-eva-warn">Hay días con más de {maximo} {maximo === 1 ? 'evaluación sumativa' : 'evaluaciones sumativas'} en un mismo curso: {casosExceso.slice(0, 4).map((x) => `${courseName(x.curso)} el ${ddmm(x.fecha)} (${x.n})`).join(', ')}{casosExceso.length > 4 ? ` y ${casosExceso.length - 4} más` : ''}.</div> : null}
        {porRevisar ? <div className="mt-warnbox mt-eva-warn">{porRevisar === 1 ? 'Hay 1 evaluación agendada' : `Hay ${porRevisar} evaluaciones agendadas`} en días sin clases o bloqueados: revise si se cambia de fecha.</div> : null}

        {view === 'lista' ? (
          list.length === 0 ? (
            <p className="mt-muted center">Aún no hay evaluaciones registradas para este filtro.{editor ? ' Usa «Agendar evaluación» para agregar la primera.' : ''}</p>
          ) : (
            <>
              {(pasadas.length ? [['', pasadas] as const, ...porMes] : porMes).map(([m, delMes]) => (
                <details key={`${m}${course}${month}`} className="mt-eva-mes" data-imprime="" open={m ? !!month || desdeHoy.length <= 20 || abiertos.has(m) : !desdeHoy.length}>
                  <summary>
                    <strong>{m ? monthLabel(m) : 'Anteriores'}</strong> <span className="mt-muted">{delMes.length} {delMes.length === 1 ? 'evaluación' : 'evaluaciones'}</span>
                  </summary>
                <div className="mt-table-wrap">
                  <table className="mt-table">
                    <thead>
                      <tr>
                        <th>Fecha</th>
                        <th>Curso</th>
                        <th>Asignatura</th>
                        <th>Tipo</th>
                        <th>Título / OA evaluado</th>
                        <th>Registró</th>
                      </tr>
                    </thead>
                    <tbody>
                      {delMes.map((e) => (
                        <tr key={e.id} className={excede(e) ? 'mt-row-warn' : ''}>
                          <td className="tabular">{ddmm(e.date)}</td>
                          <td>{courseName(str(e.course_id))}</td>
                          <td>{subjectName(str(e.asignatura))}</td>
                          <td>
                            <span className={`eva-tag ${typeTone(e.tipo)}`}>{typeLabel(e.tipo)}</span>
                          </td>
                          <td>
                            <button className="mt-link" onClick={() => setEditing(e)}>
                              {str(e.titulo)}
                            </button>
                            {enBloqueo.has(e.id) ? (
                              <span className="mt-eva-bloq block">
                                <CalendarOff size={12} aria-hidden="true" /> {enBloqueo.get(e.id)}
                              </span>
                            ) : null}
                            {e.notas ? <span className="mt-muted small block">{str(e.notas)}</span> : null}
                          </td>
                          <td className="small">{personName(users.get(str(e.author_id))) || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </details>
              ))}
            </>
          )
        ) : (
          <div className="mt-eva-cal">
            <PrintDoc title="Calendario de evaluaciones" subtitle={`${monthLabel(calMonth)} · ${course ? courseName(course) : 'Todos los cursos'}`} printOnlyHead>
              <div className="eva-grid" role="table" aria-label={`Evaluaciones de ${monthLabel(calMonth)}`}>
                <div className="eva-row eva-head" role="row">
                  {WEEKDAYS.map((d) => (
                    <div key={d} role="columnheader">
                      {d}
                    </div>
                  ))}
                </div>
                {monthGrid(calMonth).map((week) => (
                  <div key={week[0]!.date} className="eva-row" role="row">
                    {week.map((cell) => {
                      const evs = cell.inMonth ? (days.get(cell.date) ?? []) : [];
                      const bloqueo = cell.inMonth ? motivoBloqueo(ctx, course, cell.date) : '';
                      return (
                        <div key={cell.date} role="cell" className={`eva-day ${cell.inMonth ? '' : 'out'} ${cell.date === today() ? 'today' : ''} ${bloqueo ? 'bloqueado' : ''}`} aria-label={`${cell.day}${evs.length ? `: ${evs.length} evaluaciones` : ''}${bloqueo ? `, sin evaluaciones: ${bloqueo}` : ''}`}>
                          <div className="eva-day-head">
                            {editor && cell.inMonth && course ? (
                              <button type="button" className="mt-link eva-num" aria-label={`Agendar el ${formatDate(cell.date)} en ${courseName(course)}`} onClick={() => agendarDia(cell.date)}>{cell.day}</button>
                            ) : <span className="eva-num">{cell.day}</span>}
                          </div>
                          {bloqueo ? <span className="eva-bloqueo">{bloqueo}</span> : null}
                          {evs.map((e) => (
                            <button key={e.id} className={`eva-chip ${colorCurso(str(e.course_id))} ${excede(e) ? 'excede' : ''}`} onClick={() => setEditing(e)} title={`${typeLabel(e.tipo)}: ${str(e.titulo)}`}>
                              <strong>{subjectName(str(e.asignatura))}</strong>
                              {course ? null : <span> · {courseName(str(e.course_id))}</span>}
                              <span className="eva-chip-title">{[typeLabel(e.tipo), str(e.titulo)].filter(Boolean).join(': ')}</span>
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </PrintDoc>
          </div>
        )}
      </div>
      {editing ? <EvaluationEditor rec={editing} courses={myCourses} ctx={ctx} listas={listas} autoriza={autoriza} index={index} readOnly={!canEdit(editing)} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

/** `date` vacía: la primera fecha que cumple las reglas. */
const blank = (course: string) => ({ date: '', course_id: course, asignatura: '', tipo: 'prueba', titulo: '', notas: '', oas: [] as string[] });

/** Formulario «Agendar nueva evaluación». Sigue abierto al guardar y conserva el curso, para agendar varias seguidas. */
function Agendar({ onCerrar, f, setF, fechaNueva, courses, ctx, listas, autoriza, index }: { onCerrar: () => void; f: ReturnType<typeof blank>; setF: Dispatch<SetStateAction<ReturnType<typeof blank>>>; fechaNueva: React.RefObject<HTMLInputElement | null>; courses: Rec[]; ctx: ContextoReglas; listas: boolean; autoriza: boolean; index: CatalogIndex | null }) {
  const { sync, run } = useApp();
  const courseId = f.course_id || str(courses[0]?.id);
  const course = courses.find((c) => c.id === courseId);
  const subjects = index ? subjectsForCourse(index.cat, course) : [];
  const catCourse = index && f.asignatura ? catalogCourseFor(index.cat, course, f.asignatura) : '';
  const date = f.date || (listas ? primeraFecha(ctx, courseId, f.tipo) : '');
  const faltas = listas ? faltasDe(ctx, { date, course_id: courseId, tipo: f.tipo }) : [];
  const valid = listas && /^\d{4}-\d{2}-\d{2}$/.test(date) && courseId && f.asignatura && f.titulo.trim() && (autoriza || !faltas.length);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = async () => {
    const data = { ...f, date, course_id: courseId, titulo: f.titulo.trim(), notas: f.notas.trim() };
    const ok = await run(() => sync.mutate([{ table: 'evaluations', op: 'upsert', id: newId('evl_'), expectedRev: 0, data }]), 'Evaluación guardada.');
    if (ok) setF(blank(courseId));
  };
  return (
    <div className="mt-panel mt-form-panel">
      <div className="mt-eva-form-h">
        <div className="mt-step">Agendar nueva evaluación</div>
        <button type="button" className="mt-btn sm" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
      <div className="mt-form-grid c4">
        <MtField label="Fecha">
          <input ref={fechaNueva} type="date" value={date} onChange={(e) => set({ date: e.target.value })} />
        </MtField>
        <MtField label="Curso">
          <select value={courseId} onChange={(e) => set({ course_id: e.target.value, asignatura: '', oas: [] })}>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {str(c.name)}
              </option>
            ))}
          </select>
        </MtField>
        <MtField label="Asignatura">
          <select value={f.asignatura} onChange={(e) => set({ asignatura: e.target.value, oas: [] })}>
            <option value="">Elegir asignatura…</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </select>
        </MtField>
        <MtField label="Tipo">
          <select value={f.tipo} onChange={(e) => set({ tipo: e.target.value })}>
            {EVALUATION_TYPES.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        </MtField>
      </div>
      <div className="mt-form-grid mt-eva-row2">
        <MtField label="Título / OA evaluado">
          <input value={f.titulo} onChange={(e) => set({ titulo: e.target.value })} maxLength={MAX_TITULO} placeholder="Ej.: Prueba Unidad 1 — Potencias (OA 02)" />
        </MtField>
        <MtField label="Observaciones (opcional)">
          <input value={f.notas} onChange={(e) => set({ notas: e.target.value })} maxLength={300} placeholder="Ej.: Traer calculadora / rúbrica impresa" />
        </MtField>
        <button className="mt-btn primary mt-eva-add" onClick={() => void save()} disabled={!valid}>
          <Plus size={15} aria-hidden="true" /> Agendar
        </button>
      </div>
      <Faltas faltas={faltas} autoriza={autoriza} />
      {faltas.length ? <Alternativas ctx={ctx} date={date} curso={courseId} tipo={f.tipo} elegir={(v) => set({ date: v })} /> : null}
      {catCourse ? (
        <details className="mt-eva-oas">
          <summary>Vincular Objetivos de Aprendizaje del catálogo (opcional){f.oas.length ? ` · ${f.oas.length} elegidos` : ''}</summary>
          <OaPicker index={index} curso={catCourse} asignatura={f.asignatura} unidad="" value={f.oas} onChange={(oas) => set({ oas })} disabled={false} />
        </details>
      ) : null}
      <p className="mt-muted small">Sin datos de estudiantes en el título ni en las observaciones.</p>
    </div>
  );
}

function EvaluationEditor({ rec, courses, ctx, listas, autoriza, index, readOnly, onClose }: { rec: Rec; courses: Rec[]; ctx: ContextoReglas; listas: boolean; autoriza: boolean; index: CatalogIndex | null; readOnly: boolean; onClose: () => void }) {
  const { sync, run } = useApp();
  const [f, setF] = useState({
    date: str(rec.date),
    course_id: str(rec.course_id),
    asignatura: str(rec.asignatura),
    tipo: str(rec.tipo) || 'prueba',
    titulo: str(rec.titulo),
    notas: str(rec.notas),
    oas: Array.isArray(rec.oas) ? (rec.oas as string[]) : [],
  });
  const course = courses.find((c) => c.id === f.course_id);
  const subjects = index ? subjectsForCourse(index.cat, course) : [];
  const catCourse = index && f.asignatura ? catalogCourseFor(index.cat, course, f.asignatura) : '';
  const porRevisar = cambioPorRevisar({ date: str(rec.date), course_id: str(rec.course_id), tipo: str(rec.tipo) }, f);
  const faltas = porRevisar && listas ? faltasDe(ctx, f, rec.id) : [];
  const valid = (listas || !porRevisar) && /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.course_id && f.asignatura && f.titulo.trim() && (autoriza || !faltas.length);
  const save = async () => {
    const data = { ...rec, ...f, titulo: f.titulo.trim(), notas: f.notas.trim() };
    const ok = await run(() => sync.mutate([{ table: 'evaluations', op: 'upsert', id: rec.id, expectedRev: rec.rev ?? 0, data }]), 'Evaluación guardada.');
    if (ok) onClose();
  };
  const remove = async () => {
    if (!window.confirm('¿Eliminar esta evaluación del calendario?')) return;
    const ok = await run(() => sync.mutate([{ table: 'evaluations', op: 'delete', id: rec.id, expectedRev: rec.rev }]), 'Evaluación eliminada.');
    if (ok) onClose();
  };
  if (readOnly) {
    return (
      <Modal title={str(rec.titulo) || 'Evaluación'} onClose={onClose}>
        <dl className="kv">
          <dt>Fecha</dt>
          <dd>{str(rec.date)}</dd>
          <dt>Curso</dt>
          <dd>{str(course?.name) || str(rec.course_id)}</dd>
          <dt>Asignatura</dt>
          <dd>{index ? index.asigName(str(rec.asignatura)) : str(rec.asignatura)}</dd>
          <dt>Tipo</dt>
          <dd>{typeLabel(rec.tipo)}</dd>
        </dl>
        {rec.notas ? <p className="small">{str(rec.notas)}</p> : null}
      </Modal>
    );
  }
  return (
    <Modal title="Editar evaluación" onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Fecha" type="date" value={f.date} onChange={(v) => setF((x) => ({ ...x, date: v }))} />
          <Select label="Curso" value={f.course_id} placeholder="Elegir curso…" onChange={(v) => setF((x) => ({ ...x, course_id: v, oas: [] }))} options={courses.map((c) => ({ value: c.id, label: str(c.name) }))} />
          <Select label="Asignatura" value={f.asignatura} placeholder="Elegir asignatura…" onChange={(v) => setF((x) => ({ ...x, asignatura: v, oas: [] }))} options={subjects.map((s) => ({ value: s.id, label: s.nombre }))} />
        </div>
        <div className="row wrap">
          <Select label="Tipo" value={f.tipo} onChange={(v) => setF((x) => ({ ...x, tipo: v }))} options={EVALUATION_TYPES.map((x) => ({ value: x.value, label: x.label }))} />
          <TextInput label="Título / OA evaluado" value={f.titulo} onChange={(v) => setF((x) => ({ ...x, titulo: v.slice(0, MAX_TITULO) }))} />
        </div>
        <Faltas faltas={faltas} autoriza={autoriza} />
        {faltas.length ? <Alternativas ctx={ctx} date={f.date} curso={f.course_id} tipo={f.tipo} id={rec.id} elegir={(v) => setF((x) => ({ ...x, date: v }))} /> : null}
        <TextArea label="Observaciones (sin datos de estudiantes)" value={f.notas} onChange={(v) => setF((x) => ({ ...x, notas: v }))} rows={2} />
        {catCourse ? (
          <div className="field">
            <span className="field-label">Objetivos de Aprendizaje evaluados ({f.oas.length})</span>
            <OaPicker index={index} curso={catCourse} asignatura={f.asignatura} unidad="" value={f.oas} onChange={(oas) => setF((x) => ({ ...x, oas }))} disabled={false} />
          </div>
        ) : null}
        <div className="row between">
          <button className="ghost danger" onClick={() => void remove()}>
            Eliminar
          </button>
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={() => void save()} disabled={!valid}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
