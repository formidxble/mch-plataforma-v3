/** Tabla con buscador y columnas ordenables: Datos y nóminas, Espacios y Actividades permanentes. */
import { ChevronsUpDown } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import type { Rec } from '../../lib/sync';
import { useRecordado } from '../../ui/recordar';
import './tramites.css';

const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface Col {
  label: string;
  value: (r: Rec) => string;
  /** Valor para ordenar, si no es el texto. */
  sort?: (r: Rec) => string | number;
  render?: (r: Rec) => ReactNode;
  className?: string;
}

/** Tabla con buscador y columnas ordenables (clic en el encabezado). */
export function DataTable({ rows, cols, onOpen, extra, label }: { rows: Rec[]; cols: Col[]; onOpen?: (r: Rec) => void; extra?: (shown: Rec[]) => ReactNode; label: string }) {
  const [q, setQ] = useRecordado(`gestion/Datos.${label}.q`, '');
  const [sort, setSort] = useRecordado<{ i: number; dir: 1 | -1 } | null>(`gestion/Datos.${label}.orden`, null);
  const [limit, setLimit] = useState(200);
  const words = norm(q).split(/\s+/).filter(Boolean);
  const shown = useMemo(() => {
    const list = rows.filter((r) => words.every((w) => norm(cols.map((c) => c.value(r)).join(' ')).includes(w)));
    if (!sort) return list;
    const c = cols[sort.i]!;
    const key = c.sort ?? c.value;
    return list.slice().sort((a, b) => {
      const x = key(a);
      const y = key(b);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true })) * sort.dir;
    });
  }, [rows, cols, sort, words.join(' ')]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card g-card dt-card">
      <div className="dt-bar">
        <input type="search" placeholder="Buscar…" aria-label={`Buscar en ${label}`} value={q} onChange={(e) => setQ(e.target.value)} />
        {extra ? extra(shown) : null}
      </div>
      <div className="tbl-wrap">
        <table className="adm-tbl dt">
          <thead>
            <tr>
              {cols.map((c, i) => (
                <th key={c.label} className={c.className} aria-sort={sort?.i === i ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
                  <button className="th-sort" onClick={() => setSort((s) => (s?.i === i ? { i, dir: s.dir === 1 ? -1 : 1 } : { i, dir: 1 }))}>
                    {c.label} <ChevronsUpDown size={11} aria-hidden="true" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((r) => (
              <tr key={r.id} className={onOpen ? 'can' : undefined} onClick={onOpen ? () => onOpen(r) : undefined}>
                {cols.map((c, i) => (
                  <td key={c.label} className={c.className}>
                    {i === 0 && onOpen ? (
                      <button className="lnk" onClick={(e) => (e.stopPropagation(), onOpen(r))}>
                        {c.render ? c.render(r) : c.value(r)}
                      </button>
                    ) : c.render ? (
                      c.render(r)
                    ) : (
                      c.value(r)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length === 0 ? <p className="muted sm dt-empty">Sin registros para esta búsqueda.</p> : null}
      {shown.length > limit ? (
        <button className="btn sm dt-more" onClick={() => setLimit((n) => n + 200)}>
          Mostrar más ({shown.length - limit})
        </button>
      ) : null}
    </div>
  );
}
