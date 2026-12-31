import { useMemo, useState } from 'react';
import { can } from '../../lib/nav';
import { useApp, useTables } from '../../ui/context';
import { diaVigente, leerInformes, materialPorOa, prioridades, simceVigente } from '../../lib/informesMaterial';
import { ordenarDia } from '../../lib/resultadosVista';
import { compareCursos } from '../../lib/historialPlan';
import { MtHead, MtTabs } from './bancoComun';
import { useCatalog } from '../../lib/useCatalog';
import { Panorama, Simce } from './resultados/Simce';
import { Dia, Detalle, Prioridades } from './resultados/Dia';
import { Mapa, Importacion } from './resultados/Resumen';
import './resultados/resultados.css';

const titulo = 'Resultados DIA y SIMCE';
export function ResultadosDia() {
  const [intento, reintentar] = useState(0);
  return <Panel key={intento} retry={() => reintentar(intento + 1)} />;
}

function Panel({ retry }: { retry: () => void }) {
  const { user } = useApp();
  const admin = can(user, 'material.relocate');
  const reports = useTables(['material_reports']);
  const banco = useTables(['materials']);
  const { index, error } = useCatalog();
  const [tab, setTab] = useState('Panorama');
  const [detalle, abrir] = useState('');
  const informes = useMemo(() => leerInformes(reports.data.material_reports ?? []), [reports.data.material_reports]);
  const materiales = useMemo(() => materialPorOa(banco.data.materials ?? []), [banco.data.materials]);
  const filas = useMemo(() => (index ? prioridades(informes.dia, index, materiales) : []), [informes, index, materiales]);
  const dia = diaVigente(informes.dia).sort(ordenarDia);
  const pruebas = simceVigente(informes.simce).sort((a, b) => compareCursos(a.curso, b.curso) || a.asignatura.localeCompare(b.asignatura, 'es'));
  const elegido = dia.find((d) => d.id === detalle);
  const fallo = error || reports.error || banco.error;
  const tabs = ['Panorama', 'SIMCE', 'DIA', 'Prioridades', 'Mapa', ...(admin ? ['Importación'] : [])];
  return (
    <section className="mt-page mt-rs" aria-label={titulo}>
      <MtHead
        title={titulo}
        subtitle="El DIA es formativo: no se usa para calificar ni para comparar cursos."
        actions={
          can(user, 'libro.view_fichas') ? (
            <a className="mt-btn sm" href="#/libro/resultados/dia" title="Se abren solo los cursos que usted tiene autorizados">
              Resultados por estudiante en el Libro
            </a>
          ) : (
            <details className="mt-alcance">
              <summary>Resultados por estudiante: solo cursos autorizados</summary>
              <p>
                Aquí se ven resultados por curso, sin nombres. Los de cada estudiante están en el Libro de Clases y su cuenta no tiene ese acceso. Si lo necesita para su trabajo, pídalo a UTP indicando el curso; administración lo activa en Usuarios y permisos.
              </p>
            </details>
          )
        }
      />
      {fallo ? (
        <div role="alert">
          {fallo}{' '}
          <button className="mt-btn" onClick={retry}>
            Reintentar
          </button>
        </div>
      ) : !index || reports.loading || banco.loading ? (
        <p role="status">Cargando resultados…</p>
      ) : (
        <>
          <MtTabs label="Resultados" value={tab} onChange={setTab} tabs={tabs.map((id) => ({ id, label: id }))} />
          {!pruebas.length && !dia.length && tab !== 'Importación' ? (
            <p>Aún no hay resultados cargados.</p>
          ) : (
            <>
              {tab === 'Panorama' && <Panorama {...{ index, pruebas, dia, filas }} />}
              {tab === 'SIMCE' && <Simce {...{ index, pruebas, dia, abrir }} informes={informes.simce} />}
              {tab === 'DIA' && <Dia {...{ index, dia, abrir }} />}
              {tab === 'Prioridades' && <Prioridades {...{ index, filas }} />}
              {tab === 'Mapa' && <Mapa {...{ index, filas }} />}
              {tab === 'Importación' && admin && <Importacion informe={informes.importacion} />}
              {elegido && <Detalle key={elegido.id} {...{ index, materiales }} d={elegido} cerrar={() => abrir('')} />}
            </>
          )}
        </>
      )}
    </section>
  );
}
