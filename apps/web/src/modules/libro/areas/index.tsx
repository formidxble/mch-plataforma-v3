/**
 * Registro de áreas del Libro (funciones de la Trayectoria anterior). Cada área se carga solo al abrirla.
 * - Ruta `/libro/<área>[/…]` → componente por defecto de `./<área>/index.tsx` (recibe la ruta completa).
 * - Pestañas que un área agrega a la ficha del curso o del estudiante: una línea por pestaña.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { can, veApuntes } from '../../../lib/nav';
import type { SessionUser } from '../../../lib/session';
import type { Rec } from '../../../lib/sync';

type Area = LazyExoticComponent<ComponentType<{ path: string }>>;

const AREAS: Record<string, Area> = {
  'notas': lazy(() => import('./notas')),
  'leccionario': lazy(() => import('./leccionario')),
  'entrevistas': lazy(() => import('./entrevistas')),
  'asistencia': lazy(() => import('./asistencia')),
  'enfermeria': lazy(() => import('./enfermeria')),
  'casos': lazy(() => import('./casos')),
  'cartas': lazy(() => import('./cartas')),
  'pie': lazy(() => import('./pie')),
  'traspaso': lazy(() => import('./traspaso')),
  'retiros': lazy(() => import('./retiros')),
  'salidas': lazy(() => import('./salidas')),
  'talleres': lazy(() => import('./talleres')),
  'avisos': lazy(() => import('./avisos')),
  'informe-hogar': lazy(() => import('./informe-hogar')),
  'riesgos': lazy(() => import('./riesgos')),
  'resultados': lazy(() => import('./resultados')),
  'reuniones': lazy(() => import('./reuniones')),
  'consejo': lazy(() => import('./consejo')),
  'sin-reportes': lazy(() => import('./sin-reportes')),
  'informes': lazy(() => import('./informes')),
  'mis-acciones': lazy(() => import('./mis-acciones')),
  'cargas': lazy(() => import('./cargas')),
  'configuracion': lazy(() => import('./configuracion')),
};

export const areaDe = (path: string): Area | undefined => (path.startsWith('/libro/') ? AREAS[path.split('/')[2] ?? ''] : undefined);

export interface Pestana<P> {
  id: string;
  label: string;
  visible: (u: SessionUser, year: number) => boolean;
  Component: LazyExoticComponent<ComponentType<P>>;
}

export const PESTANAS_CURSO: Pestana<{ course: Rec; students: Rec[] }>[] = [
  { id: 'notas', label: 'Mis notas', visible: veApuntes, Component: lazy(() => import('./notas/PestanaCurso')) },
  { id: 'plano', label: 'Plano de sala', visible: veApuntes, Component: lazy(() => import('./plano/PlanoSala')) },
  { id: 'entrevistas', label: 'Entrevistas', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./entrevistas/Jefes')) },
  { id: 'planes', label: 'Planes', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./pie/PlanesCurso')) },
  { id: 'traspaso', label: 'Traspaso', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./traspaso/PestanaTraspaso')) },
  { id: 'riesgos', label: 'Riesgos', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./riesgos/PestanaRiesgos')) },
  { id: 'resultados', label: 'Resultados', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./resultados/pestanas').then((m) => ({ default: m.ResultadosCurso }))) },
];

export const PESTANAS_ESTUDIANTE: Pestana<{ student: Rec }>[] = [
  { id: 'entrevistas', label: 'Entrevistas', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./entrevistas/Ficha')) },
  { id: 'tramites', label: 'Retiros y certificados', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./PestanaTramites')) },
  { id: 'reuniones', label: 'Reuniones y consejo', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./consejo/PestanaEstudiante')) },
  { id: 'resultados', label: 'Resultados', visible: (u) => can(u, 'libro.view_fichas'), Component: lazy(() => import('./resultados/pestanas').then((m) => ({ default: m.ResultadosEstudiante }))) },
];
