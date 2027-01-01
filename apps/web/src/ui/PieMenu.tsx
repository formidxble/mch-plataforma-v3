/**
 * Avisos que acompañan a la pantalla sin ocupar su espacio: se leen al pie del menú lateral, justo sobre el nombre de la
 * persona. Cada página los declara con `EnPieMenu` y desaparecen con ella. En el celular quedan dentro del menú, cuyo
 * botón muestra un punto (`shell.css`).
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

let hueco: HTMLElement | null = null;
const oyentes = new Set<() => void>();
const ponerHueco = (e: HTMLElement | null) => {
  hueco = e;
  for (const f of oyentes) f();
};

export function PieMenu() {
  return <div className="side-avisos" ref={ponerHueco} />;
}

export function EnPieMenu({ children }: { children: ReactNode }) {
  const destino = useSyncExternalStore(
    (f) => (oyentes.add(f), () => oyentes.delete(f)),
    () => hueco,
  );
  return destino ? createPortal(children, destino) : null;
}
