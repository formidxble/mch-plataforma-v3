/**
 * Plan de trabajo: las tareas del año en dos vistas, «Semana» (tablero) y «Año» (Gantt). Vive en `DB_CORE` con su año,
 * así que el plan del año siguiente se trabaja antes del cierre y nada se copia al cambiar de año. Cargarlo desde un
 * archivo y descargarlo en Excel está en Datos y nóminas → Respaldo y conexión (`PlanArchivos`).
 */
import { BookOpen, Plus, Printer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { isClosedYear } from '../../../lib/anios';
import { addDays, todayIso } from '../../../lib/dates';
import { can } from '../../../lib/nav';
import {
  anioDelPlan,
  blankTask,
  CODIGOS,
  conDimension,
  corta,
  DIMENSIONES,
  dimensionDe,
  dimensionLabel,
  enLotes,
  entregasDe,
  type Equipo,
  filtrar,
  type Filtros as FiltrosPlan,
  GRUPOS,
  grupoLabel,
  labelIn,
  MESES,
  type Orden,
  otrasDeLaAccion,
  type PlanTask,
  proyecto,
  renombrar,
  roster,
  sameTask,
  semanaDe,
  semanaDesde,
  semanasDe,
  SIN_FILTROS,
  STATUSES,
  tablero,
  toData,
  toEquipo,
  toTask,
} from '../../../lib/planUtp';
import { type MutateOp, newId } from '../../../lib/sync';
import { useApp, useTables } from '../../../ui/context';
import { Pestanas } from '../../../ui/elegir';
import { Status } from '../../../ui/kit';
import { useRecordado } from '../../../ui/recordar';
import { Avance, Delegar, Dormir, EditarEquipo, Guia, Recordar, Tomar } from './Dialogos';
import { Ficha } from './Ficha';
import { GanttAnual } from './GanttAnual';
import { HojaSemana, HojaTablero, type HojaPlan } from './HojasPlan';
import { TableroSemana } from './TableroSemana';
import './plan.css';
import { Encabezado } from '../../../ui/Encabezado';
import { NavLista, PeriodoAnio } from '../../../ui/Fecha';
import { usePrintSheets } from '../../../ui/hojas';
import { type Filtro, Filtros } from '../../../ui/Filtros';
import { MenuEnc } from '../../../ui/MenuEnc';

const VISTA = 'mch:plan-vista';
type Vista = 'semana' | 'anio';

export type Dialogo =
  | { tipo: 'ficha'; task: PlanTask }
  | { tipo: 'tomar' | 'delegar' | 'dormir' | 'avance' | 'recordar'; task: PlanTask }
  | { tipo: 'equipo' | 'guia' };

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
  const year = elegido ?? anioDelPlan(conPlan, today);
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
  const [filtros, setFiltros] = useRecordado<FiltrosPlan>('gestion/plan/Plan.filtros', SIN_FILTROS);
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
  // El tablero ya acota por semana: el mes solo vale en la Gantt.
  const deSemana = filtrar(tasks.filter((t) => !t.trashed), { ...filtros, month: '' }, year);
  const b = tablero(deSemana, week, week === semanaActual);
  const visible = enSemana ? deSemana : filtrar(tasks.filter((t) => t.trashed === papelera), filtros, year);
  const setF = (k: keyof FiltrosPlan) => (v: string) => setFiltros((x) => ({ ...x, [k]: v }));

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

  const opEquipo = (e: Equipo): MutateOp => ({ table: 'plan_config', op: 'upsert', id: `plc_${year}`, expectedRev: config?.rev ?? 0, data: { anio: year, ...e } });

  const guardarEquipo = async (e: Equipo) => {
    setDialogo(null);
    if (await enLotes([opEquipo(e), ...renombrar(equipo, e, tasks).map(op)], (l) => queue(l, { delayMs: 0 }))) toast('Equipo guardado.', 'ok');
  };

  /** Lo nuevo parte en el primer código del grupo filtrado. */
  const codigoNuevo = CODIGOS.find((c) => c.grupo === filtros.grupo)?.id ?? '00';
  const nueva = () => {
    const project = 'CUR';
    const start = enSemana ? week : `${year}-${String(filtros.month || 3).padStart(2, '0')}-01`;
    setDialogo({ tipo: 'ficha', task: blankTask(year, { project, codigo: codigoNuevo, kind: 'U', date_start: start, date_end: enSemana ? addDays(week, 4) : start, owner: proyecto(project)?.responsable ?? 'UTP' }) });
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
        project: 'RUT',
        codigo: codigoNuevo,
        kind: 'T',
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
  const personas = [...new Set([...roster(equipo), ...tasks.flatMap((t) => [t.owner, ...entregasDe(t).map((x) => x.persona)])])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const cerrar = () => setDialogo(null);
  const campos: Filtro<'pme' | 'grupo' | 'owner' | 'status'>[] = [
    { id: 'pme', value: filtros.pme, label: 'Dimensión PME', todos: 'Todas', options: DIMENSIONES.map((d) => ({ value: d.id, label: d.nombre })) },
    { id: 'grupo', value: filtros.grupo, label: 'Grupo de trabajo', todos: 'Todos', options: GRUPOS.map((x) => ({ value: x.id, label: grupoLabel(x.id) })) },
    { id: 'owner', value: filtros.owner, label: 'Responsable', todos: 'Todos', options: personas.map((p) => ({ value: p, label: p })) },
    { id: 'status', value: filtros.status, label: 'Estado', todos: 'Todos', options: STATUSES },
  ];
  const activos = campos.filter((c) => c.value);
  const [hojas, imprimir] = usePrintSheets<HojaPlan>((h) => {
    const filtro = [...activos.map((c) => `${c.label}: ${labelIn(c.options, c.value)}`), filtros.q.trim() ? `Búsqueda: ${filtros.q.trim()}` : ''].filter(Boolean).join(' · ');
    const Hoja = h === 'semana' ? HojaSemana : HojaTablero;
    return <Hoja b={b} week={week} today={today} team={equipo.team} filtro={filtro} />;
  });
  const dlg = dialogo;

  return (
    <section className="page act plan-page">
      <Encabezado
        titulo="Plan de trabajo"
        tiempo={<PeriodoAnio label="Año del plan" year={year} years={years} onChange={setElegido} />}
        linea={enSemana ? 'Lo que vence, parte o está en manos de alguien esta semana' : `Carta Gantt del año por ${orden === 'pme' ? 'dimensión del PME' : 'grupo de trabajo'} · rombo = un solo día`}
        acciones={
          <>
            {editable ? (
              <button className="btn" onClick={nueva}>
                <Plus size={16} aria-hidden="true" /> Tarea
              </button>
            ) : null}
            <button className="btn" onClick={() => setDialogo({ tipo: 'guia' })}>
              <BookOpen size={16} aria-hidden="true" /> Guía y fuentes
            </button>
            <MenuEnc
              label="Imprimir PDF"
              disabled={g.loading || !tasks.length}
              derecha
              rotulo={
                <>
                  <Printer size={15} aria-hidden="true" /> Imprimir PDF
                </>
              }
            >
              {(cerrarMenu) =>
                (['semana', 'tablero'] as const).map((h) => (
                  <button key={h} type="button" onClick={() => (cerrarMenu(), imprimir([h]))}>
                    {h === 'semana' ? 'Tareas de la semana' : 'Estado del tablero'}
                    <small>
                      {corta(week)} – {corta(addDays(week, 4))}
                    </small>
                  </button>
                ))
              }
            </MenuEnc>
          </>
        }
      />
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      {!editable && can(user, 'core.pme_edit') ? <div className="alert info">El plan de {year} es de un año cerrado: solo se consulta.</div> : null}

      <Pestanas label="Vista" value={vista} onChange={setVista} opciones={[{ id: 'semana', label: 'Semana · Tablero' }, { id: 'anio', label: 'Año · Gantt' }]} />
      <div className="plan-top">
        {enSemana ? (
          <NavLista
            label="Semana"
            pasos={['Semana anterior', 'Semana siguiente']}
            value={week}
            onChange={setSemana}
            hoy={{ label: 'Semana actual', id: semanaActual }}
            opciones={weeks.map((d) => ({ id: d, label: `${corta(d)} – ${corta(addDays(d, 4))} · vencen ${tasks.filter((t) => !t.trashed && t.status !== 'hecha' && t.date_end >= d && t.date_end <= addDays(d, 6)).length}` }))}
          />
        ) : (
          <NavLista label="Mes" pasos={['Mes anterior', 'Mes siguiente']} value={filtros.month} onChange={setF('month')} opciones={[{ id: '', label: 'Año completo' }, ...MESES.map((m, i) => ({ id: String(i + 1), label: m }))]} />
        )}
        <input type="search" value={filtros.q} placeholder="Buscar tarea, producto o fuente…" aria-label="Buscar" onChange={(e) => setF('q')(e.target.value)} />
      </div>
      <Filtros filtros={campos} onChange={(id, v) => setF(id)(v)} onLimpiar={() => setFiltros((x) => ({ ...SIN_FILTROS, q: x.q, month: x.month }))} />

      {!tasks.length && !g.loading && !g.error ? (
        <div className="card plan-vacio">
          <p>Aún no hay tareas en el plan {year}.</p>
          {editable ? (
            <p className="muted">
              Usa «Tarea» para escribir la primera, o carga el archivo que ya tienen en <a href="#/datos?ver=respaldo">Datos y nóminas → Respaldo y conexión</a>.
            </p>
          ) : null}
        </div>
      ) : enSemana ? (
        <TableroSemana
          tasks={tasks}
          b={b}
          equipo={equipo}
          week={week}
          owner={filtros.owner}
          editable={editable}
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
      {hojas}
    </section>
  );
}
