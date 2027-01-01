/** Botón «Mostrar» del encabezado: abre las opciones que cambian qué se lista, sin ocupar una fila de la página. */
import { Eye } from 'lucide-react';
import { MenuEnc } from './MenuEnc';

export interface OpcionMostrar {
  id: string;
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}

export function Mostrar({ opciones }: { opciones: OpcionMostrar[] }) {
  const activas = opciones.filter((o) => o.on);
  return (
    <MenuEnc
      label="Mostrar"
      title={activas.length ? activas.map((o) => o.label).join(', ') : undefined}
      rotulo={
        <>
          <Eye size={15} aria-hidden="true" /> Mostrar{activas.length ? ` (${activas.length})` : ''}
        </>
      }
    >
      {() =>
        opciones.map((o) => (
          <label key={o.id} className="check">
            <input type="checkbox" checked={o.on} onChange={(e) => o.onChange(e.target.checked)} /> {o.label}
          </label>
        ))
      }
    </MenuEnc>
  );
}
