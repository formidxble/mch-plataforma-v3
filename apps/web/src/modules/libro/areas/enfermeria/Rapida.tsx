/** Ficha de atención en el acceso rápido de Enfermería (`/registro/enfermeria` y el inicio de quien solo registra). */
import { areasDe, TIPO } from '../../../../lib/libroRegistro';
import { useApp } from '../../../../ui/context';
import { useDatosEnf } from './comun';
import { FormAtencion } from './FormAtencion';

export default function Rapida() {
  const { user } = useApp();
  const d = useDatosEnf();
  return <FormAtencion d={d} area={areasDe(user, TIPO.enfermeria)[0] ?? ''} />;
}
