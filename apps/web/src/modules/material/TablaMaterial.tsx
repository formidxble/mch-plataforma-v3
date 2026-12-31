/** El material del banco en filas, igual en sus dos vistas. */
import { ArrowRightLeft, BookmarkCheck, BookmarkPlus, ExternalLink, Eye, LayoutGrid, Layers, List } from 'lucide-react';
import { fileKind } from '../../lib/banco';
import { boardAsigKey, cursoKey, driveUrls, tipoOf } from '../../lib/bancoCiclos';
import type { Rec } from '../../lib/sync';
import type { BancoData } from './bancoComun';
import { FileBadge, oaChips, SourceBadge, usePlanToggle } from './MaterialCard';
import { usePlan } from './usePlan';

const s = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v));
const STATUS_LABEL: Record<string, string> = { pendiente: 'Por revisar', archivado: 'Archivado', cuarentena: 'Cuarentena' };

export type VistaMaterial = 'cards' | 'table';
export function TarjetasOTabla({ vista, onChange }: { vista: VistaMaterial; onChange: (v: VistaMaterial) => void }) {
  return (
    <div className="mt-seg" role="group" aria-label="Vista">
      <button className={vista === 'cards' ? 'active' : ''} onClick={() => onChange('cards')} aria-pressed={vista === 'cards'}>
        <LayoutGrid size={14} aria-hidden="true" /> Tarjetas
      </button>
      <button className={vista === 'table' ? 'active' : ''} onClick={() => onChange('table')} aria-pressed={vista === 'table'}>
        <List size={14} aria-hidden="true" /> Tabla
      </button>
    </div>
  );
}

export function TablaMaterial({ groups, data, onPreview, onRelocate }: { groups: { primary: Rec; versions: Rec[] }[]; data: BancoData; onPreview: (m: Rec, versions: Rec[]) => void; onRelocate?: ((m: Rec) => void) | undefined }) {
  const plan = usePlan();
  const togglePlan = usePlanToggle(data);
  return (
    <div className="mt-panel mt-table-wrap">
      <table className="mt-table mt-tabla-banco">
        <thead>
          <tr>
            <th>Archivo y encabezado</th>
            <th>Curso / Asignatura</th>
            <th>Unidad / OA</th>
            <th>Tipo / Origen / Año</th>
            <th className="right">Acciones</th>
          </tr>
        </thead>
        <tbody>
          {groups.map(({ primary: m, versions }) => {
            const links = driveUrls(m);
            const planned = plan.has(m.id);
            const info = data.versions.get(m.id);
            return (
              <tr key={m.id}>
                <td>
                  <div className="mt-badges">
                    <FileBadge m={m} />
                    <strong className="mt-title sm">{s(m.name)}</strong>
                    {m.extracto ? (
                      <span className="mt-muted small mt-1l mt-extracto" title={s(m.extracto).slice(0, 300)}>
                        {s(m.extracto).slice(0, 160)}
                      </span>
                    ) : null}
                    {versions.length > 1 && info ? (
                      <span className="mt-badge versions">
                        <Layers size={11} aria-hidden="true" /> {versions.length} versiones ({info.years.join(' / ')})
                      </span>
                    ) : null}
                    {STATUS_LABEL[s(m.status)] ? <span className="mt-badge warn">{STATUS_LABEL[s(m.status)]}</span> : null}
                  </div>
                  {versions.length > 1 ? (
                    <div className="mt-versions inline">
                      {versions.map((v) => (
                        <button key={v.id} className={`mt-vpill ${v.id === m.id ? 'active' : ''}`} onClick={() => onPreview(v, versions)} title={`Abrir vista previa de ${s(v.name)}`}>
                          {data.versions.get(v.id)?.tag ?? s(v.anio)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </td>
                <td>
                  <div className="mt-1l mt-curso-asig" title={`${data.labels.curso(cursoKey(m))} · ${data.labels.asig(boardAsigKey(m))}`}>
                    <strong>{data.labels.curso(cursoKey(m))}</strong> <span className="mt-muted small">{data.labels.asig(boardAsigKey(m))}</span>
                  </div>
                </td>
                <td>
                  <div className="mt-chips">
                    {data.unitOf(m) ? <span className="mt-badge neutral">{data.unitOf(m)}</span> : null}
                    {oaChips(m, data).map((o) => (
                      <span key={o.code} className="mt-badge ok mono">
                        {o.code}
                      </span>
                    ))}
                  </div>
                </td>
                <td>
                  <div className="mt-chips">
                    <span className="mt-badge navy">{tipoOf(m)}</span>
                    <SourceBadge m={m} />
                    <span className="mt-muted small mono">{s(m.anio)}</span>
                  </div>
                </td>
                <td>
                  <div className="mt-row-actions">
                    <button className="mt-btn sm primary" onClick={() => onPreview(m, versions)}>
                      <Eye size={12} aria-hidden="true" /> Ver
                    </button>
                    {onRelocate ? (
                      <button className="mt-btn sm" onClick={() => onRelocate(m)} title="Reubicar o marcar que no corresponde" aria-label={`Reubicar ${s(m.name)}`}>
                        <ArrowRightLeft size={12} aria-hidden="true" />
                      </button>
                    ) : null}
                    {links ? (
                      <a className="mt-btn sm" href={links.open} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${s(m.name)} (${fileKind(m) === 'doc' ? 'Docs' : 'Drive'})`}>
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    ) : null}
                    <button className={`mt-btn sm ${planned ? 'ok' : ''}`} onClick={() => togglePlan(m)} aria-pressed={planned} aria-label={planned ? 'Quitar de Mi planificación' : 'Agregar a Mi planificación'}>
                      {planned ? <BookmarkCheck size={12} aria-hidden="true" /> : <BookmarkPlus size={12} aria-hidden="true" />}
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!groups.length ? <p className="mt-muted center">No hay material con esos filtros.</p> : null}
    </div>
  );
}
