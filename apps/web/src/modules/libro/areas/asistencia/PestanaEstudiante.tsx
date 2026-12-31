/** Asistencia en la ficha del estudiante: su porcentaje y su fila en la planilla mensual del área. */
import { useMemo } from 'react';
import type { Rec } from '../../../../lib/sync';
import { DetalleEstudiante } from './Panel';
import { str } from '../../../../ui/context';
import { useDatos } from './comun';
import { Planilla } from './Planilla';

export default function PestanaEstudiante({ student }: { student: Rec }) {
  const d = useDatos();
  const registros = useMemo(() => d.asistencia.filter((r) => r.student_id === student.id), [d.asistencia, student.id]);
  return (
    <>
      <DetalleEstudiante registros={registros} anio={d.anio} meses={d.meses} cerrado={d.cerrado} />
      <Planilla key={student.id} d={d} fijo={str(student.course_id)} estudiante={student} />
    </>
  );
}
