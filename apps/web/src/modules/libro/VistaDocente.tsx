/** Libro visto como un docente: mismas páginas, con sus cursos, sus permisos y sin guardar nada. */
import { useMemo, type ReactNode } from 'react';
import { shortName } from '../../lib/semana';
import type { SessionUser } from '../../lib/session';
import type { Rec } from '../../lib/sync';
import { AVISO_VISTA, llamarPara, syncPara } from '../../lib/verComo';
import { AppProvider, useApp, type AppCtx } from '../../ui/context';

interface Props {
  docentes: Rec[];
  visto: SessionUser | null;
  cargando: boolean;
  onElegir: (id: string) => void;
  onSalir: () => void;
  children: ReactNode;
}

export default function VistaDocente({ docentes, visto, cargando, onElegir, onSalir, children }: Props) {
  const app = useApp();
  const { sync, info, toast, call } = app;
  const cursosPorAnio = docentes.find((d) => d.id === visto?.id)?.cursos_por_anio;
  const ctx = useMemo<AppCtx | null>(() => {
    if (!visto) return null;
    const avisar = () => toast(AVISO_VISTA, 'info');
    return {
      ...app,
      user: visto,
      session: { ...app.session, user: visto },
      sync: syncPara(sync, visto, cursosPorAnio, info.activeYear),
      queue: async () => void avisar(),
      commit: avisar,
      call: (service, action, payload) => llamarPara(() => call(service, action, payload), action, visto, cursosPorAnio, info.activeYear) as never,
    };
  }, [app, visto, cursosPorAnio, sync, info.activeYear, toast, call]);
  return (
    <>
      <div className="card dc-prev fila no-print">
        <span className="tag blue">Vista previa</span>
        <label>
          Ver como
          <select value={visto?.id ?? ''} disabled={!docentes.length} onChange={(e) => onElegir(e.target.value)}>
            {docentes.map((d) => (
              <option key={d.id} value={d.id}>
                {shortName(d)}
              </option>
            ))}
          </select>
        </label>
        <small className="muted">No guarda cambios. Sus apuntes privados y lo reservado no se muestran.</small>
        <button className="btn" onClick={onSalir}>
          Volver a la gestión
        </button>
      </div>
      {ctx ? (
        <AppProvider key={visto!.id} value={ctx}>
          {children}
        </AppProvider>
      ) : (
        <p className="muted">{cargando ? 'Cargando docentes…' : 'No hay docentes activos para mostrar.'}</p>
      )}
    </>
  );
}
