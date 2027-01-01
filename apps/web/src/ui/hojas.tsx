/** Impresión de una o varias hojas armadas aparte de lo que se ve en pantalla. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import './hojas.css';

/**
 * Impresión de una o varias hojas: se arman fuera de pantalla (`hojas`) y se llama a `window.print()`.
 * Devuelve el contenido a insertar y la función que imprime.
 */
export function usePrintSheets<T>(render: (item: T) => ReactNode): [ReactNode, (items: T[]) => void] {
  const [items, setItems] = useState<T[] | null>(null);
  useEffect(() => {
    if (!items) return;
    const done = () => setItems(null);
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => {
      window.print();
      // Algunos navegadores no emiten `afterprint` en pruebas automatizadas.
      setTimeout(done, 500);
    }, 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [items]);
  const node = useMemo(
    () =>
      items ? (
        <div className="hojas">
          {items.map((it, i) => (
            <div key={i} className="hoja">
              {render(it)}
            </div>
          ))}
        </div>
      ) : null,
    [items, render],
  );
  return [node, setItems];
}
