/** Planificador: estándares SIMCE a los que tributan los OA elegidos y lo que pide cada nivel. */
import { VINCULO_LABEL } from '../../lib/catalog';
import { nivelesDe, type EstandarDeUnidad } from '../../lib/estandaresPlan';
import { semanticLineInfo, semanticLineOf } from '../../lib/trayectorias';
import type { CatalogIndex } from '../../lib/useCatalog';

const ORDEN = ['elemental', 'adecuado', 'sobre'];

export function EstandaresUnidad({ index, estandares }: { index: CatalogIndex; estandares: EstandarDeUnidad[] }) {
  if (!estandares.length) return null;
  return (
    <div className="oa-estandares" role="group" aria-label="Estándares SIMCE de la unidad">
      <span className="small muted">Estándares SIMCE vinculados: {estandares.length}</span>
      {estandares.map(({ std, oas }) => (
        <details key={std.id}>
          <summary>
            <strong>{std.codigo}</strong> · {std.tema}
            <span className="muted small">
              {' '}
              · {std.asignatura} {index.cursoName(std.curso)} · {VINCULO_LABEL[oas[0]!.vinculo]}
            </span>
          </summary>
          <p className="small">
            <strong>Habilidad:</strong> {semanticLineInfo(semanticLineOf(std), std.eje).label}. <strong>Exigido desde:</strong> {std.nivel_minimo}.
          </p>
          <p className="small">
            <strong>OA de la unidad:</strong> {oas.map((o) => `${o.oa.codigo} (${VINCULO_LABEL[o.vinculo].toLowerCase()})`).join(', ')}
          </p>
          <dl>
            {nivelesDe(std).sort((a, b) => ORDEN.indexOf(a.nivel) - ORDEN.indexOf(b.nivel)).map((n) => (
              <div key={n.nivel}>
                <dt>{n.label}</dt>
                <dd>{n.texto}</dd>
              </div>
            ))}
          </dl>
        </details>
      ))}
    </div>
  );
}
