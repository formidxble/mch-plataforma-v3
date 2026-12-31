/** Anotación de una clase: tres campos opcionales y los objetivos trabajados. */
import { useState } from 'react';
import { asignaturaDeTexto, idApunte, type Clave } from '../../../../lib/apuntes';
import { formatDate } from '../../../../lib/dates';
import { catalogCourseFor } from '../../../../lib/evaluaciones';
import { buscarClase, clasePlanificada, claseVacia, completar, ponerClase, type Clase } from '../../../../lib/leccionario';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { str, useApp, useTables } from '../../../../ui/context';
import { OaPicker } from '../../../material/CurriculoFields';
import { Field, Modal, Status } from '../../ui';
import { LETRERO, useApuntes, useGuardar } from '../../apuntes';
import '../../libro.css';

interface Props {
  curso: Rec;
  fecha: string;
  bloque: string;
  /** Texto del horario (desde «Mi día») o asignatura ya elegida (desde el leccionario). */
  materia?: string;
  asignatura?: string;
  onClose: () => void;
}

export function FormClase({ curso, fecha, bloque, materia, asignatura, onClose }: Props) {
  const a = useApuntes();
  const { user } = useApp();
  const title = `${str(curso.name)} · ${formatDate(fecha, true)}${bloque ? ` · ${bloque}` : ''}`;
  // Sin el catálogo no se sabe a qué asignatura corresponde el texto del horario; sin la planilla, qué hay escrito.
  const listo = a.index && (!a.cargando || a.recs.length > 0);
  const materiaId = asignatura ?? (a.index ? asignaturaDeTexto(materia ?? '', a.catalogo(curso))?.id : undefined);
  return (
    <Modal title={title} onClose={onClose}>
      {listo && materiaId ? (
        <Campos k={{ kind: 'clases', course_id: curso.id, asignatura: materiaId, periodo: fecha.slice(0, 7), author_id: user.id }} a={a} curso={curso} fecha={fecha} bloque={bloque} onClose={onClose} />
      ) : listo ? (
        <p className="muted">El bloque no indica la asignatura. Anote la clase desde el Leccionario.</p>
      ) : (
        <Status loading error={a.error} onRetry={a.refresh} />
      )}
    </Modal>
  );
}

function Campos({ k, a, curso, fecha, bloque, onClose }: { k: Clave; a: ReturnType<typeof useApuntes>; curso: Rec; fecha: string; bloque: string; onClose: () => void }) {
  const { user, toast } = useApp();
  const guardar = useGuardar();
  const planes = useTables(['unit_plannings'], { enabled: can(user, 'material.plan_edit') });
  const previa = buscarClase(a.recs.find((r) => r.id === idApunte(k)), fecha, bloque);
  const [f, setF] = useState<Clase>(previa ?? claseVacia(fecha, bloque));
  const [conOa, setConOa] = useState(f.oas.length > 0);
  const catCurso = a.index ? catalogCourseFor(a.index.cat, curso, k.asignatura) : '';
  const plan = clasePlanificada(planes.data.unit_plannings ?? [], { author_id: user.id, asignatura: k.asignatura, cursos: [catCurso, curso.id].filter(Boolean), fecha });
  const area = (label: string, campo: 'objetivo' | 'hecho' | 'pendiente', max: number, rows: number) => (
    <Field label={label}>{(id) => <textarea id={id} rows={rows} maxLength={max} value={f[campo]} onChange={(e) => setF({ ...f, [campo]: e.target.value })} />}</Field>
  );
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        guardar(k, (d) => ponerClase(d, f));
        toast('Clase anotada.', 'ok');
        onClose();
      }}
    >
      <p className="muted small">
        {a.nombre(k.asignatura)}. {LETRERO}
      </p>
      {plan ? (
        <button type="button" className="lib-btn" onClick={() => setF(completar(f, plan))}>
          Traer de mi planificación
        </button>
      ) : null}
      {area('Objetivo', 'objetivo', 500, 2)}
      {area('Qué se hizo', 'hecho', 2000, 4)}
      {area('Pendiente para la próxima', 'pendiente', 500, 2)}
      {!catCurso ? null : conOa ? (
        <OaPicker index={a.index} curso={catCurso} asignatura={k.asignatura} unidad="" value={f.oas} disabled={false} onChange={(oas) => setF({ ...f, oas: oas.slice(0, 30) })} />
      ) : (
        <button type="button" className="link" onClick={() => setConOa(true)}>
          Agregar Objetivos de Aprendizaje
        </button>
      )}
      <div className="row end">
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="submit">Guardar</button>
      </div>
    </form>
  );
}
