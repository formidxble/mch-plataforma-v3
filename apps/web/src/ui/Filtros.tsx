/** Fila de filtros a la vista, siempre igual: una lista por filtro con su nombre arriba y «Limpiar filtros» si hay alguno puesto. */
import './filtros.css';

export interface Filtro<K extends string = string> {
  id: K;
  label: string;
  /** Lo que se lee sin filtrar: «Todos», «Todas». */
  todos: string;
  options: readonly { value: string; label: string }[];
  value: string;
}

export function Filtros<K extends string>({ filtros, onChange, onLimpiar }: { filtros: readonly Filtro<K>[]; onChange: (id: K, value: string) => void; onLimpiar: () => void }) {
  return (
    <div className="filtros-fila no-print" role="group" aria-label="Filtros">
      {filtros.map((f) => (
        <label key={f.id}>
          {f.label}
          <select value={f.value} className={f.value ? 'on' : ''} onChange={(e) => onChange(f.id, e.target.value)}>
            <option value="">{f.todos}</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {filtros.some((f) => f.value) ? (
        <button type="button" className="btn sm" onClick={onLimpiar}>
          Limpiar filtros
        </button>
      ) : null}
    </div>
  );
}
