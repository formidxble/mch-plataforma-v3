/**
 * Memoria de la navegación: filtros que siguen puestos al volver a una pantalla, pestaña en la dirección y regreso
 * a la misma fila. Vive solo en memoria (nada queda en el equipo) y se vacía al cerrar sesión.
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { onLogout } from '../lib/vista';
import { currentPath } from './router';

const filtros = new Map<string, unknown>();

/** Como `useState`, pero el valor sigue ahí al volver a la pantalla dentro de la misma sesión. */
export function useRecordado<T>(clave: string, partida: T | (() => T)): [T, (v: T | ((antes: T) => T)) => void] {
  const inicial = () => (typeof partida === 'function' ? (partida as () => T)() : partida);
  const leer = () => (filtros.has(clave) ? (filtros.get(clave) as T) : inicial());
  const [estado, setEstado] = useState(() => ({ clave, valor: leer() }));
  const valor = estado.clave === clave ? estado.valor : leer();
  const set = useCallback(
    (v: T | ((antes: T) => T)) =>
      setEstado((e) => {
        const antes = e.clave === clave ? e.valor : filtros.has(clave) ? (filtros.get(clave) as T) : inicial();
        const nuevo = typeof v === 'function' ? (v as (a: T) => T)(antes) : v;
        filtros.set(clave, nuevo);
        return { clave, valor: nuevo };
      }),
    [clave], // eslint-disable-line react-hooks/exhaustive-deps
  );
  return [valor, set];
}

/** Deja puesto un filtro antes de abrir la pantalla que lo usa. */
export function recordar(clave: string, valor: unknown): void {
  filtros.set(clave, valor);
}

const consulta = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '');

/** Dato de la dirección (`#/cursos/crs_1a?ver=asistencia`): se puede enlazar y sobrevive al regreso. */
export function useParametro(nombre: string, inicial: string): [string, (v: string) => void] {
  const ruta = currentPath();
  const [estado, setEstado] = useState(() => ({ ruta, valor: consulta().get(nombre) ?? inicial }));
  const valor = estado.ruta === ruta ? estado.valor : (consulta().get(nombre) ?? inicial);
  useEffect(() => {
    const on = () => setEstado({ ruta: currentPath(), valor: consulta().get(nombre) ?? inicial });
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [nombre, inicial]);
  const set = useCallback(
    (v: string) => {
      const q = consulta();
      if (v === inicial) q.delete(nombre);
      else q.set(nombre, v);
      const s = q.toString();
      window.history.replaceState(window.history.state, '', `#${currentPath()}${s ? `?${s}` : ''}`);
      setEstado({ ruta: currentPath(), valor: v });
    },
    [nombre, inicial],
  );
  return [valor, set];
}

/**
 * Filtros pedidos en la dirección (`#/acuerdos?de=cursos`): se dejan puestos antes de dibujar y se quitan de ella, para que
 * al volver valga lo último que la persona eligió. Va antes de los `useRecordado` que cambia. Devuelve lo pedido.
 */
export function usePedido(poner: (q: URLSearchParams) => void): URLSearchParams {
  const [q] = useState(() => {
    const pedido = consulta();
    if ([...pedido].length) poner(pedido);
    return pedido;
  });
  useEffect(() => {
    if ([...q].length) window.history.replaceState(window.history.state, '', `#${currentPath()}`);
  }, [q]);
  return q;
}

interface Entrada {
  ruta: string;
  scroll: number;
  /** Enlace o botón con que se salió: al volver recibe el foco. */
  salida: string;
}

/** Historial propio: una entrada por página visitada, con la posición en que quedó. */
const entradas = new Map<number, Entrada>();
let actual = 0;
let siguiente = 1;
let origen: number | null = null;
let ultimoClic = { en: 0, contenido: false, marca: '' };
const avisar = new Set<() => void>();
let version = 0;

onLogout(() => {
  filtros.clear();
  entradas.clear();
  origen = null;
  version++;
  for (const f of avisar) f();
});

const marcaDe = (el: Element | null): string => {
  const a = el?.closest('a[href], [data-volver]');
  if (!a) return '';
  const v = a.getAttribute('data-volver');
  return v ? `[data-volver="${CSS.escape(v)}"]` : `a[href="${CSS.escape(a.getAttribute('href') ?? '')}"]`;
};

/** Espera a que la lista esté pintada antes de ir a la posición guardada. */
function reponer(e: Entrada): void {
  const limite = Date.now() + 2500;
  const paso = () => {
    if (currentPath() !== e.ruta) return;
    const alto = document.documentElement.scrollHeight - window.innerHeight;
    const el = e.salida ? document.querySelector<HTMLElement>(`#contenido ${e.salida}`) : null;
    if (el) for (let d = el.parentElement?.closest('details:not([open])'); d; d = d.parentElement?.closest('details:not([open])')) (d as HTMLDetailsElement).open = true;
    if ((alto < e.scroll - 4 || (e.salida && !el)) && Date.now() < limite) return void setTimeout(paso, 60);
    window.scrollTo(0, Math.min(e.scroll, Math.max(0, alto)));
    el?.focus({ preventScroll: true });
  };
  setTimeout(paso, 0);
}

/** Se monta una vez en el armazón. */
export function useHistorial(): void {
  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    const st = window.history.state as { mch?: number } | null;
    actual = st?.mch ?? siguiente++;
    siguiente = Math.max(siguiente, actual + 1);
    if (st?.mch === undefined) window.history.replaceState({ ...(st ?? {}), mch: actual }, '');
    let ruta = currentPath();
    let scroll = window.scrollY;
    const alDesplazar = () => {
      if (currentPath() === ruta) scroll = window.scrollY;
    };
    const alPulsar = (ev: MouseEvent) => {
      const t = ev.target instanceof Element ? ev.target : null;
      ultimoClic = { en: Date.now(), contenido: !!t?.closest('#contenido, dialog') && !t.closest('[role="tablist"], .vistas'), marca: marcaDe(t) };
      scroll = window.scrollY;
    };
    const alCambiar = () => {
      const nueva = currentPath();
      const s = window.history.state as { mch?: number } | null;
      const vuelve = s?.mch;
      if (nueva === ruta && vuelve === actual) return;
      const reciente = Date.now() - ultimoClic.en < 1500;
      entradas.set(actual, { ruta, scroll, salida: reciente ? ultimoClic.marca : (entradas.get(actual)?.salida ?? '') });
      const anterior = actual;
      const cambia = nueva !== ruta;
      ruta = nueva;
      if (vuelve !== undefined) {
        actual = vuelve;
        origen = null;
        const e = entradas.get(vuelve);
        if (e && e.ruta === nueva) reponer(e);
      } else {
        actual = siguiente++;
        window.history.replaceState({ ...(s ?? {}), mch: actual }, '');
        origen = cambia && reciente && ultimoClic.contenido ? anterior : null;
        if (cambia) window.scrollTo(0, 0);
      }
      scroll = window.scrollY;
      version++;
      for (const f of avisar) f();
    };
    window.addEventListener('scroll', alDesplazar, { passive: true });
    document.addEventListener('click', alPulsar, true);
    window.addEventListener('hashchange', alCambiar);
    return () => {
      window.removeEventListener('scroll', alDesplazar);
      document.removeEventListener('click', alPulsar, true);
      window.removeEventListener('hashchange', alCambiar);
    };
  }, []);
}

/** Página desde la que se llegó pulsando algo de su contenido; vacío si se entró por el menú. */
export function useOrigen(): string {
  useSyncExternalStore(
    (f) => (avisar.add(f), () => avisar.delete(f)),
    () => version,
  );
  return origen === null ? '' : (entradas.get(origen)?.ruta ?? '');
}
