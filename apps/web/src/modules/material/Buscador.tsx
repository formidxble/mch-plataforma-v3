/**
 * Buscador global del banco: texto libre (tema, OA, encabezado, curso o tipo), curso, asignatura, tipo y más
 * filtros, en tarjetas o tabla, con las versiones agrupadas y páginas. Desde aquí se aporta material nuevo.
 */
import { Search, SlidersHorizontal, Upload } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { aniosDe, boardAsigKey, type BoardFilters, cicloOf, CICLOS, courseOptions, cursoKey, EMPTY_BOARD_FILTERS, filterBoard, groupForDisplay, isExternal, ordenarGrupos, type OrdenMaterial, origenOf, splitAsig, tipoOf, unitKey } from '../../lib/bancoCiclos';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { personName, useApp } from '../../ui/context';
import { Status } from '../../ui/kit';
import { recordar, useRecordado } from '../../ui/recordar';
import { MtHead, RevisarArchivo, useAutores, useBanco, VistasBanco } from './bancoComun';
import { CardGrid, Ordenar } from './BancoCiclo';
import { ReubicarModal } from './ReubicarModal';
import { AportarMaterial } from './AportarMaterial';
import { TablaMaterial, TarjetasOTabla, type VistaMaterial } from './TablaMaterial';
import { VistaPrevia } from './VistaPrevia';

const fmt = (n: number) => n.toLocaleString('es-CL');

export function Buscador() {
  const { user } = useApp();
  const data = useBanco();
  const { pub, labels } = data;
  const curator = can(user, 'material.relocate');
  const canPropose = can(user, 'material.plan_edit') || curator;
  // La misma preferencia en las dos vistas del banco; mientras no se elige, aquí se parte en tabla.
  const [elegida, setView] = useRecordado<VistaMaterial | null>('material/Banco.vista', null);
  const view = elegida ?? 'table';
  const [f, setF] = useRecordado<BoardFilters>('material/Buscador.f', { ...EMPTY_BOARD_FILTERS });
  const [ciclo, setCiclo] = useRecordado('material/Buscador.ciclo', '');
  const [curso, setCurso] = useRecordado('material/Buscador.curso', '');
  const [asig, setAsig] = useRecordado('material/Buscador.asig', '');
  const [unidad, setUnidad] = useRecordado('material/Buscador.unidad', '');
  const { autores } = useAutores(pub);
  const [autor, setAutor] = useRecordado('material/Buscador.autor', '');
  const [mine, setMine] = useRecordado('material/Buscador.mine', false);
  const [more, setMore] = useRecordado('material/Buscador.more', false);
  const [page, setPage] = useRecordado('material/Buscador.page', 1);
  const [preview, setPreview] = useState<{ m: Rec; versions: Rec[] } | null>(null);
  const [relocating, setRelocating] = useState<Rec | null>(null);
  const [uploading, setUploading] = useState(false);
  const [anterior, setAnterior] = useState<{ ciclo: string; curso: string; asig: string; unidad: string; mine: boolean; autor: string; f: BoardFilters } | null>(null);
  const q = useDeferredValue(f.q);
  const pageSize = view === 'cards' ? 24 : 35;

  const base = useMemo(() => (mine ? data.all.filter((m) => m.author_id === user.id) : pub), [mine, data.all, pub, user.id]);
  const cursoOpts = useMemo(() => courseOptions(base, ciclo, labels), [base, ciclo, labels]);
  const asigOpts = useMemo(() => [...new Set(base.filter((m) => (!ciclo || cicloOf(m) === ciclo) && (!curso || cursoKey(m) === curso)).map(boardAsigKey).filter(Boolean))].map((k) => ({ key: k, label: labels.asig(k) })).sort((a, b) => a.label.localeCompare(b.label, 'es')), [base, ciclo, curso, labels]);
  const tipoOpts = useMemo(() => [...new Set(base.map(tipoOf))].sort((a, b) => a.localeCompare(b, 'es')), [base]);
  const origenCounts = useMemo(() => {
    const n = new Map<string, number>();
    for (const m of base) n.set(origenOf(m), (n.get(origenOf(m)) ?? 0) + 1);
    return n;
  }, [base]);
  const extTotal = [...origenCounts.entries()].filter(([o]) => isExternal(o)).reduce((a, [, n]) => a + n, 0);

  const scoped = useMemo(() => base.filter((m) => (!autor || m.author_id === autor) && (!ciclo || cicloOf(m) === ciclo) && (!curso || cursoKey(m) === curso) && (!asig || boardAsigKey(m) === asig) && (!unidad || unitKey(m) === unidad || data.unitOf(m) === unidad)), [base, autor, ciclo, curso, asig, unidad, data]);
  const filtered = useMemo(() => filterBoard(scoped, { ...f, q }, data.versions, data.text), [scoped, f, q, data]);
  const [orden, setOrden] = useRecordado<OrdenMaterial>('material/Buscador.orden', 'recientes');
  const grouped = useMemo(() => ordenarGrupos(groupForDisplay(filtered, data.versions, data.byId, f.agrupar), orden), [filtered, data, f.agrupar, orden]);
  const anios = useMemo(() => aniosDe(pub), [pub]);
  const multi = grouped.filter((g) => g.versions.length > 1).length;
  const pages = Math.max(1, Math.ceil(grouped.length / pageSize));
  const cur = Math.min(page, pages);
  const items = grouped.slice((cur - 1) * pageSize, cur * pageSize);
  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <section className="mt-page" aria-label="Buscador global del banco">
      <MtHead
        title="Buscar en todo el banco"
        subtitle={
          <>
            {fmt(pub.length)} recursos. Busca por tema, OA (ej. <span className="mono">OA 3</span>), contenido del encabezado, curso o tipo de evaluación en todo el colegio.
          </>
        }
        actions={
          <>
            {canPropose ? (
              <button className="mt-btn sm" onClick={() => setUploading(true)}>
                <Upload size={13} aria-hidden="true" /> Aportar material
              </button>
            ) : null}
            <RevisarArchivo />
          </>
        }
      />
      <VistasBanco
        actual="buscar"
        onCambiar={() => {
          recordar('material/Banco..f', { ...EMPTY_BOARD_FILTERS, tipo: f.tipo, origen: f.origen, anio: f.anio, agrupar: f.agrupar, q: f.q });
          recordar('material/Banco..autor', autor);
          recordar('material/Banco..mine', mine);
          if (curso) recordar('material/Banco..sel', { ciclo: '', curso, asig, unidad });
        }}
      />
      <Status loading={data.t.loading && !pub.length} error={data.t.error} onRetry={() => void data.t.refresh()} />
      <div className="mt-panel mt-search-panel">
        <div className="mt-search-row">
          <label className="mt-search big">
            <Search size={15} aria-hidden="true" />
            <input type="search" placeholder="Ej. fracciones, fotosíntesis, comprensión lectora, OA 4, rúbrica..." value={f.q} onChange={(e) => reset(() => setF((x) => ({ ...x, q: e.target.value })))} aria-label="Buscar material" />
          </label>
          <select value={curso} onChange={(e) => reset(() => (setCurso(e.target.value), setAsig('')))} aria-label="Curso">
            <option value="">Curso: Todos</option>
            {cursoOpts.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
          <select className="w-asig" value={asig} onChange={(e) => reset(() => setAsig(e.target.value))} aria-label="Asignatura">
            <option value="">Asignatura: Todas</option>
            {asigOpts.map((a) => (
              <option key={a.key} value={a.key}>
                {a.label}
              </option>
            ))}
          </select>
          <select value={f.tipo} onChange={(e) => reset(() => setF((x) => ({ ...x, tipo: e.target.value })))} aria-label="Tipo">
            <option value="">Tipo: Todos</option>
            {tipoOpts.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <button className={`mt-btn sm ${more ? 'primary' : ''}`} onClick={() => setMore((v) => !v)} aria-expanded={more}>
            <SlidersHorizontal size={13} aria-hidden="true" /> Más filtros
          </button>
        </div>
        {more ? (
          <div className="mt-drawer-grid more">
            <select value={ciclo} onChange={(e) => reset(() => (setCiclo(e.target.value), setCurso(''), setAsig('')))} aria-label="Ciclo">
              <option value="">Ciclo: Todos</option>
              {CICLOS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.id}
                </option>
              ))}
            </select>
            <select value={unidad} onChange={(e) => reset(() => setUnidad(e.target.value))} aria-label="Unidad">
              <option value="">Unidad: Todas</option>
              {['1', '2', '3', '4'].map((u) => (
                <option key={u} value={u}>
                  Unidad {u}
                </option>
              ))}
              <option value="Transversal">Transversal</option>
            </select>
            <select value={f.origen} onChange={(e) => reset(() => setF((x) => ({ ...x, origen: e.target.value })))} aria-label="Filtrar por origen del material">
              <option value="">Origen: Todos</option>
              <option value="Docentes Colegio">Docentes Colegio ({fmt(origenCounts.get('Docentes Colegio') ?? 0)})</option>
              <option value="__EXT__">Solo Externos ({fmt(extTotal)})</option>
              {[...origenCounts.entries()]
                .filter(([o]) => isExternal(o))
                .sort((a, b) => b[1] - a[1])
                .map(([o, n]) => (
                  <option key={o} value={o}>
                    ↳ {o} ({n})
                  </option>
                ))}
            </select>
            <select value={f.anio} onChange={(e) => reset(() => setF((x) => ({ ...x, anio: e.target.value })))} aria-label="Año o versiones">
              <option value="">Año / Versiones: Todos</option>
              {anios.map((y) => (
                <option key={y} value={y}>
                  Solo {y}
                </option>
              ))}
              <option value="__CROSS__">Versiones 2025 + 2026</option>
              <option value="__MULTI__">Todos con varias versiones</option>
            </select>
            {autores.length ? (
              <select value={autor} onChange={(e) => reset(() => setAutor(e.target.value))} aria-label="Autor del material">
                <option value="">Autor: Todos</option>
                {autores.map((u) => (
                  <option key={u.id} value={u.id}>
                    {personName(u)}
                  </option>
                ))}
              </select>
            ) : null}
            <label className="mt-check">
              <input type="checkbox" checked={f.agrupar} onChange={(e) => reset(() => setF((x) => ({ ...x, agrupar: e.target.checked })))} /> Agrupar versiones
            </label>
            {canPropose ? (
              <label className="mt-check">
                <input type="checkbox" checked={mine} onChange={(e) => reset(() => setMine(e.target.checked))} /> Solo mis aportes
              </label>
            ) : null}
          </div>
        ) : null}
        {anterior ? (
          <button className="mt-btn sm" onClick={() => reset(() => {
            setCiclo(anterior.ciclo);
            setCurso(anterior.curso);
            setAsig(anterior.asig);
            setUnidad(anterior.unidad);
            setMine(anterior.mine);
            setAutor(anterior.autor);
            setF(anterior.f);
            setAnterior(null);
          })}>Volver a los filtros anteriores</button>
        ) : !items.length && (mine || autor || ciclo || curso || asig || unidad || f.oa || f.tipo || f.origen || f.anio) ? (
          <button className="mt-btn sm" onClick={() => reset(() => {
            setAnterior({ ciclo, curso, asig, unidad, mine, autor, f });
            setCiclo('');
            setCurso('');
            setAsig('');
            setUnidad('');
            setMine(false);
            setAutor('');
            setF({ ...EMPTY_BOARD_FILTERS, q: f.q });
          })}>Buscar en todo el banco</button>
        ) : null}
        <div className="mt-summary tabular">
          <strong>{fmt(grouped.length)}</strong> {f.agrupar ? 'materiales únicos' : 'archivos'} encontrados
          {f.agrupar && filtered.length > grouped.length ? (
            <>
              {' '}
              (<strong>{fmt(multi)}</strong> con múltiples versiones · {fmt(filtered.length)} archivos totales)
            </>
          ) : null}{' '}
          · Página {cur} de {pages}
          <TarjetasOTabla vista={view} onChange={(v) => reset(() => setView(v))} />
          <Ordenar valor={orden} onChange={(v) => reset(() => setOrden(v))} />
        </div>
      </div>

      {view === 'cards' ? (
        <CardGrid groups={items} data={data} onPreview={(m, versions) => setPreview({ m, versions })} onRelocate={curator ? setRelocating : undefined} showCourse />
      ) : (
        <TablaMaterial groups={items} data={data} onPreview={(m, versions) => setPreview({ m, versions })} onRelocate={curator ? setRelocating : undefined} />
      )}
      {view === 'cards' && !items.length && pub.length ? <div className="mt-panel mt-empty">No hay material con esos filtros.</div> : null}

      {pages > 1 ? (
        <div className="mt-pager">
          <button className="mt-btn" disabled={cur <= 1} onClick={() => setPage(cur - 1)}>
            Anterior
          </button>
          <span className="tabular">
            {cur} / {pages}
          </span>
          <button className="mt-btn" disabled={cur >= pages} onClick={() => setPage(cur + 1)}>
            Siguiente
          </button>
        </div>
      ) : null}

      {preview ? <VistaPrevia material={preview.m} versions={preview.versions} data={data} onClose={() => setPreview(null)} onRelocate={curator ? setRelocating : undefined} /> : null}
      {relocating ? <ReubicarModal material={relocating} data={data} onClose={() => setRelocating(null)} /> : null}
      {uploading ? <AportarMaterial index={data.index} {...(curso ? { inicial: { curso, asignatura: splitAsig(asig).asignatura, unidad } } : {})} onClose={() => setUploading(false)} /> : null}
    </section>
  );
}
