/**
 * Actividades permanentes (matriz semanal fija: talleres ACLE, reforzamientos, reuniones fijas y usos fijos de
 * espacios), como en la plataforma publicada: vista Lista por día y vista Semanal por hora. UTP crea, edita y
 * elimina (soft-delete) sobre `weekly_matrix` con `expectedRev`.
 */
import { FileText, LayoutGrid, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isClosedYear } from '../../lib/anios';
import { toMin } from '../../lib/cobertura';
import { todayIso } from '../../lib/dates';
import { buildingsOf, bySpaceOrder, dayNum, DIAS, lanes, MATRIX_CATS, matrixClass, matrixEnded, vigencia } from '../../lib/horarios';
import { can } from '../../lib/nav';
import { endFrom, shortName } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import { newId, type Rec } from '../../lib/sync';
import { useBooks, YearNotice, YearPick } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Modal, Select, Status, TextInput } from '../../ui/kit';
import { useRecordado } from '../../ui/recordar';
import { PHead, Pill } from './PHead';
import './horarios.css';

const ppm = 1.25;
const hh = (n: number) => String(n).padStart(2, '0');

export function Permanentes() {
  const { user, info } = useApp();
  const core = useTables(['spaces', 'users']);
  const [year, setYear] = useState(info.activeYear);
  const g = useBooks(['weekly_matrix'], [`${year}-06-15`]);
  const closed = isClosedYear(year, g.active);
  const [grid, setGrid] = useState(() => {
    try {
      return sessionStorage.getItem('mch:mat-vista') === 'grid';
    } catch {
      return false;
    }
  });
  const [cat, setCat] = useRecordado('gestion/Permanentes.cat', '');
  const [onlyActive, setOnlyActive] = useRecordado('gestion/Permanentes.onlyActive', false);
  const [editing, setEditing] = useState<Rec | { day: number; category: string } | null>(null);
  const today = todayIso();
  const spaces = byId(core.data.spaces ?? []);
  const all = (g.data.weekly_matrix ?? []).filter((m) => !m.deleted_at);
  const ended = all.filter((m) => matrixEnded(m, today)).length;
  const base = all.filter((m) => !onlyActive || !matrixEnded(m, today));
  const ms = base.filter((m) => !cat || m.category === cat);
  const canEdit = can(user, 'core.gestion_edit');
  const editable = canEdit && !closed;
  const place = (m: Rec) => [str(spaces.get(str(m.space_id))?.name), str(m.group)].filter(Boolean).join(' · ');
  const setView = (v: boolean) => {
    setGrid(v);
    try {
      sessionStorage.setItem('mch:mat-vista', v ? 'grid' : 'lista');
    } catch {
      /* sin sessionStorage */
    }
  };
  const open = (m: Rec) => (editable ? () => setEditing(m) : undefined);

  return (
    <section className="page org">
      <PHead
        title="Actividades permanentes"
        sub="Matriz semanal fija: se repite cada semana de clases (no en feriados ni recesos)."
        actions={
          editable ? (
            <button className="btn dark sm" onClick={() => setEditing({ day: 1, category: cat || 'TALLER_ACLE' })}>
              <Plus size={15} aria-hidden="true" /> Actividad
            </button>
          ) : null
        }
      />
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      <YearPick year={year} onChange={setYear} />
      {canEdit && !closed && g.ready && !all.length && (info.archivedYears ?? []).length ? (
        <div className="alert info">
          <span>
            {year} todavía no tiene actividades permanentes. Se pueden copiar de un año anterior en <a href="#/preparar-anio">Datos y nóminas → Preparar año</a>.
          </span>
        </div>
      ) : null}
      <div className="vbar">
        <div className="pills" role="group" aria-label="Vista">
          <Pill on={!grid} onClick={() => setView(false)}>
            <FileText size={15} aria-hidden="true" /> Lista
          </Pill>
          <Pill on={grid} onClick={() => setView(true)}>
            <LayoutGrid size={15} aria-hidden="true" /> Semanal
          </Pill>
        </div>
      </div>
      <div className="pills scroll" role="group" aria-label="Categoría">
        <Pill on={!cat} onClick={() => setCat('')} count={base.length}>
          Todas
        </Pill>
        {MATRIX_CATS.map(([k, n]) => (
          <Pill key={k} on={cat === k} onClick={() => setCat(k)} count={base.filter((m) => m.category === k).length} dot={matrixClass({ category: k, id: '', rev: 0 })}>
            {n}
          </Pill>
        ))}
        {ended ? (
          <>
            <span className="sep" aria-hidden="true" />
            <Pill on={onlyActive} onClick={() => setOnlyActive(!onlyActive)}>
              Solo vigentes
            </Pill>
          </>
        ) : null}
      </div>
      {grid ? <WeekGrid ms={ms} today={today} place={place} open={open} /> : <DayColumns ms={ms} today={today} place={place} open={open} editable={editable} onAdd={(day) => setEditing({ day, category: cat || 'TALLER_ACLE' })} />}
      {editable ? <p className="muted sm">Toca una actividad para editarla o eliminarla.</p> : null}
      {editing ? <MatrixEditor record={'id' in editing ? editing : null} defaults={'id' in editing ? undefined : editing} spaces={core.data.spaces ?? []} users={core.data.users ?? []} onClose={() => setEditing(null)} /> : null}
    </section>
  );
}

interface ViewProps {
  ms: Rec[];
  today: string;
  place: (m: Rec) => string;
  open: (m: Rec) => (() => void) | undefined;
}

function Item({ m, today, place, open, tag: Tag = 'div' }: Omit<ViewProps, 'ms'> & { m: Rec; tag?: 'div' | 'button' }) {
  const onClick = open(m);
  const vig = vigencia(m, today);
  const fin = matrixEnded(m, today);
  const Comp = onClick ? 'button' : Tag;
  return (
    <Comp className={`mat-it ${matrixClass(m)} ${fin ? 'fin' : ''}`} onClick={onClick}>
      <small>
        {str(m.start)}–{str(m.end)}
      </small>
      <b>{str(m.title)}</b>
      {place(m) ? <small>{place(m)}</small> : null}
      {vig ? <small className="mat-vig">{vig}</small> : null}
    </Comp>
  );
}

function DayColumns({ ms, today, place, open, editable, onAdd }: ViewProps & { editable: boolean; onAdd: (day: number) => void }) {
  return (
    <div className="matg">
      {[1, 2, 3, 4, 5].map((d) => {
        const l = ms.filter((m) => dayNum(m.day) === d).sort((a, b) => Number(matrixEnded(a, today)) - Number(matrixEnded(b, today)) || toMin(a.start) - toMin(b.start));
        return (
          <div key={d} className="mat-col" aria-label={DIAS[d]}>
            <div className="mat-h">
              <b>{DIAS[d]}</b>
              {editable ? (
                <button className="ibtn-sm" aria-label={`Agregar actividad el ${DIAS[d]}`} onClick={() => onAdd(d)}>
                  <Plus size={15} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {l.length ? l.map((m) => <Item key={m.id} m={m} today={today} place={place} open={open} />) : <p className="muted sm">—</p>}
          </div>
        );
      })}
    </div>
  );
}

/** Horario semanal: cada actividad en su franja; las que se cruzan se reparten el ancho de la columna. */
function WeekGrid({ ms, today, place, open }: ViewProps) {
  const ok = ms.filter((m) => !Number.isNaN(toMin(m.start)));
  const ini = ok.length ? Math.min(...ok.map((m) => toMin(m.start))) : 480;
  const fin = ok.length ? Math.max(...ok.map((m) => Math.max(toMin(m.end) || 0, toMin(m.start) + 30))) : 1080;
  const A = Math.floor(Math.min(ini, 480) / 60) * 60;
  const B = Math.ceil(Math.max(fin, 1020) / 60) * 60;
  const height = (B - A) * ppm;
  const perDay = [1, 2, 3, 4, 5].map((d) => lanes(ok.filter((m) => dayNum(m.day) === d)));
  const widths = perDay.map((l) => Math.max(2, ...l.map((x) => x.n)));
  return (
    <div className="mgrid-w">
      <div className="mgrid" style={{ gridTemplateColumns: `48px ${widths.map((n) => `minmax(${n * 76}px, ${n}fr)`).join(' ')}` }}>
        <div className="mgt">
          <div className="mgd-h" />
          <div className="mgt-b" style={{ height }}>
            {Array.from({ length: (B - A) / 60 + 1 }, (_, i) => (
              <span key={i} style={{ top: i * 60 * ppm }}>
                {hh(A / 60 + i)}:00
              </span>
            ))}
          </div>
        </div>
        {perDay.map((l, i) => (
          <div key={i} className="mgd">
            <div className="mgd-h">{DIAS[i + 1]}</div>
            <div className="mgd-b" style={{ height, ['--hora' as string]: `${60 * ppm}px` }}>
              {l.map(({ m, a, b, k, n }) => {
                const onClick = open(m);
                const fin2 = matrixEnded(m, today);
                const title = `${str(m.start)}–${str(m.end)} ${str(m.title)}${place(m) ? ` · ${place(m)}` : ''}${fin2 ? ` · ${vigencia(m, today)}` : ''}`;
                const style = { top: (a - A) * ppm, height: (b - a) * ppm - 2, left: `calc(${(k / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)` };
                const cls = `mgb ${matrixClass(m)} ${fin2 ? 'fin' : ''} ${(b - a) * ppm < 34 ? 'corto' : ''}`;
                const body = (
                  <>
                    <small>
                      {str(m.start)}–{str(m.end)}
                    </small>
                    <b>{str(m.title)}</b>
                    {place(m) ? <small>{place(m)}</small> : null}
                  </>
                );
                return onClick ? (
                  <button key={m.id} className={cls} style={style} title={title} onClick={onClick}>
                    {body}
                  </button>
                ) : (
                  <div key={m.id} className={cls} style={style} title={title}>
                    {body}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function MatrixEditor({ record, defaults, spaces, users, onClose }: { record: Rec | null; defaults?: { day: number; category: string }; spaces: Rec[]; users: Rec[]; onClose: () => void }) {
  const { commit } = useApp();
  const [f, setF] = useState({
    title: str(record?.title),
    category: str(record?.category) || defaults?.category || 'TALLER_ACLE',
    day: String(dayNum(record?.day) || defaults?.day || 1),
    start: str(record?.start) || '15:00',
    end: str(record?.end) || '16:30',
    group: str(record?.group),
    space_id: str(record?.space_id),
    valid_from: str(record?.valid_from),
    valid_to: str(record?.valid_to),
    excluded: (Array.isArray(record?.excluded_dates) ? (record!.excluded_dates as string[]) : []).join(', '),
  });
  const [participants, setParticipants] = useState<string[]>(() =>
    Array.isArray(record?.participant_ids) ? (record.participant_ids as unknown[]).map(str).filter(Boolean) : [],
  );
  const [partQ, setPartQ] = useState('');
  const [ending, setEnding] = useState(false);
  const [endDate, setEndDate] = useState(() => todayIso());
  const [tried, setTried] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const excluded = f.excluded
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const badDates = excluded.filter((x) => {
    const day = new Date(x + 'T12:00:00Z');
    return !DATE_RE.test(x) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== x;
  });
  const errors = {
    title: !f.title.trim() ? 'Obligatorio' : undefined,
    end: !(toMin(f.start) < toMin(f.end)) ? 'Debe ser posterior al inicio' : undefined,
    valid_to: f.valid_from && f.valid_to && f.valid_to < f.valid_from ? 'Debe ser posterior a «Desde»' : undefined,
    excluded: badDates.length ? `Use fechas AAAA-MM-DD (${badDates.join(', ')})` : undefined,
  };
  const valid = !Object.values(errors).some(Boolean);
  const spaceOpts = buildingsOf(spaces).flatMap(([k, label]) =>
    spaces
      .filter((x) => str(x.edificio) === k)
      .sort(bySpaceOrder)
      .map((x) => ({ value: x.id, label: `${str(x.name)} · ${label}` })),
  );
  const usersMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const activeUsers = useMemo(
    () =>
      users
        .filter((u) => u.status !== 'inactive' && !u.deleted_at)
        .sort((a, b) => str(a.apellidos).localeCompare(str(b.apellidos), 'es') || str(a.nombres).localeCompare(str(b.nombres), 'es')),
    [users],
  );
  const normQ = partQ.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const visibleUsers = useMemo(
    () =>
      normQ
        ? activeUsers.filter((u) =>
            `${str(u.nombres)} ${str(u.apellidos)} ${str(u.email)}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(normQ),
          )
        : activeUsers,
    [activeUsers, normQ],
  );
  const togglePart = (uid: string) => setParticipants((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));

  const save = async () => {
    setTried(true);
    if (!valid) return;
    const data = {
      title: f.title.trim(),
      category: f.category,
      day: Number(f.day),
      start: f.start,
      end: f.end,
      group: f.group.trim(),
      space_id: f.space_id,
      valid_from: f.valid_from,
      valid_to: f.valid_to,
      excluded_dates: [...new Set(excluded)].sort(),
      participant_ids: [...new Set(participants)],
    };
    commit([{ table: 'weekly_matrix', op: 'upsert', id: record?.id ?? newId('mtx_'), expectedRev: record?.rev ?? 0, data }], record ? 'Actividad actualizada.' : 'Actividad creada.');
    onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm(`¿Eliminar «${str(record.title)}» de la matriz semanal?`)) return;
    commit([{ table: 'weekly_matrix', op: 'delete', id: record.id, expectedRev: record.rev }], 'Actividad eliminada.');
    onClose();
  };
  const finishFromDate = async () => {
    if (!record || !DATE_RE.test(endDate)) return;
    const next = endFrom(record, endDate);
    if (!next) {
      commit([{ table: 'weekly_matrix', op: 'delete', id: record.id, expectedRev: record.rev }], 'No alcanzó a hacerse: eliminada.');
      onClose();
      return;
    }
    commit([{ table: 'weekly_matrix', op: 'upsert', id: record.id, expectedRev: record.rev, data: next }], `Deja de hacerse desde el ${dayMonth(endDate)}.`);
    onClose();
  };

  if (ending && record) {
    return (
      <Modal title={`Terminar desde fecha · ${str(record.title)}`} onClose={onClose}>
        <div className="form">
          <p className="muted sm">Las semanas anteriores seguirán mostrando esta actividad; dejará de regir desde la fecha elegida en adelante.</p>
          <TextInput label="Deja de hacerse desde" type="date" value={endDate} onChange={setEndDate} />
          <div className="row between">
            <button className="ghost" onClick={() => setEnding(false)}>
              Volver
            </button>
            <button className="btn dark" disabled={!DATE_RE.test(endDate)} onClick={() => void finishFromDate()}>
              Confirmar término
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={record ? 'Editar actividad permanente' : 'Nueva actividad permanente'} onClose={onClose} wide>
      <div className="form">
        <TextInput label="Actividad" value={f.title} onChange={set('title')} error={tried ? errors.title : undefined} />
        <div className="row wrap">
          <Select label="Categoría" value={f.category} onChange={set('category')} options={MATRIX_CATS.map(([value, label]) => ({ value, label }))} />
          <Select label="Día" value={f.day} onChange={set('day')} options={[1, 2, 3, 4, 5].map((d) => ({ value: String(d), label: DIAS[d]! }))} />
          <TextInput label="Inicio" type="time" value={f.start} onChange={set('start')} />
          <TextInput label="Fin" type="time" value={f.end} onChange={set('end')} error={errors.end} />
        </div>
        <div className="row wrap">
          <TextInput label="Ciclo / departamento" value={f.group} onChange={set('group')} />
          <Select label="Espacio" value={f.space_id} onChange={set('space_id')} placeholder="— Sin espacio —" options={spaceOpts} />
        </div>
        <div className="row wrap">
          <TextInput label="Desde (vacío = desde siempre)" type="date" value={f.valid_from} onChange={set('valid_from')} />
          <TextInput label="Hasta (vacío = sin término)" type="date" value={f.valid_to} onChange={set('valid_to')} error={errors.valid_to} />
        </div>
        <label className="field">
          <span>Agregar una semana en que no se hace</span>
          <input
            type="date"
            value=""
            onChange={(e) => {
              const d = e.target.value;
              if (DATE_RE.test(d) && !excluded.includes(d)) set('excluded')([...excluded, d].sort().join(', '));
            }}
          />
        </label>
        <TextInput label="Semanas en que no se hace (fechas AAAA-MM-DD, separadas por coma)" value={f.excluded} onChange={set('excluded')} placeholder="Ej.: 2026-12-16" error={errors.excluded} />
        <div className="row wrap">
          {[...new Set(excluded)].sort().map((d) => (
            <button type="button" key={d} className="btn sm" aria-label={`Quitar excepción ${d}`} onClick={() => set('excluded')(excluded.filter((x) => x !== d).join(', '))}>{d} ×</button>
          ))}
        </div>
        <div className="field mat-parts">
          <label>Participantes ({participants.length})</label>
          {participants.length ? (
            <div className="mat-part-chips">
              {participants.map((id) => (
                <span key={id} className="mat-part-chip">
                  {shortName(usersMap.get(id)) || id}
                  <button type="button" aria-label={`Quitar ${shortName(usersMap.get(id)) || id}`} onClick={() => togglePart(id)}>
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <input type="search" value={partQ} onChange={(e) => setPartQ(e.target.value)} placeholder="Buscar funcionario/a…" aria-label="Buscar participantes" />
          <div className="mat-part-list" role="group" aria-label="Seleccionar participantes">
            {visibleUsers.map((u) => (
              <label key={u.id} className="mat-part-opt">
                <input type="checkbox" checked={participants.includes(u.id)} onChange={() => togglePart(u.id)} />
                <span>{shortName(u)}</span>
              </label>
            ))}
            {visibleUsers.length === 0 ? <span className="muted sm">Sin coincidencias.</span> : null}
          </div>
        </div>
        <div className="row between">
          {record ? (
            <div className="row wrap">
              <button className="ghost danger" onClick={remove}>
                Eliminar
              </button>
              <button className="ghost" onClick={() => setEnding(true)}>
                Terminar desde fecha
              </button>
            </div>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={tried && !valid}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
