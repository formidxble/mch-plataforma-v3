/** Plan de trabajo en Datos y nóminas → Respaldo y conexión: cargarlo desde un archivo y descargarlo en Excel. */
import { Download, Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isClosedYear } from '../../../lib/anios';
import { todayIso } from '../../../lib/dates';
import { downloadBytes, XLSX_MIME } from '../../../lib/descarga';
import { can } from '../../../lib/nav';
import { anioDelPlan, enLotes, hojasExcel, sameTask, toData, toTask } from '../../../lib/planUtp';
import type { PlanLeido } from '../../../lib/planUtpCarga';
import type { MutateOp } from '../../../lib/sync';
import { buildXlsx } from '../../../lib/xlsx';
import { useApp, useTables } from '../../../ui/context';
import { PeriodoAnio } from '../../../ui/Fecha';
import { Status } from '../../../ui/kit';
import { recordar } from '../../../ui/recordar';
import { navigate } from '../../../ui/router';
import { Importar } from './Importar';

export function PlanArchivos() {
  const { user, info, queue, toast } = useApp();
  const g = useTables(['plan_config', 'plan_tasks']);
  const today = todayIso();
  const all = useMemo(() => (g.data.plan_tasks ?? []).map(toTask), [g.data.plan_tasks]);
  const conPlan = [...new Set(all.map((t) => t.anio))];
  const [elegido, setElegido] = useState<number | null>(null);
  const [cargando, setCargando] = useState(false);
  const year = elegido ?? anioDelPlan(conPlan, today);
  const tasks = all.filter((t) => t.anio === year && !t.trashed);

  const importar = async (leido: PlanLeido, reemplazar: boolean) => {
    const anio = leido.tareas[0]!.anio;
    if (isClosedYear(anio, info.activeYear)) return toast(`El plan de ${anio} es de un año cerrado: solo se consulta.`, 'error');
    const actuales = new Map(all.map((t) => [t.id, t]));
    const ops: MutateOp[] = [];
    for (const t of leido.tareas) {
      const cur = actuales.get(t.id);
      if (cur && !reemplazar) continue;
      // La planilla trae solo la clave de la carpeta y no trae evidencias: se conserva lo que ya estaba.
      const next = { ...t, rev: cur?.rev ?? 0, drive_ref: t.drive_ref || cur?.drive_ref || '', evidencias: cur?.evidencias ?? [] };
      if (!cur || !sameTask(cur, next)) ops.push({ table: 'plan_tasks', op: 'upsert', id: next.id, expectedRev: next.rev, data: toData(next) });
    }
    const cfg = (g.data.plan_config ?? []).find((c) => Number(c.anio) === anio);
    if (leido.equipo && (!cfg || reemplazar)) ops.unshift({ table: 'plan_config', op: 'upsert', id: `plc_${anio}`, expectedRev: cfg?.rev ?? 0, data: { anio, ...leido.equipo } });
    if (!(await enLotes(ops, (l) => queue(l, { delayMs: 0 })))) return;
    recordar('gestion/plan/Plan.elegido', anio);
    setElegido(anio);
    setCargando(false);
    toast(ops.length ? `Plan de ${anio} cargado.` : 'El plan ya estaba al día.', 'ok');
  };

  return (
    <div className="card g-card">
      <div className="g-ch">
        <h3>Plan de trabajo</h3>
        <PeriodoAnio label="Año del plan" year={year} years={conPlan} onChange={setElegido} />
      </div>
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      <p className="muted sm">{tasks.length ? `${tasks.length} ${tasks.length === 1 ? 'tarea' : 'tareas'} en el plan ${year}.` : g.loading ? '' : `Aún no hay tareas en el plan ${year}.`}</p>
      {can(user, 'core.pme_edit') ? (
        <button className="btn wide" disabled={g.loading || !!g.error} onClick={() => setCargando(true)}>
          <Upload size={15} aria-hidden="true" /> Cargar plan
        </button>
      ) : null}
      <button className="btn wide" disabled={!tasks.length} onClick={() => downloadBytes(`Plan_de_trabajo_${year}.xlsx`, buildXlsx(hojasExcel(tasks, today)), XLSX_MIME)}>
        <Download size={15} aria-hidden="true" /> Descargar Excel
      </button>
      <button className="btn wide" onClick={() => navigate('/plan-utp')}>
        Ver el plan
      </button>
      {cargando ? <Importar existentes={all} onCargar={importar} onClose={() => setCargando(false)} /> : null}
    </div>
  );
}
