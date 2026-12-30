/** Apertura del Planificador con un curso, asignatura, unidad y OA ya elegidos (desde resultados, estándares o cobertura). */
import { newId } from '../../lib/sync';
import { navigate } from '../../ui/router';

export interface PlanTarget {
  curso: string;
  asignatura: string;
  unidad?: string;
  oas?: string[];
  title?: string;
}

let pending: { id: string; target: PlanTarget } | null = null;

export function openPlanificadorWith(target: PlanTarget): void {
  const id = newId('upl_');
  pending = { id, target };
  navigate(`/planificador/${id}`);
}

/** Lo pedido para esa unidad nueva (no se borra al leerlo: React puede montar dos veces; caduca con el siguiente pedido). */
export const planTargetFor = (id: string): PlanTarget | null => (pending?.id === id ? pending.target : null);
