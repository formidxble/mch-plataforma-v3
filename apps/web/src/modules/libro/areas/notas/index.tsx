/** Área «Mis notas»: planilla de apoyo del docente, por curso, asignatura y semestre. */
import { Page } from '../../ui';
import { Notas } from './Notas';

export default function Area() {
  return (
    <Page title="Mis notas" subtitle="Planilla de apoyo por curso, asignatura y semestre">
      <Notas />
    </Page>
  );
}
