/**
 * Cambiar una reunión fija, taller o reforzamiento (`weekly_matrix`) desde una línea de la Semana: solo ese día
 * (quitarla o, si es reunión, reemplazarla por una actividad con su título y detalle), desde una fecha en
 * adelante o en todas las semanas. Cada cambio se guarda con `expectedRev` y se puede deshacer.
 */
import { useState } from 'react';
import { isoWeekday } from '../../lib/dates';
import { endFrom, skipDate } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import { newId, type MutateResultItem, type Rec } from '../../lib/sync';
import { str, useApp, useTables } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { Seg } from './ActividadForm';

const DAYS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

export interface Undoable {
  table: string;
  rec: Rec;
  rev: number;
  text: string;
  pending?: Promise<MutateResultItem[] | undefined>;
}

export function CambiarFija({ m, date, space, onChangeDay, onEditAll, onDone, onClose }: { m: Rec; date: string; space: string; onChangeDay: () => void; onEditAll: () => void; onDone: (u: Undoable) => void; onClose: () => void }) {
  const { sync, queue } = useApp();
  const [ending, setEnding] = useState(false);
  const [from, setFrom] = useState(date);
  const meeting = m.category === 'REUNION_FIJA';
  const day = `${DAYS[isoWeekday(date)]?.toLowerCase() ?? ''} ${dayMonth(date)}`;

  const write = (op: 'upsert' | 'delete', data: Rec | null, text: string) => {
    const latest = sync.get('weekly_matrix', m.id) ?? m;
    const pending = queue(
      [
        op === 'upsert'
          ? {
              table: 'weekly_matrix',
              op,
              id: m.id,
              expectedRev: latest.rev,
              data: data!,
            }
          : { table: 'weekly_matrix', op, id: m.id, expectedRev: latest.rev },
      ],
      { delayMs: 0 },
    );
    onDone({ table: 'weekly_matrix', rec: latest, rev: latest.rev, text, pending });
    onClose();
  };
  const skip = () => write('upsert', skipDate(sync.get('weekly_matrix', m.id) ?? m, date), `Quitada solo el ${dayMonth(date)}`);
  const removeAll = () => write('delete', null, 'Eliminada de todas las semanas');
  const end = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return;
    const latest = sync.get('weekly_matrix', m.id) ?? m;
    const next = endFrom(latest, from);
    if (!next) return write('delete', null, 'No alcanzó a hacerse: eliminada');
    write('upsert', next, `Deja de hacerse desde el ${dayMonth(from)}; las semanas anteriores la siguen mostrando`);
  };

  if (ending)
    return (
      <Modal title={`Eliminar · ${str(m.title)}`} onClose={onClose}>
        <div className="act-form fija-info">
          <p>¿Desde cuándo deja de hacerse? Las semanas anteriores la siguen mostrando (Semana, Calendario y PDF).</p>
          <label className="fld fija-desde">
            <span className="fld-l">Deja de hacerse desde</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <p className="muted sm">«Todas las semanas» la borra también de las semanas pasadas.</p>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn del-btn" onClick={removeAll}>
            Todas las semanas
          </button>
          <span className="grow" />
          <button type="button" className="btn dark" disabled={!from} onClick={end}>
            Desde esa fecha en adelante
          </button>
        </div>
      </Modal>
    );

  return (
    <Modal title={str(m.title)} onClose={onClose}>
      <div className="fija-info">
        <p className="muted">
          {DAYS[isoWeekday(date)]} {dayMonth(date)} · {str(m.start)}–{str(m.end)}
          {space ? ` · ${space}` : ''}
        </p>
        {meeting ? (
          <p>
            Al cambiarla solo este día, la reunión de esa semana toma el <b>título</b> que escribas y sus <b>líneas</b> (detalle por horario); la reunión fija no se repite ese día.
          </p>
        ) : null}
        <p>
          <b>Quitar solo esta semana</b> la saca del {day}; las demás semanas siguen igual.
          <br />
          <b>Terminar desde este día</b> la deja de hacer desde el {day} en adelante; las semanas anteriores la conservan.
        </p>
      </div>
      <div className="modal-foot">
        <button type="button" className="btn del-btn" onClick={skip}>
          Quitar solo esta semana
        </button>
        <button type="button" className="btn del-btn" onClick={() => setEnding(true)}>
          Terminar desde este día
        </button>
        <span className="grow" />
        {meeting ? (
          <button type="button" className="btn dark" onClick={onChangeDay}>
            Cambiar solo el {day}
          </button>
        ) : null}
        <button type="button" className="btn" onClick={onEditAll}>
          {meeting ? 'Cambiar' : 'Editar'} todas las semanas
        </button>
      </div>
    </Modal>
  );
}

/** Nuevo taller extraescolar, reforzamiento o edición de reunión fija en todas las semanas (`weekly_matrix`). */
export function RoutineForm({ date, record = null, onClose }: { date: string; record?: Rec | null; onClose: () => void }) {
  const { sync, run } = useApp();
  const core = useTables(['spaces']);
  const [f, setF] = useState(() => ({ category: str(record?.category) || 'TALLER_ACLE', title: str(record?.title), start: str(record?.start), end: str(record?.end), space_id: str(record?.space_id) }));
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const valid = f.title.trim() !== '' && /^\d{2}:\d{2}$/.test(f.start) && /^\d{2}:\d{2}$/.test(f.end) && f.end > f.start;
  const save = async () => {
    if (!valid) return;
    const data = record ? { ...record, ...f, title: f.title.trim() } : { ...f, title: f.title.trim(), day: isoWeekday(date), group: '', valid_from: '', valid_to: '', participant_ids: [], excluded_dates: [] };
    const ok = await run(() => sync.mutate([{ table: 'weekly_matrix', op: 'upsert', id: record?.id ?? newId('mtx_'), expectedRev: record?.rev ?? 0, data }]), record ? 'Cambiada en todas las semanas.' : 'Actividad permanente agregada.');
    if (ok) onClose();
  };
  return (
    <Modal title={`${record ? str(record.title) : 'Taller o reforzamiento'} · todos los ${DAYS[isoWeekday(date)]?.toLowerCase() ?? ''}`} onClose={onClose}>
      <div className="act-form">
        {f.category === 'REUNION_FIJA' ? null : (
          <Seg
            label="Tipo"
            value={f.category}
            onChange={set('category')}
            options={[
              { value: 'TALLER_ACLE', label: 'Taller extraescolar' },
              { value: 'REFORZAMIENTO', label: 'Reforzamiento' },
            ]}
          />
        )}
        <label className="fld">
          <span className="fld-l">Nombre</span>
          <input value={f.title} onChange={(e) => set('title')(e.target.value)} placeholder="Ej.: Ajedrez - 2° ciclo" />
        </label>
        <div className="fld-2">
          <label className="fld">
            <span className="fld-l">Inicio</span>
            <input type="time" value={f.start} onChange={(e) => set('start')(e.target.value)} />
          </label>
          <label className="fld">
            <span className="fld-l">Término</span>
            <input type="time" value={f.end} onChange={(e) => set('end')(e.target.value)} />
          </label>
        </div>
        <label className="fld">
          <span className="fld-l">Lugar</span>
          <select value={f.space_id} onChange={(e) => set('space_id')(e.target.value)}>
            <option value="">Sin lugar</option>
            {(core.data.spaces ?? [])
              .slice()
              .sort((a, b) => str(a.name).localeCompare(str(b.name), 'es'))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {str(x.name)}
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="modal-foot">
        <span className="grow" />
        <button type="button" className="btn dark" disabled={!valid} onClick={() => void save()}>
          Guardar
        </button>
      </div>
    </Modal>
  );
}
