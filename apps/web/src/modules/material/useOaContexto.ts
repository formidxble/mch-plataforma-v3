/** Lo que se sabe de cada OA de un curso y asignatura al planificar: DIA, banco e historial. */
import { useMemo } from 'react';
import { normalizePlanHistory, type PlanHistory } from '../../lib/historialPlan';
import { leerInformes, logroPorOa, materialPorOa, type LogroOa } from '../../lib/informesMaterial';
import { usosPrevios, type UsoPrevio } from '../../lib/oaPlanificacion';
import { useTables } from '../../ui/context';

export interface OaContexto {
  logro: Map<string, LogroOa>;
  material: Map<string, number>;
  previo: Map<string, UsoPrevio[]>;
  history: PlanHistory[];
}

/** Si una tabla aún no existe en el servidor o falla, el Planificador sigue funcionando sin esos datos. */
export function useOaContexto(curso: string, asignatura: string): OaContexto {
  const inf = useTables(['material_reports']);
  const his = useTables(['plan_history']);
  const mat = useTables(['materials']);
  const logro = useMemo(() => logroPorOa(leerInformes(inf.data.material_reports ?? []).dia), [inf.data.material_reports]);
  const history = useMemo(() => (his.data.plan_history ?? []).map(normalizePlanHistory), [his.data.plan_history]);
  const material = useMemo(() => materialPorOa(mat.data.materials ?? []), [mat.data.materials]);
  const previo = useMemo(() => usosPrevios(history, curso, asignatura), [history, curso, asignatura]);
  return useMemo(() => ({ logro, material, previo, history }), [logro, material, previo, history]);
}
