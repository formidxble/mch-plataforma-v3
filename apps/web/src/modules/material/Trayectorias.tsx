/**
 * Trayectorias SIMCE, como en la plataforma anterior: malla interactiva de OA curso a curso, malla
 * hacia cada prueba, escalera longitudinal 2° básico → 2° medio y ruta para subir de nivel. Todo sale del catálogo
 * oficial; los conteos de material, del banco publicado.
 */
import { ArrowLeft, ArrowRight, Bookmark, Compass, Copy, Download, GitBranch, Layers, LayoutGrid, Pin, Rocket, Route, Search, Sparkles, TrendingUp, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { oaPorEstandarSheets } from '../../lib/caminoEstandar';
import type { CatEstandar, CatOa, Vinculo } from '../../lib/catalog';
import { downloadBytes, XLSX_MIME } from '../../lib/descarga';
import { insuficienteText, NIVEL_BADGE, nivelMinimo, norm, type NivelMinimo } from '../../lib/estandares';
import { mallaColumns, oaSemanticLine, oaSemanticLines, oaStandards, relations } from '../../lib/malla';
import { descriptor, levelJump, longitudinalLadder, materialsPerOa, NIVEL_LABEL, pruebas, route, SALTOS, semanticLineInfo, semanticLineOf, trajectoryText, type Alcance, type Nivel, type Prueba, type Salto } from '../../lib/trayectorias';
import { buildXlsx } from '../../lib/xlsx';
import { useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { useRecordado } from '../../ui/recordar';
import { MtHead, MtPills, useCopy } from './bancoComun';
import { openBancoWith } from './BancoCiclo';
import { CaminoEstandar } from './CaminoEstandar';
import { useCatalog, type CatalogIndex } from '../../lib/useCatalog';
import { Pestanas, Pildoras } from '../../ui/elegir';
import './trayectorias.css';

type Tab = 'camino' | 'malla' | 'mapa' | 'escalera' | 'nivel';
const SUBJECT_LABEL = (a: string) => (a.startsWith('Historia') ? 'Historia, Geografía y Cs. Sociales' : a);
const VINCULO_CORTO: Record<Vinculo, string> = { directo: 'Directo', progresion: 'Progresión a Directo', indirecto: 'Indirecto' };
const testName = (p: Prueba, index: CatalogIndex) => `SIMCE ${index.cursoName(p.curso)}`;
const semColor = (lineId: string) => semanticLineInfo(lineId).color;

interface Shared {
  index: CatalogIndex;
  all: Prueba[];
  perOa: Map<string, number>;
  subject: string;
  setSubject: (s: string) => void;
  subjects: string[];
}

export function Trayectorias() {
  const { index, error } = useCatalog();
  const t = useTables(['materials']);
  const perOa = useMemo(() => materialsPerOa(t.data.materials ?? []), [t.data.materials]);
  const all = useMemo(() => (index ? pruebas(index.cat) : []), [index]);
  const subjects = useMemo(() => [...new Set(all.map((p) => p.asignatura))], [all]);
  const [tab, setTab] = useRecordado<Tab>('material/Trayectorias.tab', 'camino');
  const [subjectSel, setSubject] = useRecordado('material/Trayectorias.subjectSel', 'Matemática');
  const subject = subjects.includes(subjectSel) ? subjectSel : (subjects[0] ?? '');
  const [goal, setGoal] = useRecordado<{ prueba: string; std: string }>('material/Trayectorias.goal', { prueba: '', std: '' });
  const [line, setLine] = useRecordado('material/Trayectorias.line', '');
  // Objetivo y estándar de la malla viven aquí: siguen puestos al cambiar de vista.
  const [pinnedId, setPinnedId] = useRecordado('material/Trayectorias.pinnedId', '');
  const [stdId, setStd] = useRecordado('material/Trayectorias.stdId', '');
  const ir = (id: Tab) => {
    if (id === tab) return;
    if (tab === 'malla' && stdId) {
      const p = all.find((x) => x.standards.some((s) => s.id === stdId));
      if (p) setGoal({ prueba: p.id, std: stdId });
    } else if (id === 'malla' && (tab === 'mapa' || tab === 'nivel') && goal.std && !pinnedId) {
      setStd(goal.std);
    }
    setTab(id);
  };
  const toMapa = (p: Prueba, s?: CatEstandar) => (setSubject(p.asignatura), setGoal({ prueba: p.id, std: s?.id ?? '' }), setTab('mapa'));
  const toEscalera = (s: CatEstandar) => (setSubject(s.asignatura), setLine(semanticLineOf(s)), setTab('escalera'));
  const downloadExcel = () => {
    if (!index || !all.length) return;
    downloadBytes('OA_por_estandar.xlsx', buildXlsx(oaPorEstandarSheets(index, all, perOa)), XLSX_MIME);
  };

  return (
    <section className="mt-page mt-tray-page" aria-label="Trayectorias SIMCE">
      <MtHead
        title="Trayectorias SIMCE"
        subtitle={PREGUNTA[tab]}
        actions={
          <button type="button" className="mt-btn sm" disabled={!index || !all.length} onClick={downloadExcel}>
            <Download size={14} aria-hidden="true" /> Descargar OA por estándar (Excel)
          </button>
        }
      />
      <Pestanas
        label="Vistas de Trayectorias SIMCE"
        value={tab === 'mapa' ? 'malla' : tab}
        onChange={ir}
        opciones={[
          { id: 'camino', label: 'Camino al estándar', icon: <Route size={15} aria-hidden="true" />, title: PREGUNTA.camino },
          { id: 'malla', label: 'Malla', icon: <LayoutGrid size={15} aria-hidden="true" />, title: PREGUNTA.malla },
          { id: 'escalera', label: 'Escalera 2°B → 2°M', icon: <TrendingUp size={15} aria-hidden="true" />, title: PREGUNTA.escalera },
          { id: 'nivel', label: 'Subir de nivel', icon: <Rocket size={15} aria-hidden="true" />, title: PREGUNTA.nivel },
        ]}
      />
      <Status loading={t.loading} error={t.error ?? error} onRetry={() => void t.refresh()} />
      {index && all.length && pinnedId && tab !== 'malla' ? <Progresion index={index} all={all} subject={subject} oaId={pinnedId} onElegir={setPinnedId} onMalla={() => setTab('malla')} onSoltar={() => setPinnedId('')} /> : null}
      {!index || !all.length ? (
        !error ? <p className="mt-muted">Cargando catálogo curricular…</p> : null
      ) : (
        (() => {
          const shared: Shared = { index, all, perOa, subject, setSubject, subjects };
          if (tab === 'camino') return <CaminoEstandar {...shared} />;
          if (tab === 'malla') return <Malla {...shared} pinnedId={pinnedId} setPinnedId={setPinnedId} stdId={stdId} setStd={setStd} onIr={ir} onMapa={toMapa} onEscalera={toEscalera} />;
          if (tab === 'mapa') return <Mapa {...shared} goal={goal} setGoal={setGoal} onIr={ir} onEscalera={toEscalera} />;
          if (tab === 'escalera') return <Escalera {...shared} line={line} setLine={setLine} onMapa={toMapa} />;
          return <SubirNivel {...shared} goal={goal} setGoal={setGoal} />;
        })()
      )}
      {index ? <p className="mt-muted small">Fuente: Estándares de Aprendizaje de la Agencia de Calidad de la Educación y Bases Curriculares (catálogo {index.cat.catalog_version}).</p> : null}
    </section>
  );
}

/** Título de una vista, bajo el de la página. */
function Titulo({ title, subtitle, actions }: { title: string; subtitle: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mt-head mt-head-vista">
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
      {actions ? <div className="mt-head-actions">{actions}</div> : null}
    </header>
  );
}

/** A qué pregunta responde cada vista. */
const PREGUNTA: Record<Tab, string> = {
  camino: '¿Qué hay que enseñar para llegar a cada estándar, y con qué material?',
  malla: '¿Qué viene antes y después de un objetivo?',
  mapa: '¿Cómo se construye un estándar curso a curso?',
  escalera: '¿Cómo crece una habilidad de 2° básico a 2° medio?',
  nivel: '¿Qué falta para subir de nivel?',
};

interface Foco {
  pinnedId: string;
  setPinnedId: (id: string) => void;
  stdId: string;
  setStd: (id: string) => void;
}

/** La malla se ve con todos los cursos o solo lo que lleva a una prueba, con sus estándares al final. */
function AlcanceMalla({ tab, onIr }: { tab: 'malla' | 'mapa'; onIr: (id: Tab) => void }) {
  return (
    <div>
      <div className="mt-step">Qué mostrar</div>
      <Pestanas
        menor
        label="Alcance de la malla"
        value={tab}
        onChange={onIr}
        opciones={[
          { id: 'malla', label: 'Todos los cursos', icon: <LayoutGrid size={14} aria-hidden="true" /> },
          { id: 'mapa', label: 'Hacia una prueba SIMCE', icon: <Compass size={14} aria-hidden="true" /> },
        ]}
      />
    </div>
  );
}

/** El objetivo fijado en la malla, con lo que viene antes y después, a la vista en las demás pestañas. */
function Progresion({ index, all, subject, oaId, onElegir, onMalla, onSoltar }: Pick<Shared, 'index' | 'all' | 'subject'> & { oaId: string; onElegir: (id: string) => void; onMalla: () => void; onSoltar: () => void }) {
  const cols = useMemo(() => mallaColumns(index.cat, subject, all), [index, subject, all]);
  const oas = useMemo(() => cols.flatMap((c) => c.oas), [cols]);
  const oa = oas.find((o) => o.id === oaId);
  const rel = useMemo(() => (oa ? relations(cols, oa, index.std, subject) : null), [cols, oa, index, subject]);
  if (!oa || !rel) return null;
  const lista = (ids: Set<string>) => {
    const l = oas.filter((o, i) => ids.has(o.id) && oas.indexOf(o) === i);
    if (!l.length) return <span className="mt-muted">—</span>;
    return (
      <>
        {l.slice(0, 4).map((o) => (
          <button key={o.id} type="button" className="mt-btn xs" title={o.descripcion} onClick={() => onElegir(o.id)}>
            {index.cursoName(o.curso)} · {o.codigo}
          </button>
        ))}
        {l.length > 4 ? <span className="mt-muted small">y {l.length - 4} más</span> : null}
      </>
    );
  };
  return (
    <div className="mt-panel mt-progresion no-print" role="group" aria-label="Progresión del objetivo elegido">
      <p>
        <span className="mt-step">Antes</span> {lista(rel.before)}
      </p>
      <p>
        <span className="mt-step">Objetivo</span> <strong>{index.cursoName(oa.curso)} · {oa.codigo}</strong> <span className="mt-pro-txt">{oa.descripcion}</span>
      </p>
      <p>
        <span className="mt-step">Después</span> {lista(rel.after)}
      </p>
      <span className="mt-row-actions">
        <button type="button" className="mt-btn xs" onClick={onMalla}>
          Ver en la malla
        </button>
        <button type="button" className="mt-btn xs" onClick={onSoltar} aria-label="Dejar de seguir este objetivo">
          <X size={12} aria-hidden="true" />
        </button>
      </span>
    </div>
  );
}

function SubjectSeg({ subject, subjects, setSubject }: Pick<Shared, 'subject' | 'subjects' | 'setSubject'>) {
  return <Pildoras label="Asignatura" value={subject} onChange={setSubject} opciones={subjects.map((s) => ({ id: s, label: SUBJECT_LABEL(s) }))} />;
}

function TestCards({ list, value, onChange, meta, index }: { list: Prueba[]; value: string; onChange: (id: string) => void; meta: (p: Prueba) => string; index: CatalogIndex }) {
  return (
    <div className="mt-test-cards" role="group" aria-label="Hito SIMCE">
      {list.map((p) => (
        <button key={p.id} className={`mt-test-card ${p.id === value ? 'active' : ''}`} aria-pressed={p.id === value} onClick={() => onChange(p.id)}>
          <strong>{testName(p, index)}</strong>
          <span>{meta(p)}</span>
        </button>
      ))}
    </div>
  );
}

const recBadge = (n: number) => (n ? <span className="mt-badge ok">{n} rec.</span> : <span className="mt-badge warn">Brecha</span>);

/* ---------- Malla interactiva ---------- */

interface SvgEdge {
  id: string;
  d: string;
  kind: 'before' | 'after' | 'direct';
}

function Malla({
  index,
  all,
  perOa,
  subject,
  setSubject,
  subjects,
  pinnedId,
  setPinnedId,
  stdId,
  setStd,
  onIr,
  onMapa,
  onEscalera,
}: Shared & Foco & { onIr: (id: Tab) => void; onMapa: (p: Prueba, s?: CatEstandar) => void; onEscalera: (s: CatEstandar) => void }) {
  const copy = useCopy();
  const stds = index.std;
  const cols = useMemo(() => mallaColumns(index.cat, subject, all), [index, subject, all]);
  const tests = useMemo(() => all.filter((p) => p.asignatura === subject), [all, subject]);
  const lines = useMemo(() => [...new Set(cols.flatMap((c) => c.oas.map((o) => oaSemanticLine(o, stds, subject))).filter(Boolean))], [cols, stds, subject]);
  const [line, setLine] = useRecordado('material/Trayectorias.line141', '');
  const [q, setQ] = useRecordado('material/Trayectorias.q', '');
  const [arrows, setArrows] = useRecordado('material/Trayectorias.arrows', true);
  const [gaps, setGaps] = useRecordado('material/Trayectorias.gaps', false);
  const [hoveredId, setHoveredId] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const mallaRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const prevSigRef = useRef('');
  const [svgData, setSvgData] = useState<{ w: number; h: number; paths: SvgEdge[] }>({ w: 0, h: 0, paths: [] });

  const words = useMemo(() => norm(q).split(/\s+/).filter(Boolean), [q]);
  const visible = useCallback(
    (o: CatOa) => (!line || oaSemanticLines(o, stds, subject).includes(line)) && words.every((w) => norm(`${o.codigo} ${o.descripcion} ${o.eje}`).includes(w)),
    [line, stds, subject, words],
  );
  const allColOas = useMemo(() => cols.flatMap((c) => c.oas), [cols]);
  const activeId = pinnedId || hoveredId;
  const focus = useMemo(() => (activeId ? allColOas.find((o) => o.id === activeId) ?? null : null), [activeId, allColOas]);
  const pinnedOa = useMemo(() => (pinnedId ? allColOas.find((o) => o.id === pinnedId) ?? null : null), [pinnedId, allColOas]);
  const rel = useMemo(() => (focus ? relations(cols, focus, stds, subject) : { before: new Set<string>(), after: new Set<string>() }), [cols, focus, stds, subject]);
  const selectedStd = stdId ? stds.get(stdId) ?? null : null;
  const required = useMemo(() => new Set(stdId ? index.oasDeEstandar(stdId).map((o) => o.id) : []), [stdId, index]);
  const gapCount = useMemo(() => cols.flatMap((c) => c.oas).filter((o) => oaStandards(o, stds, subject).length && !perOa.get(o.id)).length, [cols, stds, subject, perOa]);
  const shown = useMemo(() => cols.reduce((n, c) => n + c.oas.filter(visible).length, 0), [cols, visible]);

  // Tecla Escape para liberar foco fijado, hover o estándar seleccionado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pinnedId) {
        setPinnedId('');
        setHoveredId('');
      } else if (hoveredId) setHoveredId('');
      else if (stdId) setStd('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinnedId, hoveredId, stdId]);

  const computeArrows = useCallback(() => {
    const scrollEl = scrollRef.current;
    const mallaEl = mallaRef.current;
    if (!scrollEl || !mallaEl || !arrows || (!focus && !stdId)) {
      if (prevSigRef.current !== '') {
        prevSigRef.current = '';
        setSvgData({ w: 0, h: 0, paths: [] });
      }
      return;
    }

    const wrapRect = scrollEl.getBoundingClientRect();
    const ox = scrollEl.scrollLeft - wrapRect.left;
    const oy = scrollEl.scrollTop - wrapRect.top;
    const w = Math.max(scrollEl.scrollWidth, mallaEl.scrollWidth);
    const h = Math.max(scrollEl.scrollHeight, mallaEl.scrollHeight);
    const paths: SvgEdge[] = [];

    const edgeBetween = (fromId: string, toId: string, kind: SvgEdge['kind']) => {
      const aEl = cardRefs.current.get(fromId);
      const bEl = cardRefs.current.get(toId);
      if (!aEl || !bEl) return;
      const a = aEl.getBoundingClientRect();
      const b = bEl.getBoundingClientRect();
      if (!a.width || !b.width) return;
      const x1 = a.right + ox;
      const y1 = (a.top + a.bottom) / 2 + oy;
      const x2 = b.left + ox;
      const y2 = (b.top + b.bottom) / 2 + oy;
      const span = Math.max(26, Math.abs(x2 - x1) * 0.45);
      const d = `M${x1.toFixed(1)},${y1.toFixed(1)} C${(x1 + span).toFixed(1)},${y1.toFixed(1)} ${(x2 - span).toFixed(1)},${y2.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
      paths.push({ id: `${kind}-${fromId}-${toId}`, d, kind });
    };

    if (focus) {
      for (const bId of rel.before) edgeBetween(bId, focus.id, 'before');
      for (const aId of rel.after) edgeBetween(focus.id, aId, 'after');
    } else if (stdId) {
      const colLists = cols.map((c) => c.oas.filter((o) => required.has(o.id) && visible(o))).filter((list) => list.length > 0);
      for (let i = 0; i < colLists.length - 1; i++) {
        const fromList = colLists[i]!;
        const toList = colLists[i + 1]!;
        for (const from of fromList.slice(0, 6)) {
          for (const to of toList.slice(0, 6)) edgeBetween(from.id, to.id, 'direct');
        }
      }
    }

    const sig = `${Math.round(w)}x${Math.round(h)}:${paths.map((p) => `${p.id}=${p.d}`).join('|')}`;
    if (sig !== prevSigRef.current) {
      prevSigRef.current = sig;
      setSvgData({ w, h, paths });
    }
  }, [arrows, focus, stdId, rel, cols, required, visible]);

  useEffect(() => {
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(computeArrows);
    };
    schedule();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    if (ro && mallaRef.current) ro.observe(mallaRef.current);
    if (ro && scrollRef.current) ro.observe(scrollRef.current);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [computeArrows]);

  const focusOaAndScroll = (oaId: string) => {
    setPinnedId(oaId);
    setHoveredId('');
    requestAnimationFrame(() => {
      cardRefs.current.get(oaId)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    });
  };

  // Datos para la ficha detallada inferior de 3 columnas.
  const detailStds = focus ? oaStandards(focus, stds, subject) : selectedStd ? [selectedStd] : [];
  const firstStd = detailStds[0] ?? null;
  const firstStdPrueba = firstStd ? tests.find((p) => p.curso === firstStd.curso) ?? tests[0] ?? null : null;
  const oaById = useMemo(() => new Map(allColOas.map((o) => [o.id, o])), [allColOas]);
  const groupByCourse = (ids: Iterable<string>) => {
    const out: { curso: string; nombre: string; oas: CatOa[] }[] = [];
    const seen = new Set<string>();
    for (const c of cols) {
      const list = c.oas.filter((o) => {
        if (seen.has(o.id)) return false;
        for (const id of ids) {
          if (id === o.id) {
            seen.add(o.id);
            return true;
          }
        }
        return false;
      });
      if (list.length) out.push({ curso: c.curso, nombre: c.nombre, oas: list });
    }
    return out;
  };
  const beforeGroups = focus ? groupByCourse(rel.before) : [];
  const afterGroups = focus ? groupByCourse(rel.after) : [];
  const requiredGroups = !focus && selectedStd ? groupByCourse(required) : [];
  const bankOa = focus ?? requiredGroups[0]?.oas[0] ?? null;

  return (
    <>
      <Titulo
        title="Malla de progresión curricular"
        subtitle={
          <>
            Explora los <strong>Objetivos de Aprendizaje (OA)</strong> organizados curso a curso al estilo de una <strong>malla curricular interactiva</strong>. Pasa el cursor para previsualizar o haz clic en cualquier OA para fijar en <strong className="mt-blue">azul lo que se construye antes</strong> y en <strong className="mt-green">verde lo que proyecta después</strong> a lo largo de 1°B → 2°M.
          </>
        }
      />
      <div className="mt-panel mt-form-panel">
        <div className="mt-tray-controls">
          <div>
            <div className="mt-step">Asignatura</div>
            <SubjectSeg subject={subject} subjects={subjects} setSubject={(s) => (setSubject(s), setLine(''), setStd(''), setPinnedId(''), setHoveredId(''))} />
          </div>
          <AlcanceMalla tab="malla" onIr={onIr} />
        </div>
        <div>
          <div className="mt-step">Filtrar por línea longitudinal (opcional: simplifica la vista)</div>
          <MtPills label="Línea de progresión" value={line} onChange={setLine} options={[{ value: '', label: `Todas las líneas (${lines.length})` }, ...lines.map((l) => ({ value: l, label: semanticLineInfo(l).label, dot: semColor(l) }))]} />
        </div>
        <div className="mt-tray-tools">
          {tests.length ? (
            <label className="mt-inline-field">
              <span>Iluminar estándar:</span>
              <select value={stdId} onChange={(e) => (setStd(e.target.value), setPinnedId(''), setHoveredId(''))}>
                <option value="">— Selecciona un estándar para ver sus OA requeridos —</option>
                {tests.map((p) => (
                  <optgroup key={p.id} label={testName(p, index)}>
                    {p.standards.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.codigo} · {s.tema} ({s.nivel_minimo})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ) : null}
          <label className="mt-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar OA o tema…" aria-label="Buscar OA o tema" />
          </label>
          <label className="mt-check mt-check-pill">
            <input type="checkbox" checked={arrows} onChange={(e) => setArrows(e.target.checked)} /> Flechas Bézier de progresión
          </label>
          <label className="mt-check mt-check-pill">
            <input type="checkbox" checked={gaps} onChange={(e) => setGaps(e.target.checked)} /> Brechas ({gapCount})
          </label>
        </div>
      </div>
      <div className="mt-panel mt-malla-legend">
        <div className="mt-malla-pinbar">
          <div className="mt-legend">
            <span>
              <i className="lg focus" /> OA en foco
            </span>
            <span>
              <i className="lg before" /> Base previa (lograr antes)
            </span>
            <span>
              <i className="lg after" /> Progresión posterior (después)
            </span>
            <span>
              <i className="lg direct" /> Directo al Estándar SIMCE
            </span>
          </div>
          {pinnedOa ? (
            <div className="mt-badges">
              <span className="mt-badge navy">
                <Pin size={11} aria-hidden="true" /> Foco fijado: {index.cursoName(pinnedOa.curso)} · {pinnedOa.codigo}
              </span>
              <button type="button" className="mt-btn xs" onClick={() => (setPinnedId(''), setHoveredId(''))}>
                <X size={12} aria-hidden="true" /> Liberar foco (Esc)
              </button>
            </div>
          ) : hoveredId && oaById.get(hoveredId) ? (
            <span className="mt-badge neutral">
              Previsualizando: {index.cursoName(oaById.get(hoveredId)!.curso)} · {oaById.get(hoveredId)!.codigo} (clic para fijar)
            </span>
          ) : null}
        </div>
        <p className="mt-muted small" role="status">
          Mostrando <strong>{shown} OA</strong> en <strong>{cols.length} cursos</strong> · Pasa el cursor para previsualizar o haz clic en un OA para fijar su ruta longitudinal
        </p>
      </div>
      <div className="mt-panel mt-malla-wrap">
        <div className="mt-malla-scroll" ref={scrollRef}>
          <div className="mt-malla-stage">
            <div className="mt-malla" ref={mallaRef} role="list" aria-label="Malla curricular">
              {cols.map((c) => {
                const list = c.oas.filter(visible);
                return (
                  <div key={c.curso} className="mt-malla-col" role="listitem" aria-label={c.nombre}>
                    <div className={`mt-malla-head ${c.prueba ? 'simce' : ''}`}>
                      <div>
                        <strong>{c.nombre}</strong>
                        <span className="mt-malla-count tabular">{c.oas.length}</span>
                      </div>
                      {c.prueba ? <span className="mt-badge warn">SIMCE {c.nombre}</span> : <span className="mt-muted small">Base curricular</span>}
                    </div>
                    {list.map((o) => {
                      const st = oaStandards(o, stds, subject);
                      const l = st[0] ? semanticLineOf(st[0]) : '';
                      const isFocus = focus?.id === o.id;
                      const cls = [
                        isFocus ? 'focus' : '',
                        rel.before.has(o.id) ? 'before' : '',
                        rel.after.has(o.id) ? 'after' : '',
                        required.has(o.id) ? 'direct' : '',
                        (focus || stdId) && !isFocus && !rel.before.has(o.id) && !rel.after.has(o.id) && !required.has(o.id) ? 'dim' : '',
                        gaps && st.length && !perOa.get(o.id) ? 'gap' : '',
                      ].join(' ');
                      return (
                        <button
                          key={o.id}
                          ref={(el) => {
                            if (el) cardRefs.current.set(o.id, el);
                            else cardRefs.current.delete(o.id);
                          }}
                          className={`mt-malla-oa ${cls}`}
                          style={{ borderLeftColor: semColor(l) }}
                          aria-pressed={pinnedId === o.id}
                          title={o.descripcion}
                          onMouseEnter={() => {
                            if (!pinnedId) setHoveredId(o.id);
                          }}
                          onMouseLeave={() => {
                            if (!pinnedId) setHoveredId((prev) => (prev === o.id ? '' : prev));
                          }}
                          onClick={() => {
                            setPinnedId(pinnedId === o.id ? '' : o.id);
                            setHoveredId('');
                          }}
                        >
                          <span className="mt-malla-oa-top">
                            <strong className="mono">{o.codigo}</strong>
                            <span className={`mt-malla-dot ${perOa.get(o.id) ? 'ok' : st.length ? 'gap' : ''}`} aria-label={perOa.get(o.id) ? 'Con material' : 'Sin material'} />
                          </span>
                          <span className="mt-malla-desc">{o.descripcion}</span>
                          <span className="mt-malla-foot">
                            <span>{l ? semanticLineInfo(l).label : 'Sin estándar'}</span>
                            {st.length ? <span className="mono">{st.length} est.</span> : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            {arrows && svgData.paths.length > 0 ? (
              <svg className="mt-malla-svg" width={svgData.w} height={svgData.h} aria-hidden="true">
                <defs>
                  <marker id="mt-arr-before" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M0,1 L9,5 L0,9 z" fill="#2563eb" />
                  </marker>
                  <marker id="mt-arr-after" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M0,1 L9,5 L0,9 z" fill="#059669" />
                  </marker>
                  <marker id="mt-arr-direct" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                    <path d="M0,1 L9,5 L0,9 z" fill="#d97706" />
                  </marker>
                </defs>
                {svgData.paths.map((e) => (
                  <path key={e.id} d={e.d} className={`mt-malla-edge ${e.kind}`} markerEnd={`url(#mt-arr-${e.kind})`} />
                ))}
              </svg>
            ) : null}
          </div>
        </div>
      </div>

      {focus || selectedStd ? (
        <section className="mt-panel mt-malla-detail" aria-label={focus ? `Ficha de ${focus.codigo}` : `Ficha de ${selectedStd?.codigo}`}>
          {/* Columna 1: OA o estándar seleccionado */}
          <div className="mt-malla-detail-col">
            <div className="mt-step">{focus ? '1. Objetivo de Aprendizaje seleccionado' : '1. Estándar SIMCE seleccionado'}</div>
            {focus ? (
              <>
                <div className="mt-badges">
                  <span className="mt-badge navy mono">{focus.codigo}</span>
                  <span className="mt-badge neutral">{index.cursoName(focus.curso)}</span>
                  <span className="mt-badge neutral">{index.asigName(focus.asignatura)}</span>
                  {recBadge(perOa.get(focus.id) ?? 0)}
                </div>
                <p className="mt-malla-detail-desc">{focus.descripcion}</p>
                <div className="mt-muted small">
                  Eje: <strong>{focus.eje}</strong>
                  {focus.unidades.length ? ` · Ref. MINEDUC: U${focus.unidades.join(', U')}` : ''}
                </div>
                {firstStd ? (
                  <div className="mt-muted small">
                    Línea longitudinal: <strong>{semanticLineInfo(semanticLineOf(firstStd)).label}</strong>
                  </div>
                ) : null}
                <div className="mt-row-actions mt-malla-detail-actions">
                  <button type="button" className="mt-btn xs" onClick={() => copy(`${index.cursoName(focus.curso)} ${focus.codigo}: ${focus.descripcion}`, 'OA copiado.')}>
                    <Copy size={12} aria-hidden="true" /> Copiar OA
                  </button>
                </div>
              </>
            ) : selectedStd ? (
              <>
                <div className="mt-badges">
                  <span className="mt-badge navy mono">{selectedStd.codigo}</span>
                  <span className="mt-badge neutral">{selectedStd.eje}</span>
                  <span className="mt-badge ok">{required.size} OA vinculados</span>
                </div>
                <h3 className="mt-malla-detail-title">{selectedStd.tema}</h3>
                <p className="mt-muted small">
                  {selectedStd.documento} · Tramo: <strong>{selectedStd.tramo}</strong> · Nivel mínimo: <strong>{selectedStd.nivel_minimo}</strong>
                </p>
                <p className="mt-muted small">
                  Línea longitudinal: <strong>{semanticLineInfo(semanticLineOf(selectedStd)).label}</strong>
                </p>
              </>
            ) : null}
          </div>

          {/* Columna 2: Estándares asociados con los 3 niveles */}
          <div className="mt-malla-detail-col">
            <div className="mt-step">2. Estándares asociados (3 niveles)</div>
            {detailStds.length === 0 ? (
              <p className="mt-muted small">Este OA no está vinculado directamente a un estándar SIMCE en el catálogo.</p>
            ) : (
              <div className="mt-malla-std-list">
                {detailStds.slice(0, 3).map((s) => {
                  const insuf = insuficienteText(s.puntaje_elemental);
                  return (
                    <div key={s.id} className="mt-malla-std-box">
                      <div className="mt-badges">
                        <span className="mt-badge navy mono">{s.codigo}</span>
                        <strong className="small">{s.tema}</strong>
                      </div>
                      <div className="mt-tier adec">
                        <span className="mt-tier-label">Adecuado ({s.puntaje_adecuado})</span>
                        <p>{s.descriptor_adecuado || <span className="mt-muted">No se describe en este nivel.</span>}</p>
                      </div>
                      <div className="mt-tier elem">
                        <span className="mt-tier-label">Elemental ({s.puntaje_elemental})</span>
                        <p>{s.descriptor_elemental || <span className="mt-muted">No se describe en este nivel.</span>}</p>
                      </div>
                      <div className="mt-tier ins">
                        <span className="mt-tier-label">Insuficiente{insuf ? ` (${insuf})` : ''}</span>
                        <p>No alcanza aún lo descrito en el nivel Elemental para este indicador.</p>
                      </div>
                    </div>
                  );
                })}
                {detailStds.length > 3 ? <p className="mt-muted small">Y {detailStds.length - 3} estándares adicionales vinculados a este OA.</p> : null}
              </div>
            )}
          </div>

          {/* Columna 3: Navegación Antes / Después y accesos directos */}
          <div className="mt-malla-detail-col">
            <div className="mt-step">{focus ? '3. Navegación Antes / Después' : '3. OA requeridos y accesos directos'}</div>
            {focus ? (
              <div className="mt-malla-nav-groups">
                <div>
                  <span className="mt-malla-nav-label mt-blue">
                    <ArrowLeft size={12} aria-hidden="true" /> Antes ({rel.before.size} OA)
                  </span>
                  {beforeGroups.length === 0 ? (
                    <p className="mt-muted small">Es punto de partida de esta trayectoria.</p>
                  ) : (
                    beforeGroups.map((g) => (
                      <div key={g.curso} className="mt-malla-nav-course">
                        <span className="mt-rung-course">{g.nombre}:</span>
                        <div className="mt-oa-chips">
                          {g.oas.map((o) => (
                            <button key={o.id} type="button" className="mt-oa-chip v-progresion" title={o.descripcion} onClick={() => focusOaAndScroll(o.id)}>
                              {o.codigo}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div>
                  <span className="mt-malla-nav-label mt-green">
                    <ArrowRight size={12} aria-hidden="true" /> Después ({rel.after.size} OA)
                  </span>
                  {afterGroups.length === 0 ? (
                    <p className="mt-muted small">Es la meta final de esta trayectoria en el catálogo.</p>
                  ) : (
                    afterGroups.map((g) => (
                      <div key={g.curso} className="mt-malla-nav-course">
                        <span className="mt-rung-course">{g.nombre}:</span>
                        <div className="mt-oa-chips">
                          {g.oas.map((o) => (
                            <button key={o.id} type="button" className="mt-oa-chip v-directo" title={o.descripcion} onClick={() => focusOaAndScroll(o.id)}>
                              {o.codigo}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-malla-nav-groups">
                {requiredGroups.map((g) => (
                  <div key={g.curso} className="mt-malla-nav-course">
                    <span className="mt-rung-course">{g.nombre}:</span>
                    <div className="mt-oa-chips">
                      {g.oas.map((o) => (
                        <button key={o.id} type="button" className="mt-oa-chip v-progresion" title={o.descripcion} onClick={() => focusOaAndScroll(o.id)}>
                          {o.codigo}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-malla-ctas">
              {bankOa ? (
                <button type="button" className="mt-btn sm primary" onClick={() => openBancoWith({ curso: bankOa.curso, asignatura: bankOa.asignatura, oa: bankOa.id })}>
                  <Bookmark size={13} aria-hidden="true" /> Ver en el banco
                </button>
              ) : null}
              {firstStd && firstStdPrueba ? (
                <button type="button" className="mt-btn sm" onClick={() => onMapa(firstStdPrueba, firstStd)}>
                  <Compass size={13} aria-hidden="true" /> Ver hacia la prueba
                </button>
              ) : null}
              {firstStd ? (
                <button type="button" className="mt-btn sm" onClick={() => onEscalera(firstStd)}>
                  <TrendingUp size={13} aria-hidden="true" /> Ver en Escalera
                </button>
              ) : null}
            </div>
          </div>
        </section>
      ) : (
        <div className="mt-panel mt-help">
          <LayoutGrid size={20} aria-hidden="true" />
          <div>
            <strong>¿Cómo usar la malla?</strong>
            <p>
              Pasa el cursor sobre cualquier tarjeta de <strong>OA</strong> para previsualizar en <strong className="mt-blue">azul su base previa</strong> y en <strong className="mt-green">verde su progresión longitudinal (1°B → 2°M)</strong>. Haz clic para fijar el foco y explorar la ficha detallada inferior, o pulsa <kbd>Esc</kbd> para liberar.
            </p>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------- Malla hacia una prueba SIMCE ---------- */

const NIVEL_SELECT: { value: '' | NivelMinimo; label: string }[] = [
  { value: '', label: 'Nivel: Todos' },
  { value: 'elemental', label: 'Exigidos desde Elemental' },
  { value: 'adecuado', label: 'Exigidos desde Adecuado' },
  { value: 'expectativa', label: 'Solo Expectativa Curricular' },
];
const W = 100;
const H = 30;
const GAP = 6;
const COL = W + 24;
const SW = 140;
const SH = 36;
const TOP = 40;

type MapSel = { kind: 'std'; id: string } | { kind: 'oa'; id: string };

function Mapa({ index, all, perOa, subject, setSubject, subjects, goal, setGoal, onIr, onEscalera }: Shared & { goal: { prueba: string; std: string }; setGoal: (g: { prueba: string; std: string }) => void; onIr: (id: Tab) => void; onEscalera: (s: CatEstandar) => void }) {
  const copy = useCopy();
  const tests = all.filter((p) => p.asignatura === subject);
  const prueba = tests.find((p) => p.id === goal.prueba) ?? tests[0]!;
  const [alcance, setAlcance] = useRecordado<Alcance>('material/Trayectorias.alcance', 'completo');
  const [eje, setEje] = useRecordado('material/Trayectorias.eje', '');
  const [nivel, setNivel] = useRecordado<'' | NivelMinimo>('material/Trayectorias.nivel', '');
  const [gaps, setGaps] = useRecordado('material/Trayectorias.gaps675', false);
  const [pinned, setPinned] = useState<MapSel>(() => ({ kind: 'std', id: goal.std }));
  const [hovered, setHovered] = useState<MapSel | null>(null);

  useEffect(() => {
    if (goal.std) setPinned({ kind: 'std', id: goal.std });
  }, [goal.std]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (hovered) setHovered(null);
      else if (pinned.kind === 'oa') setPinned({ kind: 'std', id: goal.std || prueba.standards[0]!.id });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hovered, pinned.kind, goal.std, prueba.standards]);

  const ejes = [...new Set(prueba.standards.map((s) => s.eje))];
  const stdList = prueba.standards.filter((s) => (!eje || s.eje === eje) && (!nivel || nivelMinimo(s) === nivel));
  const fallbackStd = prueba.standards.find((s) => s.id === goal.std) ?? stdList[0] ?? prueba.standards[0]!;

  const allSteps = (a: Alcance) => new Set(prueba.standards.flatMap((s) => route(index.cat, index.oasDeEstandar(s.id), s.id, a).map((x) => x.curso)));
  const coursesCompleto = allSteps('completo');
  const coursesInmediato = allSteps('inmediato');
  const columns = mallaColumns(index.cat, subject, all).filter((c) => (alcance === 'completo' ? coursesCompleto : coursesInmediato).has(c.curso));
  const colOas = columns.flatMap((c) => c.oas);
  const colOaMap = new Map(colOas.map((o) => [o.id, o]));
  const pruebaStdMap = new Map(prueba.standards.map((s) => [s.id, s]));

  // Selección activa (hover previsualiza, clic fija) con respaldo seguro al estándar.
  const rawSel = hovered ?? pinned;
  const activeOa = rawSel.kind === 'oa' ? colOaMap.get(rawSel.id) ?? null : null;
  const activeStd = activeOa ? null : (rawSel.kind === 'std' ? pruebaStdMap.get(rawSel.id) : null) ?? fallbackStd;
  const std = activeStd ?? fallbackStd;

  const steps = route(index.cat, index.oasDeEstandar(std.id), std.id, alcance);
  const stepOas = new Map(steps.flatMap((s) => s.oas.map((o) => [o.id, o.estandares_simce.find((e) => e.id === std.id)?.vinculo ?? 'indirecto'] as const)));
  const oaLinkedStds = activeOa
    ? activeOa.estandares_simce
        .filter((e) => pruebaStdMap.has(e.id) && (alcance === 'completo' || e.vinculo !== 'indirecto'))
        .map((e) => ({ std: pruebaStdMap.get(e.id)!, vinculo: e.vinculo }))
    : [];
  const oaLinkedIds = new Set(oaLinkedStds.map((x) => x.std.id));

  const totalOas = new Set(prueba.standards.flatMap((s) => index.oasDeEstandar(s.id).filter((o) => columns.some((c) => c.curso === o.curso)).map((o) => o.id))).size;
  const gapCount = new Set(prueba.standards.flatMap((s) => index.oasDeEstandar(s.id)).filter((o) => !perOa.get(o.id)).map((o) => o.id)).size;
  const routeTotal = steps.reduce((n, s) => n + s.oas.length, 0);

  const pinStd = (stdId: string) => {
    setPinned({ kind: 'std', id: stdId });
    setGoal({ prueba: prueba.id, std: stdId });
  };
  const pinOa = (oaId: string) => setPinned({ kind: 'oa', id: oaId });

  const maxRows = Math.max(1, ...columns.map((c) => c.oas.length));
  const height = TOP + Math.max(maxRows * (H + GAP), stdList.length * (SH + GAP)) + 8;
  const stdX = columns.length * COL + 20;
  const width = stdX + SW;
  const pos = new Map<string, { x: number; y: number }>();
  columns.forEach((c, ci) => c.oas.forEach((o, i) => pos.set(o.id, { x: ci * COL, y: TOP + i * (H + GAP) })));
  const stdCenterY = (stdId: string) => TOP + Math.max(0, stdList.findIndex((s) => s.id === stdId)) * (SH + GAP) + SH / 2;
  const stdY = stdCenterY(std.id);
  const insufText = insuficienteText(prueba.puntajeElemental);
  const activeOaLine = activeOa ? oaSemanticLine(activeOa, index.std, subject) : '';
  const activeOaFirstStd = oaLinkedStds[0]?.std ?? (activeOa ? oaStandards(activeOa, index.std, subject)[0] ?? null : null);

  return (
    <>
      <Titulo
        title="Malla de progresión curricular"
        subtitle={
          <>
            Explora cómo convergen los <strong>Objetivos de Aprendizaje (OA)</strong> año a año hasta alcanzar cada <strong>Estándar de Aprendizaje SIMCE</strong>. Pasa el cursor o haz clic en cualquier <strong>OA o estándar</strong> para inspeccionar la relación bidireccional.
          </>
        }
      />
      <div className="mt-panel mt-form-panel">
        <div className="mt-tray-controls">
          <div>
            <div className="mt-step">Asignatura</div>
            <SubjectSeg subject={subject} subjects={subjects} setSubject={(s) => (setSubject(s), setGoal({ prueba: '', std: '' }), setPinned({ kind: 'std', id: '' }), setHovered(null), setEje(''))} />
          </div>
          <AlcanceMalla tab="mapa" onIr={onIr} />
          <div>
            <div className="mt-step">Cuánto camino mostrar</div>
            <Pildoras
              label="Alcance de la trayectoria"
              value={alcance}
              onChange={setAlcance}
              opciones={[
                { id: 'completo', label: `Cobertura completa (${coursesCompleto.size} cursos)`, icon: <GitBranch size={14} aria-hidden="true" /> },
                { id: 'inmediato', label: `Tramo inmediato (${coursesInmediato.size} cursos)`, icon: <Layers size={14} aria-hidden="true" /> },
              ]}
            />
          </div>
        </div>
        <div>
          <div className="mt-step">Prueba SIMCE</div>
          <TestCards list={tests} value={prueba.id} onChange={(id) => (setGoal({ prueba: id, std: '' }), setPinned({ kind: 'std', id: '' }), setHovered(null), setEje(''))} meta={(p) => `${p.standards.length} est. · Adecuado ≥ ${p.cutAdecuado ?? '—'} pts`} index={index} />
        </div>
        <div className="mt-std-filters">
          <span className="mt-muted small">Eje SIMCE:</span>
          <MtPills label="Eje SIMCE" value={eje} onChange={setEje} options={[{ value: '', label: `Todos (${prueba.standards.length})` }, ...ejes.map((e) => ({ value: e, label: e }))]} />
        </div>
        <div className="mt-tray-tools">
          <select aria-label="Nivel mínimo" value={nivel} onChange={(e) => setNivel(e.target.value as '' | NivelMinimo)}>
            {NIVEL_SELECT.map((n) => (
              <option key={n.value} value={n.value}>
                {n.label}
              </option>
            ))}
          </select>
          <label className="mt-check mt-check-pill">
            <input type="checkbox" checked={gaps} onChange={(e) => setGaps(e.target.checked)} /> Resaltar brechas sin material ({gapCount})
          </label>
          {pinned.kind === 'oa' && colOaMap.get(pinned.id) ? (
            <button type="button" className="mt-btn xs" onClick={() => setPinned({ kind: 'std', id: std.id })}>
              <X size={12} aria-hidden="true" /> Soltar OA ({colOaMap.get(pinned.id)!.codigo})
            </button>
          ) : null}
        </div>
      </div>
      <div className="mt-map-layout">
        <div className="mt-panel mt-map-panel">
          <div className="mt-map-head">
            <strong>
              <Compass size={15} aria-hidden="true" /> {prueba.standards[0]!.documento}
            </strong>
            <span className="mt-badge neutral">
              {totalOas} OA → {prueba.standards.length} estándares
            </span>
            <div className="mt-legend">
              <span>
                <i className="lg okdot" /> OA con material
              </span>
              <span>
                <i className="lg gapdot" /> OA sin material
              </span>
              <span>
                <i className="lg solid" /> Vínculo directo
              </span>
              <span>
                <i className="lg dashed" /> Progresión previa
              </span>
            </div>
          </div>
          <div className="mt-map-scroll">
            <div className="mt-map" style={{ width, height }}>
              <svg width={width} height={height} aria-hidden="true">
                {activeOa
                  ? oaLinkedStds.map(({ std: targetStd, vinculo }) => {
                      const p = pos.get(activeOa.id);
                      if (!p || !stdList.some((x) => x.id === targetStd.id)) return null;
                      const x1 = p.x + W;
                      const y1 = p.y + H / 2;
                      const y2 = stdCenterY(targetStd.id);
                      const mid = (x1 + stdX) / 2;
                      return <path key={`${activeOa.id}-${targetStd.id}`} d={`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${stdX},${y2}`} className={`mt-map-link oa-mode ${vinculo === 'directo' ? '' : 'dashed'}`} />;
                    })
                  : [...stepOas.entries()].map(([id, v]) => {
                      const p = pos.get(id);
                      if (!p) return null;
                      const x1 = p.x + W;
                      const y1 = p.y + H / 2;
                      const mid = (x1 + stdX) / 2;
                      return <path key={id} d={`M${x1},${y1} C${mid},${y1} ${mid},${stdY} ${stdX},${stdY}`} className={`mt-map-link ${v === 'directo' ? '' : 'dashed'}`} />;
                    })}
              </svg>
              {columns.map((c, ci) => {
                const step = !activeOa ? steps.find((s) => s.curso === c.curso) : null;
                return (
                  <div key={c.curso} className="mt-map-colhead" style={{ left: ci * COL, width: W }}>
                    <strong>{c.nombre}</strong> <span className="tabular">{c.oas.length} OA</span>
                    <span className="mt-map-colmeta">{activeOa ? (activeOa.curso === c.curso ? 'OA en foco' : '—') : step ? VINCULO_CORTO[step.vinculo] : '—'}</span>
                  </div>
                );
              })}
              {columns.flatMap((c) =>
                c.oas.map((o) => {
                  const p = pos.get(o.id)!;
                  const on = activeOa ? activeOa.id === o.id : stepOas.has(o.id);
                  const isFocusOa = activeOa?.id === o.id;
                  const n = perOa.get(o.id) ?? 0;
                  return (
                    <button
                      key={o.id}
                      className={`mt-map-oa ${on ? 'on' : ''} ${isFocusOa ? 'focus-oa' : ''} ${gaps && !n ? 'gap' : ''}`}
                      style={{ left: p.x, top: p.y, width: W, height: H }}
                      title={o.descripcion}
                      aria-pressed={pinned.kind === 'oa' && pinned.id === o.id}
                      onMouseEnter={() => setHovered({ kind: 'oa', id: o.id })}
                      onMouseLeave={() => setHovered((prev) => (prev?.kind === 'oa' && prev.id === o.id ? null : prev))}
                      onClick={() => (pinned.kind === 'oa' && pinned.id === o.id ? setPinned({ kind: 'std', id: std.id }) : pinOa(o.id))}
                      aria-label={`${c.nombre} ${o.codigo}`}
                    >
                      <span className="mt-map-oa-top">
                        <i className={n ? 'okdot' : 'gapdot'} aria-hidden="true" />
                        <strong className="mono">{o.codigo}</strong>
                        <span className={n ? 'ok' : 'warn'}>{n ? `${n} rec.` : 'Brecha'}</span>
                      </span>
                      <span className="mt-map-oa-desc">{o.descripcion}</span>
                    </button>
                  );
                }),
              )}
              <div className="mt-map-colhead goal" style={{ left: stdX, width: SW }}>
                <strong>Meta: {testName(prueba, index)}</strong>
                <span className="mt-map-colmeta">
                  Elem. {prueba.cutElemental ?? '—'} · Adec. ≥ {prueba.cutAdecuado ?? '—'}
                </span>
              </div>
              {stdList.map((s, i) => {
                const on = activeOa ? oaLinkedIds.has(s.id) : s.id === std.id;
                return (
                  <button
                    key={s.id}
                    className={`mt-map-std ${on ? 'on' : ''}`}
                    style={{ left: stdX, top: TOP + i * (SH + GAP), width: SW, height: SH }}
                    aria-pressed={pinned.kind === 'std' && pinned.id === s.id}
                    onMouseEnter={() => setHovered({ kind: 'std', id: s.id })}
                    onMouseLeave={() => setHovered((prev) => (prev?.kind === 'std' && prev.id === s.id ? null : prev))}
                    onClick={() => pinStd(s.id)}
                    aria-label={`${s.codigo} ${s.tema}`}
                  >
                    <strong className="mono">{s.codigo}</strong>
                    <span>{s.tema}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Panel inspector dual: OA ↔ Estándares */}
        {activeOa ? (
          <section className="mt-panel mt-map-detail" aria-label={`OA ${activeOa.codigo} de ${index.cursoName(activeOa.curso)}`}>
            <div className="mt-std-card-head">
              <div className="mt-badges">
                <span className="mt-badge navy mono">{activeOa.codigo}</span>
                <span className="mt-badge neutral">{index.cursoName(activeOa.curso)}</span>
                {recBadge(perOa.get(activeOa.id) ?? 0)}
              </div>
              <button className="mt-btn sm primary" onClick={() => copy(`${index.cursoName(activeOa.curso)} ${activeOa.codigo}: ${activeOa.descripcion}`, 'OA copiado.')}>
                <Copy size={13} aria-hidden="true" /> Copiar OA
              </button>
            </div>
            <h2 className="mt-map-title">{activeOa.eje}</h2>
            <p>{activeOa.descripcion}</p>
            <div className="mt-muted small">
              {index.asigName(activeOa.asignatura)}
              {activeOa.unidades.length ? ` · Ref. MINEDUC: U${activeOa.unidades.join(', U')}` : ''}
              {activeOaLine ? ` · Línea: ${semanticLineInfo(activeOaLine).label}` : ''}
            </div>
            <div className="mt-badges">
              <button className="mt-btn sm" onClick={() => openBancoWith({ curso: activeOa.curso, asignatura: activeOa.asignatura, oa: activeOa.id })}>
                <Bookmark size={13} aria-hidden="true" /> Ver en el banco
              </button>
              {activeOaFirstStd ? (
                <button className="mt-btn sm" onClick={() => onEscalera(activeOaFirstStd)}>
                  Ver en Escalera <ArrowRight size={13} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <div className="mt-step">Estándares SIMCE que construye este OA ({oaLinkedStds.length} en {testName(prueba, index)})</div>
            {oaLinkedStds.length === 0 ? (
              <p className="mt-muted small">En el alcance actual este OA no tiene vínculos directos con {testName(prueba, index)}. Prueba «Cobertura completa» o elige otro hito SIMCE.</p>
            ) : (
              <div className="mt-malla-std-list">
                {oaLinkedStds.map(({ std: s, vinculo }) => (
                  <div key={s.id} className="mt-route-oa">
                    <div className="mt-std-oa-head">
                      <span className="mt-badge navy mono">{s.codigo}</span>
                      <span className={`mt-badge ${vinculo === 'directo' ? 'ok' : 'neutral'}`}>{VINCULO_CORTO[vinculo]}</span>
                      <span className="mt-muted small">{s.eje}</span>
                    </div>
                    <strong>{s.tema}</strong>
                    {s.descriptor_adecuado ? (
                      <p className="small">
                        <strong>Adecuado:</strong> {s.descriptor_adecuado}
                      </p>
                    ) : null}
                    <button type="button" className="mt-link small" onClick={() => pinStd(s.id)}>
                      Ver ruta del estándar →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="mt-panel mt-map-detail" aria-label={`Estándar ${std.codigo}`}>
            <div className="mt-std-card-head">
              <div className="mt-badges">
                <span className="mt-badge navy mono">{std.codigo}</span>
                <span className="mt-badge neutral">{std.eje}</span>
              </div>
              <button className="mt-btn sm primary" onClick={() => copy(trajectoryText({ prueba, std, steps, cursoName: index.cursoName, asigName: index.asigName, perOa }), 'Trayectoria copiada.')}>
                <Copy size={13} aria-hidden="true" /> Copiar ruta
              </button>
            </div>
            <h2 className="mt-map-title">{std.tema}</h2>
            <p className="mt-muted small">
              {std.documento} · Nivel mínimo: <strong>{std.nivel_minimo}</strong>
            </p>
            <button className="mt-btn sm" onClick={() => onEscalera(std)}>
              Ver escalera 2°B→2°M: {semanticLineInfo(semanticLineOf(std), std.eje).label} <ArrowRight size={13} aria-hidden="true" />
            </button>
            <div className="mt-step">Desempeño esperado en el SIMCE (3 niveles)</div>
            <div className="mt-tier adec">
              <span className="mt-tier-label">Adecuado ({prueba.puntajeAdecuado})</span>
              <p>{std.descriptor_adecuado || <span className="mt-muted">No se describe en este nivel.</span>}</p>
            </div>
            <div className="mt-tier elem">
              <span className="mt-tier-label">Elemental ({prueba.puntajeElemental})</span>
              <p>{std.descriptor_elemental || <span className="mt-muted">No se describe en este nivel.</span>}</p>
            </div>
            <div className="mt-tier ins">
              <span className="mt-tier-label">Insuficiente{insufText ? ` (${insufText})` : ''}</span>
              <p>No alcanza aún el nivel Elemental para este estándar.</p>
            </div>
            <div className="mt-tier adv">
              <span className="mt-tier-label">Sobre adecuado / Expectativa curricular</span>
              <p>{std.descriptor_sobre_adecuado || <span className="mt-muted">No se describe en este nivel.</span>}</p>
            </div>
            <div className="mt-step">Trayectoria de OA hacia este estándar ({routeTotal} OA)</div>
            {steps.length === 0 ? (
              <p className="mt-muted">El catálogo no vincula OA a este estándar.</p>
            ) : (
              <ol className="mt-timeline">
                {steps.map((st) => (
                  <li key={st.curso} className="mt-timeline-step">
                    <div className="mt-badges">
                      <strong>{index.cursoName(st.curso)}</strong>
                      <span className={`mt-badge ${st.vinculo === 'directo' ? 'ok' : 'navy'}`}>{VINCULO_CORTO[st.vinculo]}</span>
                      <span className="mt-badge neutral">{st.oas.length} OA</span>
                    </div>
                    {st.oas.map((o) => (
                      <div key={o.id} className="mt-route-oa">
                        <div className="mt-std-oa-head">
                          <strong className="mono">{o.codigo}</strong>
                          <span className="mt-muted small">{index.asigName(o.asignatura)}</span>
                          <span className="push">{recBadge(perOa.get(o.id) ?? 0)}</span>
                        </div>
                        <p>{o.descripcion}</p>
                        <div className="mt-badges">
                          {colOaMap.has(o.id) ? (
                            <button type="button" className="mt-link small" onClick={() => pinOa(o.id)}>
                              Inspeccionar OA
                            </button>
                          ) : null}
                          <button type="button" className="mt-link small" onClick={() => openBancoWith({ curso: o.curso, asignatura: o.asignatura, oa: o.id })}>
                            Ver en el banco
                          </button>
                        </div>
                      </div>
                    ))}
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </div>
    </>
  );
}

/* ---------- Escalera longitudinal ---------- */

type Lente = Nivel | 'todos';

function CutBar({ p, index, onSelect }: { p: Prueba; index: CatalogIndex; onSelect: (p: Prueba) => void }) {
  const min = 160;
  const max = 360;
  const e = p.cutElemental ?? min;
  const a = p.cutAdecuado ?? max;
  const pct = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <button type="button" className="mt-cut mt-cut-btn" onClick={() => onSelect(p)} aria-label={`Ver la malla hacia ${testName(p, index)} (Adecuado desde ${a} puntos)`}>
      <div className="mt-cut-top">
        <strong>{testName(p, index)}</strong>
        <span className="mono">≥ {a}</span>
      </div>
      <div className="mt-cut-bar" aria-label={`Insuficiente bajo ${e}, Elemental ${e} a ${a - 1}, Adecuado desde ${a}`}>
        <span className="ins" style={{ width: pct(e) }} />
        <span className="ele" style={{ width: `calc(${pct(a)} - ${pct(e)})` }} />
        <span className="ade" />
      </div>
      <div className="mt-cut-legend tabular">
        <span>&lt;{e}</span>
        <span>
          {e}–{a - 1}
        </span>
        <span>≥{a}</span>
      </div>
      <span className="mt-cut-cta">
        Ver en la malla <ArrowRight size={11} aria-hidden="true" />
      </span>
    </button>
  );
}

function Escalera({ index, all, perOa, subject, setSubject, subjects, line, setLine, onMapa }: Shared & { line: string; setLine: (l: string) => void; onMapa: (p: Prueba, s?: CatEstandar) => void }) {
  const copy = useCopy();
  const [lente, setLente] = useRecordado<Lente>('material/Trayectorias.lente', 'adecuado');
  const [reading, setReading] = useState('');
  const { columns, rows } = useMemo(() => longitudinalLadder(all, subject), [all, subject]);
  const row = rows.find((r) => r.line === line) ?? rows[0];
  const peldaños = row ? columns.map((p, i) => ({ p, stds: row.cells[i]! })).filter((x) => x.stds.length) : [];
  const niveles: Nivel[] = lente === 'todos' ? ['elemental', 'adecuado', 'sobre'] : [lente];
  const jumpToMapa = (p: Prueba) => {
    const colIdx = columns.findIndex((c) => c.id === p.id);
    const std = (colIdx >= 0 ? row?.cells[colIdx]?.[0] : undefined) ?? p.standards[0];
    onMapa(p, std);
  };
  const ladderText = () =>
    [
      `Escalera longitudinal de estándares — ${SUBJECT_LABEL(subject)}`,
      ...rows.flatMap((r) => ['', r.label, ...columns.flatMap((p, i) => r.cells[i]!.map((s) => `  ${testName(p, index)} · ${s.codigo} ${s.tema}: ${niveles.map((n) => `${NIVEL_LABEL[n]}: ${descriptor(s, n) || '—'}`).join(' | ')}`))]),
    ].join('\n');

  return (
    <>
      <Titulo
        title="Escalera Longitudinal de Estándares"
        subtitle={
          <>
            Observa cómo escala la exigencia de una misma habilidad o eje desde <strong>2° Básico hasta 2° Medio</strong>, comparando niveles de logro y los OA que sostienen cada peldaño. Haz clic en un hito de puntaje para abrirlo en la malla.
          </>
        }
        actions={
          <button className="mt-btn primary" onClick={() => copy(ladderText(), 'Escalera copiada.')}>
            <Copy size={14} aria-hidden="true" /> Copiar Escalera Completa
          </button>
        }
      />
      <div className="mt-panel mt-form-panel">
        <div className="mt-tray-controls">
          <div>
            <div className="mt-step">Asignatura</div>
            <SubjectSeg subject={subject} subjects={subjects} setSubject={(s) => (setSubject(s), setLine(''))} />
          </div>
          <div>
            <div className="mt-step">Lente de nivel a comparar</div>
            <Pildoras
              label="Lente de nivel"
              value={lente}
              onChange={setLente}
              opciones={[
                { id: 'adecuado', label: 'Nivel Adecuado' },
                { id: 'elemental', label: 'Nivel Elemental' },
                { id: 'sobre', label: 'Sobre Adecuado' },
                { id: 'todos', label: 'Los 3 niveles' },
              ]}
            />
          </div>
        </div>
        <div className="mt-cuts-head">
          <div className="mt-step">Umbrales oficiales de puntaje SIMCE por hito (escala 160–360 pts · clic para ir a la malla)</div>
          <div className="mt-cuts-legend" aria-hidden="true">
            <span>
              <i style={{ background: '#ef4444' }} />
              Insuficiente
            </span>
            <span>
              <i style={{ background: '#eab308' }} />
              Elemental
            </span>
            <span>
              <i style={{ background: '#047857' }} />
              Adecuado
            </span>
          </div>
        </div>
        <div className="mt-cuts">
          {columns.map((p) => (
            <CutBar key={p.id} p={p} index={index} onSelect={jumpToMapa} />
          ))}
        </div>
      </div>
      <div className="mt-ladder-layout">
        <nav className="mt-lines" aria-label="Líneas de progresión">
          <div className="mt-step">Líneas longitudinales ({rows.length})</div>
          {rows.map((r) => {
            const hitos = r.cells.filter((c) => c.length > 0).length;
            const totalStds = r.cells.reduce((n, c) => n + c.length, 0);
            return (
              <button key={r.line} className={`mt-line-card ${r.line === row?.line ? 'active' : ''}`} style={{ borderLeftColor: r.color }} aria-pressed={r.line === row?.line} onClick={() => setLine(r.line)}>
                <span className="mt-line-kicker">{r.axis}</span>
                <span className="mt-line-name">{r.label}</span>
                <span className="mt-line-meta">
                  {hitos} {hitos === 1 ? 'hito' : 'hitos'} · {totalStds} est.
                </span>
              </button>
            );
          })}
        </nav>
        {row ? (
          <div className="mt-ladder-main">
            <div className="mt-panel mt-line-head" style={{ borderLeftColor: row.color }}>
              <div className="mt-badges">
                <TrendingUp size={16} aria-hidden="true" />
                <span className="mt-badge neutral">{row.axis}</span>
                <span className="mt-badge navy">{peldaños.length} {peldaños.length === 1 ? 'hito SIMCE' : 'hitos SIMCE'}</span>
              </div>
              <h2>{row.label}</h2>
              <p className="mt-muted">{row.description || `Estándares de esta línea en ${peldaños.map((x) => testName(x.p, index).replace('SIMCE ', '')).join(', ')}.`}</p>
            </div>
            <div className="mt-rungs">
              {peldaños.map(({ p, stds }, i) => {
                const steps = stds.flatMap((s) => route(index.cat, index.oasDeEstandar(s.id), s.id, 'completo'));
                const byCourse = new Map<string, CatOa[]>();
                for (const st of steps) byCourse.set(st.curso, [...new Map([...(byCourse.get(st.curso) ?? []), ...st.oas].map((o) => [o.id, o])).values()].sort((a, b) => a.numero - b.numero));
                const open = [...byCourse.values()].flat().find((o) => o.id === reading);
                return (
                  <article key={p.id} className="mt-panel mt-rung" aria-label={`Peldaño ${i + 1}: ${testName(p, index)}`}>
                    <div className="mt-std-card-head">
                      <span className="mt-badge navy mono">Peldaño {i + 1}</span>
                      <button className="mt-btn xs" onClick={() => onMapa(p, stds[0])}>
                        <Compass size={12} aria-hidden="true" /> Malla <ArrowRight size={12} aria-hidden="true" />
                      </button>
                    </div>
                    <h3>{testName(p, index)}</h3>
                    <p className="mt-muted small">
                      {p.tramo} · Adecuado ≥ <strong>{p.cutAdecuado ?? '—'}</strong>
                    </p>
                    {stds.map((s) => (
                      <div key={s.id} className="mt-rung-std">
                        <span className="mt-badge navy mono">{s.codigo}</span>
                        <strong>{s.tema}</strong>
                        {niveles.map((n) => (
                          <div key={n} className={`mt-tier ${n === 'elemental' ? 'elem' : n === 'adecuado' ? 'adec' : 'adv'}`}>
                            <span className="mt-tier-label">{NIVEL_LABEL[n]}</span>
                            <p>{descriptor(s, n) || <span className="mt-muted">No se describe en este nivel.</span>}</p>
                          </div>
                        ))}
                      </div>
                    ))}
                    <div className="mt-rung-oas">
                      <div className="mt-step">OA que construyen este peldaño (clic para leer):</div>
                      {[...byCourse.entries()].map(([curso, oas]) => (
                        <div key={curso}>
                          <span className="mt-rung-course">{index.cursoName(curso)}:</span>
                          <div className="mt-oa-chips">
                            {oas.map((o) => (
                              <button key={o.id} className={`mt-oa-chip ${perOa.get(o.id) ? 'v-directo' : 'gap'} ${reading === o.id ? 'active' : ''}`} aria-pressed={reading === o.id} onClick={() => setReading(reading === o.id ? '' : o.id)} aria-label={`${index.cursoName(curso)} ${o.codigo}`}>
                                {o.codigo}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                      {open ? (
                        <div className="mt-oa-read">
                          <strong>
                            {index.cursoName(open.curso)} · {open.codigo}
                          </strong>{' '}
                          {open.descripcion}{' '}
                          <button className="mt-link small" onClick={() => openBancoWith({ curso: open.curso, asignatura: open.asignatura, oa: open.id })}>
                            Ver en el banco
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="mt-muted center">Esta asignatura no tiene líneas de progresión en el catálogo.</p>
        )}
      </div>
    </>
  );
}

/* ---------- Subir de nivel ---------- */

const SALTO_INFO: Record<Salto, { from: string; to: string; title: string; text: (p: Prueba) => string }> = {
  'ins-ele': { from: 'Insuficiente', to: 'Elemental', title: 'Salto 1 · Nivelación y piso mínimo', text: (p) => `Qué habilidades básicas instalar con andamiaje para superar ${p.cutElemental ?? '—'} puntos.` },
  'ele-ade': { from: 'Elemental', to: 'Adecuado', title: 'Salto 2 · Consolidación de meta SIMCE', text: (p) => `El salto de autonomía, inferencia y selección de datos para alcanzar ≥ ${p.cutAdecuado ?? '—'} puntos.` },
  'ade-sob': { from: 'Adecuado', to: 'Expectativa Curricular', title: 'Salto 3 · Desafío y problemas no rutinarios', text: () => 'Contenidos complejos y transferencia para superar significativamente el corte Adecuado.' },
};

function SubirNivel({ index, all, perOa, subject, setSubject, subjects, goal, setGoal }: Shared & { goal: { prueba: string; std: string }; setGoal: (g: { prueba: string; std: string }) => void }) {
  const copy = useCopy();
  const tests = all.filter((p) => p.asignatura === subject);
  const prueba = tests.find((p) => p.id === goal.prueba) ?? tests[0]!;
  const [salto, setSalto] = useRecordado<Salto>('material/Trayectorias.salto', 'ele-ade');
  const [eje, setEje] = useRecordado('material/Trayectorias.eje1265', '');
  const res = levelJump(index.cat, prueba, index.oasDeEstandar, salto, perOa);
  const items = res.items.filter((it) => !eje || it.std.eje === eje);
  const ejes = [...new Set(prueba.standards.map((s) => s.eje))];
  const info = SALTO_INFO[salto];
  const idx = SALTOS.findIndex((s) => s.value === salto);
  const fromNivel: Nivel | null = idx > 0 ? SALTOS[idx - 1]!.target : null;
  const fromRange = salto === 'ins-ele' ? insuficienteText(prueba.puntajeElemental).toLowerCase() : salto === 'ele-ade' ? prueba.puntajeElemental : prueba.puntajeAdecuado;
  const toRange = salto === 'ins-ele' ? prueba.puntajeElemental : salto === 'ele-ade' ? prueba.puntajeAdecuado : 'sobre el corte Adecuado';
  const planText = () =>
    [
      `Plan de salto ${info.from} → ${info.to} · ${testName(prueba, index)}`,
      ...items.flatMap((it) => ['', `${it.std.codigo} · ${it.std.tema}`, fromNivel && descriptor(it.std, fromNivel) ? `  Punto de partida: ${descriptor(it.std, fromNivel)}` : '', `  Meta: ${it.target}`, `  OA clave: ${it.bridge.map((o) => `${index.cursoName(o.curso)} ${o.codigo}${perOa.get(o.id) ? '' : ' (sin material)'}`).join(', ')}`].filter(Boolean)),
    ].join('\n');

  return (
    <>
      <Titulo
        title="Ruta para Subir de Nivel SIMCE"
        subtitle={
          <>
            Identifica exactamente qué salto cognitivo separa a los estudiantes entre <strong>Insuficiente → Elemental → Adecuado → Expectativa Curricular</strong> y qué OA del ciclo debes reforzar en guías y nivelación.
          </>
        }
        actions={
          <button className="mt-btn primary" onClick={() => copy(planText(), 'Plan de salto copiado.')}>
            <Copy size={14} aria-hidden="true" /> Copiar Plan de Salto ({items.length} indicadores)
          </button>
        }
      />
      <div className="mt-panel mt-form-panel">
        <div>
          <div className="mt-step">1. Asignatura</div>
          <SubjectSeg subject={subject} subjects={subjects} setSubject={(s) => (setSubject(s), setGoal({ prueba: '', std: '' }), setEje(''))} />
        </div>
        <div className="mt-std-filters">
          <span className="mt-muted small">Eje:</span>
          <MtPills label="Eje" value={eje} onChange={setEje} options={[{ value: '', label: 'Todos' }, ...ejes.map((e) => ({ value: e, label: e }))]} />
        </div>
        <div>
          <div className="mt-step">2. Hito SIMCE</div>
          <TestCards list={tests} value={prueba.id} onChange={(id) => (setGoal({ prueba: id, std: '' }), setEje(''))} meta={(p) => `Elem. ${p.cutElemental ?? '—'} · Adec. ${p.cutAdecuado ?? '—'}`} index={index} />
        </div>
      </div>
      <div className="mt-saltos" role="group" aria-label="Salto de nivel">
        {SALTOS.map((s) => {
          const x = SALTO_INFO[s.value];
          return (
            <button key={s.value} className={`mt-salto ${salto === s.value ? 'active' : ''}`} aria-pressed={salto === s.value} onClick={() => setSalto(s.value)}>
              <span className="mt-badges">
                <span className={`mt-badge ${s.value === 'ins-ele' ? 'err' : s.value === 'ele-ade' ? 'warn' : 'ok'}`}>{x.from}</span>
                <ArrowRight size={13} aria-hidden="true" />
                <span className={`mt-badge ${s.value === 'ins-ele' ? 'warn' : s.value === 'ele-ade' ? 'ok' : 'adv'}`}>{x.to}</span>
              </span>
              <strong>{x.title}</strong>
              <span className="mt-muted small">{x.text(prueba)}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-summary" role="status">
        <strong>{items.length}</strong> estándares describen este salto · <strong>{res.bridgeTotal}</strong> OA clave · <strong>{res.gapTotal}</strong> sin material en el banco
      </p>
      {items.length === 0 ? <p className="mt-muted center">Los estándares de esta prueba no describen ese nivel.</p> : null}
      {items.map((it) => {
        const conMat = it.bridge.length - it.gaps.length;
        const from = fromNivel ? descriptor(it.std, fromNivel) : '';
        return (
          <article key={it.std.id} className="mt-panel mt-jump" aria-label={`${it.std.codigo} ${it.std.tema}`}>
            <div className="mt-std-card-head">
              <div className="mt-badges">
                <span className="mt-badge navy mono">{it.std.codigo}</span>
                <strong className="mt-std-tema">{it.std.tema}</strong>
                <span className="mt-badge neutral">{it.std.eje}</span>
              </div>
              <div className="mt-badges">
                <span className="mt-badge ok">
                  {conMat}/{it.bridge.length} OA con material
                </span>
                {it.gaps.length ? <span className="mt-badge warn">{it.gaps.length === 1 ? '1 brecha' : `${it.gaps.length} brechas`}</span> : null}
              </div>
            </div>
            <div className="mt-jump-grid">
              <div className="mt-tier elem">
                <span className="mt-tier-label">
                  Punto de partida · {info.from} ({fromRange})
                </span>
                <p>{from || (salto === 'ins-ele' ? 'Aún no logra lo descrito en el nivel Elemental.' : nivelMinimo(it.std) === 'expectativa' ? 'No exigido aún como mínimo: requiere instalar el aprendizaje base antes de consolidar el nivel siguiente.' : '—')}</p>
              </div>
              <ArrowRight size={18} aria-hidden="true" className="mt-jump-arrow" />
              <div className="mt-tier adec">
                <span className="mt-tier-label">
                  Meta del salto · {info.to} ({toRange})
                </span>
                <p>{it.target}</p>
              </div>
            </div>
            <div className="mt-oa-chips">
              <span className="mt-muted small">
                <Sparkles size={12} aria-hidden="true" /> OA clave para trabajar este salto:
              </span>
              {it.bridge.map((o) => (
                <button key={o.id} className={`mt-oa-chip ${perOa.get(o.id) ? 'v-progresion' : 'gap'}`} title={o.descripcion} aria-label={`${index.cursoName(o.curso)} · ${o.codigo}${perOa.get(o.id) ? '' : ' · sin material'}`} onClick={() => openBancoWith({ curso: o.curso, asignatura: o.asignatura, oa: o.id })}>
                  {index.cursoName(o.curso)} · {o.codigo}
                </button>
              ))}
            </div>
            <span className="sr-only">{NIVEL_BADGE[nivelMinimo(it.std)].label}</span>
          </article>
        );
      })}
    </>
  );
}
