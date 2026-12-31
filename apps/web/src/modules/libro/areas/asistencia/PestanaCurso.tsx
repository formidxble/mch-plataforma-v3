/** Asistencia en la ficha del curso: la misma planilla mensual del área, con el curso puesto. */
import { Status } from '../../ui';
import { useDatos } from './comun';
import { Planilla } from './Planilla';

export default function PestanaCurso({ courseId }: { courseId: string }) {
  const d = useDatos();
  return (
    <>
      <Status loading={d.loading} error={d.error} onRetry={() => void d.refresh()} />
      <Planilla key={courseId} d={d} fijo={courseId} />
    </>
  );
}
