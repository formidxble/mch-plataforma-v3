/**
 * Formulario de una actividad del calendario (`calendar_events`), igual en Hoy, Semana y Calendario:
 * actividad, fecha, horario, sección, dónde aparece (semana, mes, web y TV) y el detalle por líneas y subsecciones.
 */
import { AlertTriangle, CalendarDays, ChevronDown, ChevronUp, Plus, X } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { isClosedDate } from '../../lib/anios';
import { evaluationClashes, placeClashes, shortList } from '../../lib/choques';
import { addDays, isoWeekday, sameWeekday } from '../../lib/dates';
import { parseDetail } from '../../lib/detalle';
import { canAny } from '../../lib/nav';
import { CICLOS, ciclosDe, ciclosDetectados, claseEvento, type CicloId, isMonthly, isTv, isWeb, isWeekly, SECTION_IDS, SECTION_LABEL, type SectionId, sectionOf } from '../../lib/secciones';
import { serializeDetail, shortName, type DetailRow } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import { newId, type Rec } from '../../lib/sync';
import { useBooks } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { MoverActividad } from './MoverActividad';
import { Pildoras } from '../../ui/elegir';
import './semana.css';

export interface ActividadDefaults {
  date: string;
  section?: string;
  monthly?: boolean;
  title?: string;
  time?: string;
  /** Campos extra de una actividad nueva (p. ej. `fixed_override_id` al cambiar una reunión fija solo ese día). */
  extra?: Record<string, unknown>;
}

const CLASH_TABLES = ['calendar_events', 'weekly_matrix', 'schedule_blocks', 'space_bookings', 'class_suspensions', 'school_weeks'];
/** Dónde aparece la actividad. En Hoy se ven todas. */
const APARECE = [
  { id: 'weekly', label: 'Semana', title: 'Aparece en la Semana y en su PDF' },
  { id: 'monthly', label: 'Mes', title: 'Aparece en el calendario mensual' },
  { id: 'web', label: 'Web', title: 'Se publica en la página web del colegio: solo el título, la fecha y el detalle público' },
  { id: 'tv', label: 'TV', title: 'Queda marcada para las pantallas de TV del colegio' },
] as const;
const DAY_NAMES = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/** Control segmentado accesible (grupo de radios), como el de la plataforma publicada. */
export function Seg({ label, value, options, onChange, hint }: { label: string; value: string; options: { value: string; label: string; /** Clase de color de la opción. */ tono?: string }[]; onChange: (v: string) => void; hint?: string }) {
  const name = useId();
  return (
    <div className="fld" role="radiogroup" aria-label={label}>
      <span className="fld-l">{label}</span>
      <div className="seg">
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span className={o.tono}>
              {o.tono ? <i className={`sw ${o.tono}`} aria-hidden="true" /> : null}
              {o.label}
            </span>
          </label>
        ))}
      </div>
      {hint ? <small className="fld-h">{hint}</small> : null}
    </div>
  );
}

interface Form {
  title: string;
  date: string;
  time: string;
  section: SectionId;
  /** Ciclos marcados a mano; `null`: los que nombran el título y el detalle. */
  ciclos: CicloId[] | null;
  weekly: boolean;
  monthly: boolean;
  web: boolean;
  tv: boolean;
  public_detail: string;
}

export function ActividadForm({ record: original, defaults, onClose }: { record: Rec | null; defaults: ActividadDefaults; onClose: () => void }) {
  const { user, info, commit } = useApp();
  const core = useTables(['courses', 'spaces', 'users']);
  const ev = useTables(['evaluations'], { enabled: canAny(user, ['libro.course_events', 'libro.view_fichas']) });
  const [copy, setCopy] = useState(false);
  const record = copy ? null : original;
  const [f, setF] = useState((): Form => ({
    title: str(record?.title) || str(defaults.title),
    date: str(record?.date) || defaults.date,
    time: str(record?.time) || (record ? '' : str(defaults.time)),
    section: sectionOf(record ?? { id: '', rev: 0, section: defaults.section }),
    ciclos: Array.isArray(record?.ciclos) ? ciclosDe(record) : null,
    weekly: record ? isWeekly(record) : true,
    monthly: record ? isMonthly(record) : !!defaults.monthly,
    web: !!record && isWeb(record),
    tv: !!record && isTv(record),
    public_detail: str(record?.public_detail),
  }));
  // Los choques se revisan con el horario del año de la fecha elegida.
  const g = useBooks(CLASH_TABLES, [f.date]);
  const [rows, setRows] = useState<DetailRow[]>(() => parseDetail(record?.detail_lines));
  const [hours, setHours] = useState(false);
  const [tried, setTried] = useState(false);
  const [moving, setMoving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const courses = useMemo(() => (core.data.courses ?? []).slice().sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0)), [core.data.courses]);
  const ciclos = useMemo(() => [...new Set(courses.map((c) => str(c.ciclo)).filter(Boolean))], [courses]);
  const courseOptions = f.section !== 'COLEGIO' && f.section !== 'EXTERNA' ? [...courses.map((c) => str(c.name) || c.id), 'Todos los cursos', ...ciclos] : [...ciclos, 'Todos los ciclos'];
  const places = (core.data.spaces ?? []).map((x) => str(x.name)).filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const listId = useId();

  const deferredTitle = useDeferredValue(f.title);
  const deferredDate = useDeferredValue(f.date);
  const deferredTime = useDeferredValue(f.time);
  const deferredSection = useDeferredValue(f.section);
  const deferredRows = useDeferredValue(rows);

  const data = () => ({
    ...(copy ? {} : record ?? defaults.extra ?? {}),
    title: f.title.trim(),
    date: f.date,
    time: f.time.trim(),
    // Sin cambiarla, se conserva la sección guardada (las antiguas UTP y PIE cuentan como Colegio).
    section: original && sectionOf(original) === f.section ? str(original.section) || f.section : f.section,
    ...(f.ciclos ? { ciclos: f.ciclos } : {}),
    weekly: f.weekly,
    monthly: f.monthly,
    web: f.web,
    tv: f.tv,
    public_detail: f.web ? f.public_detail.trim() : str(record?.public_detail),
    detail_lines: serializeDetail(rows),
  });
  /** Actividad como quedaría, para mostrar su color en el formulario. */
  const coursesById = useMemo(() => byId(courses), [courses]);
  const borrador = { ...data(), id: '', rev: 0 } as Rec;
  const ciclosAct = f.ciclos ?? ciclosDetectados(borrador, coursesById);
  const tono = (section: SectionId) => claseEvento(section === f.section ? borrador : { ...borrador, section }, coursesById);
  const clashes = useMemo(() => {
    const input = {
      events: g.data.calendar_events ?? [],
      matrix: g.data.weekly_matrix ?? [],
      blocks: g.data.schedule_blocks ?? [],
      bookings: g.data.space_bookings ?? [],
      suspensions: g.data.class_suspensions ?? [],
      weeks: g.data.school_weeks ?? [],
      evaluations: ev.data.evaluations ?? [],
      spaces: core.data.spaces ?? [],
      courses: core.data.courses ?? [],
    };
    const e = {
      ...(copy ? {} : record ?? defaults.extra ?? {}),
      id: record?.id ?? '',
      rev: record?.rev ?? 0,
      title: deferredTitle.trim(),
      date: deferredDate,
      time: deferredTime.trim(),
      section: deferredSection,
      detail_lines: serializeDetail(deferredRows),
    } as Rec;
    return { place: placeClashes(e, input), evals: evaluationClashes(e, input) };
  }, [copy, record, defaults.extra, deferredTitle, deferredDate, deferredTime, deferredSection, deferredRows, g.data, ev.data, core.data]);
  const closed = isClosedDate(f.date, info.activeYear);
  const valid = f.title.trim() !== '' && !closed && /^\d{4}-\d{2}-\d{2}$/.test(f.date);
  const save = async () => {
    setTried(true);
    if (!valid) return;
    commit([{ table: 'calendar_events', op: 'upsert', id: record?.id ?? newId('cal_'), expectedRev: record?.rev ?? 0, data: data() }], record ? 'Actividad guardada.' : 'Actividad agregada.');
    onClose();
  };
  const duplicate = () => {
    setTried(true);
    if (!valid) return;
    setCopy(true);
    setTried(false);
    setF({ ...f, date: addDays(f.date, 7), web: false, public_detail: '' });
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar esta actividad?')) return;
    commit([{ table: 'calendar_events', op: 'delete', id: record.id, expectedRev: record.rev }], 'Actividad eliminada.');
    onClose();
  };
  const row = (i: number, patch: Partial<{ hora: string; curso: string; act: string; lugar: string; sub: string }>) => setRows((rs) => rs.map((r, j) => (j === i ? ({ ...r, ...patch } as DetailRow) : r)));
  const move = (i: number, d: -1 | 1) =>
    setRows((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const out = rs.slice();
      [out[i], out[j]] = [out[j]!, out[i]!];
      return out;
    });

  return (
    <Modal title={copy ? 'Revisar copia' : record ? 'Editar evento' : 'Nuevo evento'} onClose={onClose} wide>
      <div className="act-form">
        {copy ? <p role="status">Copia para el {dayMonth(f.date)} · {f.web ? 'Se publicará en la web' : 'Solo uso interno'}. La actividad original queda intacta.</p> : null}
        <label className="fld">
          <span className="fld-l">Actividad</span>
          <input autoFocus value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Ej.: Ensayo SIMCE 4° básicos" aria-invalid={tried && !f.title.trim()} />
          {tried && !f.title.trim() ? <small className="error-text">Obligatorio</small> : null}
        </label>
        <div className="fld-2">
          <label className="fld">
            <span className="fld-l">Fecha</span>
            <input type="date" name="fecha" value={f.date} aria-invalid={closed} onChange={(e) => set('date', e.target.value)} />
            {closed ? <small className="error-text">{f.date.slice(0, 4)} está cerrado: elige una fecha de {info.activeYear}.</small> : null}
          </label>
          <div className="fld">
            <label className="fld-l" htmlFor={`${listId}-h`}>
              Horario
            </label>
            <input id={`${listId}-h`} value={f.time} maxLength={20} onChange={(e) => set('time', e.target.value)} placeholder="09:00-10:30 (vacío = sin hora)" />
            <button type="button" className="lnk-hor" onClick={() => setHours(true)} title="Ver el horario de cada curso ese día">
              <CalendarDays size={14} aria-hidden="true" /> Horarios de los cursos
            </button>
          </div>
        </div>
        <div className="sec-fila">
          <Seg label="Sección" value={f.section} onChange={(v) => set('section', v as SectionId)} options={SECTION_IDS.map((id) => ({ value: id, label: SECTION_LABEL[id], tono: tono(id) }))} />
          <div className="fld" role="group" aria-label="Aparece en">
            <span className="fld-l">Aparece en</span>
            <div className="aparece">
              {APARECE.map((x) => (
                <label key={x.id} title={x.title}>
                  <input type="checkbox" name={x.id} checked={f[x.id]} onChange={(e) => set(x.id, e.target.checked)} />
                  {x.label}
                </label>
              ))}
            </div>
          </div>
        </div>
        {f.section === 'ESTUDIANTES' ? (
          <div className="fld" role="group" aria-label="Ciclo">
            <span className="fld-l">Ciclo</span>
            <div className="aparece">
              {CICLOS.map((c) => (
                <label key={c.id}>
                  <input type="checkbox" checked={ciclosAct.includes(c.id)} onChange={(e) => set('ciclos', CICLOS.map((x) => x.id).filter((id) => (id === c.id ? e.target.checked : ciclosAct.includes(id))))} />
                  {c.label}
                </label>
              ))}
              <small className="fld-h">{f.ciclos ? 'Define el color de la tarjeta.' : 'Se marca según el título y el detalle; define el color.'}</small>
            </div>
          </div>
        ) : null}
        {f.web ? (
          <label className="fld">
            <span className="fld-l">Detalle público para la web (sin datos personales)</span>
            <textarea rows={2} value={f.public_detail} onChange={(e) => set('public_detail', e.target.value)} />
          </label>
        ) : null}
        {!f.weekly && !f.monthly && !f.web && !f.tv ? <small className="fld-h">Sin marcar ninguna, la actividad solo se verá en Hoy.</small> : null}
        <div className="detedit">
          <div className="dhead">
            <b>Detalles</b>
            <span className="muted">Cada línea: hora, curso o ciclo, actividad y lugar (elige de la lista o escribe). Si cada curso o ciclo tiene su propio horario, deja vacío el Horario de arriba y agrega una subsección por ciclo.</span>
          </div>
          {rows.length ? (
            <div className="drows">
              {rows.map((r, i) => (
                <div key={i} className={'sub' in r ? 'drow dsubrow' : 'drow'}>
                  <span className="dmv">
                    <button type="button" className="ibtn sm" aria-label="Subir" title="Subir" onClick={() => move(i, -1)}>
                      <ChevronUp size={13} aria-hidden="true" />
                    </button>
                    <button type="button" className="ibtn sm" aria-label="Bajar" title="Bajar" onClick={() => move(i, 1)}>
                      <ChevronDown size={13} aria-hidden="true" />
                    </button>
                  </span>
                  {'sub' in r ? (
                    <input value={r.sub} onChange={(e) => row(i, { sub: e.target.value })} placeholder="Subsección (ej.: E. Media, Primer ciclo)" aria-label="Subsección" />
                  ) : (
                    <>
                      <input className="dh" value={r.hora} onChange={(e) => row(i, { hora: e.target.value })} placeholder="Hora" aria-label="Hora" />
                      <input list={`${listId}-c`} value={r.curso} onChange={(e) => row(i, { curso: e.target.value })} placeholder="Curso o ciclo" aria-label="Curso o ciclo" autoComplete="off" />
                      <input value={r.act} onChange={(e) => row(i, { act: e.target.value })} placeholder="Actividad" aria-label="Actividad del detalle" />
                      <input list={`${listId}-l`} value={r.lugar} onChange={(e) => row(i, { lugar: e.target.value })} placeholder="Lugar" aria-label="Lugar" autoComplete="off" />
                    </>
                  )}
                  <button type="button" className="ibtn sm" aria-label="Quitar" title="Quitar" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                    <X size={13} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <div className="row-btns">
            <button type="button" className="btn sm" onClick={() => setRows((rs) => [...rs, { hora: '', curso: '', act: '', lugar: '' }])}>
              <Plus size={14} aria-hidden="true" /> Línea
            </button>
            <button type="button" className="btn sm" onClick={() => setRows((rs) => [...rs, { sub: '' }])}>
              <Plus size={14} aria-hidden="true" /> Subsección
            </button>
          </div>
          <datalist id={`${listId}-c`}>
            {courseOptions.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id={`${listId}-l`}>
            {places.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </div>
        {clashes.place.length || clashes.evals.length ? (
          <div className="act-colis" role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <b className="pr-t">Cosas por resolver</b>
              {(
                [
                  ['Lugar ocupado', clashes.place],
                  ['Curso con evaluación ese día', clashes.evals],
                ] as const
              ).map(([title, list]) =>
                list.length ? (
                  <div key={title} className="colis-g">
                    <b>{title}</b>
                    <ul>
                      {shortList(list).map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
            </div>
          </div>
        ) : null}
      </div>
      <div className="modal-foot">
        {record ? (
          <>
            <button type="button" className="btn del-btn" onClick={remove}>
              Eliminar
            </button>
            <button type="button" className="btn" onClick={() => setMoving(true)}>
              Mover…
            </button>
            <button type="button" className="btn" onClick={duplicate}>
              Duplicar +7 días
            </button>
          </>
        ) : null}
        <span className="grow" />
        <button type="button" className="btn dark" onClick={save}>
          {copy ? 'Crear copia' : 'Guardar'}
        </button>
      </div>
      {moving && record ? <MoverActividad e={record} onClose={() => setMoving(false)} onMoved={onClose} /> : null}
      {hours ? <HorariosCursos date={f.date} time={f.time} onClose={() => setHours(false)} /> : null}
    </Modal>
  );
}

const toMin = (v: unknown) => {
  const m = /^(\d{1,2})[:.](\d{2})/.exec(str(v).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Horario de cada curso del ciclo ese día, con los bloques que cruzan la actividad resaltados. */
function HorariosCursos({ date, time, onClose }: { date: string; time: string; onClose: () => void }) {
  const core = useTables(['courses', 'users']);
  const g = useBooks(['schedule_blocks'], [date]);
  const courses = (core.data.courses ?? []).slice().sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0));
  const ciclos = [...new Set(courses.map((c) => str(c.ciclo) || 'Cursos'))];
  const [ciclo, setCiclo] = useState(ciclos[0] ?? '');
  const users = new Map((core.data.users ?? []).map((u) => [u.id, u]));
  const list = courses.filter((c) => (str(c.ciclo) || 'Cursos') === ciclo);
  const ids = new Set(list.map((c) => c.id));
  const blocks = (g.data.schedule_blocks ?? []).filter((b) => ids.has(str(b.course_id)) && sameWeekday(b.day, date));
  const slots = [...new Map(blocks.map((b) => [`${str(b.start)}-${str(b.end)}`, { start: str(b.start), end: str(b.end) }])).values()].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const [ta, tb] = time.split(/\s*[-–a]\s*/).map(toMin);
  const cross = (x: { start: string; end: string }) => ta !== undefined && !Number.isNaN(ta) && toMin(x.start) < (tb !== undefined && !Number.isNaN(tb) ? tb : ta + 1) && toMin(x.end) > ta;
  const weekend = isoWeekday(date) > 5;
  return (
    <Modal title={`Horarios de los cursos · ${DAY_NAMES[isoWeekday(date)]} ${dayMonth(date)}`} onClose={onClose} wide>
      {ciclos.length > 1 ? (
        <Pildoras label="Ciclo" opciones={ciclos.map((c) => ({ id: c, label: c }))} value={ciclo} onChange={setCiclo} />
      ) : null}
      {slots.length && !weekend ? (
        <>
          {slots.some(cross) ? <p className="muted sm">Resaltados los bloques que cruzan la actividad ({time}).</p> : null}
          <div className="ph-wrap">
            <table className="ph-hor">
              <thead>
                <tr>
                  <th />
                  {list.map((c) => (
                    <th key={c.id}>{str(c.name) || c.id}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slots.map((x) => (
                  <tr key={`${x.start}-${x.end}`} className={cross(x) ? 'cruza' : ''}>
                    <th>
                      <small>
                        {x.start}–{x.end}
                      </small>
                    </th>
                    {list.map((c) => {
                      const bs = blocks.filter((b) => b.course_id === c.id && str(b.start) === x.start && str(b.end) === x.end);
                      const subjects = [...new Set(bs.map((b) => str(b.subject) || str(b.type)).filter(Boolean))];
                      const teachers = [...new Set(bs.map((b) => shortName(users.get(str(b.user_id)))).filter(Boolean))];
                      return (
                        <td key={c.id}>
                          {subjects.length ? <b>{subjects.join(' / ')}</b> : null}
                          {teachers.length ? <small>{teachers.join(', ')}</small> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="muted sm">{weekend ? 'No hay clases este día.' : 'Este ciclo no tiene clases cargadas este día.'}</p>
      )}
    </Modal>
  );
}
