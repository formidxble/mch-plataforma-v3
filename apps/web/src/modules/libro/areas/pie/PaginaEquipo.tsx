/** Planes de un solo equipo (Convivencia o UTP), con el botón para crear uno. */
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { tiposDeEquipo, type EquipoPlan } from '../../../../lib/libroPlanes';
import { str, useApp } from '../../../../ui/context';
import { Modal, Page } from '../../../../ui/kit';
import { ElegirEstudiantes, SelectCurso } from '../cartas/comun';
import { usePlanes } from './comun';
import { ListaPlanes } from './ListaPlanes';

export function PaginaEquipo({ titulo, equipo }: { titulo: string; equipo: EquipoPlan }) {
  const { user } = useApp();
  const { base, plans, abrir, estado, editor } = usePlanes();
  const [eligiendo, setEligiendo] = useState(false);
  const deEstudiante = tiposDeEquipo(user, 'student', equipo).length > 0;
  const deCurso = tiposDeEquipo(user, 'course', equipo).length > 0;
  const crear = (scope: 'student' | 'course', id: string, courseId: string) => {
    setEligiendo(false);
    abrir({ plan: null, titular: { scope, id, courseId, equipo } });
  };
  return (
    <Page
      title={titulo}
      actions={
        deEstudiante || deCurso ? (
          <button type="button" className="btn" onClick={() => setEligiendo(true)}>
            <Plus size={15} aria-hidden="true" /> Nuevo plan
          </button>
        ) : null
      }
    >
      {estado}
      <ListaPlanes base={base} plans={plans} abrir={abrir} equipo={equipo} />
      {eligiendo ? (
        <Modal title="¿Para quién es el plan?" onClose={() => setEligiendo(false)}>
          {deEstudiante ? (
            <>
              <strong className="small">Un estudiante</strong>
              <ElegirEstudiantes base={base} ids={[]} label="Estudiante del plan" onChange={([id]) => id && crear('student', id, str(base.studentById.get(id)?.course_id))} />
            </>
          ) : null}
          {deCurso ? (
            <div style={{ marginTop: deEstudiante ? 14 : 0 }}>
              <strong className="small">Un curso completo</strong>
              <div>
                <SelectCurso courses={base.courses} value="" todos="Elija un curso" onChange={(id) => id && crear('course', id, id)} />
              </div>
            </div>
          ) : null}
        </Modal>
      ) : null}
      {editor}
    </Page>
  );
}
