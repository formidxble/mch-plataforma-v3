/** «Cargar plan»: trae las tareas del plan anterior desde su código `.gs` o su planilla `.xlsx`. */
import { useState } from 'react';
import type { PlanTask } from '../../../lib/planUtp';
import { leerPlan, type PlanLeido } from '../../../lib/planUtpCarga';
import { useOnce } from '../../../ui/context';
import { Modal } from '../../../ui/kit';
import { Fld, ModalFoot } from '../ActForm';

export function Importar({ existentes, onCargar, onClose }: { existentes: PlanTask[]; onCargar: (p: PlanLeido, reemplazar: boolean) => Promise<void>; onClose: () => void }) {
  const [leido, setLeido] = useState<PlanLeido | null>(null);
  const [error, setError] = useState('');
  const [reemplazar, setReemplazar] = useState(false);
  const [busy, once] = useOnce();
  const ids = new Set(existentes.map((t) => t.id));
  const yaEstan = leido?.tareas.filter((t) => ids.has(t.id)).length ?? 0;
  const nuevas = (leido?.tareas.length ?? 0) - yaEstan;

  const leer = async (files: FileList | null) => {
    setLeido(null);
    setError('');
    if (!files?.length) return;
    try {
      setLeido(await leerPlan(await Promise.all([...files].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo leer el archivo.');
    }
  };

  return (
    <Modal title="Cargar plan" onClose={onClose}>
      <div className="tf-form">
        <p className="note-box">
          Elige el archivo de código del plan (<b>.gs</b>), que trae las tareas iniciales. Si el equipo ya avanzó en la aplicación anterior, elige además su planilla descargada como Excel (<b>.xlsx</b>): manda lo que diga la planilla.
        </p>
        <Fld label="Archivos del plan">{(id) => <input id={id} type="file" multiple accept=".gs,.js,.txt,.xlsx" disabled={busy} onChange={(e) => void leer(e.target.files)} />}</Fld>
        {error ? (
          <p className="alert error tf-fld" role="alert">
            {error}
          </p>
        ) : null}
        {leido ? (
          <p className="note-box" role="status">
            <b>
              {nuevas} {nuevas === 1 ? 'tarea nueva' : 'tareas nuevas'}
            </b>
            {yaEstan ? ` · ${yaEstan} ya están en la plataforma` : ''}
            {leido.omitidas ? ` · ${leido.omitidas} no se pudieron leer` : ''}
          </p>
        ) : null}
        {yaEstan ? (
          <label className="pchk tf-fld">
            <input type="checkbox" checked={reemplazar} onChange={(e) => setReemplazar(e.target.checked)} />
            <span>Reemplazar también las que ya están (se pierden sus cambios hechos aquí)</span>
          </label>
        ) : null}
      </div>
      <ModalFoot>
        <button className="btn" onClick={onClose}>
          Cancelar
        </button>
        <button className="btn dark" disabled={!leido || busy || (!nuevas && !reemplazar)} onClick={() => leido && void once(() => onCargar(leido, reemplazar))}>
          {busy ? 'Cargando…' : 'Cargar'}
        </button>
      </ModalFoot>
    </Modal>
  );
}
