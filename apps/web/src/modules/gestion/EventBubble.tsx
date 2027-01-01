/** Burbuja de una actividad: título, hora y detalle por línea (compartida entre Hoy y Calendario). */
import { itemText, parseDetail } from '../../lib/detalle';
import { useClase } from './semanaComun';
import type { Rec } from '../../lib/sync';
import { str } from '../../ui/context';

export function EventBubble({ e }: { e: Rec }) {
  const clase = useClase();
  const items = parseDetail(e.detail_lines);
  const time = str(e.time).replace('-', '–');
  return (
    <div className={`ev grp ${clase(e)}`}>
      <b className="gt">{str(e.title)}</b>
      {time ? (
        <div className="gl">
          <b>{time}</b>
        </div>
      ) : null}
      {items.map((i, n) =>
        'sub' in i ? (
          <div key={n} className="gsub">
            {i.sub}
          </div>
        ) : (
          <div key={n} className="gl">
            {i.hora ? <b>{i.hora}</b> : null} {itemText(i)}
          </div>
        ),
      )}
    </div>
  );
}
