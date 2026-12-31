/**
 * Mover una actividad del calendario sin arrastrar: destino, hora y alcance a la vista antes de confirmar.
 * Lo que no se toca (sección, detalle, visibilidad en el mes y en la web) se conserva tal cual.
 */
import { useState } from 'react';
import { isClosedDate } from '../../lib/anios';
import { addDays, isoWeekday, mondayOf } from '../../lib/dates';
import { isMonthly } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';

const DIAS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const dia = (d: string) => `${(DIAS[isoWeekday(d)] ?? '').toLowerCase()} ${dayMonth(d)}`;

export function MoverActividad({ e, onClose, onMoved }: { e: Rec; onClose: () => void; onMoved?: () => void }) {
  const { sync, info, queue } = useApp();
  const de = str(e.date);
  const [date, setDate] = useState(de);
  const [time, setTime] = useState(str(e.time));
  const lunes = mondayOf(/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : de);
  const cerrado = isClosedDate(date, info.activeYear);
  const igual = date === de && time.trim() === str(e.time);
  const valido = /^\d{4}-\d{2}-\d{2}$/.test(date) && !cerrado && !igual;
  const mover = () => {
    const latest = sync.get('calendar_events', e.id) ?? e;
    void queue([{ table: 'calendar_events', op: 'upsert', id: e.id, expectedRev: latest.rev, data: { ...latest, date, time: time.trim() } }], { okText: `Movida al ${dia(date)}.` });
    onClose();
    onMoved?.();
  };
  return (
    <Modal title="Mover actividad" onClose={onClose}>
      <div className="act-form mover">
        <p>
          <b>{str(e.title)}</b>
          <br />
          <span className="muted">
            Hoy está el {dia(de)}
            {str(e.time) ? ` · ${str(e.time)}` : ' · sin hora'}
          </span>
        </p>
        <div className="fld" role="group" aria-label="Día de destino">
          <span className="fld-l">Día de destino</span>
          <div className="mover-dias">
            {[0, 1, 2, 3, 4].map((n) => {
              const d = addDays(lunes, n);
              return (
                <button key={d} type="button" className={`btn sm${d === date ? ' on' : ''}`} aria-pressed={d === date} disabled={isClosedDate(d, info.activeYear)} onClick={() => setDate(d)}>
                  {(DIAS[n + 1] ?? '').slice(0, 3)} {dayMonth(d)}
                </button>
              );
            })}
          </div>
        </div>
        <div className="fld-2">
          <label className="fld">
            <span className="fld-l">Otra fecha</span>
            <input type="date" value={date} onChange={(x) => setDate(x.target.value)} />
          </label>
          <label className="fld">
            <span className="fld-l">Hora</span>
            <input value={time} maxLength={20} onChange={(x) => setTime(x.target.value)} placeholder="Sin hora" />
          </label>
        </div>
        <p className="mover-res" role="status">
          {cerrado ? (
            `${date.slice(0, 4)} está cerrado: elija una fecha de ${info.activeYear}.`
          ) : igual ? (
            'Elija otro día u otra hora.'
          ) : (
            <>
              <b>
                {dia(de)} → {dia(date)}
              </b>
              {' · '}
              {time.trim() || 'sin hora'} · Solo esta fecha. Se conservan sección, detalle{isMonthly(e) ? ', calendario del mes' : ''}
              {e.web === true || e.web === 'true' ? ' y publicación en la web' : ''}.
            </>
          )}
        </p>
      </div>
      <div className="modal-foot">
        <button type="button" className="btn" onClick={onClose}>
          Cancelar
        </button>
        <span className="grow" />
        <button type="button" className="btn dark" disabled={!valido} onClick={mover}>
          Mover
        </button>
      </div>
    </Modal>
  );
}
