/** Pestaña «Mis notas» de la ficha del curso. */
import type { Rec } from '../../../../lib/sync';
import { Notas } from './Notas';

export default function PestanaCurso({ course }: { course: Rec; students: Rec[] }) {
  return <Notas key={course.id} cursoFijo={course.id} />;
}
