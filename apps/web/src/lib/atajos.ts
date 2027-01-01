/** Direcciones de pantallas que se unieron a otra: los enlaces guardados abren la vista que corresponde. */
const ATAJOS: Record<string, string> = {
  '/inicio-docente': '/hoy',
  '/coberturas': '/hoy',
  '/parte-diario': '/hoy',
  '/pme': '/plan-utp',
  '/licencias': '/permisos-adm?tipo=licencias',
  '/revision-datos': '/datos?ver=revisar',
  '/preparar-anio': '/datos?ver=anio',
  '/personal': '/datos?ver=funcionarios',
  '/sin-clases': '/mantenimiento/cursos?abrir=sin-clases',
  '/registro': '/libro',
  '/registro/asistencia': '/libro/asistencia/planilla',
  '/libro/pie/planes': '/libro/planes/revision',
  '/libro/cartas': '/libro/entrevistas/cartas',
  '/libro/cartas/generar': '/libro/entrevistas/cartas/generar',
  '/libro/cartas/actas': '/libro/entrevistas/cartas',
  '/libro/cartas/certificados': '/libro/informes/certificados',
  '/libro/asistencia/control': '/control-asistencia',
  '/registro/enfermeria': '/libro/enfermeria',
  '/libro/entrevistas/acuerdos': '/acuerdos',
  '/libro/entrevistas/firmadas': '/libro/entrevistas/registro?copia=sin',
  '/libro/traspaso/config': '/libro/configuracion/traspaso',
  '/libro/traspaso/plazo': '/libro/configuracion/traspaso',
};

/** Dirección vigente de `hash` (sin `#`), con los datos que traía; `null` si ya lo es. */
export function atajo(hash: string): string | null {
  const [ruta = '', consulta = ''] = hash.split('?');
  const seguro = /^\/registro\/enfermeria\/seguro\/(.+)$/.exec(ruta)?.[1];
  const destino = seguro ? `/libro/enfermeria/seguro/${seguro}` : ATAJOS[ruta];
  if (!destino) return null;
  const [base = '', propia = ''] = destino.split('?');
  const q = new URLSearchParams(propia);
  for (const [k, v] of new URLSearchParams(consulta)) q.set(k, v);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}
