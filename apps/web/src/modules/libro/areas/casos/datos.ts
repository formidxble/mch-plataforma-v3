/** Datos del área Casos. Un caso de un año cerrado se consulta en el libro de ese año, sin editarlo. */
import { useCallback, useMemo, useRef } from 'react';
import { todayIso } from '../../../../lib/dates';
import { anioDe, cabe, datosDe, reglasCasos, toCaso, type Caso } from '../../../../lib/libroCasos';
import { faltasDe } from '../../../../lib/libroConfig';
import { useApp, useTables } from '../../../../ui/context';
import { useBase } from '../cartas/comun';

/** Primer año con casos en la plataforma. */
const DESDE = 2027;

export function useCasos() {
  const { user, info } = useApp();
  const base = useBase();
  const v = useTables(['variables']);
  const actual = useTables(['cases']);
  const previo = info.activeYear - 1;
  const antes = useTables(['cases'], { year: previo, enabled: previo >= DESDE });
  // Explícito: ser administrador no basta (igual que el servidor).
  const gestiona = user.perms.includes('libro.protocolos');
  const casos = useMemo(() => (actual.data.cases ?? []).map(toCaso).sort((a, b) => b.id.localeCompare(a.id)), [actual.data.cases]);
  const anteriores = useMemo(() => (antes.data.cases ?? []).map(toCaso), [antes.data.cases]);
  const reglas = useMemo(() => reglasCasos(base.config, v.data.variables ?? [], Number(todayIso().slice(0, 4))), [base.config, v.data.variables]);
  const faltas = useMemo(() => faltasDe(base.config), [base.config]);
  return { base, casos, anteriores, reglas, faltas, gestiona, loading: actual.loading || base.loading, error: actual.error ?? base.error, refresh: () => void Promise.all([actual.refresh(), base.refresh()]) };
}
export type DatosCasos = ReturnType<typeof useCasos>;

export type Cambiar = (cambio: (c: Caso) => Caso, ok: string) => Promise<boolean>;

/**
 * Aplica el cambio sobre la versión vigente, para no pisar lo que otra persona guardó en otra parte del caso. Los cambios
 * van en fila: dos seguidos de la misma persona partirían de la misma versión y el segundo se rechazaría.
 */
export function useCambiar(id: string): Cambiar {
  const { sync, run, toast, info } = useApp();
  const fila = useRef<Promise<unknown>>(Promise.resolve());
  const aplicar = useCallback<Cambiar>(
    async (cambio, ok) => {
      const rec = sync.get('cases', id);
      if (!rec || anioDe(id) !== info.activeYear) return false;
      const c = cambio(toCaso(rec));
      if (!cabe(c)) {
        toast('El caso quedó demasiado largo para guardarse. Acorte los textos o súbalos como archivo.', 'error');
        return false;
      }
      return !!(await run(() => sync.mutate([{ table: 'cases', op: 'upsert', id, expectedRev: rec.rev, data: datosDe(c) }]), ok));
    },
    [sync, run, toast, info.activeYear, id],
  );
  return useCallback(
    (cambio, ok) => {
      const turno = fila.current.then(() => aplicar(cambio, ok));
      fila.current = turno.catch(() => {});
      return turno;
    },
    [aplicar],
  );
}
