/**
 * Matrícula (Inspectoría, V3.1 C1–C6). Módulo de carga diferida. Lee y escribe solo con las operaciones `enrollment.*`
 * de `API_CORE`: nada de esto queda guardado en el equipo.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EnrollmentListResult } from '../../../../../backends/shared/enrollment';
import { friendlyError } from '../../lib/api';
import { can } from '../../lib/nav';
import { useApp, useTables } from '../../ui/context';
import { Periodos } from '../../ui/Fecha';
import { Page, Status } from '../../ui/kit';
import { Detalle } from './Detalle';
import { Ingreso } from './Ingreso';
import { accionesDisponibles, aniosPanel, crearGestorEnvio, nuevoRequestId, SIN_FILTROS, soloLectura, type FiltrosPanel } from './matricula';
import { Panel } from './Panel';
import { usePrematricula } from './prematricula';
import './secretaria.css';

type Vista = { tipo: 'panel' } | { tipo: 'ingreso' } | { tipo: 'detalle'; studentId: string };

export default function Secretaria() {
  const { api, user, info } = useApp();
  const [anio, setAnio] = useState(info.activeYear);
  const [datos, setDatos] = useState<{ anio: number; lista: EnrollmentListResult } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>({ tipo: 'panel' });
  const [filtros, setFiltros] = useState<FiltrosPanel>(SIN_FILTROS);
  const cursos = useTables(['courses']).data.courses ?? [];
  const [gestor] = useState(() => crearGestorEnvio(nuevoRequestId));
  const pedido = useRef(0);

  const cargar = useCallback(async (): Promise<EnrollmentListResult | undefined> => {
    const n = ++pedido.current;
    setCargando(true);
    try {
      const lista = (await api.call<EnrollmentListResult>('API_CORE', 'enrollment.list', { anio })).data;
      if (n !== pedido.current) return undefined;
      setDatos({ anio, lista });
      setError(null);
      return lista;
    } catch (err) {
      if (n === pedido.current) setError(friendlyError(err));
      return undefined;
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }, [api, anio]);
  useEffect(() => void cargar(), [cargar]);

  const consulta = soloLectura(anio, info.activeYear);
  const puedeIngresar = accionesDisponibles(user, undefined, anio, info.activeYear).length > 0;
  const lista = datos?.anio === anio ? datos.lista : null;
  const prematricula = usePrematricula(anio, lista);
  const abrir = (studentId: string) => setVista({ tipo: 'detalle', studentId });

  return (
    <Page
      title="Matrícula"
      subtitle={`Año escolar ${anio}${consulta ? ' · solo consulta' : anio > info.activeYear ? ' · proceso del año siguiente' : ''}`}
      actions={
        vista.tipo === 'panel' ? (
          <>
            <button type="button" className="ghost" onClick={() => void cargar()} disabled={cargando}>
              Actualizar
            </button>
            {puedeIngresar ? (
              <button type="button" onClick={() => setVista({ tipo: 'ingreso' })}>
                Nuevo ingreso
              </button>
            ) : null}
          </>
        ) : null
      }
    >
      {/* Sin permiso de exportación, nada de este módulo sale impreso. */}
      <div className={can(user, 'core.enrollment_export') ? 'sec' : 'sec sec-noexport'}>
        {vista.tipo === 'panel' ? (
          <Periodos
            label="Año de matrícula"
            opciones={aniosPanel(info.activeYear).map((a) => ({ id: String(a), label: String(a) }))}
            value={String(anio)}
            onChange={(a) => {
              setAnio(Number(a));
              setFiltros(SIN_FILTROS);
            }}
          />
        ) : null}
        {vista.tipo === 'ingreso' ? (
          <button type="button" className="link no-print" onClick={() => setVista({ tipo: 'panel' })}>
            Volver al panel
          </button>
        ) : null}
        {consulta ? <div className="alert info no-print">Año anterior: solo consulta. Los cambios se hacen en el año activo o en el siguiente.</div> : null}
        <Status loading={cargando} error={error} onRetry={() => void cargar()} />
        {lista && vista.tipo === 'panel' ? <Panel datos={lista} anio={anio} cursos={cursos} filtros={filtros} onFiltros={setFiltros} onAbrir={abrir} prematricula={prematricula} onRecargar={cargar} /> : null}
        {lista && vista.tipo === 'ingreso' ? <Ingreso datos={lista} anio={anio} cursos={cursos} gestor={gestor} onAbrir={abrir} onCreado={async (id) => abrir(id)} onRecargar={cargar} /> : null}
        {lista && vista.tipo === 'detalle' ? <Detalle key={`${anio}:${vista.studentId}`} studentId={vista.studentId} datos={lista} anio={anio} cursos={cursos} gestor={gestor} prematricula={prematricula} onVolver={() => setVista({ tipo: 'panel' })} onRecargar={cargar} /> : null}
      </div>
    </Page>
  );
}
