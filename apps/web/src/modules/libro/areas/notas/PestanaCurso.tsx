/** Pestaña «Mis apuntes» de la ficha del curso: notas y leccionario propios, con la misma asignatura elegida. */
import type { Rec } from '../../../../lib/sync';
import { useRecordado } from '../../../../ui/recordar';
import { Leccionario } from '../leccionario';
import { Notas } from './Notas';
import { Pestanas } from '../../../../ui/elegir';

export default function PestanaCurso({ course }: { course: Rec; students: Rec[] }) {
  const [ver, setVer] = useRecordado<'notas' | 'leccionario'>('libro/apuntes.ver', 'notas');
  return (
    <>
      <Pestanas menor label="Mis apuntes" opciones={[{ id: 'notas', label: 'Notas' }, { id: 'leccionario', label: 'Leccionario' }]} value={ver} onChange={setVer} />
      {ver === 'notas' ? <Notas key={course.id} cursoFijo={course.id} /> : <Leccionario key={course.id} cursoFijo={course.id} />}
    </>
  );
}
