/**
 * Red de seguridad de la interfaz: si una sección no se puede cargar (p. ej. se publicó una versión nueva con la
 * pestaña abierta) o falla al dibujarse, muestra un aviso con «Recargar» en vez de una pantalla en blanco.
 */
import { Component, type ReactNode } from 'react';

const RELOAD_KEY = 'mch:recarga-version';
const RELOAD_GAP_MS = 60_000;

/** Los módulos de una versión anterior ya no existen en el servidor: el navegador lo informa de distintas formas. */
export function isChunkError(err: unknown): boolean {
  return /dynamically imported module|Importing a module script failed|Unable to preload|ChunkLoadError|error loading dynamically/i.test(err instanceof Error ? `${err.name} ${err.message}` : String(err));
}

/** Una sola recarga automática por minuto: si el problema sigue, queda el aviso con el botón. */
export function shouldAutoReload(storage: Pick<Storage, 'getItem' | 'setItem'>, now: number): boolean {
  try {
    if (now - Number(storage.getItem(RELOAD_KEY) ?? 0) < RELOAD_GAP_MS) return false;
    storage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

interface Props {
  children: ReactNode;
  /** Al cambiar (p. ej. la ruta) se vuelve a intentar. */
  resetKey?: string;
}

export class ErrorBoundary extends Component<Props, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error('Error desconocido') };
  }

  override componentDidCatch(error: unknown) {
    if (isChunkError(error) && navigator.onLine !== false && shouldAutoReload(window.sessionStorage, Date.now())) window.location.reload();
  }

  override componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  override render() {
    if (!this.state.error) return this.props.children;
    const chunk = isChunkError(this.state.error);
    return (
      <section className="page" role="alert">
        <h1>No se pudo abrir esta sección</h1>
        <p className="muted">{chunk ? 'Hay una versión nueva de la plataforma o se cortó la conexión. Recargue la página para continuar.' : 'Ocurrió un error inesperado. Recargue la página; si se repite, avise a UTP.'}</p>
        <button onClick={() => window.location.reload()}>Recargar</button>
      </section>
    );
  }
}
