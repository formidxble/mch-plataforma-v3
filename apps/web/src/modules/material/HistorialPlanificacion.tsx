/**
 * Historial de planificaciones, cronograma anual y reporte de brechas («Qué faltó») para Clases y Material.
 * Cumple docs/12-historial-planificacion.md:
 * - «Planificaciones» y «Cronograma anual» visibles con `material.view`.
 * - «Qué faltó» exclusivo UTP/admin (`material.relocate`); no se solicita `plan_expectations` si no tiene permiso.
 * - Detalle bajo demanda vía `planHistory.detail` (con reintento y aviso de contenido incompleto).
 * - «Usar como base» (solo `material.plan_edit`) crea una unidad borrador en `unit_plannings` del año activo.
 */
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Layers,
  NotebookPen,
  Printer,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { friendlyError } from '../../lib/api';
import { downloadBytes, XLSX_MIME } from '../../lib/descarga';
import {
  annualGrid,
  asigNameOf,
  buildGapReport,
  buildUnitPlanningFromHistory,
  CICLOS_HISTORIAL,
  compareCursos,
  compareYears,
  cursoNameOf,
  driveOpenUrl,
  filterPlanHistory,
  GAP_STATUS_LABEL,
  gapReportSheets,
  groupPlanHistory,
  normalizePlanDetail,
  normalizePlanExpectation,
  normalizePlanHistory,
  SCHOOL_MONTHS,
  unidadLabel,
  unidadRank,
  type AnnualGridRow,
  type GapRow,
  type GapStatus,
  type PlanDetail,
  type PlanEstado,
  type PlanExpectation,
  type PlanHistory,
} from '../../lib/historialPlan';
import { can } from '../../lib/nav';
import { newId } from '../../lib/sync';
import { buildXlsx } from '../../lib/xlsx';
import { useApp, useOnce, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { MtDialog, MtHead, MtTabs } from './bancoComun';
import { useCatalog, type CatalogIndex } from '../../lib/useCatalog';

type TabId = 'planificaciones' | 'cronograma' | 'brechas';

const fmtNum = (n: number) => (Math.round(n * 10) / 10).toLocaleString('es-CL');
const fmtPct = (n: number) => `${fmtNum(n)}%`;

const ESTADO_META: Record<PlanEstado, { label: string; symbol: string; tone: 'ok' | 'warn' | 'err' }> = {
  completa: { label: 'Completa', symbol: '✓', tone: 'ok' },
  parcial: { label: 'Parcial', symbol: '◐', tone: 'warn' },
  vacia: { label: 'Vacía', symbol: '✕', tone: 'err' },
};

const GAP_META: Record<GapStatus | 'no_exigido', { label: string; short: string; symbol: string; cls: string }> = {
  completa: { label: 'Completa', short: 'Completa', symbol: '✓', cls: 'ok' },
  parcial: { label: 'Parcial', short: 'Parcial', symbol: '◐', cls: 'warn' },
  falta: { label: 'Falta', short: 'Falta', symbol: '✕', cls: 'err' },
  no_exigido: { label: 'No aplica', short: 'N/A', symbol: '—', cls: 'neutral' },
};

export function HistorialPlanificacion() {
  const { user } = useApp();
  const isUtp = can(user, 'material.relocate');
  const canPlanEdit = can(user, 'material.plan_edit');
  const histTable = useTables(['plan_history']);
  // Importante: nunca pedir `plan_expectations` sin `material.relocate` (el servidor rechaza todo el sync).
  const expTable = useTables(['plan_expectations'], { enabled: isUtp });
  const { index: catalogIndex, error: catError } = useCatalog();

  const history = useMemo(
    () => (histTable.data.plan_history ?? []).map((r) => normalizePlanHistory(r)),
    [histTable.data.plan_history],
  );
  const expectations = useMemo(
    () => (isUtp ? (expTable.data.plan_expectations ?? []).map((r) => normalizePlanExpectation(r)) : []),
    [isUtp, expTable.data.plan_expectations],
  );

  const [tab, setTab] = useState<TabId>('planificaciones');
  const [selectedPlan, setSelectedPlan] = useState<PlanHistory | null>(null);
  const activeTab: TabId = !isUtp && tab === 'brechas' ? 'planificaciones' : tab;

  const loading = histTable.loading || (isUtp && expTable.loading);
  const error = histTable.error ?? (isUtp ? expTable.error : null) ?? catError;
  const retry = () => {
    void histTable.refresh();
    if (isUtp) void expTable.refresh();
  };

  const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
    { id: 'planificaciones', label: 'Planificaciones', icon: <FileText size={14} aria-hidden="true" /> },
    { id: 'cronograma', label: 'Cronograma anual', icon: <CalendarRange size={14} aria-hidden="true" /> },
    ...(isUtp ? [{ id: 'brechas' as const, label: 'Qué faltó', icon: <ClipboardCheck size={14} aria-hidden="true" /> }] : []),
  ];

  const isEmptyAll = !loading && history.length === 0 && expectations.length === 0;

  return (
    <section className="mt-page mt-hp-page" aria-label="Historial de planificaciones">
      <MtHead
        title="Historial de planificaciones"
        subtitle="Consulta las planificaciones de años anteriores, revisa el cronograma anual por curso y asignatura, y úsalas como base en el Planificador."
      />
      <Status loading={loading} error={error} onRetry={retry} />

      <div className="mt-hp-bar no-print">
        <MtTabs label="Secciones del historial" value={activeTab} tabs={tabs} onChange={setTab} />
      </div>

      {isEmptyAll ? (
        <div className="mt-panel mt-empty">
          <p className="strong">Aún no se cargan planificaciones de años anteriores.</p>
          <p>Cuando UTP importe el historial desde Mantenimiento → Importar planillas, aparecerá aquí organizado por curso y asignatura.</p>
        </div>
      ) : activeTab === 'planificaciones' ? (
        <TabPlanificaciones history={history} catalogIndex={catalogIndex} onOpen={setSelectedPlan} />
      ) : activeTab === 'cronograma' ? (
        <TabCronograma history={history} catalogIndex={catalogIndex} onOpenPlan={setSelectedPlan} />
      ) : (
        <TabQueFalto
          history={history}
          expectations={expectations}
          catalogIndex={catalogIndex}
          onOpenPlan={setSelectedPlan}
        />
      )}

      {selectedPlan ? (
        <DetallePlanModal
          plan={selectedPlan}
          catalogIndex={catalogIndex}
          canPlanEdit={canPlanEdit}
          isUtp={isUtp}
          onClose={() => setSelectedPlan(null)}
        />
      ) : null}
    </section>
  );
}

/* ======================================================================
 * Pestaña 1: Planificaciones
 * ====================================================================== */

function TabPlanificaciones({
  history,
  catalogIndex,
  onOpen,
}: {
  history: PlanHistory[];
  catalogIndex: CatalogIndex | null;
  onOpen: (p: PlanHistory) => void;
}) {
  const [anio, setAnio] = useState('');
  const [curso, setCurso] = useState('');
  const [asignatura, setAsignatura] = useState('');
  const [unidad, setUnidad] = useState('');
  const [docente, setDocente] = useState('');
  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q);

  const years = useMemo(
    () => [...new Set(history.map((p) => p.anio).filter((y) => y > 0))].sort((a, b) => b - a),
    [history],
  );
  const cursos = useMemo(
    () => [...new Set(history.map((p) => p.curso).filter(Boolean))].sort(compareCursos),
    [history],
  );
  const asignaturas = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of history) {
      if (curso && p.curso !== curso) continue;
      if (p.asignatura && !map.has(p.asignatura)) {
        map.set(p.asignatura, asigNameOf(p.asignatura, p.asignatura_nombre, catalogIndex));
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [history, curso, catalogIndex]);

  const unidades = useMemo(() => {
    const set = new Set<string>();
    let hasCron = false;
    for (const p of history) {
      if (p.tipo === 'cronograma') hasCron = true;
      if (p.unidad) set.add(p.unidad);
    }
    const list = [...set].sort((a, b) => unidadRank(a) - unidadRank(b) || a.localeCompare(b, 'es'));
    return { hasCron, list };
  }, [history]);

  const docentes = useMemo(
    () => [...new Set(history.flatMap((p) => p.docentes).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [history],
  );

  const filtered = useMemo(
    () => filterPlanHistory(history, { anio, curso, asignatura, unidad, docente, q: deferredQ }, catalogIndex),
    [history, anio, curso, asignatura, unidad, docente, deferredQ, catalogIndex],
  );
  const groups = useMemo(() => groupPlanHistory(filtered, catalogIndex), [filtered, catalogIndex]);

  const hasFilters = Boolean(anio || curso || asignatura || unidad || docente || q.trim());
  const clearFilters = () => {
    setAnio('');
    setCurso('');
    setAsignatura('');
    setUnidad('');
    setDocente('');
    setQ('');
  };

  if (history.length === 0) {
    return (
      <div className="mt-panel mt-empty">
        <p className="strong">Aún no se cargan planificaciones de años anteriores.</p>
      </div>
    );
  }

  return (
    <>
      <div className="mt-panel mt-hp-filters no-print">
        <div className="mt-hp-filter-search">
          <label className="mt-search big">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por título, OA, asignatura, docente o archivo…"
              aria-label="Buscar planificación"
            />
          </label>
          {hasFilters ? (
            <button type="button" className="mt-btn sm" onClick={clearFilters}>
              Limpiar filtros
            </button>
          ) : null}
        </div>
        <div className="mt-form-grid c5">
          <select aria-label="Año" value={anio} onChange={(e) => setAnio(e.target.value)}>
            <option value="">Todos los años</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
          <select
            aria-label="Curso"
            value={curso}
            onChange={(e) => {
              setCurso(e.target.value);
              setAsignatura('');
            }}
          >
            <option value="">Todos los cursos</option>
            {cursos.map((c) => (
              <option key={c} value={c}>
                {cursoNameOf(c, catalogIndex)}
              </option>
            ))}
          </select>
          <select aria-label="Asignatura" value={asignatura} onChange={(e) => setAsignatura(e.target.value)}>
            <option value="">Todas las asignaturas</option>
            {asignaturas.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select aria-label="Unidad" value={unidad} onChange={(e) => setUnidad(e.target.value)}>
            <option value="">Todas las unidades</option>
            {unidades.hasCron ? <option value="__cronograma__">Cronograma anual</option> : null}
            {unidades.list.map((u) => (
              <option key={u} value={u}>
                {unidadLabel(u)}
              </option>
            ))}
          </select>
          <select aria-label="Docente" value={docente} onChange={(e) => setDocente(e.target.value)}>
            <option value="">Todos los docentes</option>
            {docentes.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <p className="mt-summary" role="status">
          Mostrando <strong>{filtered.length}</strong> de <strong>{history.length}</strong>{' '}
          {history.length === 1 ? 'planificación' : 'planificaciones'} en <strong>{groups.length}</strong>{' '}
          {groups.length === 1 ? 'curso' : 'cursos'}.
        </p>
      </div>

      {groups.length === 0 ? (
        <div className="mt-panel mt-empty">
          <p className="strong">No hay planificaciones que coincidan con los filtros.</p>
          {hasFilters ? (
            <button type="button" className="mt-btn sm" onClick={clearFilters}>
              Quitar filtros
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-hp-groups">
          {groups.map((cg) => (
            <section key={cg.curso} className="mt-panel mt-hp-course" aria-label={cg.cursoNombre}>
              <header className="mt-hp-course-head">
                <div className="mt-badges">
                  <h2>{cg.cursoNombre}</h2>
                  <span className="mt-badge neutral">{cg.ciclo}</span>
                </div>
                <span className="mt-summary tabular">
                  {cg.total} {cg.total === 1 ? 'planificación' : 'planificaciones'}
                </span>
              </header>
              <div className="mt-hp-subjects">
                {cg.subjects.map((sg) => (
                  <div key={sg.asignatura} className="mt-hp-subject">
                    <h3 className="mt-hp-subject-head">
                      <span>{sg.asignaturaNombre}</span>
                      <span className="mt-muted small tabular">({sg.items.length})</span>
                    </h3>
                    <div className="mt-hp-list">
                      {sg.items.map((p) => {
                        const est = ESTADO_META[p.estado];
                        const oaLabels =
                          p.oas.length > 0
                            ? p.oas.map((id) => catalogIndex?.oa.get(id)?.codigo ?? id)
                            : p.oa_codigos;
                        const sesionesTxt =
                          p.sesiones_previstas !== null
                            ? p.sesiones_escritas > 0
                              ? `${p.sesiones_escritas}/${p.sesiones_previstas} ses.`
                              : `${p.sesiones_previstas} ses.`
                            : p.sesiones_escritas > 0
                              ? `${p.sesiones_escritas} ses.`
                              : '';
                        return (
                          <article key={p.id} className="mt-hp-item">
                            <div className="mt-hp-item-main">
                              <div className="mt-badges">
                                <span className="mt-badge navy tabular">{p.anio || '—'}</span>
                                <span className="mt-badge neutral">
                                  <Layers size={11} aria-hidden="true" /> {unidadLabel(p.unidad, p.tipo)}
                                </span>
                                <span className={`mt-badge ${est.tone}`}>
                                  <span aria-hidden="true">{est.symbol}</span> {est.label}
                                </span>
                                <span className={`mt-badge ${p.origen === 'plataforma' ? 'adv' : 'neutral'}`}>
                                  {p.origen === 'plataforma' ? 'Plataforma anterior' : 'Drive'}
                                </span>
                                {p.letras.length > 0 ? (
                                  <span className="mt-badge neutral">Letras: {p.letras.join(', ')}</span>
                                ) : (
                                  <span className="mt-muted small">Todo el nivel</span>
                                )}
                              </div>
                              <button
                                type="button"
                                className="mt-hp-item-title"
                                onClick={() => onOpen(p)}
                              >
                                {p.titulo || `${sg.asignaturaNombre} · ${unidadLabel(p.unidad, p.tipo)}`}
                              </button>
                              {p.resumen ? <p className="mt-hp-item-resumen">{p.resumen}</p> : null}
                              <div className="mt-hp-item-meta">
                                {p.docentes.length > 0 ? (
                                  <span>
                                    <strong>Docente:</strong> {p.docentes.join(', ')}
                                  </span>
                                ) : null}
                                {sesionesTxt ? (
                                  <span className="tabular">
                                    <strong>Sesiones:</strong> {sesionesTxt}
                                  </span>
                                ) : null}
                                {p.inicio || p.termino ? (
                                  <span className="tabular">
                                    <strong>Fechas:</strong> {[p.inicio, p.termino].filter(Boolean).join(' → ')}
                                  </span>
                                ) : null}
                              </div>
                              {oaLabels.length > 0 ? (
                                <div className="mt-chips">
                                  {oaLabels.slice(0, 8).map((code) => (
                                    <span key={code} className="mt-badge mono neutral">
                                      {code}
                                    </span>
                                  ))}
                                  {oaLabels.length > 8 ? (
                                    <span className="mt-badge neutral">+{oaLabels.length - 8} OA</span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                            <div className="mt-hp-item-actions no-print">
                              <button type="button" className="mt-btn sm" onClick={() => onOpen(p)}>
                                Ver detalle
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

/* ======================================================================
 * Modal de detalle (`planHistory.detail`) + «Usar como base»
 * ====================================================================== */

function DetallePlanModal({
  plan,
  catalogIndex,
  canPlanEdit,
  isUtp,
  onClose,
}: {
  plan: PlanHistory;
  catalogIndex: CatalogIndex | null;
  canPlanEdit: boolean;
  isUtp: boolean;
  onClose: () => void;
}) {
  const { call, sync, run, info } = useApp();
  const [detail, setDetail] = useState<PlanDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, runOnce] = useOnce();

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const raw = await call<Record<string, unknown>>('API_MATERIAL', 'planHistory.detail', { id: plan.id });
      setDetail(normalizePlanDetail(raw));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }, [call, plan.id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const cursoNombre = cursoNameOf(plan.curso, catalogIndex);
  const asigNombre = asigNameOf(plan.asignatura, plan.asignatura_nombre, catalogIndex);
  const est = ESTADO_META[plan.estado];
  const titleText = plan.titulo || `${asigNombre} · ${unidadLabel(plan.unidad, plan.tipo)}`;

  const handleUseAsBase = () => {
    void runOnce(async () => {
      const id = newId('upl_');
      const draft = buildUnitPlanningFromHistory(plan, detail, info.activeYear, catalogIndex);
      const ok = await run(
        () => sync.mutate([{ table: 'unit_plannings', op: 'upsert', id, expectedRev: 0, data: draft as unknown as Record<string, unknown> }]),
        `Unidad creada en borrador para ${info.activeYear}.`,
      );
      if (ok) {
        onClose();
        navigate(`/planificador/${encodeURIComponent(id)}`);
      }
    });
  };

  const hasClauses = (detail?.clases.length ?? 0) > 0;
  const hasFilas = (detail?.filas.length ?? 0) > 0;
  const hasCronograma = plan.cronograma.length > 0;
  const hasRealCols = detail?.filas.some((f) => f.sesiones_reales || f.nivel_logro) ?? false;

  return (
    <MtDialog
      label={`Detalle de ${titleText}`}
      className="mt-hp-modal"
      onClose={onClose}
      head={
        <>
          <div className="mt-preview-title">
            <div className="mt-badges">
              <span className="mt-badge navy tabular">{plan.anio || '—'}</span>
              <span className="mt-badge neutral">{cursoNombre}</span>
              <span className="mt-badge neutral">{asigNombre}</span>
              <span className="mt-badge neutral">{unidadLabel(plan.unidad, plan.tipo)}</span>
              <span className={`mt-badge ${est.tone}`}>
                <span aria-hidden="true">{est.symbol}</span> {est.label}
              </span>
              <span className={`mt-badge ${plan.origen === 'plataforma' ? 'adv' : 'neutral'}`}>
                {plan.origen === 'plataforma' ? 'Plataforma anterior' : 'Drive'}
              </span>
            </div>
            <h2>{titleText}</h2>
          </div>
          <div className="mt-preview-actions no-print">
            <button type="button" className="mt-btn sm" onClick={() => window.print()}>
              <Printer size={13} aria-hidden="true" /> Imprimir
            </button>
            {canPlanEdit ? (
              <button
                type="button"
                className="mt-btn sm primary"
                disabled={loading || creating}
                onClick={handleUseAsBase}
              >
                <NotebookPen size={13} aria-hidden="true" /> {creating ? 'Creando…' : 'Usar como base'}
              </button>
            ) : null}
          </div>
        </>
      }
    >
      <div className="mt-hp-modal-body">
        <div className="mt-hp-detail-meta">
          <div>
            <span className="mt-step">Docentes</span>
            <span>{plan.docentes.length ? plan.docentes.join(', ') : 'Sin indicar'}</span>
          </div>
          <div>
            <span className="mt-step">Letras</span>
            <span>{plan.letras.length ? plan.letras.join(', ') : 'Todo el nivel'}</span>
          </div>
          <div>
            <span className="mt-step">Sesiones y evaluaciones</span>
            <span className="tabular">
              Previstas: {plan.sesiones_previstas ?? '—'} · Escritas: {plan.sesiones_escritas} · Evaluaciones:{' '}
              {plan.evaluaciones}
            </span>
          </div>
          {plan.inicio || plan.termino ? (
            <div>
              <span className="mt-step">Período</span>
              <span className="tabular">{[plan.inicio, plan.termino].filter(Boolean).join(' → ')}</span>
            </div>
          ) : null}
          {isUtp && plan.aprobacion ? (
            <div>
              <span className="mt-step">Aprobación</span>
              <span>{plan.aprobacion}</span>
            </div>
          ) : null}
        </div>

        {plan.resumen ? (
          <div className="mt-hp-detail-block">
            <div className="mt-step">Resumen</div>
            <p>{plan.resumen}</p>
          </div>
        ) : null}

        {isUtp && plan.faltas.length > 0 ? (
          <div className="mt-warnbox column" role="status">
            <strong>Observaciones de revisión (UTP):</strong>
            <ul>
              {plan.faltas.map((f, i) => (
                <li key={i}>{f}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {plan.oas.length > 0 || plan.oa_codigos.length > 0 ? (
          <div className="mt-hp-detail-block">
            <div className="mt-step">Objetivos de Aprendizaje ({plan.oas.length || plan.oa_codigos.length})</div>
            <div className="mt-hp-oa-list">
              {plan.oas.length > 0
                ? plan.oas.map((oaId) => {
                    const o = catalogIndex?.oa.get(oaId);
                    return (
                      <div key={oaId} className="mt-oa-card">
                        <strong className="mono">{o?.codigo ?? oaId}</strong>
                        {o?.descripcion ? <div>{o.descripcion}</div> : null}
                      </div>
                    );
                  })
                : plan.oa_codigos.map((code) => (
                    <span key={code} className="mt-badge mono neutral">
                      {code}
                    </span>
                  ))}
            </div>
          </div>
        ) : null}

        {plan.archivos.length > 0 ? (
          <div className="mt-hp-detail-block">
            <div className="mt-step">Archivos originales ({plan.archivos.length})</div>
            <div className="mt-hp-files">
              {plan.archivos.map((a, i) => {
                const url = driveOpenUrl(a.drive_id);
                return url ? (
                  <a
                    key={`${a.drive_id}-${i}`}
                    className="mt-btn sm"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={13} aria-hidden="true" />
                    <span>{a.nombre}</span>
                    {a.tipo ? <span className="mt-muted small">({a.tipo})</span> : null}
                  </a>
                ) : (
                  <span key={i} className="mt-badge neutral">
                    <FolderOpen size={12} aria-hidden="true" /> {a.nombre}
                  </span>
                );
              })}
            </div>
          </div>
        ) : null}

        {loading ? (
          <div className="mt-infobox" role="status" aria-live="polite">
            <Clock size={15} aria-hidden="true" /> Cargando contenido detallado de la planificación…
          </div>
        ) : error ? (
          <div className="mt-warnbox" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
            <button type="button" className="mt-btn sm push" onClick={() => void loadDetail()}>
              <RefreshCw size={13} aria-hidden="true" /> Reintentar
            </button>
          </div>
        ) : detail ? (
          <>
            {detail.incompleto ? (
              <div className="mt-warnbox" role="status">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  Contenido incompleto: faltan algunas partes del detalle en el servidor. Puedes consultar los archivos
                  originales en Drive.
                </span>
              </div>
            ) : null}

            {detail.transversal || detail.medio_ambiente || detail.notas ? (
              <div className="mt-hp-detail-meta">
                {detail.transversal ? (
                  <div>
                    <span className="mt-step">Aprendizaje transversal</span>
                    <span>{detail.transversal}</span>
                  </div>
                ) : null}
                {detail.medio_ambiente ? (
                  <div>
                    <span className="mt-step">Vinculación con el medio ambiente</span>
                    <span>{detail.medio_ambiente}</span>
                  </div>
                ) : null}
                {detail.notas ? (
                  <div>
                    <span className="mt-step">Notas</span>
                    <span>{detail.notas}</span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {hasClauses ? (
              <div className="mt-hp-detail-block">
                <div className="mt-step">Clases registradas ({detail.clases.length})</div>
                <div className="mt-hp-clases">
                  {detail.clases.map((c, i) => (
                    <article key={i} className="mt-hp-clase">
                      <div className="mt-badges">
                        <span className="mt-badge navy tabular">Clase {c.n || i + 1}</span>
                        {c.oa ? <span className="mt-badge mono neutral">{c.oa}</span> : null}
                        {c.habilidad ? <span className="mt-badge neutral">{c.habilidad}</span> : null}
                        {c.realizada === true ? (
                          <span className="mt-badge ok">✓ Realizada</span>
                        ) : c.realizada === false ? (
                          <span className="mt-badge neutral">○ No marcada</span>
                        ) : null}
                      </div>
                      {c.objetivo ? (
                        <p>
                          <strong>Objetivo:</strong> {c.objetivo}
                        </p>
                      ) : null}
                      {c.contenido ? (
                        <p>
                          <strong>Contenido:</strong> {c.contenido}
                        </p>
                      ) : null}
                      {c.actividad ? (
                        <p>
                          <strong>Actividad:</strong> {c.actividad}
                        </p>
                      ) : null}
                      {c.indicador ? (
                        <p>
                          <strong>Indicador:</strong> {c.indicador}
                        </p>
                      ) : null}
                      {c.recursos ? (
                        <p>
                          <strong>Recursos:</strong> {c.recursos}
                        </p>
                      ) : null}
                      {c.instrumento || c.evaluacion ? (
                        <p>
                          <strong>Evaluación:</strong> {[c.instrumento, c.evaluacion].filter(Boolean).join(' · ')}
                        </p>
                      ) : null}
                    </article>
                  ))}
                </div>
              </div>
            ) : null}

            {hasFilas ? (
              <div className="mt-hp-detail-block">
                <div className="mt-step">Tabla de planificación ({detail.filas.length} filas)</div>
                <div className="mt-table-wrap">
                  <table className="mt-table mt-hp-detail-table">
                    <thead>
                      <tr>
                        <th>Objetivo / OA</th>
                        <th>Habilidad</th>
                        <th>Contenidos</th>
                        <th>Indicadores</th>
                        <th>Tiempo</th>
                        <th>Actividades</th>
                        <th>Recursos</th>
                        <th>Evaluación</th>
                        {hasRealCols ? <th>Cierre OA</th> : null}
                      </tr>
                    </thead>
                    <tbody>
                      {detail.filas.map((f, i) => (
                        <tr key={i}>
                          <td>{f.objetivo || '—'}</td>
                          <td>{f.habilidad || '—'}</td>
                          <td>{f.contenidos || '—'}</td>
                          <td>{f.indicadores || '—'}</td>
                          <td className="tabular">{f.tiempo || '—'}</td>
                          <td>{f.actividades || '—'}</td>
                          <td>{f.recursos || '—'}</td>
                          <td>{f.evaluacion || '—'}</td>
                          {hasRealCols ? (
                            <td>{[f.sesiones_reales, f.nivel_logro].filter(Boolean).join(' · ') || '—'}</td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {!hasClauses && !hasFilas && hasCronograma ? (
              <div className="mt-hp-detail-block">
                <div className="mt-step">Distribución del cronograma ({plan.cronograma.length} registros)</div>
                <div className="mt-table-wrap">
                  <table className="mt-table">
                    <thead>
                      <tr>
                        <th>OA</th>
                        <th>Descripción</th>
                        <th>Meses</th>
                        <th className="right">Sesiones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.cronograma.map((c, i) => {
                        const catOa = c.oa ? catalogIndex?.oa.get(c.oa) : undefined;
                        return (
                          <tr key={i}>
                            <td className="mono">{(catOa?.codigo ?? c.oa) || '—'}</td>
                            <td>{c.texto || catOa?.descripcion || '—'}</td>
                            <td>
                              {c.meses
                                .map((m) => SCHOOL_MONTHS.find((x) => x.n === m)?.short ?? String(m))
                                .join(', ') || '—'}
                            </td>
                            <td className="right tabular">{c.sesiones ?? '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {!hasClauses && !hasFilas && !hasCronograma ? (
              <p className="mt-muted">Esta planificación no contiene tabla de filas ni secuencia de clases cargada.</p>
            ) : null}
          </>
        ) : null}
      </div>
    </MtDialog>
  );
}

/* ======================================================================
 * Pestaña 2: Cronograma anual
 * ====================================================================== */

function TabCronograma({
  history,
  catalogIndex,
  onOpenPlan,
}: {
  history: PlanHistory[];
  catalogIndex: CatalogIndex | null;
  onOpenPlan: (p: PlanHistory) => void;
}) {
  const years = useMemo(
    () => [...new Set(history.map((p) => p.anio).filter((y) => y > 0))].sort((a, b) => b - a),
    [history],
  );
  const [anioSel, setAnioSel] = useState<string | null>(null);
  const anio = anioSel ?? (years[0] ? String(years[0]) : '');
  const [ciclo, setCiclo] = useState('');
  const [curso, setCurso] = useState('');
  const [selectedKey, setSelectedKey] = useState('');

  const cursos = useMemo(
    () =>
      [...new Set(history.filter((p) => !anio || String(p.anio) === anio).map((p) => p.curso).filter(Boolean))].sort(
        compareCursos,
      ),
    [history, anio],
  );

  const rows = useMemo(
    () => annualGrid(history, catalogIndex, { anio, ciclo, curso }),
    [history, catalogIndex, anio, ciclo, curso],
  );
  const planById = useMemo(() => new Map(history.map((p) => [p.id, p])), [history]);
  const selectedRow: AnnualGridRow | null = rows.find((r) => r.key === selectedKey) ?? null;

  if (history.length === 0) {
    return (
      <div className="mt-panel mt-empty">
        <p className="strong">Aún no se cargan planificaciones de años anteriores.</p>
      </div>
    );
  }

  return (
    <>
      <div className="mt-panel mt-hp-filters no-print">
        <div className="mt-form-grid c4">
          <select aria-label="Año del cronograma" value={anio} onChange={(e) => (setAnioSel(e.target.value), setSelectedKey(''))}>
            <option value="">Todos los años</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
          <select
            aria-label="Ciclo del cronograma"
            value={ciclo}
            onChange={(e) => {
              setCiclo(e.target.value);
              setCurso('');
              setSelectedKey('');
            }}
          >
            <option value="">Todos los ciclos</option>
            {CICLOS_HISTORIAL.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select aria-label="Curso del cronograma" value={curso} onChange={(e) => (setCurso(e.target.value), setSelectedKey(''))}>
            <option value="">Todos los cursos</option>
            {cursos.map((c) => (
              <option key={c} value={c}>
                {cursoNameOf(c, catalogIndex)}
              </option>
            ))}
          </select>
          <button type="button" className="mt-btn sm" onClick={() => window.print()}>
            <Printer size={14} aria-hidden="true" /> Imprimir
          </button>
        </div>
        <div className="mt-hp-legend" aria-label="Leyenda del cronograma">
          <span className="mt-hp-legend-item">
            <span className="mt-hp-pill cronograma" aria-hidden="true">
              ● Cronograma
            </span>{' '}
            Registrado en cronograma anual
          </span>
          <span className="mt-hp-legend-item">
            <span className="mt-hp-pill deducido" aria-hidden="true">
              ~ Deducido
            </span>{' '}
            Deducido de las fechas de inicio y término de las unidades
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="mt-panel mt-empty">
          <p className="strong">No hay registros de cronograma para estos filtros.</p>
        </div>
      ) : (
        <div className="mt-panel mt-hp-table-panel">
          <div className="mt-table-wrap">
            <table className="mt-table mt-hp-cron-table">
              <thead>
                <tr>
                  <th>Curso / Asignatura</th>
                  <th>Fuente</th>
                  {SCHOOL_MONTHS.map((m) => (
                    <th key={m.n} className="center">
                      {m.short}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const isSel = selectedRow?.key === row.key;
                  return (
                    <tr key={row.key} className={isSel ? 'mt-hp-row-selected' : ''}>
                      <td>
                        <button
                          type="button"
                          className="mt-hp-row-btn"
                          aria-pressed={isSel}
                          onClick={() => setSelectedKey(isSel ? '' : row.key)}
                        >
                          <strong className="block">
                            {row.cursoNombre} · {row.asignaturaNombre}
                          </strong>
                          <span className="mt-muted small">
                            {row.anio}
                            {row.docentes.length ? ` · ${row.docentes.join(', ')}` : ''}
                          </span>
                        </button>
                      </td>
                      <td>
                        {row.source === 'cronograma' ? (
                          <span className="mt-hp-pill cronograma">● Cronograma</span>
                        ) : row.source === 'deducido' ? (
                          <span className="mt-hp-pill deducido">~ Deducido</span>
                        ) : (
                          <span className="mt-badge neutral">— Sin fechas</span>
                        )}
                      </td>
                      {SCHOOL_MONTHS.map((m) => {
                        const entries = row.months[m.n] ?? [];
                        if (entries.length === 0) {
                          return (
                            <td key={m.n} className="center mt-muted">
                              —
                            </td>
                          );
                        }
                        const shortText =
                          entries.length === 1 && entries[0]!.label.length <= 6
                            ? entries[0]!.label
                            : `${entries.length} ${row.deducido ? 'unid.' : 'OA'}`;
                        const fullTitle = entries.map((e) => `${e.label}: ${e.texto}`).join('\n');
                        return (
                          <td key={m.n} className="center">
                            <button
                              type="button"
                              className={`mt-hp-cell ${row.deducido ? 'deducido' : 'cronograma'}`}
                              title={fullTitle}
                              aria-label={`${row.cursoNombre} ${row.asignaturaNombre} ${m.label}: ${shortText} (${row.deducido ? 'deducido de las fechas' : 'con cronograma'})`}
                              onClick={() => setSelectedKey(row.key)}
                            >
                              <span aria-hidden="true">{row.deducido ? '~' : '●'}</span> {shortText}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedRow ? (
        <div className="mt-panel mt-hp-detail-panel" aria-label={`Detalle del cronograma de ${selectedRow.cursoNombre} ${selectedRow.asignaturaNombre}`}>
          <div className="mt-panel-head">
            <div>
              <h2 className="mt-panel-title">
                {selectedRow.cursoNombre} · {selectedRow.asignaturaNombre} ({selectedRow.anio})
              </h2>
              <div className="mt-badges">
                {selectedRow.deducido ? (
                  <span className="mt-hp-pill deducido">~ Deducido de las fechas de inicio y término</span>
                ) : selectedRow.source === 'cronograma' ? (
                  <span className="mt-hp-pill cronograma">● Cronograma anual registrado</span>
                ) : (
                  <span className="mt-badge neutral">— Sin cronograma ni fechas registradas</span>
                )}
                {selectedRow.docentes.length ? (
                  <span className="mt-muted small">Docente: {selectedRow.docentes.join(', ')}</span>
                ) : null}
              </div>
            </div>
            <button type="button" className="mt-btn sm" onClick={() => setSelectedKey('')}>
              Cerrar detalle
            </button>
          </div>

          {selectedRow.items.length === 0 ? (
            <p className="mt-muted">No hay OA ni fechas asociadas para desglosar por mes.</p>
          ) : (
            <div className="mt-table-wrap">
              <table className="mt-table mt-hp-cron-detail">
                <thead>
                  <tr>
                    <th>OA / Unidad</th>
                    <th>Descripción</th>
                    {SCHOOL_MONTHS.map((m) => (
                      <th key={m.n} className="center">
                        {m.short}
                      </th>
                    ))}
                    <th className="right">Ses.</th>
                    <th className="right no-print">Plan</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedRow.items.map((it, idx) => {
                    const planObj = planById.get(it.planId);
                    return (
                      <tr key={`${it.planId}-${it.codigo}-${idx}`}>
                        <td className="mono">
                          <strong>{it.codigo}</strong>
                          {it.unidad ? (
                            <span className="mt-muted small block">{unidadLabel(it.unidad, undefined, true)}</span>
                          ) : null}
                        </td>
                        <td>{it.texto || '—'}</td>
                        {SCHOOL_MONTHS.map((m) => {
                          const active = it.meses.includes(m.n);
                          return (
                            <td key={m.n} className="center">
                              {active ? (
                                <span
                                  className={`mt-hp-mark ${it.deducido ? 'deducido' : 'cronograma'}`}
                                  aria-label={`${m.label}: ${it.deducido ? 'deducido' : 'planificado'}`}
                                >
                                  {it.deducido ? '~' : '●'}
                                </span>
                              ) : (
                                <span className="mt-muted">—</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="right tabular">{it.sesiones ?? '—'}</td>
                        <td className="right no-print">
                          {planObj ? (
                            <button type="button" className="mt-btn xs" onClick={() => onOpenPlan(planObj)}>
                              Abrir
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}

/* ======================================================================
 * Pestaña 3: Qué faltó (solo UTP/admin)
 * ====================================================================== */

function TabQueFalto({
  history,
  expectations,
  catalogIndex,
  onOpenPlan,
}: {
  history: PlanHistory[];
  expectations: PlanExpectation[];
  catalogIndex: CatalogIndex | null;
  onOpenPlan: (p: PlanHistory) => void;
}) {
  const years = useMemo(
    () =>
      [...new Set([...expectations.map((e) => e.anio), ...history.map((h) => h.anio)].filter((y) => y > 0))].sort(
        (a, b) => b - a,
      ),
    [expectations, history],
  );
  const [anioSel, setAnioSel] = useState<string | null>(null);
  const anio = anioSel ?? (years[0] ? String(years[0]) : '');
  const [ciclo, setCiclo] = useState('');
  const [curso, setCurso] = useState('');
  const [asignatura, setAsignatura] = useState('');
  const [soloConBrechas, setSoloConBrechas] = useState(false);
  const [selectedKey, setSelectedKey] = useState('');

  const cursos = useMemo(
    () =>
      [...new Set(expectations.filter((e) => !anio || String(e.anio) === anio).map((e) => e.curso).filter(Boolean))].sort(
        compareCursos,
      ),
    [expectations, anio],
  );
  const asignaturas = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of expectations) {
      if (anio && String(e.anio) !== anio) continue;
      if (curso && e.curso !== curso) continue;
      if (e.asignatura && !map.has(e.asignatura)) {
        map.set(e.asignatura, asigNameOf(e.asignatura, e.asignatura_nombre, catalogIndex));
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [expectations, anio, curso, catalogIndex]);

  const report = useMemo(
    () => buildGapReport(history, expectations, catalogIndex, { anio, ciclo, curso, asignatura, soloConBrechas }),
    [history, expectations, catalogIndex, anio, ciclo, curso, asignatura, soloConBrechas],
  );

  const comparison = useMemo(
    () => compareYears(history, expectations, catalogIndex, 2025, 2026, { ciclo, curso, asignatura }),
    [history, expectations, catalogIndex, ciclo, curso, asignatura],
  );

  const selectedRow: GapRow | null = report.rows.find((r) => r.key === selectedKey) ?? null;

  const exportExcel = () => {
    const sheets = gapReportSheets(report, comparison.rows.length > 0 ? comparison : null);
    const bytes = buildXlsx(sheets);
    const suffix = anio ? `-${anio}` : '';
    downloadBytes(`brechas-planificacion${suffix}.xlsx`, bytes, XLSX_MIME);
  };

  if (expectations.length === 0) {
    return (
      <div className="mt-panel mt-empty">
        <p className="strong">Aún no se cargan expectativas de planificación.</p>
        <p>Carga la tabla «Expectativas de planificación» desde Mantenimiento → Importar planillas para ver qué faltó por planificar.</p>
      </div>
    );
  }

  const s = report.summary;
  const hasComparison = comparison.summaryA.totalExpectations > 0 || comparison.summaryB.totalExpectations > 0;

  return (
    <>
      <div className="mt-panel mt-hp-summary-panel">
        <div className="mt-panel-head">
          <div>
            <h2 className="mt-panel-title">Reporte de brechas de planificación {anio ? `· ${anio}` : '(todos los años)'}</h2>
            <p className="mt-muted small">
              Regla UTP: cada unidad exigida y el cronograma suman 1 si están completos, 0,5 si están parciales y 0 si faltan. La unidad 0 y los planes sin expectativa no suman ni restan.
            </p>
          </div>
          <div className="mt-head-actions no-print">
            <button type="button" className="mt-btn sm primary" onClick={exportExcel}>
              <Download size={14} aria-hidden="true" /> Exportar a Excel
            </button>
            <button type="button" className="mt-btn sm" onClick={() => window.print()}>
              <Printer size={14} aria-hidden="true" /> Imprimir
            </button>
          </div>
        </div>

        <div className="mt-rev-kpis mt-hp-kpis" role="group" aria-label="Resumen de brechas">
          <span>
            Avance total <strong className="tabular">{fmtPct(s.avanceTotalPct)}</strong>
            <small className="mt-muted small tabular">
              {s.completas} comp. · {s.parciales} parc. / {s.exigidos} exig.
            </small>
          </span>
          <span className={s.cronogramasFaltantes > 0 ? 'err' : 'ok'}>
            Cronogramas faltantes <strong className="tabular">{s.cronogramasFaltantes}</strong>
          </span>
          <span className={s.unidadesFaltantes > 0 ? 'err' : 'ok'}>
            Unidades faltantes <strong className="tabular">{s.unidadesFaltantes}</strong>
          </span>
          <span className={s.unidadesParciales > 0 ? 'warn' : 'ok'}>
            Unidades parciales <strong className="tabular">{s.unidadesParciales}</strong>
          </span>
          <span className={s.oaSinPlanificar > 0 ? 'warn' : 'ok'}>
            OA sin planificar <strong className="tabular">{s.oaSinPlanificar}</strong>
          </span>
        </div>

        <div className="mt-form-grid c5 no-print">
          <select aria-label="Año de brechas" value={anio} onChange={(e) => (setAnioSel(e.target.value), setSelectedKey(''))}>
            <option value="">Todos los años</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
          <select
            aria-label="Ciclo de brechas"
            value={ciclo}
            onChange={(e) => {
              setCiclo(e.target.value);
              setCurso('');
              setAsignatura('');
              setSelectedKey('');
            }}
          >
            <option value="">Todos los ciclos</option>
            {CICLOS_HISTORIAL.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="Curso de brechas"
            value={curso}
            onChange={(e) => {
              setCurso(e.target.value);
              setAsignatura('');
              setSelectedKey('');
            }}
          >
            <option value="">Todos los cursos</option>
            {cursos.map((c) => (
              <option key={c} value={c}>
                {cursoNameOf(c, catalogIndex)}
              </option>
            ))}
          </select>
          <select aria-label="Asignatura de brechas" value={asignatura} onChange={(e) => (setAsignatura(e.target.value), setSelectedKey(''))}>
            <option value="">Todas las asignaturas</option>
            {asignaturas.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <label className="mt-check">
            <input
              type="checkbox"
              checked={soloConBrechas}
              onChange={(e) => setSoloConBrechas(e.target.checked)}
            />
            Solo con brechas
          </label>
        </div>
      </div>

      {report.rows.length === 0 ? (
        <div className="mt-panel mt-empty">
          <p className="strong">No hay filas que coincidan con estos filtros.</p>
        </div>
      ) : (
        <div className="mt-panel mt-hp-table-panel">
          <div className="mt-hp-legend mt-hp-legend-bar" aria-label="Leyenda de la matriz">
            {(['completa', 'parcial', 'falta'] as const).map((k) => (
              <span key={k} className="mt-hp-legend-item">
                <span className={`mt-badge mt-hp-gap ${GAP_META[k].cls}`} aria-hidden="true">
                  {GAP_META[k].symbol}
                </span>
                {GAP_META[k].label}
              </span>
            ))}
            <span>«sin B»: la letra B no tiene planificación · Los párvulos planifican por mes</span>
          </div>
          <div className="mt-table-wrap">
            <table className="mt-table mt-hp-gap-table">
              <thead>
                <tr>
                  <th>Curso / Asignatura</th>
                  <th>Avance</th>
                  <th className="center" title="Cronograma anual">Cron.</th>
                  {report.unitColumns.map((u) => (
                    <th key={u} className="center">
                      {unidadLabel(u, undefined, true)}
                    </th>
                  ))}
                  <th className="center" title="OA sin planificar">OA falta</th>
                  <th className="right no-print">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => {
                  const byUnit = new Map(row.unidades.map((u) => [u.unidad, u]));
                  const isSel = selectedRow?.key === row.key;
                  const cronMeta = GAP_META[row.cronogramaStatus];
                  return (
                    <tr key={row.key} className={isSel ? 'mt-hp-row-selected' : ''}>
                      <td>
                        <button
                          type="button"
                          className="mt-hp-row-btn"
                          aria-pressed={isSel}
                          onClick={() => setSelectedKey(isSel ? '' : row.key)}
                        >
                          <strong className="block">
                            {row.cursoNombre} · {row.asignaturaNombre}
                          </strong>
                          <span className="mt-muted small">
                            {row.anio}
                            {row.letras.length ? ` · Letras ${row.letras.join(', ')}` : ''}
                            {row.docentes.length ? ` · ${row.docentes.join(', ')}` : ''}
                          </span>
                        </button>
                      </td>
                      <td className="mt-cov-progress">
                        <span className="mt-cov-pct">
                          <span className={`mt-progress sm ${row.avancePct >= 80 ? 'ok' : ''}`}>
                            <span style={{ width: `${row.avancePct}%` }} />
                          </span>
                          <span className="mono tabular">{fmtPct(row.avancePct)}</span>
                        </span>
                      </td>
                      <td className="center">
                        <GapBadge
                          meta={cronMeta}
                          extra={
                            row.cronogramaLetrasFaltantes.length
                              ? `sin ${row.cronogramaLetrasFaltantes.join(',')}`
                              : undefined
                          }
                        />
                      </td>
                      {report.unitColumns.map((u) => {
                        const slot = byUnit.get(u);
                        if (!slot) {
                          return (
                            <td key={u} className="center mt-muted">
                              —
                            </td>
                          );
                        }
                        const m = GAP_META[slot.status];
                        return (
                          <td key={u} className="center">
                            <GapBadge
                              meta={m}
                              extra={slot.letrasFaltantes.length ? `sin ${slot.letrasFaltantes.join(',')}` : undefined}
                            />
                          </td>
                        );
                      })}
                      <td className="center tabular">
                        {!row.hasOas ? (
                          <span className="mt-muted small">Sin OA</span>
                        ) : row.missingOas.length === 0 ? (
                          <span className="mt-badge ok">✓ 0 faltan</span>
                        ) : (
                          <span className="mt-badge warn">! {row.missingOas.length} OA</span>
                        )}
                      </td>
                      <td className="right no-print">
                        <button
                          type="button"
                          className="mt-btn xs"
                          onClick={() => setSelectedKey(isSel ? '' : row.key)}
                        >
                          {isSel ? 'Ocultar' : 'Revisar'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedRow ? (
        <GapDetailPanel row={selectedRow} onClose={() => setSelectedKey('')} onOpenPlan={onOpenPlan} />
      ) : null}

      {report.unmatchedPlans.length > 0 ? (
        <div className="mt-panel mt-hp-extra-panel">
          <div className="mt-panel-head">
            <div>
              <h3 className="mt-panel-title">
                Planes registrados sin expectativa definida ({report.unmatchedPlans.length})
              </h3>
              <p className="mt-muted small">Se muestran para referencia de UTP, pero no suman ni restan en el avance.</p>
            </div>
          </div>
          <div className="mt-table-wrap">
            <table className="mt-table">
              <thead>
                <tr>
                  <th>Año</th>
                  <th>Curso</th>
                  <th>Asignatura</th>
                  <th>Unidad</th>
                  <th>Título</th>
                  <th>Estado</th>
                  <th className="right no-print">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {report.unmatchedPlans.map((p) => {
                  const est = ESTADO_META[p.estado];
                  return (
                    <tr key={p.id}>
                      <td className="tabular">{p.anio}</td>
                      <td>{cursoNameOf(p.curso, catalogIndex)}</td>
                      <td>{asigNameOf(p.asignatura, p.asignatura_nombre, catalogIndex)}</td>
                      <td>{unidadLabel(p.unidad, p.tipo)}</td>
                      <td>{p.titulo || '—'}</td>
                      <td>
                        <span className={`mt-badge ${est.tone}`}>
                          <span aria-hidden="true">{est.symbol}</span> {est.label}
                        </span>
                      </td>
                      <td className="right no-print">
                        <button type="button" className="mt-btn xs" onClick={() => onOpenPlan(p)}>
                          Ver
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {hasComparison ? (
        <div className="mt-panel mt-hp-compare-panel" aria-label="Comparación 2025 frente a 2026">
          <div className="mt-panel-head">
            <div>
              <h3 className="mt-panel-title">Comparación 2025 frente a 2026</h3>
              <p className="mt-muted small">
                Evolución del avance y las brechas por curso y asignatura entre ambos años (respetando los filtros de ciclo, curso y asignatura).
              </p>
            </div>
          </div>
          <div className="mt-rev-kpis mt-hp-kpis">
            <span>
              Avance 2025 <strong className="tabular">{fmtPct(comparison.summaryA.avanceTotalPct)}</strong>
              <small className="mt-muted small tabular">
                {comparison.summaryA.unidadesFaltantes} unid. falt. · {comparison.summaryA.oaSinPlanificar} OA falt.
              </small>
            </span>
            <span>
              Avance 2026 <strong className="tabular">{fmtPct(comparison.summaryB.avanceTotalPct)}</strong>
              <small className="mt-muted small tabular">
                {comparison.summaryB.unidadesFaltantes} unid. falt. · {comparison.summaryB.oaSinPlanificar} OA falt.
              </small>
            </span>
            <span
              className={
                comparison.deltaAvancePct > 0 ? 'ok' : comparison.deltaAvancePct < 0 ? 'err' : ''
              }
            >
              Variación{' '}
              <strong className="tabular">
                {comparison.deltaAvancePct > 0 ? '+' : ''}
                {fmtNum(comparison.deltaAvancePct)} pts
              </strong>
            </span>
          </div>
          <div className="mt-table-wrap">
            <table className="mt-table">
              <thead>
                <tr>
                  <th>Curso / Asignatura</th>
                  <th className="right">Avance 2025</th>
                  <th className="right">Avance 2026</th>
                  <th className="right">Variación</th>
                  <th className="center">Cronograma 25 / 26</th>
                  <th className="center">Unid. faltantes 25 / 26</th>
                  <th className="center">OA faltantes 25 / 26</th>
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((r) => (
                  <tr key={`${r.curso}|${r.asignatura}`}>
                    <td>
                      <strong>{r.cursoNombre}</strong> · {r.asignaturaNombre}
                    </td>
                    <td className="right tabular">{r.avanceA !== null ? fmtPct(r.avanceA) : '—'}</td>
                    <td className="right tabular">{r.avanceB !== null ? fmtPct(r.avanceB) : '—'}</td>
                    <td className="right tabular">
                      {r.delta === null ? (
                        '—'
                      ) : (
                        <span className={`mt-badge ${r.delta > 0 ? 'ok' : r.delta < 0 ? 'err' : 'neutral'}`}>
                          {r.delta > 0 ? `▲ +${r.delta}` : r.delta < 0 ? `▼ ${r.delta}` : '= 0'} pts
                        </span>
                      )}
                    </td>
                    <td className="center small">
                      {r.cronogramaA ? GAP_STATUS_LABEL[r.cronogramaA] : '—'} /{' '}
                      {r.cronogramaB ? GAP_STATUS_LABEL[r.cronogramaB] : '—'}
                    </td>
                    <td className="center tabular">
                      {r.faltantesA} / {r.faltantesB}
                    </td>
                    <td className="center tabular">
                      {r.oaFaltantesA} / {r.oaFaltantesB}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </>
  );
}

/** En la matriz va solo el símbolo (con su nombre accesible), para que quepan las 4 unidades y los 10 meses de párvulos. */
function GapBadge({ meta, extra }: { meta: (typeof GAP_META)[GapStatus | 'no_exigido']; extra?: string | undefined }) {
  const text = extra ? `${meta.label} (${extra})` : meta.label;
  return (
    <span className={`mt-badge mt-hp-gap ${meta.cls}`} title={text} role="img" aria-label={text}>
      <span aria-hidden="true">{meta.symbol}</span>
      {extra ? <small aria-hidden="true">{extra}</small> : null}
    </span>
  );
}

function GapDetailPanel({
  row,
  onClose,
  onOpenPlan,
}: {
  row: GapRow;
  onClose: () => void;
  onOpenPlan: (p: PlanHistory) => void;
}) {
  const allLinkedPlans = [
    ...row.cronogramaPlanes,
    ...row.unidades.flatMap((u) => u.planes),
    ...row.unidad0Planes,
    ...row.extraPlanes,
  ];
  return (
    <div className="mt-panel mt-hp-detail-panel" aria-label={`Detalle de brecha ${row.cursoNombre} ${row.asignaturaNombre}`}>
      <div className="mt-panel-head">
        <div>
          <h3 className="mt-panel-title">
            Detalle de brecha — {row.cursoNombre} · {row.asignaturaNombre} ({row.anio})
          </h3>
          <div className="mt-badges">
            <span className="mt-badge navy tabular">Avance: {fmtPct(row.avancePct)}</span>
            {row.letras.length ? <span className="mt-badge neutral">Letras: {row.letras.join(', ')}</span> : null}
            {row.expectation.fuente ? (
              <span className="mt-muted small">Expectativa: {row.expectation.fuente}</span>
            ) : null}
          </div>
        </div>
        <button type="button" className="mt-btn sm" onClick={onClose}>
          Cerrar detalle
        </button>
      </div>

      <div className="mt-hp-detail-meta">
        <div>
          <span className="mt-step">Docentes responsables</span>
          <span>{row.docentes.length ? row.docentes.join(', ') : 'Sin asignar'}</span>
        </div>
        <div>
          <span className="mt-step">Cronograma anual</span>
          <GapBadge
            meta={GAP_META[row.cronogramaStatus]}
            extra={row.cronogramaLetrasFaltantes.length ? `sin ${row.cronogramaLetrasFaltantes.join(', ')}` : undefined}
          />
        </div>
      </div>

      {row.faltas.length > 0 ? (
        <div className="mt-warnbox column">
          <strong>Observaciones / faltas detectadas ({row.faltas.length}):</strong>
          <ul>
            {row.faltas.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-hp-detail-block">
        <div className="mt-step">
          OA sin planificar ({row.hasOas ? row.missingOas.length : 'Asignatura sin OA'})
        </div>
        {!row.hasOas ? (
          <p className="mt-muted small">Esta asignatura no exige OA del catálogo MINEDUC.</p>
        ) : row.missingOas.length === 0 ? (
          <div className="mt-okbox">
            <CheckCircle2 size={14} aria-hidden="true" /> Todos los OA esperados ({row.expectedOas.length}) aparecen en
            al menos una planificación o cronograma no vacío.
          </div>
        ) : (
          <div className="mt-hp-oa-list">
            {row.missingOas.map((o) => (
              <div key={o.id} className="mt-oa-card mt-hp-oa-missing">
                <strong className="mono">
                  <XCircle size={12} aria-hidden="true" /> {o.codigo}
                </strong>
                <div>{o.descripcion || 'Objetivo esperado sin descripción en el catálogo.'}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {row.unidad0Planes.length > 0 || row.extraPlanes.length > 0 ? (
        <div className="mt-hp-detail-block">
          <div className="mt-step">Unidad 0 y otros registros (no suman ni restan al avance)</div>
          <div className="mt-chips">
            {[...row.unidad0Planes, ...row.extraPlanes].map((p) => (
              <button key={p.id} type="button" className="mt-btn xs" onClick={() => onOpenPlan(p)}>
                {unidadLabel(p.unidad, p.tipo, true)} · {p.titulo || p.id} ({ESTADO_META[p.estado].symbol}{' '}
                {ESTADO_META[p.estado].label})
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {allLinkedPlans.length > 0 ? (
        <div className="mt-hp-detail-block no-print">
          <div className="mt-step">Planificaciones encontradas ({allLinkedPlans.length})</div>
          <div className="mt-chips">
            {allLinkedPlans.map((p) => (
              <button key={p.id} type="button" className="mt-btn xs" onClick={() => onOpenPlan(p)}>
                {unidadLabel(p.unidad, p.tipo, true)} · {p.titulo || p.id} ({ESTADO_META[p.estado].symbol}{' '}
                {ESTADO_META[p.estado].label})
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
