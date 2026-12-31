/** Pestaña «Mis apuntes» de la ficha del curso: notas y leccionario propios, con la misma asignatura elegida. */
import type { Rec } from '../../../../lib/sync';
import { useRecordado } from '../../../../ui/recordar';
import { Leccionario } from '../leccionario';
import { Notas } from './Notas';

export default function PestanaCurso({ course }: { course: Rec; students: Rec[] }) {
  const [ver, setVer] = useRecordado<'notas' | 'leccionario'>('libro/apuntes.ver', 'notas');
  return (
    <>
      <div className="lib-seg no-print" role="group" aria-label="Mis apuntes">
        {(['notas', 'leccionario'] as const).map((x) => (
          <button key={x} type="button" aria-pressed={ver === x} className={ver === x ? 'on' : ''} onClick={() => setVer(x)}>
            {x === 'notas' ? 'Notas' : 'Leccionario'}
          </button>
        ))}
      </div>
      {ver === 'notas' ? <Notas key={course.id} cursoFijo={course.id} /> : <Leccionario key={course.id} cursoFijo={course.id} />}
    </>
  );
}
