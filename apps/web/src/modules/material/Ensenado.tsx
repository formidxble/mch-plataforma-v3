/** «Lo enseñado»: OA anotados en el leccionario, por curso y asignatura. El docente ve lo suyo; UTP, lo que le compartieron. */
import { useMemo } from 'react';
import { nombreAsignatura, TABLA } from '../../lib/apuntes';
import { ensenado } from '../../lib/coberturaEnsenada';
import { formatDate } from '../../lib/dates';
import { can } from '../../lib/nav';
import { str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import type { CatalogIndex } from '../../lib/useCatalog';
import { useRecordado } from '../../ui/recordar';

export function Ensenado({ index }: { index: CatalogIndex }) {
  const { user, info } = useApp();
  const t = useTables([TABLA]);
  const core = useTables(['courses']);
  const [sem, setSem] = useRecordado('material/Ensenado.sem', '');
  const [curso, setCurso] = useRecordado('material/Ensenado.curso', '');
  const y = info.activeYear;
  const periodo = sem === 's1' ? { desde: `${y}-01-01`, hasta: `${y}-07-31` } : sem === 's2' ? { desde: `${y}-08-01`, hasta: `${y}-12-31` } : { desde: `${y}-01-01`, hasta: `${y}-12-31` };
  const filas = useMemo(() => ensenado(index.cat, t.data[TABLA] ?? [], core.data.courses ?? [], periodo), [index, t.data, core.data, periodo.desde, periodo.hasta]);
  const cursos = [...new Map(filas.map((f) => [f.course.id, f.course])).values()];
  const lista = filas.filter((f) => !curso || f.course.id === curso);
  return (
    <div className="mt-panel mt-list-panel">
      <Status loading={t.loading} error={t.error ?? core.error} onRetry={() => void t.refresh()} />
      <div className="mt-panel-head">
        <div className="mt-panel-tools left mt-cov-tools">
          <select aria-label="Período" value={sem} onChange={(e) => setSem(e.target.value)}>
            <option value="">Todo el año {y}</option>
            <option value="s1">Primer semestre</option>
            <option value="s2">Segundo semestre</option>
          </select>
          <select aria-label="Curso" value={curso} onChange={(e) => setCurso(e.target.value)}>
            <option value="">Todos los cursos</option>
            {cursos.map((c) => (
              <option key={c.id} value={c.id}>
                {str(c.name)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="mt-muted">
        Sale del leccionario, que es opcional: un OA «sin registro» puede haberse trabajado igual.{can(user, 'libro.edit_fichas') ? ' Aquí aparece solo lo que cada docente decidió compartir con UTP.' : ''}
      </p>
      {lista.length === 0 && !t.loading ? <p className="mt-muted center">Aún no hay clases anotadas en el leccionario para este período.</p> : null}
      {lista.length ? (
        <div className="mt-table-wrap">
          <table className="mt-table mt-cov-table mt-ens">
            <thead>
              <tr>
                <th>Curso / Asignatura</th>
                <th>Clases anotadas</th>
                <th>OA con registro</th>
                <th>Detalle</th>
              </tr>
            </thead>
            <tbody>
              {lista.map((f) => (
                <tr key={f.key}>
                  <td>
                    <strong>{str(f.course.name)}</strong>
                    <br />
                    {nombreAsignatura(f.asignatura, index.cat.asignaturas)}
                  </td>
                  <td className="tabular" data-t="Clases anotadas">{f.clases}</td>
                  <td className="tabular" data-t="OA con registro">{f.oas.length ? `${f.conRegistro} de ${f.oas.length}` : '—'}</td>
                  <td>
                    {f.oas.length ? (
                      <span className="mt-cov-oas">
                        {f.oas.map((o) => (
                          <span key={o.id} className={`mt-cov-oa ${o.fechas.length ? 'ok' : 'sin'}`} title={`${o.descripcion} · ${o.fechas.length ? `Anotado: ${o.fechas.map((x) => formatDate(x)).join(', ')}` : 'Sin registro'}`}>
                            {o.codigo}
                            {o.fechas.length ? ` (${o.fechas.length})` : ''}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="mt-muted">Esta asignatura no tiene OA en el catálogo.</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
