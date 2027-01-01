/**
 * Calendario mensual de Actividades, como en la plataforma publicada: hitos del mes por sección, píldoras de
 * meses con su cantidad, filtros por sección, la rutina semanal opcional y arrastrar un evento para cambiarlo de día.
 */
import { CopyCheck, Plus, Printer } from 'lucide-react';
import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { isClosedDate, isClosedYear, yearOf } from '../../lib/anios';
import { repeatedPairs } from '../../lib/choques';
import { isoWeekday, mondayOf, todayIso } from '../../lib/dates';
import { can } from '../../lib/nav';
import { monthCounts, monthDayEvents, monthGrid, MONTHS, overrideOf, routineOn, routineShortTitle, SECTION_IDS, staffBlocks, weekTag } from '../../lib/semana';
import { LEYENDA, SECTION_LABEL } from '../../lib/secciones';
import { matrixClass } from '../../lib/horarios';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { useRecordado } from '../../ui/recordar';
import { ActividadForm, type ActividadDefaults } from './ActividadForm';
import { CambiarFija, RoutineForm, type Undoable } from './CambiarFija';
import { EventBubble } from './EventBubble';
import { RepetidosModal } from './Repetidos';
import { Legend } from './SemanaCards';
import { useClase } from './semanaComun';
import './semana.css';
import { Encabezado } from '../../ui/Encabezado';
import { NavLista } from '../../ui/Fecha';
import { PrintDoc } from '../../ui/PrintDoc';

const TABLES = ['calendar_events', 'weekly_matrix', 'school_weeks'];
const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export function Calendario() {
  const { user, info, sync, queue } = useApp();
  const core = useTables(['spaces']);
  const spaces = useMemo(() => byId(core.data.spaces ?? []), [core.data.spaces]);
  const [selected] = useSelectedDay();
  const [ym, setYm] = useState(() => selected.slice(0, 7));
  const year = Number(ym.slice(0, 4));
  const grid = useMemo(() => monthGrid(ym), [ym]);
  // Los días de los meses vecinos solo piden su año si ese libro existe.
  const g = useBooks(
    TABLES,
    grid.filter((d) => yearOf(d) === year || yearOf(d) === info.activeYear || (info.archivedYears ?? []).includes(yearOf(d))),
  );
  const canEdit = can(user, 'core.gestion_edit');
  /** Los días de un año cerrado solo se consultan. */
  const dayOpen = (d: string) => canEdit && !isClosedDate(d, g.active);
  const fixedOpen = (d: string) => canEdit && yearOf(d) === g.active;
  const editable = canEdit && !isClosedYear(year, g.active);
  const weeksOf = (d: string) => g.book('school_weeks', yearOf(mondayOf(d)));
  const events = g.data.calendar_events ?? [];
  const clase = useClase();
  const [guardada, setSection] = useRecordado('calendario.seccion', '');
  // Un filtro recordado de una sección que ya no existe (UTP, PIE) no cuenta.
  const section = (SECTION_IDS as readonly string[]).includes(guardada) ? guardada : '';
  const [routine, setRoutine] = useRecordado('calendario.rutina', false);
  const [form, setForm] = useState<{ record: Rec | null; defaults: ActividadDefaults } | null>(null);
  const [fija, setFija] = useState<{ m: Rec; date: string } | null>(null);
  const [routineEdit, setRoutineEdit] = useState<{ date: string; record: Rec } | null>(null);
  const [undo, setUndo] = useState<Undoable | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [pairs, setPairs] = useState<[Rec, Rec][] | null>(null);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(t);
  }, [undo]);

  const showUndo = (entry: Undoable) => {
    setUndo(entry);
    entry.pending?.then((res) => {
      const nextRev = res?.[0]?.rev;
      if (nextRev === undefined) setUndo((u) => (u === entry ? null : u));
      else setUndo((u) => (u === entry ? { ...u, rev: nextRev } : u));
    });
  };
  const restore = () => {
    if (!undo) return;
    const { table, rec, rev } = undo;
    setUndo(null);
    const expectedRev = sync.get(table, rec.id)?.rev ?? rev;
    void queue([{ table, op: 'upsert', id: rec.id, expectedRev, data: rec }], { okText: 'Cambio deshecho.' });
  };
  // Como en la plataforma anterior, el botón solo aparece cuando hay hitos del mensual repetidos en la semana.
  const repeated = useMemo(() => repeatedPairs(events.filter((e) => !isClosedDate(str(e.date), g.active))), [events, g.active]);

  const todos = useMemo(() => monthCounts(events), [events]);
  const counts = useMemo(() => monthCounts(events, section), [events, section]);
  const today = todayIso();
  const total = counts.get(ym) ?? 0;
  const consulted = g.status(year) === 'ok';

  const drop = (date: string) => (ev: DragEvent) => {
    ev.preventDefault();
    setOver(null);
    const e = events.find((x) => x.id === drag);
    setDrag(null);
    if (!e || str(e.date) === date || !dayOpen(date)) return;
    const latest = sync.get('calendar_events', e.id) ?? e;
    void queue([{ table: 'calendar_events', op: 'upsert', id: e.id, expectedRev: latest.rev, data: { ...latest, date } }], {
      okText: `Movido al ${DAY_NAMES[isoWeekday(date) - 1]?.toLowerCase() ?? ''} ${dayMonth(date)}.`,
    });
  };
  const routineOf = (date: string): Rec[] => {
    const input = { matrix: g.on(date).weekly_matrix ?? [], events, weeks: weeksOf(date) };
    const tal = routineOn(input, date, ['TALLER_ACLE', 'REFORZAMIENTO']);
    const fixed = staffBlocks(
      events.filter((e) => e.date === date),
      routineOn(input, date, ['REUNION_FIJA']),
    ).flatMap((b) => (b.kind === 'group' ? b.items : []));
    return [...tal, ...fixed].sort((a, b) => str(a.start).localeCompare(str(b.start)));
  };

  // Los doce meses de cada año con libro; las cantidades, solo del año que se mira.
  const anios = [...new Set([...(info.archivedYears ?? []), info.activeYear, year, Number(today.slice(0, 4))])].sort((a, b) => a - b);
  const meses = anios.flatMap((y) =>
    MONTHS.map((name, i) => {
      const id = `${y}-${String(i + 1).padStart(2, '0')}`;
      const n = y === year ? (counts.get(id) ?? 0) : 0;
      return { id, label: `${name} ${y}${n ? ` · ${n}` : ''}` };
    }),
  );
  const resumen = consulted || total ? `${section ? `${total} de ${todos.get(ym) ?? 0} eventos este mes · ${SECTION_LABEL[section as keyof typeof SECTION_LABEL]}` : `${total} evento${total === 1 ? '' : 's'} este mes`}` : g.status(year) === 'loading' ? 'Cargando…' : `Sin datos de ${year}`;
  return (
    <section className="page cal-pg">
      <Encabezado
        titulo="Calendario"
        tiempo={<NavLista label="Mes" pasos={['Mes anterior', 'Mes siguiente']} value={ym} onChange={setYm} hoy={{ label: 'Hoy', id: today.slice(0, 7) }} opciones={meses} />}
        linea={`${resumen}${editable ? ' · arrastra un evento para cambiarlo de día' : ''}`}
        acciones={
          <>
            {editable ? (
              <button type="button" className="btn" onClick={() => setForm({ record: null, defaults: { date: ym === today.slice(0, 7) ? today : `${ym}-01`, monthly: true } })}>
                <Plus size={15} aria-hidden="true" /> Evento
              </button>
            ) : null}
            <button type="button" className="btn" disabled={!g.ready} onClick={() => window.print()}>
              <Printer size={15} aria-hidden="true" /> Imprimir PDF
            </button>
          </>
        }
      />
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      <div className="pills scroll" role="group" aria-label="Sección">
        <button type="button" className={`pill sm${section ? '' : ' on'}`} aria-pressed={!section} onClick={() => setSection('')}>
          Todas
        </button>
        {SECTION_IDS.map((id) => (
          <button key={id} type="button" className={`pill sm${section === id ? ' on' : ''}`} aria-pressed={section === id} onClick={() => setSection(section === id ? '' : id)}>
            {SECTION_LABEL[id]}
          </button>
        ))}
        <label className="check">
          <input type="checkbox" checked={routine} onChange={(e) => setRoutine(e.target.checked)} /> Ver rutina
        </label>
        {editable && repeated.length ? (
          <button type="button" className="lnk cal-rep" onClick={() => setPairs(repeated)} title="Hitos del mensual que también están como actividad de la semana">
            <CopyCheck size={15} aria-hidden="true" /> Unir repetidos ({repeated.length})
          </button>
        ) : null}
      </div>
      <PrintDoc title={`Calendario · ${MONTHS[Number(ym.slice(5)) - 1]} ${year}`} subtitle={section ? `Solo ${SECTION_LABEL[section as keyof typeof SECTION_LABEL].toLowerCase()}` : 'Actividades del mes'} landscape printOnlyHead>
        <div className="card nopad">
          <div className="cal">
            {DOW.map((d) => (
              <div key={d} className="cal-h">
                {d}
              </div>
            ))}
            {grid.map((date, i) => {
              const inMonth = date.slice(0, 7) === ym;
              const list = monthDayEvents(events, date, section);
              const rut = routine && inMonth && !section ? routineOf(date) : [];
              const tag = i % 7 === 0 ? weekTag(weeksOf(date), date) : '';
              const cls = ['cal-d', inMonth ? '' : 'out', date === today ? 'today' : '', i % 7 > 4 ? 'we' : '', inMonth && !list.length && !rut.length ? 'vac' : '', over === date ? 'over' : ''].filter(Boolean).join(' ');
              return (
                <div
                  key={date}
                  className={cls}
                  onClick={dayOpen(date) ? () => setForm({ record: null, defaults: { date, monthly: true } }) : undefined}
                  onDragOver={
                    dayOpen(date) && drag
                      ? (x) => {
                          x.preventDefault();
                          if (over !== date) setOver(date);
                        }
                      : undefined
                  }
                  onDragLeave={() => over === date && setOver(null)}
                  onDrop={dayOpen(date) ? drop(date) : undefined}
                  data-date={date}
                >
                  <div className="cal-n">
                    <span>
                      {Number(date.slice(8, 10))}
                      <em> {DAY_NAMES[i % 7]}</em>
                    </span>
                    {tag ? <i className={`tag ${tag === 'Receso' ? 'gray' : 'blue'}`}>{tag}</i> : null}
                  </div>
                  {list.map((e) => {
                    const time = str(e.time).trim();
                    const showTime = time && !str(e.title).replace('.', ':').includes(time.slice(0, 5));
                    return (
                      <div
                        key={e.id}
                        className={`ev ${clase(e)}`}
                        role="button"
                        tabIndex={0}
                        draggable={dayOpen(date)}
                        onDragStart={(x) => {
                          x.dataTransfer.effectAllowed = 'move';
                          x.dataTransfer.setData('text/plain', e.id);
                          setDrag(e.id);
                        }}
                        onDragEnd={() => setDrag(null)}
                        onClick={(x) => {
                          x.stopPropagation();
                          setForm({ record: e, defaults: { date } });
                        }}
                        onKeyDown={(k) => {
                          if (k.key !== 'Enter' && k.key !== ' ') return;
                          k.preventDefault();
                          k.stopPropagation();
                          setForm({ record: e, defaults: { date } });
                        }}
                      >
                        {showTime ? <span className="evh">{time.replace('-', '–')}</span> : null}
                        <b>{str(e.title)}</b>
                      </div>
                    );
                  })}
                  {rut.length ? (
                    <div className="rutbox" onClick={(x) => x.stopPropagation()}>
                      <span className="rutlbl">Rutina</span>
                      {rut.map((m) => {
                        const cls = `ev rut ${matrixClass(m)}`;
                        const label = (
                          <>
                            <span className="evh">{str(m.start)}</span>
                            {m.category === 'REUNION_FIJA' ? str(m.title) : routineShortTitle(m)}
                          </>
                        );
                        return fixedOpen(date) ? (
                          <button key={m.id} type="button" className={`${cls} clic`} title="Cambiar solo este día o desde una fecha" onClick={() => setFija({ m, date })}>
                            {label}
                          </button>
                        ) : (
                          <div key={m.id} className={cls}>
                            {label}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
        <Legend items={LEYENDA} />
      </PrintDoc>
      {undo ? (
        <div className="undo-bar" role="status">
          <span>{undo.text}</span>
          <button type="button" className="lnk" onClick={restore}>
            Deshacer
          </button>
        </div>
      ) : null}
      {form && dayOpen(form.record ? str(form.record.date) : form.defaults.date) ? <ActividadForm record={form.record} defaults={form.defaults} onClose={() => setForm(null)} /> : null}
      {fija ? (
        <CambiarFija
          m={fija.m}
          date={fija.date}
          space={str(spaces.get(str(fija.m.space_id))?.name)}
          onDone={showUndo}
          onClose={() => setFija(null)}
          onChangeDay={() => {
            const o = overrideOf(fija.m, fija.date);
            setFija(null);
            setForm({ record: null, defaults: { date: fija.date, section: str(o.section), monthly: false, title: str(o.title), time: str(o.time), extra: o } });
          }}
          onEditAll={() => {
            setFija(null);
            setRoutineEdit({ date: fija.date, record: fija.m });
          }}
        />
      ) : null}
      {routineEdit ? <RoutineForm date={routineEdit.date} record={routineEdit.record} onClose={() => setRoutineEdit(null)} /> : null}
      {pairs ? <RepetidosModal pairs={pairs} onClose={() => setPairs(null)} /> : null}
      {form?.record && !dayOpen(str(form.record.date)) ? <ReadOnlyEvent e={form.record} onClose={() => setForm(null)} /> : null}
    </section>
  );
}

/** Detalle de un evento para quien no edita el calendario. */
function ReadOnlyEvent({ e, onClose }: { e: Rec; onClose: () => void }) {
  return (
    <Modal title={`${DAY_NAMES[isoWeekday(str(e.date)) - 1] ?? ''} ${dayMonth(str(e.date))}`} onClose={onClose}>
      <EventBubble e={e} />
    </Modal>
  );
}
