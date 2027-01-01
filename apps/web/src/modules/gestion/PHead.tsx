/** Encabezado de página de Organización académica (título azul, bajada y acciones a la derecha). */
import type { ReactNode } from 'react';
import { useTitulo, VistasGrupo } from '../../ui/vistas';
import './phead.css';
import { TituloTiempo } from '../../ui/Fecha';

export function PHead({ title, tiempo, sub, actions }: { title: ReactNode; /** Control de fecha, junto al título. */ tiempo?: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  const titulo = useTitulo(title);
  return (
    <>
    <header className="phead">
      <div>
        <TituloTiempo>
          <h1>{titulo}</h1>
          {tiempo}
        </TituloTiempo>
        {sub ? <p className="sub">{sub}</p> : null}
      </div>
      {actions ? <div className="pacts">{actions}</div> : null}
    </header>
    <VistasGrupo />
    </>
  );
}

/** Píldora de filtro (`.pill`), con conteo opcional. */
export function Pill({ on, onClick, children, count, dot }: { on: boolean; onClick: () => void; children: ReactNode; count?: number; dot?: string }) {
  return (
    <button className={on ? 'pill on' : 'pill'} aria-pressed={on} onClick={onClick}>
      {dot ? <span className={`dot ${dot}`} aria-hidden="true" /> : null}
      {children}
      {count !== undefined ? <i>{count}</i> : null}
    </button>
  );
}
