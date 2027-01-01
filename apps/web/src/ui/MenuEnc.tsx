/** Botón del encabezado que abre un menú corto. Se cierra al tocar fuera o con Escape. */
import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface Props {
  /** Lo que dice el botón, con su ícono. */
  rotulo: ReactNode;
  /** Nombre del menú para lectores de pantalla. */
  label: string;
  title?: string;
  disabled?: boolean;
  /** El menú se alinea a la derecha del botón (para el último del encabezado). */
  derecha?: boolean;
  children: (cerrar: () => void) => ReactNode;
}

export function MenuEnc({ rotulo, label, title, disabled, derecha, children }: Props) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierto(false);
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false);
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [abierto]);
  return (
    <div className="enc-menu" ref={caja}>
      <button type="button" className="btn" disabled={disabled} aria-expanded={abierto} title={title} onClick={() => setAbierto((x) => !x)}>
        {rotulo} <ChevronDown size={14} aria-hidden="true" />
      </button>
      {abierto ? (
        <div className={derecha ? 'enc-menu-l der' : 'enc-menu-l'} role="group" aria-label={label}>
          {children(() => setAbierto(false))}
        </div>
      ) : null}
    </div>
  );
}
