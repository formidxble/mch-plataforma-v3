/**
 * Plan de trabajo UTP: las tareas del año en dos vistas, «Semana» (tablero) y «Año» (Gantt). Vive en `DB_CORE`
 * con su año, así que el plan del año siguiente se trabaja antes del cierre y nada se copia al cambiar de año.
 */
import { BookOpen, Download, Plus, SlidersHorizontal, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isClosedYear } from '../../../lib/anios';
import { addDays, todayIso } from '../../../lib/dates';
import { downloadBytes, XLSX_MIME } from '../../../lib/descarga';
import { can } from '../../../lib/nav';
import { entregasDe,
  blankTask,
  CHECKS,
  CODIGOS,
  codigoLabel,
  conDimension,
  DIMENSIONES,
  dimensionDe,
  dimensionLabel,
  type Equipo,
  filtrar,
  type Filtros,
  GRUPOS,
  grupoLabel,
  hojasExcel,
  KINDS,
  type Kind,
  labelIn,
  MESES,
  type Orden,
  otrasDeLaAccion,
  type PlanTask,
  proyecto,
  PROYECTOS,
  renombrar,
  roster,
  sameTask,
  semanaDe,
  semanaDesde,
  semanasDe,
  SIN_FILTROS,
  STATUSES,
  toData,
  toEquipo,
  toTask,
} from '../../../lib/planUtp';
import type { PlanLeido } from '../../../lib/planUtpCarga';
import { type MutateOp, newId } from '../../../lib/sync';
import { buildXlsx } from '../../../lib/xlsx';
import { useApp, useTables } from '../../../ui/context';
import { Status } from '../../../ui/kit';
import { useRecordado } from '../../../ui/recordar';
import { Avance, Delegar, Dormir, EditarEquipo, Guia, Recordar, Tomar } from './Dialogos';
import { Ficha } from './Ficha';
import { GanttAnual } from './GanttAnual';
import { Importar } from './Importar';
import { TableroSemana } from './TableroSemana';
import './plan.css';

/** Lote que admite el servidor en una solicitud, con margen. */
const LOTE = 400;
const VISTA = 'mch:plan-vista';
type Vista = 'semana' | 'anio';

export type Dialogo =
  | { tipo: 'ficha'; task: PlanTask }
  | { tipo: 'tomar' | 'delegar' | 'dormir' | 'avance' | 'recordar'; task: PlanTask }
  | { tipo: 'equipo' | 'guia' | 'importar' };

/** Guarda un grupo de cambios con aviso y «Deshacer». */
export type Cambiar = (aviso: string, tareas: PlanTask[]) => void;

function vistaGuardada(): Vista {
  try {
    return sessionStorage.getItem(VISTA) === 'anio' ? 'anio' : 'semana';
  } catch {
    return 'semana';
  }
}

export function Plan() {
  const { user, info, sync, queue, commit, toast } = useApp();
  const g = useTables(['plan_config', 'plan_tasks']);
  const today = todayIso();
  const all = useMemo(() => (g.data.plan_tasks ?? []).map(toTask), [g.data.plan_tasks]);

  // Año: el que se elija; si no, el de hoy cuando tiene plan, o el último planificado.
  const [elegido, setElegido] = useRecordado<number | null>('gestion/plan/Plan.elegido', null);
  const conPlan = [...new Set(all.map((t) => t.anio))];
  const actual = Number(today.slice(0, 4));
  const year = elegido ?? (conPlan.includes(actual) ? actual : conPlan.length ? Math.max(...conPlan) : Number(addDays(today, 31).slice(0, 4)));
  const years = [...new Set([...conPlan, info.activeYear, info.activeYear + 1, year])].sort((a, b) => a - b);
  const editable = can(user, 'core.pme_edit') && !isClosedYear(year, info.activeYear);

  const tasks = useMemo(() => all.filter((t) => t.anio === year), [all, year]);
  const config = (g.data.plan_config ?? []).find((c) => Number(c.anio) === year);
  const equipo = useMemo(() => toEquipo(config), [config]);

  const [vista, setVistaState] = useState<Vista>(vistaGuardada);
  const setVista = (v: Vista) => {
    setVistaState(v);
    try {
      sessionStorage.setItem(VISTA, v);
    } catch {
      /* sin sessionStorage */
    }
  };
  const [verPapelera, setVerPapelera] = useState(false);
  const [filtros, setFiltros] = useRecordado<Filtros>('gestion/plan/Plan.filtros', SIN_FILTROS);
  const [verFiltros, setVerFiltros] = useRecordado('gestion/plan/Plan.verFiltros', false);
  const [orden, setOrden] = useRecordado<Orden>('gestion/plan/Plan.orden', 'grupo');
  const [contraidas, setContraidas] = useRecordado<ReadonlySet<string>>('gestion/plan/Plan.contraidas', new Set());
  const weeks = useMemo(() => semanasDe(year), [year]);
  const semanaActual = semanaDe(weeks, today);
  const [semana, setSemana] = useRecordado('gestion/plan/Plan.semana', '');
  const week = weeks.includes(semana) ? semana : semanaActual;
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [aviso, setAviso] = useState<{ texto: string; deshacer: (() => void) | null } | null>(null);

  useEffect(() => {
    if (!aviso) return;
    const timer = setTimeout(() => setAviso(null), 8_000);
    return () => clearTimeout(timer);
  }, [aviso]);

  const enSemana = vista === 'semana';
  const papelera = !enSemana && verPapelera;
  // El tablero ya acota por semana: el mes solo filtra la Gantt.
  const f = enSemana ? { ...filtros, month: '' } : filtros;
  const visible = filtrar(tasks.filter((t) => t.trashed === papelera), f, year);
  const setF = (k: keyof Filtros) => (v: string) => setFiltros((x) => ({ ...x, [k]: v, ...(k === 'grupo' ? { codigo: '' } : {}) }));

  const op = (t: PlanTask): MutateOp => ({ table: 'plan_tasks', op: 'upsert', id: t.id, expectedRev: t.rev, data: toData(t) });
  const vigente = (id: string) => {
    const r = sync.get('plan_tasks', id);
    return r && toTask(r);
  };

  const cambiar: Cambiar = (texto, tareas) => {
    if (!editable || !tareas.length) return;
    const antes = new Map(tareas.map((t) => [t.id, vigente(t.id)]));
    const deshacer = () => {
      const back: PlanTask[] = [];
      for (const t of tareas) {
        const now = vigente(t.id);
        // Si alguien la cambió después, su versión se respeta.
        if (!now || !sameTask(now, t)) continue;
        const old = antes.get(t.id);
        back.push(old ? { ...old, rev: now.rev } : { ...now, trashed: true });
      }
      if (back.length) void queue(back.map(op));
      setAviso(back.length < tareas.length ? { texto: 'No se deshizo todo: alguna tarea cambió después.', deshacer: null } : null);
    };
    const mio = { texto, deshacer };
    setAviso(mio);
    void queue(tareas.map(op)).then((res) => {
      // El rechazo ya se avisó y la tarea volvió a su versión vigente.
      if (!res) setAviso((a) => (a === mio ? null : a));
    });
  };

  const guardarFicha = (t: PlanTask) => {
    // La dimensión es de la acción: si se cambió en la ficha, la siguen sus demás fechas.
    const otras = dialogo?.tipo === 'ficha' && dimensionDe(dialogo.task) !== dimensionDe(t) ? otrasDeLaAccion(tasks, t) : [];
    commit([t.id ? t : { ...t, id: newId('plt_') }, ...otras.map((x) => conDimension(x, dimensionDe(t)))].map(op), otras.length ? `Tarea guardada. La acción completa quedó en ${dimensionLabel(dimensionDe(t))}.` : 'Tarea guardada.');
    if (!t.id) {
      setFiltros(SIN_FILTROS);
      setVerPapelera(false);
      setContraidas(new Set());
    }
    setDialogo(null);
  };

  const enviar = async (ops: MutateOp[]): Promise<boolean> => {
    for (let i = 0; i < ops.length; i += LOTE) if (!(await queue(ops.slice(i, i + LOTE), { delayMs: 0 }))) return false;
    return true;
  };
  const opEquipo = (e: Equipo): MutateOp => ({ table: 'plan_config', op: 'upsert', id: `plc_${year}`, expectedRev: config?.rev ?? 0, data: { anio: year, ...e } });

  const guardarEquipo = async (e: Equipo) => {
    setDialogo(null);
    if (await enviar([opEquipo(e), ...renombrar(equipo, e, tasks).map(op)])) toast('Equipo guardado.', 'ok');
  };

  const importar = async (leido: PlanLeido, reemplazar: boolean) => {
    const actuales = new Map(all.map((t) => [t.id, t]));
    const ops: MutateOp[] = [];
    for (const t of leido.tareas) {
      const cur = actuales.get(t.id);
      if (cur && !reemplazar) continue;
      // La planilla trae solo la clave de la carpeta y no trae evidencias: se conserva lo que ya estaba.
      const next = { ...t, rev: cur?.rev ?? 0, drive_ref: t.drive_ref || cur?.drive_ref || '', evidencias: cur?.evidencias ?? [] };
      if (!cur || !sameTask(cur, next)) ops.push(op(next));
    }
    const anio = leido.tareas[0]!.anio;
    const cfg = (g.data.plan_config ?? []).find((c) => Number(c.anio) === anio);
    if (leido.equipo && (!cfg || reemplazar)) ops.unshift({ table: 'plan_config', op: 'upsert', id: `plc_${anio}`, expectedRev: cfg?.rev ?? 0, data: { anio, ...leido.equipo } });
    if (!(await enviar(ops))) return;
    setElegido(anio);
    setDialogo(null);
    toast(ops.length ? 'Plan cargado.' : 'El plan ya estaba al día.', 'ok');
  };

  const nueva = () => {
    const project = filtros.project || 'CUR';
    const codigo = filtros.codigo || (filtros.grupo ? CODIGOS.find((c) => c.grupo === filtros.grupo)!.id : '00');
    const start = enSemana ? week : `${year}-${String(filtros.month || 3).padStart(2, '0')}-01`;
    const kind = (filtros.kind || 'U') as Kind;
    setDialogo({ tipo: 'ficha', task: blankTask(year, { project, codigo, kind, date_start: start, date_end: enSemana ? addDays(week, 4) : start, owner: proyecto(project)?.responsable ?? 'UTP' }) });
  };
  /** Otra fecha para la misma acción: copia lo estable y deja en blanco título, fechas y avance. */
  const otraFecha = (t: PlanTask) =>
    setDialogo({
      tipo: 'ficha',
      task: blankTask(t.anio, { codigo: t.codigo, project: t.project, pme: t.pme, kind: t.kind, owner: t.owner, source: t.source, product: t.product, drive_ref: t.drive_ref, action: t.action, title: `${t.action} · ` }),
    });
  const anotar = (title: string) =>
    cambiar('Anotada para esta semana', [
      blankTask(year, {
        id: newId('plt_'),
        title,
        project: filtros.project || 'RUT',
        codigo: filtros.codigo || (filtros.grupo ? CODIGOS.find((c) => c.grupo === filtros.grupo)!.id : '00'),
        kind: (filtros.kind || 'T') as Kind,
        owner: filtros.owner || 'UTP',
        date_start: week,
        date_end: addDays(week, 4),
        product: 'Por definir',
      }),
    ]);

  const abrirSemana = (iso: string) => {
    setSemana(semanaDesde(weeks, iso, !filtros.month));
    setVista('semana');
    window.scrollTo(0, 0);
  };
  const exportar = () => {
    if (!tasks.some((t) => !t.trashed)) return toast('No hay tareas para exportar', 'error');
    downloadBytes(`Plan_de_trabajo_UTP_${year}.xlsx`, buildXlsx(hojasExcel(tasks, today)), XLSX_MIME);
  };

  const personas = [...new Set([...roster(equipo), ...tasks.flatMap((t) => [t.owner, ...entregasDe(t).map((x) => x.persona)])])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const cerrar = () => setDialogo(null);
  const campos: { k: Exclude<keyof Filtros, 'q'>; label: string; todos: string; options: { value: string; label: string }[] }[] = [
    { k: 'pme', label: 'Dimensión PME', todos: 'Todas', options: DIMENSIONES.map((d) => ({ value: d.id, label: d.nombre })) },
    { k: 'grupo', label: 'Grupo de trabajo', todos: 'Todos', options: GRUPOS.map((x) => ({ value: x.id, label: grupoLabel(x.id) })) },
    { k: 'codigo', label: 'Código de trabajo', todos: 'Todos', options: CODIGOS.filter((c) => !filtros.grupo || c.grupo === filtros.grupo).map((c) => ({ value: c.id, label: codigoLabel(c.id) })) },
    { k: 'project', label: 'Proyecto', todos: 'Todos', options: PROYECTOS.map((p) => ({ value: p.id, label: p.nombre })) },
    { k: 'kind', label: 'Tipo', todos: 'Todos', options: KINDS },
    { k: 'owner', label: 'Responsable', todos: 'Todos los equipos', options: personas.map((p) => ({ value: p, label: p })) },
    ...(enSemana ? [] : [{ k: 'month' as const, label: 'Mes', todos: 'Año completo', options: MESES.map((m, i) => ({ value: String(i + 1), label: m })) }]),
    { k: 'status', label: 'Estado', todos: 'Todos', options: STATUSES },
    { k: 'check', label: 'Validación de fecha', todos: 'Todas', options: CHECKS },
  ];
  const activos = campos.filter((c) => filtros[c.k]);
  const dlg = dialogo;

  return (
    <section className="page act plan-page">
      <header className="page-head">
        <div>
          <h1>Plan de trabajo UTP {year}</h1>
          <p className="muted">{enSemana ? 'Lo que vence, parte o está en manos de alguien esta semana' : `Carta Gantt del año por ${orden === 'pme' ? 'dimensión del PME' : 'grupo de trabajo'} · rombo = un solo día`}</p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={() => setDialogo({ tipo: 'guia' })}>
            <BookOpen size={16} aria-hidden="true" /> Guía y fuentes
          </button>
          {editable ? (
            <button className="btn" onClick={() => setDialogo({ tipo: 'importar' })}>
              <Upload size={16} aria-hidden="true" /> Cargar plan
            </button>
          ) : null}
          <button className="btn" onClick={exportar}>
            <Download size={16} aria-hidden="true" /> Excel
          </button>
          {editable ? (
            <button className="btn dark" onClick={nueva}>
              <Plus size={16} aria-hidden="true" /> Tarea
            </button>
          ) : null}
        </div>
      </header>
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      {!editable && can(user, 'core.pme_edit') ? <div className="alert info">El plan de {year} es de un año cerrado: solo se consulta.</div> : null}

      <div className="plan-top">
        <div className="seg-act plan-vistas" role="group" aria-label="Vista">
          {(
            [
              ['semana', 'Semana · Tablero'],
              ['anio', 'Año · Gantt'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" className={vista === k ? 'on' : ''} aria-pressed={vista === k} onClick={() => setVista(k)}>
              {label}
            </button>
          ))}
        </div>
        <div className="pills scroll" role="toolbar" aria-label="Año del plan">
          {years.map((y) => (
            <button key={y} className={`pill sm${y === year ? ' on' : ''}`} aria-pressed={y === year} onClick={() => setElegido(y)}>
              {y}
            </button>
          ))}
        </div>
        <div className="plan-buscar">
          <input type="search" value={filtros.q} placeholder="Buscar tarea, producto o fuente…" aria-label="Buscar" onChange={(e) => setF('q')(e.target.value)} />
          <button type="button" className="btn" aria-expanded={verFiltros} aria-controls="plan-filtros" onClick={() => setVerFiltros((x) => !x)}>
            <SlidersHorizontal size={16} aria-hidden="true" /> Filtros{activos.length ? ` (${activos.length})` : ''}
          </button>
        </div>
      </div>

      {verFiltros ? (
        <div className="plan-filtros card" id="plan-filtros" role="group" aria-label="Filtros">
          {campos.map((c) => (
            <label key={c.k}>
              {c.label}
              <select value={filtros[c.k]} className={filtros[c.k] ? 'on' : ''} onChange={(e) => setF(c.k)(e.target.value)}>
                <option value="">{c.todos}</option>
                {c.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}
      {activos.length ? (
        <div className="plan-activos" role="group" aria-label="Filtros aplicados">
          {activos.map((c) => (
            <button key={c.k} type="button" className="pill sm on" aria-label={`Quitar filtro ${c.label}`} onClick={() => setF(c.k)('')}>
              {c.label}: {labelIn(c.options, filtros[c.k])}
              <X size={13} aria-hidden="true" />
            </button>
          ))}
          <button type="button" className="btn sm" onClick={() => setFiltros((x) => ({ ...SIN_FILTROS, q: x.q }))}>
            Limpiar filtros
          </button>
        </div>
      ) : null}

      {!tasks.length && !g.loading && !g.error ? (
        <div className="card plan-vacio">
          <p>Aún no hay tareas en el plan {year}.</p>
          {editable ? <p className="muted">Usa «Cargar plan» para traer el archivo que ya tienen, o «Tarea» para escribir la primera.</p> : null}
        </div>
      ) : enSemana ? (
        <TableroSemana
          tasks={tasks}
          visible={visible}
          equipo={equipo}
          weeks={weeks}
          week={week}
          semanaActual={semanaActual}
          owner={filtros.owner}
          editable={editable}
          onWeek={setSemana}
          onOwner={setF('owner')}
          onAbrir={setDialogo}
          onAnotar={anotar}
          cambiar={cambiar}
          onAviso={(texto) => setAviso({ texto, deshacer: null })}
        />
      ) : (
        <GanttAnual key={String(papelera)} visible={visible} year={year} month={filtros.month} today={today} papelera={papelera} enPapelera={tasks.filter((t) => t.trashed).length} orden={orden} contraidas={contraidas} editable={editable} onFicha={(task) => setDialogo({ tipo: 'ficha', task })} onFecha={otraFecha} onSemana={abrirSemana} onPapelera={() => setVerPapelera((x) => !x)} onOrden={setOrden} onContraer={setContraidas} cambiar={cambiar} />
      )}

      {aviso ? (
        <div className="plan-aviso" role="status">
          <span>{aviso.texto}</span>
          {aviso.deshacer ? (
            <button type="button" onClick={aviso.deshacer}>
              Deshacer
            </button>
          ) : null}
        </div>
      ) : null}

      {dlg?.tipo === 'ficha' ? <Ficha task={dlg.task} personas={personas} editable={editable} onGuardar={guardarFicha} onQuitar={(t) => (cerrar(), cambiar(t.trashed ? 'Restaurada' : 'En la papelera', [{ ...t, trashed: !t.trashed }]))} onClose={cerrar} /> : null}
      {dlg?.tipo === 'tomar' ? <Tomar task={dlg.task} tasks={tasks} equipo={equipo} cambiar={cambiar} onClose={cerrar} /> : null}
      {dlg?.tipo === 'delegar' ? <Delegar task={dlg.task} tasks={tasks} equipo={equipo} week={week} cambiar={cambiar} onClose={cerrar} /> : null}
      {dlg?.tipo === 'dormir' ? <Dormir task={dlg.task} week={week} cambiar={cambiar} onClose={cerrar} /> : null}
      {dlg?.tipo === 'avance' ? <Avance task={dlg.task} cambiar={cambiar} onClose={cerrar} /> : null}
      {dlg?.tipo === 'recordar' ? <Recordar task={dlg.task} onClose={cerrar} /> : null}
      {dlg?.tipo === 'equipo' ? <EditarEquipo equipo={equipo} onGuardar={(e) => void guardarEquipo(e)} onClose={cerrar} /> : null}
      {dlg?.tipo === 'guia' ? <Guia onClose={cerrar} /> : null}
      {dlg?.tipo === 'importar' ? <Importar existentes={all} onCargar={importar} onClose={cerrar} /> : null}
    </section>
  );
}
