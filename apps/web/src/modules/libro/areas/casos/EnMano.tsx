/** Aviso del inicio del Libro: casos abiertos que la persona puede ver. Sin ninguno, no muestra nada. */
import { FolderLock } from 'lucide-react';
import { todayIso } from '../../../../lib/dates';
import { abierto, numeroDe, proximoPlazo } from '../../../../lib/libroCasos';
import { useCasos } from './datos';
import { InsigniaPlazo } from './Plazos';
import '../cartas/cartas.css';
import './casos.css';

export default function CasosEnMano() {
  const d = useCasos();
  const hoy = todayIso();
  const lista = d.casos
    .filter(abierto)
    .map((c) => ({ c, plazo: proximoPlazo(c, d.reglas, hoy) }))
    .sort((a, b) => (a.plazo?.vence ?? '9').localeCompare(b.plazo?.vence ?? '9'));
  if (!lista.length) return null;
  return (
    <section className="lib-card cs-mano">
      <h2 className="lib-ch">
        <FolderLock size={18} aria-hidden="true" /> Casos de convivencia
      </h2>
      <ul className="ca-lista">
        {lista.slice(0, 5).map(({ c, plazo }) => (
          <li key={c.id} className="sin-marca">
            <div className="dato">
              <a href={`#/libro/casos/${c.id}`}>
                {numeroDe(c.id)} · {c.materia}
              </a>
              {plazo ? <span className="muted small">{plazo.texto}</span> : null}
            </div>
            {plazo ? <InsigniaPlazo vence={plazo.vence} estado={plazo.estado} /> : null}
          </li>
        ))}
      </ul>
      {lista.length > 5 ? <a href="#/libro/casos">Ver los {lista.length} casos abiertos</a> : null}
    </section>
  );
}
