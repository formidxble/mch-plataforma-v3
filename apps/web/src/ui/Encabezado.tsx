/**
 * Encabezado único de todas las páginas: el título con su control de tiempo al lado, una línea de contexto y las
 * acciones a la derecha, sobre un fondo suave. Las acciones se ven iguales en toda la plataforma.
 */
import type { ReactNode } from 'react';
import { TituloTiempo } from './Fecha';
import './encabezado.css';

interface Props {
  titulo: ReactNode;
  /** Control de fecha o de período, junto al título. */
  tiempo?: ReactNode;
  /** Línea de contexto bajo el título. */
  linea?: ReactNode;
  acciones?: ReactNode;
}

export function Encabezado({ titulo, tiempo, linea, acciones }: Props) {
  return (
    <header className="enc">
      <div className="enc-txt">
        <TituloTiempo>
          <h1>{titulo}</h1>
          {tiempo}
        </TituloTiempo>
        {linea ? <p className="enc-linea">{linea}</p> : null}
      </div>
      {acciones ? <div className="enc-acts">{acciones}</div> : null}
    </header>
  );
}
