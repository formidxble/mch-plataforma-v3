/** Encabezado de página de Organización académica y del perfil docente, con las vistas de su grupo. */
import type { ReactNode } from 'react';
import { useTitulo, VistasGrupo } from '../../ui/vistas';
import './phead.css';
import { Encabezado } from '../../ui/Encabezado';

export function PHead({ title, tiempo, sub, actions }: { title: ReactNode; /** Control de fecha, junto al título. */ tiempo?: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  const titulo = useTitulo(title);
  return (
    <>
      <Encabezado titulo={titulo} tiempo={tiempo} linea={sub} acciones={actions} />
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
