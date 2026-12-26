import { describe, expect, it } from 'vitest';
import { isChunkError, shouldAutoReload } from '../../apps/web/src/ui/ErrorBoundary';

describe('red de seguridad de la interfaz', () => {
  it('reconoce los avisos de cada navegador cuando falta un módulo de una versión anterior', () => {
    expect(isChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/Libro-abc.js'))).toBe(true);
    expect(isChunkError(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(isChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkError(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false);
  });

  it('recarga sola una vez y no entra en un ciclo', () => {
    const m = new Map<string, string>();
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(shouldAutoReload(storage, 1_000_000)).toBe(true);
    expect(shouldAutoReload(storage, 1_010_000)).toBe(false);
    expect(shouldAutoReload(storage, 1_100_000)).toBe(true);
  });
});
