import { afterEach, describe, expect, it, vi } from 'vitest';
import { gasProps } from '../../backends/shared/gas_adapters';
import { CLOSE_LOCK_PROP, closingInProgress } from '../../backends/shared/school_year';

describe('gasProps · una lectura por ejecución', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('agrupa las lecturas y `refresh` muestra lo que marcó otra ejecución', () => {
    const stored: Record<string, string> = { ACTIVE_YEAR: '2026' };
    let reads = 0;
    vi.stubGlobal('PropertiesService', {
      getScriptProperties: () => ({
        getProperties: () => (reads++, { ...stored }),
        getProperty: (k: string) => stored[k] ?? null,
        setProperty: (k: string, v: string) => void (stored[k] = v),
      }),
    });
    const props = gasProps();
    expect([props.get('ACTIVE_YEAR'), props.get('NO_EXISTE'), props.get('toString')]).toEqual(['2026', null, null]);
    expect(reads).toBe(1);
    props.set('PROPIA', '1');
    expect(props.get('PROPIA')).toBe('1');
    // Otra ejecución empieza el cierre mientras esta esperaba el lock.
    stored[CLOSE_LOCK_PROP] = '2026|1000';
    props.refresh!();
    expect(closingInProgress(props, 2000)).toEqual({ year: 2026, startedAt: 1000 });
    expect(reads).toBe(2);
  });
});
