import { compareCursos } from '../../../lib/historialPlan';
import { fmtNum, fmtPct, logroTono, UMBRAL_CRITICO, type PrioridadOa, type ImportReport } from '../../../lib/informesMaterial';
import { resumenOa } from '../../../lib/resultadosVista';
import type { CatalogIndex } from '../../../lib/useCatalog';

export function Cifras({ datos }: { datos: [string, string][] }) {
  return (
    <div className="mt-rs-grid mt-rs-cifras">
      {datos.map(([nombre, valor]) => (
        <div className="mt-rs-card" key={nombre}>
          <span>{nombre}</span>
          <strong>{valor}</strong>
        </div>
      ))}
    </div>
  );
}

/** `onElegir`: abre la lista filtrada por ese curso y asignatura. */
export function Mapa({ index, filas, onElegir }: { index: CatalogIndex; filas: PrioridadOa[]; onElegir: (curso: string, asignatura: string) => void }) {
  const cursos = [...new Set(filas.map((x) => x.curso))].sort(compareCursos);
  const asigs = [...new Set(filas.map((x) => x.asignatura))].sort((a, b) => index.asigName(a).localeCompare(index.asigName(b), 'es'));
  if (!filas.length) return <p>No hay OA medidos en el catálogo.</p>;
  return (
    <div className="mt-rs-card">
      <h2>Logro por nivel y asignatura</h2>
      <p>Promedio de los OA medidos. Se consideran críticos los que tienen menos de {fmtPct(UMBRAL_CRITICO)} de logro.</p>
      <div className="mt-rs-scroll">
        <table className="mt-table mt-rs-mapa">
          <thead>
            <tr>
              <th>Nivel</th>
              {asigs.map((a) => (
                <th key={a}>{index.asigName(a)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cursos.map((c) => (
              <tr key={c}>
                <th scope="row">{index.cursoName(c)}</th>
                {asigs.map((a) => {
                  const grupo = filas.filter((x) => x.curso === c && x.asignatura === a);
                  const r = resumenOa(grupo);
                  return (
                    <td key={a}>
                      {r.promedio === null ? (
                        '—'
                      ) : (
                        <>
                          <button type="button" className="link" aria-label={`Ver OA de ${index.cursoName(c)}, ${index.asigName(a)}`} onClick={() => onElegir(c, a)}>
                            <strong className={'mt-rs-' + logroTono(r.promedio)}>{fmtPct(r.promedio)}</strong>
                          </button>
                          <div>
                            OA críticos · {r.criticos} de {grupo.length}
                          </div>
                          Críticos sin material · {r.sinMaterial}
                        </>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Importacion({ informe: r }: { informe: ImportReport | null }) {
  if (!r) return <p>Aún no hay informes de importación.</p>;
  const grupos = [...r.grupos].sort(
    (a, b) => a.curso.localeCompare(b.curso, 'es', { numeric: true }) || a.asignatura.localeCompare(b.asignatura, 'es'),
  );
  const fecha = new Date(r.generado);
  return (
    <>
      <Cifras
        datos={[
          ['Archivos', fmtNum(r.pasos.reduce((n, p) => n + p.archivos, 0))],
          ['En el banco', fmtNum(r.pasos.find((p) => p.id === 'listo')?.archivos ?? 0)],
          ['Detenidos', fmtNum(r.detenidos.reduce((n, p) => n + p.archivos, 0))],
          ['Actividades por aprobar', fmtNum(r.por_aprobar)],
        ]}
      />
      <div className="mt-rs-card">
        <h2>Pasos de importación {Number.isFinite(fecha.getTime()) && '· ' + fecha.toLocaleDateString('es-CL')}</h2>
        {r.pasos.map((p) => (
          <div className="mt-rs-row" key={p.id}>
            <b>{p.nombre}</b>
            <span>{p.quien === 'ia' ? 'IA' : p.quien === 'persona' ? 'Docente' : p.quien}</span>
            <strong>{fmtNum(p.archivos)} archivos</strong>
          </div>
        ))}
        {r.detenidos.map((d, i) => (
          <p key={i}>
            Detenidos · {d.motivo} ({fmtNum(d.archivos)})
          </p>
        ))}
      </div>
      <div className="mt-rs-card">
        <h2>Material por curso</h2>
        <div className="mt-rs-scroll">
          <table className="mt-table">
            <thead>
              <tr>
                {['Curso', 'Asignatura', 'Archivos', 'Listos', 'Actividades', 'Por aprobar'].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grupos.map((g, i) => (
                <tr key={i}>
                  <td>{g.curso}</td>
                  <td>{g.asignatura}</td>
                  {[g.archivos, g.listos, g.actividades, g.por_aprobar].map((v, j) => (
                    <td key={j}>{fmtNum(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
