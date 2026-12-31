/** Lo que se sabe de cada OA de un curso y asignatura al planificar: DIA, banco e historial. */
import { useEffect, useMemo, useState } from 'react';
import { loadSugerencias } from '../../lib/estandaresPlan';
import { normalizePlanHistory, type PlanHistory } from '../../lib/historialPlan';
import { leerInformes, logroPorOa, materialPorOa, type LogroOa } from '../../lib/informesMaterial';
import { usosPrevios, type UsoPrevio } from '../../lib/oaPlanificacion';
import { useTables } from '../../ui/context';
import { CATALOG_VERSION } from '../../lib/useCatalog';

export interface OaContexto {
  logro: Map<string, LogroOa>;
  material: Map<string, number>;
  previo: Map<string, UsoPrevio[]>;
  history: PlanHistory[];
  /** Sugerencia para guías de cada OA vinculado a un estándar. */
  sugerencias: Record<string, string>;
}

/** Si una tabla aún no existe en el servidor o falla, el Planificador sigue funcionando sin esos datos. */
export function useOaContexto(curso: string, asignatura: string): OaContexto {
  const inf = useTables(['material_reports']);
  const his = useTables(['plan_history']);
  const mat = useTables(['materials']);
  const [sugerencias, setSugerencias] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    void loadSugerencias(CATALOG_VERSION).then((s) => alive && setSugerencias(s));
    return () => {
      alive = false;
    };
  }, []);
  const logro = useMemo(() => logroPorOa(leerInformes(inf.data.material_reports ?? []).dia), [inf.data.material_reports]);
  const history = useMemo(() => (his.data.plan_history ?? []).map(normalizePlanHistory), [his.data.plan_history]);
  const material = useMemo(() => materialPorOa(mat.data.materials ?? []), [mat.data.materials]);
  const previo = useMemo(() => usosPrevios(history, curso, asignatura), [history, curso, asignatura]);
  return useMemo(() => ({ logro, material, previo, history, sugerencias }), [logro, material, previo, history, sugerencias]);
}
