/** Salidas cuando un espacio está ocupado: otra sala a la misma hora u otra hora en la misma sala. */
import type { Rec } from '../../lib/sync';
import type { Alternativas as Opciones } from '../../lib/horarios';
import { str } from '../../ui/context';

export function Alternativas({ alt, onEspacio, onHora }: { alt: Opciones; onEspacio: (id: string) => void; onHora?: (h: { start: string; end: string }) => void }) {
  const espacios: Rec[] = alt.espacios;
  if (!espacios.length && !(onHora && alt.horas.length)) return <p className="muted sm">No quedan otras salas libres a esa hora.</p>;
  return (
    <div className="alternativas" role="group" aria-label="Alternativas libres">
      {espacios.length ? (
        <p>
          <span>Libres a esa hora</span>
          {espacios.map((x) => (
            <button key={x.id} type="button" className="btn sm" onClick={() => onEspacio(x.id)}>
              {str(x.name)}
            </button>
          ))}
        </p>
      ) : null}
      {onHora && alt.horas.length ? (
        <p>
          <span>En esta sala</span>
          {alt.horas.map((h) => (
            <button key={h.start} type="button" className="btn sm" onClick={() => onHora(h)}>
              {h.start}–{h.end}
            </button>
          ))}
        </p>
      ) : null}
      <small className="muted">Se mantienen el curso y el motivo.</small>
    </div>
  );
}
