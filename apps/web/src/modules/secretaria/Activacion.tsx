/** Traspaso a la nómina de lo matriculado antes de que el año fuera el activo (`enrollment.activateYear`). */
import { useState } from 'react';
import type { EnrollmentActivateYearResult, EnrollmentListResult } from '../../../../../backends/shared/enrollment';
import { ENROLLMENT_OPERATION_PERM } from '../../../../../backends/shared/enrollment';
import { can } from '../../lib/nav';
import { useApp, useOnce } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { porActivar } from './matricula';

export function Activacion({ datos, anio, onHecho }: { datos: EnrollmentListResult; anio: number; onHecho: () => Promise<unknown> }) {
  const { user, call, run } = useApp();
  const [revision, setRevision] = useState<EnrollmentActivateYearResult | null>(null);
  const [ocupado, once] = useOnce();
  if (!can(user, ENROLLMENT_OPERATION_PERM['enrollment.activateYear']) || !datos.enrollments.some((e) => e.anio === anio && e.status === 'matriculada')) return null;
  const faltan = porActivar(datos, anio);

  const revisar = () =>
    once(async () => {
      const r = await run(() => call<EnrollmentActivateYearResult>('API_CORE', 'enrollment.activateYear', { anio, dryRun: true }));
      if (r) setRevision(r);
    });
  const activar = () =>
    once(async () => {
      const r = await run(() => call<EnrollmentActivateYearResult>('API_CORE', 'enrollment.activateYear', { anio }), 'Nómina al día.');
      if (!r) return;
      setRevision(null);
      await onHecho();
    });

  return (
    <div className={`${faltan ? 'alert warn' : 'sec-acciones'} no-print`}>
      {faltan ? (
        <>
          <strong>{faltan === 1 ? '1 estudiante matriculado' : `${faltan} estudiantes matriculados`}</strong> con curso {anio} todavía no {faltan === 1 ? 'figura' : 'figuran'} en la nómina de ese curso.{' '}
        </>
      ) : null}
      <button type="button" className="ghost small" disabled={ocupado} onClick={() => void revisar()}>
        Revisar nómina {anio}
      </button>
      {revision ? (
        <Modal title={`Nómina ${anio}`} onClose={() => setRevision(null)}>
          <ul>
            <li>{revision.activated} por pasar a su curso {anio}</li>
            <li>{revision.alreadyActive} ya están al día</li>
            <li>{revision.skipped} no se consideran (sin formalizar, sin letra, retiradas o anuladas)</li>
          </ul>
          {revision.activated ? <p>Cada estudiante pasa al curso de su matrícula {anio} y el anterior queda en su historial. Se puede repetir sin duplicar.</p> : <p>No hay nada que pasar.</p>}
          <div className="row end wrap">
            <button type="button" className="ghost" onClick={() => setRevision(null)}>
              Cerrar
            </button>
            {revision.activated ? (
              <button type="button" disabled={ocupado} onClick={() => void activar()}>
                {ocupado ? 'Pasando…' : `Pasar a la nómina (${revision.activated})`}
              </button>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
