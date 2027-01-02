/** Traspaso a la nómina de lo matriculado antes de que el año fuera el activo (`enrollment.activateYear`). */
import { useState } from 'react';
import type { EnrollmentActivateYearResult, EnrollmentListResult } from '../../../../../backends/shared/enrollment';
import { ENROLLMENT_OPERATION_PERM } from '../../../../../backends/shared/enrollment';
import { can } from '../../lib/nav';
import { useApp, useOnce } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { nombreVisible, porActivar } from './matricula';

export function Activacion({ datos, anio, onHecho }: { datos: EnrollmentListResult; anio: number; onHecho: () => Promise<unknown> }) {
  const { user, call, run } = useApp();
  const [revision, setRevision] = useState<EnrollmentActivateYearResult | null>(null);
  const [ocupado, once] = useOnce();
  if (!can(user, ENROLLMENT_OPERATION_PERM['enrollment.activateYear']) || !datos.enrollments.some((e) => e.anio === anio && e.status === 'matriculada')) return null;
  const faltan = porActivar(datos, anio);
  const nombres = (ids: string[]) => ids.map((id) => nombreVisible(datos.students.find((s) => s.id === id))).join('; ');

  const vigentes = new Set(datos.enrollments.filter((e) => e.anio === anio && e.status === 'matriculada' && e.course_id).map((e) => e.student_id));
  const vuelven = datos.students.filter((s) => s.status === 'retirado' && vigentes.has(s.id) && !revision?.distintos.includes(s.id)).map((s) => s.id);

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
          {revision.porConfirmar.length ? (
            <p>
              Siguen en el mismo nivel y no consta qué curso hicieron en {anio - 1}: {nombres(revision.porConfirmar)}. Pasan a su curso sin anotar nada en su historial; si repiten, se confirma en Mantenimiento → Cierre y paso de curso.
            </p>
          ) : null}
          {revision.activated && vuelven.length ? <p className="alert warn">Figuran como retirados y volverán a la nómina porque tienen matrícula {anio}: {nombres(vuelven)}. Si alguno no continúa, retire o anule su matrícula antes de pasarlo.</p> : null}
          {revision.nuevosConCurso.length ? (
            <p className="alert warn">
              Entrarán como matrícula nueva de {anio}, aunque ya tenían curso: {nombres(revision.nuevosConCurso)}. Su fecha de ingreso es de {anio}. Si alguno continúa en el colegio, corrija esa fecha antes de pasarlo a la nómina: de lo contrario dejará de figurar en su curso de {anio - 1}.
            </p>
          ) : null}
          {revision.distintos.length ? <p>Su ficha no coincide con su matrícula y no se modifica aquí: {nombres(revision.distintos)}. Ábralos y use «Asignar o cambiar curso» o registre el retiro.</p> : null}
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
