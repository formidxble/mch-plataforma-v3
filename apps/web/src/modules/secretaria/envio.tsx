/** Envío de `enrollment.save`: un solo envío a la vez, `requestId` estable y explicación de cada fallo. */
import { useState } from 'react';
import type { EnrollmentResult } from '../../../../../backends/shared/enrollment';
import { ApiError, friendlyError } from '../../lib/api';
import { useApp, useOnce } from '../../ui/context';
import type { GestorEnvio, SolicitudSinId } from './matricula';

export function useEnvio(gestor: GestorEnvio) {
  const { api, toast } = useApp();
  const [ocupado, once] = useOnce();
  const [fallo, setFallo] = useState<ApiError | null>(null);

  const enviar = (solicitud: SolicitudSinId, ok: string, exito: (r: EnrollmentResult) => unknown) =>
    once(async () => {
      setFallo(null);
      let resultado: EnrollmentResult;
      try {
        const requestId = gestor.idPara(solicitud);
        resultado = (await api.call<EnrollmentResult>('API_CORE', 'enrollment.save', { ...solicitud, requestId })).data;
      } catch (err) {
        setFallo(err instanceof ApiError ? err : new ApiError('INTERNAL_ERROR', 'Ocurrió un error inesperado.'));
        return;
      }
      gestor.confirmar();
      toast(ok, 'ok');
      await exito(resultado);
    });

  return { enviar, ocupado, fallo, limpiar: () => setFallo(null) };
}

export function Fallo({ fallo, onRecargar }: { fallo: ApiError | null; onRecargar?: () => void }) {
  if (!fallo) return null;
  const conflicto = fallo.code === 'CONFLICT';
  return (
    <div className="alert error no-print" role="alert">
      {conflicto ? <strong>No se guardó: el registro cambió o choca con otro. </strong> : null}
      {/* El texto genérico de conflicto dice que los datos ya se actualizaron, y aquí se recargan a pedido. */}
      {conflicto ? fallo.message : friendlyError(fallo)}
      {fallo.code === 'UPSTREAM_ERROR' ? ' Puede volver a enviar: si el primer intento llegó, no se duplicará.' : null}
      {conflicto && onRecargar ? (
        <div className="row end wrap">
          <button type="button" className="ghost" onClick={onRecargar}>
            Recargar estado del servidor y comparar
          </button>
        </div>
      ) : null}
    </div>
  );
}
