/** «Informe al hogar» en las fichas de Prekínder y Kínder, donde reemplaza al informe de notas. */
import type { Rec } from '../../../../lib/sync';
import { str } from '../../../../ui/context';
import { InformeHogar } from '.';

export default function PestanaCurso({ course }: { course: Rec; students: Rec[] }) {
  return <InformeHogar key={course.id} cursoFijo={course.id} />;
}

export function PestanaEstudiante({ student }: { student: Rec }) {
  return <InformeHogar key={student.id} cursoFijo={str(student.course_id)} estudiante={student.id} />;
}
