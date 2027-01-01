/**
 * Semana de Actividades, como en la plataforma publicada: el encabezado
 * «Semana N de clases», columnas de lunes a viernes con las ausencias del día y bandas por grupo
 * (información y cumpleaños, estudiantes, funcionarios, talleres y reforzamientos). Arriba, lo mismo que en Hoy:
 * el título con su fecha y a la derecha agregar una actividad, el orden y el PDF.
 */
import { ArrowDownUp, FileText, Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { isClosedDate, yearOf } from '../../lib/anios';
import { isoWeekday, mondayOf, todayIso } from '../../lib/dates';
import { can } from '../../lib/nav';
import { MONTHS, overrideOf, sectionOf, shortName, weekModel, type WeekDay } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import { type Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { ActividadForm, type ActividadDefaults } from './ActividadForm';
import { activeOn } from './common';
import { CambiarFija, RoutineForm, type Undoable } from './CambiarFija';
import { WeekBar } from './DayBar';
import { CRONO_KEY, readChrono, useNames, WEEK_TABLES, workWeek } from './semanaComun';
import { BirthdayCard, BlockCard, EventCard, LEGEND, Legend, RoutineCard, SinClasesCard } from './SemanaCards';
import './semana.css';

export { readChrono, useNames, WEEK_TABLES, workWeek };

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
type Band = 'INFO' | 'ESTUDIANTES' | 'FUNCIONARIOS' | 'REF' | 'TAL' | 'CRONO';

export function Semana() {
  const { user, sync, queue } = useApp();
  const [date, setDate] = useSelectedDay();
  const monday = mondayOf(date);
  const core = useTables(['users', 'courses', 'spaces']);
  const g = useBooks(WEEK_TABLES, workWeek(monday));
  const names = useNames();
  const canEdit = can(user, 'core.gestion_edit');
  /** Los días de un año cerrado solo se consultan. */
  const dayOpen = (d: string) => canEdit && !isClosedDate(d, g.active);
  /** Lo que se repite cada semana se guarda en el libro activo: solo se ofrece en días de ese año. */
  const fixedOpen = (d: string) => canEdit && yearOf(d) === g.active;
  const editable = workWeek(monday).some(dayOpen);
  /** Día de una actividad nueva: el que se mira o el primero de la semana que se pueda editar. */
  const nuevoDia = [date, ...workWeek(monday)].find((d) => isoWeekday(d) <= 5 && dayOpen(d));
  const canBirthdays = can(user, 'core.users');
  const [chrono, setChrono] = useState(readChrono);
  const [form, setForm] = useState<{ record: Rec | null; defaults: ActividadDefaults } | null>(null);
  const [bday, setBday] = useState<Rec | null>(null);
  const [routine, setRoutine] = useState<{ date: string; record: Rec | null } | null>(null);
  const [fija, setFija] = useState<{ m: Rec; date: string } | null>(null);
  const [undo, setUndo] = useState<Undoable | null>(null);
  const [drag, setDrag] = useState<string | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(CRONO_KEY, chrono ? '1' : '0');
    } catch {
      /* sin sessionStorage */
    }
  }, [chrono]);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(t);
  }, [undo]);

  const events = g.data.calendar_events ?? [];
  const model = useMemo(
    () => weekModel({ monday, events, matrix: g.data.weekly_matrix ?? [], users: core.data.users ?? [], absences: g.data.absences ?? [], weeks: g.data.school_weeks ?? [] }),
    [monday, events, g.data.weekly_matrix, g.data.absences, g.data.school_weeks, core.data.users],
  );
  const byEvent = byId(events);

  const showUndo = (entry: Undoable) => {
    setUndo(entry);
    entry.pending?.then((res) => {
      const nextRev = res?.[0]?.rev;
      if (nextRev === undefined) setUndo((u) => (u === entry ? null : u));
      else setUndo((u) => (u === entry ? { ...u, rev: nextRev } : u));
    });
  };
  const save = (e: Rec, patch: Record<string, unknown>, okText: string) => {
    const latest = sync.get('calendar_events', e.id) ?? e;
    void queue([{ table: 'calendar_events', op: 'upsert', id: e.id, expectedRev: latest.rev, data: { ...latest, ...patch } }], { okText });
  };
  const restore = () => {
    if (!undo) return;
    const { table, rec, rev } = undo;
    setUndo(null);
    const expectedRev = sync.get(table, rec.id)?.rev ?? rev;
    void queue([{ table, op: 'upsert', id: rec.id, expectedRev, data: rec }], { okText: table === 'calendar_events' ? 'Actividad restaurada.' : 'Cambio deshecho.' });
  };
  const onLine = (date: string) => (fixedOpen(date) ? (m: Rec) => setFija({ m, date }) : undefined);
  const dropOn = (day: string, band: Band) => (ev: DragEvent) => {
    ev.preventDefault();
    const e = drag ? byEvent.get(drag) : undefined;
    setDrag(null);
    if (!e || !dayOpen(day)) return;
    const cur = sectionOf(e);
    const section = band === 'INFO' ? 'INFO' : band === 'ESTUDIANTES' ? 'ESTUDIANTES' : band === 'FUNCIONARIOS' ? (cur === 'EXTERNA' ? cur : 'COLEGIO') : band === 'TAL' ? 'TALLERES' : cur;
    if (str(e.date) === day && section === cur) return;
    void save(e, { date: day, ...(section === cur ? {} : { section }) }, `Movida al ${DAYS[isoWeekday(day) - 1]?.toLowerCase() ?? ''} ${dayMonth(day)}.`);
  };

  const card = (e: Rec, fixed: Rec | null) => (
    <EventCard
      key={e.id}
      e={e}
      fixed={fixed}
      names={names}
      compacta
      onOpen={dayOpen(str(e.date)) ? () => setForm({ record: e, defaults: { date: str(e.date) } }) : undefined}
      draggable={dayOpen(str(e.date))}
      onDragStart={(x) => {
        x.dataTransfer.effectAllowed = 'move';
        x.dataTransfer.setData('text/plain', e.id);
        setDrag(e.id);
      }}
    />
  );
  const pickBirthday = canBirthdays ? setBday : undefined;

  const cursos = byId(core.data.courses ?? []);
  const sinClases = (dia: string) => activeOn(g.data.class_suspensions ?? [], dia).map((x) => <SinClasesCard key={x.id} x={x} courses={cursos} />);
  const cell = (d: WeekDay, i: number, band: Band): ReactNode => {
    let body: ReactNode = null;
    if (band === 'CRONO')
      body = (
        <>
          {d.info.map((e) => card(e, null))}
          {sinClases(d.date)}
          <BirthdayCard list={d.birthdays} onPick={pickBirthday} />
          {d.chrono.map((b, n) => (
            <BlockCard key={b.kind === 'event' ? b.e.id : `${b.kind}-${n}`} b={b} names={names} render={card} onLine={onLine(d.date)} />
          ))}
        </>
      );
    else if (band === 'INFO')
      body = (
        <>
          {d.info.map((e) => card(e, null))}
          {sinClases(d.date)}
          <BirthdayCard list={d.birthdays} onPick={pickBirthday} />
        </>
      );
    else if (band === 'ESTUDIANTES') body = d.students.map((e) => card(e, null));
    else if (band === 'FUNCIONARIOS') body = d.staff.map((b, n) => <BlockCard key={b.kind === 'event' ? b.e.id : `${b.kind}-${n}`} b={b} names={names} render={card} onLine={onLine(d.date)} />);
    else
      body = (
        <>
          <RoutineCard kind={band === 'REF' ? 'ref' : 'tal'} items={band === 'REF' ? d.ref : d.tal} names={names} onLine={onLine(d.date)} />
          {band === 'TAL' ? d.talleres.map((e) => card(e, null)) : null}
        </>
      );
    const fixedRow = band === 'REF' || band === 'TAL';
    /** Filas donde se puede soltar una actividad arrastrada. */
    const recibe = band !== 'REF' && dayOpen(d.date);
    const showAdd = fixedRow ? band === 'TAL' && fixedOpen(d.date) : dayOpen(d.date) && band !== 'INFO';
    return (
      <div
        key={`${band}-${d.date}`}
        className={`wk-cell${band === 'INFO' ? ' fila-info' : ''}${fixedRow ? ` fila-tal fila-${band.toLowerCase()}` : ''}${band === 'CRONO' ? ' fila-crono' : ''}${i === 4 ? ' u' : ''}${drag && recibe ? ' drop' : ''}`}
        onDragOver={!recibe || !drag ? undefined : (x) => x.preventDefault()}
        onDrop={!recibe ? undefined : dropOn(d.date, band)}
      >
        <span className="dlbl">
          {DAYS[i]} {dayMonth(d.date)}
        </span>
        {body}
        {showAdd ? (
          <button
            type="button"
            className="add"
            aria-label={fixedRow ? 'Agregar taller o reforzamiento' : 'Agregar actividad'}
            title={fixedRow ? 'Agregar taller o reforzamiento' : 'Agregar actividad'}
            onClick={() =>
              fixedRow ? setRoutine({ date: d.date, record: null }) : setForm({ record: null, defaults: { date: d.date, monthly: false, ...(band === 'ESTUDIANTES' ? { section: band } : band === 'FUNCIONARIOS' ? { section: 'COLEGIO' } : {}) } })
            }
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    );
  };

  const days = model.days;
  const hasInfo = days.some((d) => d.info.length || d.birthdays.length || activeOn(g.data.class_suspensions ?? [], d.date).length);
  const hasRef = days.some((d) => d.ref.length);
  const hasTal = days.some((d) => d.tal.length || d.talleres.length);
  const today = todayIso();

  return (
    <section className="page semana-pg">
      <WeekBar date={date} onChange={setDate} weeks={g.data.school_weeks ?? []}>
        {nuevoDia ? (
          <button type="button" className="btn sm" onClick={() => setForm({ record: null, defaults: { date: nuevoDia, monthly: false } })}>
            <Plus size={15} aria-hidden="true" /> Actividad
          </button>
        ) : null}
        <button type="button" className="btn sm" title="Cambiar entre ordenar por sección y ordenar por hora (también en el PDF)" onClick={() => setChrono(!chrono)}>
          <ArrowDownUp size={15} aria-hidden="true" /> Orden: {chrono ? 'por hora' : 'por sección'}
        </button>
        <button type="button" className="btn sm" onClick={() => navigate(`/semana/hoja/${monday}`)}>
          <FileText size={15} aria-hidden="true" /> Generar PDF
        </button>
      </WeekBar>
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      {g.ready ? <div className={`card nopad semana${chrono ? ' crono' : ''}`}>
        <div className="wk2">
          {days.map((d, i) => (
            <button
              key={d.date}
              type="button"
              className={`wk-d${d.date === today ? ' today' : ''}`}
              title="Ver el día en Hoy"
              onClick={() => {
                setDate(d.date);
                navigate('/hoy');
              }}
            >
              <b>{DAYS[i]}</b>
              <span>{dayMonth(d.date)}</span>
              {d.absences ? <i className="tag pink">{d.absences} aus.</i> : null}
            </button>
          ))}
          {chrono ? (
            days.map((d, i) => cell(d, i, 'CRONO'))
          ) : (
            <>
              {hasInfo ? days.map((d, i) => cell(d, i, 'INFO')) : null}
              <div className="secbar">Actividades estudiantes</div>
              {days.map((d, i) => cell(d, i, 'ESTUDIANTES'))}
              <div className="secbar">Actividades funcionarios</div>
              {days.map((d, i) => cell(d, i, 'FUNCIONARIOS'))}
              {hasRef || hasTal || editable ? <div className="secbar">Talleres y reforzamientos</div> : null}
              {hasRef ? days.map((d, i) => cell(d, i, 'REF')) : null}
              {hasTal || editable ? days.map((d, i) => cell(d, i, 'TAL')) : null}
            </>
          )}
        </div>
      </div> : null}
      <Legend items={LEGEND} />
      {undo ? (
        <div className="undo-bar" role="status">
          <span>{undo.text}</span>
          <button type="button" className="lnk" onClick={() => void restore()}>
            Deshacer
          </button>
        </div>
      ) : null}
      {form ? <ActividadForm record={form.record} defaults={form.defaults} onClose={() => setForm(null)} /> : null}
      {bday ? <BirthdayForm user={bday} onClose={() => setBday(null)} /> : null}
      {routine ? <RoutineForm date={routine.date} record={routine.record} onClose={() => setRoutine(null)} /> : null}
      {fija ? (
        <CambiarFija
          m={fija.m}
          date={fija.date}
          space={names.space(str(fija.m.space_id))}
          onDone={showUndo}
          onClose={() => setFija(null)}
          onChangeDay={() => {
            const o = overrideOf(fija.m, fija.date);
            setFija(null);
            setForm({ record: null, defaults: { date: fija.date, section: str(o.section), monthly: false, title: str(o.title), time: str(o.time), extra: o } });
          }}
          onEditAll={() => {
            setFija(null);
            setRoutine({ date: fija.date, record: fija.m });
          }}
        />
      ) : null}
    </section>
  );
}

/** Cambiar o quitar el cumpleaños de un funcionario (se guarda como `MM-DD` en su ficha). */
function BirthdayForm({ user, onClose }: { user: Rec; onClose: () => void }) {
  const { sync, run } = useApp();
  const cur = /^(\d{2})-(\d{2})$/.exec(str(user.cumpleanos));
  const [day, setDay] = useState(cur ? String(Number(cur[2])) : '');
  const [month, setMonth] = useState(cur ? String(Number(cur[1])) : '1');
  const valid = Number(day) >= 1 && Number(day) <= 31;
  const write = async (value: string, okText: string) => {
    const ok = await run(() => sync.mutate([{ table: 'users', op: 'upsert', id: user.id, expectedRev: user.rev, data: { ...user, cumpleanos: value } }]), okText);
    if (ok) onClose();
  };
  return (
    <Modal title="Editar cumpleaños" onClose={onClose}>
      <div className="act-form">
        <p>
          <b>{`${str(user.nombres)} ${str(user.apellidos)}`.trim()}</b>
        </p>
        <div className="fld-2">
          <label className="fld">
            <span className="fld-l">Día</span>
            <input type="number" name="dia" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          <label className="fld">
            <span className="fld-l">Mes</span>
            <select name="mes" value={month} onChange={(e) => setMonth(e.target.value)}>
              {MONTHS.map((m, i) => (
                <option key={m} value={String(i + 1)}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="modal-foot">
        {cur ? (
          <button type="button" className="btn del-btn" onClick={() => void write('', 'Cumpleaños quitado.')}>
            Quitar cumpleaños
          </button>
        ) : null}
        <span className="grow" />
        <button type="button" className="btn dark" disabled={!valid} onClick={() => void write(`${month.padStart(2, '0')}-${day.padStart(2, '0')}`, 'Cumpleaños guardado.')}>
          Guardar
        </button>
      </div>
    </Modal>
  );
}
