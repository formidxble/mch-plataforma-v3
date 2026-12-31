/** Actividad permanente (`weekly_matrix`): el mismo editor en Actividades permanentes, en Datos y nóminas y en Revisión de datos. */
import { useMemo, useState } from 'react';
import { toMin } from '../../lib/cobertura';
import { todayIso } from '../../lib/dates';
import { buildingsOf, bySpaceOrder, dayNum, DIAS, MATRIX_CATS } from '../../lib/horarios';
import { can } from '../../lib/nav';
import { endFrom, shortName } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import { newId, type Rec } from '../../lib/sync';
import { idTaller } from '../../lib/talleres';
import { str, useApp } from '../../ui/context';
import { Modal, Select, TextInput } from '../../ui/kit';
import './horarios.css';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function MatrixEditor({ record, defaults, spaces, users, onClose }: { record: Rec | null; defaults?: { day: number; category: string }; spaces: Rec[]; users: Rec[]; onClose: () => void }) {
  const { commit, user } = useApp();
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
              {record.category === 'TALLER_ACLE' && can(user, 'libro.edit_fichas') ? (
                <a className="btn sm" href={`#/libro/talleres/${encodeURIComponent(idTaller(record.id))}`}>
                  Inscritos y asistencia
                </a>
              ) : null}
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
