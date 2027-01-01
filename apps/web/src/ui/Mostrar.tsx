/** Botón «Mostrar» del encabezado: abre las opciones que cambian qué se lista, sin ocupar una fila de la página. */
import { ChevronDown, Eye } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface OpcionMostrar {
  id: string;
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}

export function Mostrar({ opciones }: { opciones: OpcionMostrar[] }) {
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
  const activas = opciones.filter((o) => o.on);
  return (
    <div className="enc-menu" ref={caja}>
      <button type="button" className="btn" aria-expanded={abierto} title={activas.length ? activas.map((o) => o.label).join(', ') : undefined} onClick={() => setAbierto((x) => !x)}>
        <Eye size={15} aria-hidden="true" /> Mostrar{activas.length ? ` (${activas.length})` : ''} <ChevronDown size={14} aria-hidden="true" />
      </button>
      {abierto ? (
        <div className="enc-menu-l" role="group" aria-label="Mostrar">
          {opciones.map((o) => (
            <label key={o.id} className="check">
              <input type="checkbox" checked={o.on} onChange={(e) => o.onChange(e.target.checked)} /> {o.label}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}
