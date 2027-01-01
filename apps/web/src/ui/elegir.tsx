/**
 * Controles para elegir qué se mira. Toda opción que cambia lo que muestra la pantalla es una pestaña, también cuando
 * son los mismos datos con otra forma (Lista / Calendario). Filtrar no es cambiar de vista: para eso, `Pildoras`.
 */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import './elegir.css';

export interface Opcion<T extends string = string> {
  id: T;
  label: ReactNode;
  /** Se escribe «Nombre (n)». Sin definir mientras carga o cuando no informa nada. */
  n?: number | undefined;
  icon?: ReactNode;
  title?: string | undefined;
}

interface Elegir<T extends string> {
  /** Nombre del grupo para lectores de pantalla. */
  label: string;
  opciones: readonly Opcion<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string | undefined;
}

/** Deja a la vista la opción activa cuando la fila se desliza (celular), sin mover la página. */
export function useActivaALaVista<E extends HTMLElement>(valor: string) {
  const fila = useRef<E>(null);
  useEffect(() => {
    const f = fila.current;
    const a = f?.querySelector<HTMLElement>('[aria-selected="true"], [aria-pressed="true"], [aria-current="page"]');
    if (!f || !a || f.scrollWidth <= f.clientWidth) return;
    f.scrollLeft += a.getBoundingClientRect().left - f.getBoundingClientRect().left - (f.clientWidth - a.offsetWidth) / 2;
  }, [valor]);
  return fila;
}

/** Flechas, Inicio y Fin mueven el foco entre las opciones de la fila; Enter o Espacio abre. */
export function moverFoco(e: KeyboardEvent<HTMLElement>): void {
  const paso = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[e.key];
  if (paso === undefined || !(e.target instanceof HTMLElement) || e.target.getAttribute('role') !== 'tab') return;
  const l = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const i = l.indexOf(e.target);
  e.preventDefault();
  l[Math.abs(paso) === 1 ? (i + paso + l.length) % l.length : paso > 0 ? l.length - 1 : 0]?.focus();
}

/** Pestañas. `menor`: segunda fila de una página que ya tiene pestañas. `children`: lo que va al final de la fila («Más»). */
export function Pestanas<T extends string>({ label, opciones, value, onChange, className, menor, children }: Elegir<T> & { menor?: boolean; children?: ReactNode }) {
  const fila = useActivaALaVista<HTMLDivElement>(value);
  const activa = opciones.some((o) => o.id === value) ? value : opciones[0]?.id;
  return (
    <div ref={fila} className={`pestanas${menor ? ' menor' : ''}${children ? ' con-mas' : ''} no-print ${className ?? ''}`} role="tablist" aria-label={label} onKeyDown={moverFoco}>
      {opciones.map((o) => (
        <button key={o.id} type="button" role="tab" title={o.title} aria-selected={o.id === value} tabIndex={o.id === activa ? 0 : -1} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.icon}
          {o.label}
          {o.n === undefined ? null : ` (${o.n})`}
        </button>
      ))}
      {children}
    </div>
  );
}

/** Filtro de una opción entre pocas. La que no tiene resultados se atenúa, pero no desaparece. */
export function Pildoras<T extends string>({ label, opciones, value, onChange, className }: Elegir<T>) {
  const fila = useActivaALaVista<HTMLDivElement>(value);
  return (
    <div ref={fila} className={`pildoras no-print ${className ?? ''}`} role="group" aria-label={label}>
      {opciones.map((o) => (
        <button key={o.id} type="button" title={o.title} aria-pressed={o.id === value} className={`${o.id === value ? 'on' : ''}${o.n === 0 ? ' cero' : ''}`} onClick={() => onChange(o.id)}>
          {o.icon}
          {o.label}
          {o.n === undefined ? null : ` (${o.n})`}
        </button>
      ))}
    </div>
  );
}
