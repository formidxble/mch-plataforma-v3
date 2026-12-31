/**
 * Datos y nóminas (Actividades → Administración): lo que hay por revisar, funcionarios, cursos, año escolar y
 * respaldo. Edita según los permisos de cada tabla (el servidor vuelve a verificarlos).
 */
import { Eye, Mail, Plus } from 'lucide-react';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { estamentosOf, shortName } from '../../lib/revisionDatos';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { useViewProfile } from '../../lib/vista';
import { buildXlsx, type Sheet, tableRows } from '../../lib/xlsx';
import { str, useApp, useTables } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { useParametro } from '../../ui/recordar';
import { navigate } from '../../ui/router';
import { DataTable } from './DataTable';
import { Ficha } from './Personal';
import { PrepararAnio } from './PrepararAnio';
import { readIgnored, RevisionDatos } from './RevisionDatos';
import { EditorDato } from './EditorDato';
import { useFindings } from './revisionHooks';
import './tramites.css';

type Tab = 'revisar' | 'funcionarios' | 'cursos' | 'anio' | 'respaldo';
const TAB_LABEL: Record<Tab, string> = { revisar: 'Por revisar', funcionarios: 'Funcionarios', cursos: 'Cursos', anio: 'Año escolar', respaldo: 'Respaldo y conexión' };
const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const CICLOS = ['E-Parvularia', 'Primer-Ciclo', 'Segundo-Ciclo', 'E-Media'];

/** «26 Abr» desde «04-26». */
const cumple = (v: unknown) => {
  const m = /^(\d{2})-(\d{2})$/.exec(str(v));
  return m ? `${Number(m[2])} ${MESES[Number(m[1]) - 1] ?? ''}` : '';
};
const byName = (a: Rec, b: Rec) => str(a.apellidos).localeCompare(str(b.apellidos), 'es') || str(a.nombres).localeCompare(str(b.nombres), 'es');

export function Datos() {
  const { user, info } = useApp();
  const core = useTables(['users', 'courses', 'spaces']);
  const g = useTables(['schedule_blocks', 'school_weeks', 'calendar_events']);
  const gestion = can(user, 'core.gestion_edit');
  const r = useFindings(gestion);
  const tabs = (Object.keys(TAB_LABEL) as Tab[]).filter((t) => gestion || (t !== 'revisar' && t !== 'anio'));
  const [ver, setTab] = useParametro('ver', tabs[0]!);
  const tab = tabs.find((t) => t === ver) ?? tabs[0]!;
  const [ficha, setFicha] = useState<Rec | null>(null);
  const [edit, setEdit] = useState<{ table: string; record: Rec | null } | null>(null);
  const [, setProfile] = useViewProfile();
  const users = core.data.users ?? [];
  const courses = core.data.courses ?? [];
  const spaces = core.data.spaces ?? [];
  const blocks = g.data.schedule_blocks ?? [];
  const weeks = useMemo(() => (g.data.school_weeks ?? []).slice().sort((a, b) => str(a.inicio).localeCompare(str(b.inicio))), [g.data.school_weeks]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const nameOf = (id: unknown) => shortName(userMap.get(str(id)));
  const active = useMemo(() => users.filter((u) => u.status !== 'inactive').sort(byName), [users]);

  // Ciclos donde hace clases cada funcionario (por los cursos de su horario).
  const ciclosOf = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const b of blocks) {
      const c = str(courseMap.get(str(b.course_id))?.ciclo);
      if (!c) continue;
      const set = m.get(str(b.user_id)) ?? new Set<string>();
      set.add(c);
      m.set(str(b.user_id), set);
    }
    return (id: string) => [...(m.get(id) ?? [])].sort((a, b) => CICLOS.indexOf(a) - CICLOS.indexOf(b)).join(', ');
  }, [blocks, courseMap]);

  const canTable: Record<string, boolean> = { users: can(user, 'core.users'), courses: can(user, 'core.admin'), school_weeks: gestion };
  const counts: Partial<Record<Tab, number>> = { revisar: r.findings.filter((f) => !readIgnored().has(f.key)).length, funcionarios: active.length, cursos: courses.length };
  const table = tab === 'cursos' ? 'courses' : tab === 'anio' ? 'school_weeks' : null;
  const open = (t: string) => (r: Rec) => (canTable[t] ? setEdit({ table: t, record: r }) : undefined);
  const lectivaNum = useMemo(() => {
    const m = new Map<string, number>();
    let n = 0;
    for (const w of weeks) if (str(w.tipo) !== 'receso') m.set(w.id, ++n);
    return m;
  }, [weeks]);

  const preview = () => {
    setProfile('docente');
    navigate('/hoy');
  };

  return (
    <section className="page act tram-page datos-page">
      <header className="page-head">
        <div>
          <h1>Datos y nóminas</h1>
          <p className="muted">
            {tab === 'respaldo' ? 'Respaldo y conexión con Google Workspace' : tab === 'anio' ? `Semanas lectivas y preparación de ${info.activeYear}` : tab === 'revisar' ? 'Errores, dudas y datos por completar' : `${TAB_LABEL[tab]}: ${counts[tab]} registros`}
            {' · '}Las salas y la matriz fija se editan en <a href="#/espacios">Espacios</a> y <a href="#/permanentes">Actividades permanentes</a>, vista «Tabla».
          </p>
        </div>
        <div className="row">
          {can(user, 'core.gestion_edit') ? (
            <button className="btn" onClick={preview}>
              <Eye size={15} aria-hidden="true" /> Previsualizar vista docente
            </button>
          ) : null}
          {tab === 'funcionarios' && canTable.users ? (
            <button className="btn dark" onClick={() => navigate('/admin/usuarios')}>
              <Plus size={15} aria-hidden="true" /> Agregar
            </button>
          ) : table && canTable[table] ? (
            <button className="btn dark" onClick={() => setEdit({ table, record: null })}>
              <Plus size={15} aria-hidden="true" /> {table === 'school_weeks' ? 'Agregar semana' : 'Agregar'}
            </button>
          ) : null}
        </div>
      </header>
      <div className="pills" role="tablist" aria-label="Datos">
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`pill${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
            {TAB_LABEL[t]}
            {counts[t] !== undefined ? <span className="cnt">{counts[t]}</span> : null}
          </button>
        ))}
      </div>
      <Status loading={core.loading || g.loading} error={core.error ?? g.error} onRetry={() => void Promise.all([core.refresh(), g.refresh()])} />

      {tab === 'revisar' ? <RevisionDatos r={r} events={g.data.calendar_events ?? []} /> : null}
      {tab === 'respaldo' ? <DatosConexion /> : null}
      {tab === 'funcionarios' ? (
        <DataTable
          label="Funcionarios"
          rows={active}
          onOpen={setFicha}
          cols={[
            { label: 'Nombre', value: (u) => shortName(u), sort: (u) => `${str(u.apellidos)} ${str(u.nombres)}` },
            { label: 'Estamento', value: (u) => estamentosOf(u).join(', ') },
            { label: 'Departamento', value: (u) => str(u.departamento) },
            { label: 'Ciclo', value: (u) => ciclosOf(u.id) },
            { label: 'Cumpleaños', value: (u) => cumple(u.cumpleanos), sort: (u) => str(u.cumpleanos) },
            { label: 'Correo', value: (u) => str(u.email) },
          ]}
          extra={(shown) => {
            const mails = shown.map((u) => str(u.email)).filter((m) => m.includes('@'));
            return mails.length ? (
              <a className="btn" href={`mailto:?bcc=${encodeURIComponent(mails.join(','))}`}>
                <Mail size={15} aria-hidden="true" /> Enviar correo a {mails.length}
              </a>
            ) : null;
          }}
        />
      ) : null}
      {tab === 'cursos' ? (
        <DataTable
          label="Cursos"
          rows={courses}
          onOpen={canTable.courses ? open('courses') : undefined}
          cols={[
            { label: 'Curso', value: (c) => str(c.name), sort: (c) => Number(c.orden ?? 0) || str(c.name) },
            { label: 'Ciclo', value: (c) => str(c.ciclo) },
            { label: 'Profesor/a jefe', value: (c) => nameOf(c.profesor_jefe_id) },
            { label: 'Profesor/a PIE', value: (c) => nameOf(c.profesor_pie_id) },
            { label: 'Equipo PIE', value: (c) => (Array.isArray(c.equipo_pie_ids) ? (c.equipo_pie_ids as unknown[]).map(nameOf).filter(Boolean).join(', ') : ''), className: 'clip' },
          ]}
        />
      ) : null}
      {tab === 'anio' ? (
        <DataTable
          label="Semanas lectivas"
          rows={weeks}
          onOpen={canTable.school_weeks ? open('school_weeks') : undefined}
          cols={[
            { label: 'N°', value: (w) => (lectivaNum.get(w.id) ? String(lectivaNum.get(w.id)) : '—'), sort: (w) => str(w.inicio) },
            { label: 'Inicio', value: (w) => str(w.inicio) },
            { label: 'Término', value: (w) => str(w.fin) },
            { label: 'Tipo', value: (w) => str(w.tipo).toUpperCase() },
            { label: 'Sem.', value: (w) => str(w.semestre) },
            { label: 'Etiqueta', value: (w) => str(w.etiqueta) },
          ]}
        />
      ) : null}
      {tab === 'anio' ? <PrepararAnio /> : null}
      {ficha ? <Ficha u={ficha} blocks={blocks} courses={courseMap} seeHours={canTable.users!} onClose={() => setFicha(null)} /> : null}
      {edit ? <EditorDato table={edit.table} record={edit.record} users={active} spaces={spaces} onClose={() => setEdit(null)} /> : null}
    </section>
  );
}

/* ---------- Datos y conexión ---------- */

/** Tablas que entran en «Descargar base unificada», con el nombre de su hoja. */
const BASE_TABLES: [string, string][] = [
  ['users', 'Funcionarios'],
  ['courses', 'Cursos'],
  ['spaces', 'Espacios'],
  ['school_weeks', 'Semanas lectivas'],
  ['weekly_matrix', 'Matriz fija'],
  ['schedule_blocks', 'Horario'],
  ['calendar_events', 'Calendario'],
  ['absences', 'Ausencias'],
  ['leave_requests', 'Solicitudes'],
  ['class_suspensions', 'Cursos sin clases'],
  ['space_bookings', 'Reservas de espacios'],
  ['pme_projects', 'Proyectos PME'],
  ['pme_tasks', 'Tareas PME'],
  ['plan_config', 'Equipo plan UTP'],
  ['plan_tasks', 'Plan UTP'],
];

function DatosConexion() {
  const { user, info, sync, logout, toast } = useApp();
  useSyncExternalStore(
    useCallback((cb: () => void) => sync.subscribeActivity(cb), [sync]),
    useCallback(() => sync.getActivityVersion(), [sync]),
  );
  const [historial, setHistorial] = useState(false);
  const [busy, setBusy] = useState('');
  const pending = sync.pendingRequests();
  const last = sync.lastSyncAt();
  const imports = can(user, 'core.imports');
  const groups = [
    ['users', 'courses', 'spaces'],
    ['schedule_blocks', 'weekly_matrix', 'school_weeks', 'calendar_events', 'absences'],
  ];
  const syncNow = async (full = false) => {
    setBusy(full ? 'reload' : 'sync');
    try {
      await Promise.all(groups.map((t) => sync.sync(t, { full })));
      toast(full ? 'Datos recargados desde la Hoja.' : 'Sincronizado.', 'ok');
    } catch {
      toast('No se pudo sincronizar. Revisa la conexión.', 'error');
    } finally {
      setBusy('');
    }
  };
  const download = async () => {
    setBusy('xlsx');
    try {
      // Cada tabla por separado: si el rol no puede leer alguna, el libro sale con las demás.
      const ok = await Promise.allSettled(BASE_TABLES.map(([t]) => sync.sync([t])));
      const sheets: Sheet[] = [];
      BASE_TABLES.forEach(([t, label], i) => {
        if (ok[i]!.status === 'fulfilled') sheets.push({ name: label, rows: tableRows(sync.select(t)) });
      });
      const now = new Date();
      const stamp = now.toLocaleString('es-CL');
      sheets.unshift({
        name: 'LEEME',
        rows: [
          ['Base unificada de Actividades · Colegio Marina de Chile'],
          [`Descargada el ${stamp} por ${user.email} (año escolar ${info.activeYear}).`],
          ['Una hoja por tabla, con los registros vigentes que tu rol puede ver. Los campos con listas van en formato JSON.'],
          ['Es un respaldo de consulta: para cargar cambios usa Mantenimiento → Importar planillas (agrega y actualiza por id; no borra nada).'],
          [],
          ['Hoja', 'Tabla', 'Registros'],
          ...sheets.map((s) => [s.name, BASE_TABLES.find(([, l]) => l === s.name)?.[0] ?? '', s.rows.length - 1]),
        ],
      });
      const bytes = buildXlsx(sheets);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `base-unificada-${now.toISOString().slice(0, 10)}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`Base descargada (${sheets.length - 1} hojas).`, 'ok');
    } catch {
      toast('No se pudo armar la base. Revisa la conexión.', 'error');
    } finally {
      setBusy('');
    }
  };
  return (
    <div className="cfg-grid">
      <div className="card g-card">
        <div className="g-ch">
          <h3>Base de datos unificada</h3>
        </div>
        <p className="muted sm">
          Las tablas de Actividades se descargan en <b>un solo libro .xlsx</b> (una hoja por tabla + un LEEME). Guárdalo como respaldo o revísalo en Excel; para sumar cambios, cárgalos en Mantenimiento.
        </p>
        <button className="btn dark wide" disabled={busy === 'xlsx'} onClick={() => void download()}>
          {busy === 'xlsx' ? 'Armando la base…' : 'Descargar base unificada (.xlsx)'}
        </button>
        {imports ? (
          <button className="btn wide" onClick={() => navigate('/admin/importar')}>
            Importar planillas
          </button>
        ) : null}
        <p className="muted sm">
          Importar agrega las filas nuevas y actualiza las que tienen el mismo id, también desde las planillas antiguas del colegio. <b>No borra nada</b>.{can(user, 'core.audit') ? <> Quién ha entrado y cuándo está en <a href="#/admin/ingresos">Ingresos</a>.</> : null}
        </p>
      </div>
      <div className="card g-card">
        <div className="g-ch">
          <h3>Conexión</h3>
        </div>
        <p className="cfg-ok">
          <span className={`dot ${pending ? 'amber' : 'green'}`} aria-hidden="true" /> {pending ? 'Sincronizando…' : 'Conectado a Google Sheets (nube)'}
        </p>
        <p className="muted sm">
          Cuenta: <b>{user.email}</b> · Rol: <b>{user.role}</b> · Año escolar: <b>{info.activeYear}</b>
          <br />
          Solicitudes en curso: <b>{pending}</b>
          {last ? ` · Última sincronización ${new Date(last).toLocaleTimeString('es-CL')}` : ''}
        </p>
        <div className="row wrap">
          <button className="btn" disabled={!!busy} onClick={() => void syncNow()}>
            Sincronizar ahora
          </button>
          <button className="btn" onClick={() => setHistorial(true)}>
            Estado e historial de guardado
          </button>
          <button className="btn" disabled={!!busy} onClick={() => void syncNow(true)}>
            Recargar todo desde la Hoja
          </button>
          <button className="btn" onClick={() => logout()}>
            Cerrar sesión y borrar datos de este equipo
          </button>
        </div>
      </div>
      {historial ? <HistorialModal onClose={() => setHistorial(false)} /> : null}
    </div>
  );
}

/** «Estado e historial de guardado»: solicitudes de esta sesión al servidor y su resultado. */
function HistorialModal({ onClose }: { onClose: () => void }) {
  const { sync } = useApp();
  useSyncExternalStore(
    useCallback((cb: () => void) => sync.subscribeActivity(cb), [sync]),
    useCallback(() => sync.getActivityVersion(), [sync]),
  );
  const log = sync.history();
  const pending = sync.pendingRequests();
  const last = sync.lastSyncAt();
  const fails = log.filter((e) => !e.ok).length;
  return (
    <Modal title="Estado e historial de guardado" onClose={onClose}>
      <p className="cfg-ok">
        <span className={`dot ${pending ? 'amber' : fails ? 'red' : 'green'}`} aria-hidden="true" />
        {pending ? `${pending} solicitud${pending === 1 ? '' : 'es'} en curso` : 'Todo guardado'}
        {last ? <span className="muted sm"> · última respuesta {new Date(last).toLocaleTimeString('es-CL')}</span> : null}
      </p>
      <p className="muted sm">Cada cambio se guarda de inmediato en la Hoja de Google; si otra persona editó el mismo registro, se avisa y se recarga. El historial es de esta pestaña.</p>
      {log.length === 0 ? (
        <p className="muted sm">Aún no hay solicitudes en esta sesión.</p>
      ) : (
        <div className="tbl-wrap">
          <table className="adm-tbl cfg-log">
            <thead>
              <tr>
                <th>Hora</th>
                <th>Acción</th>
                <th>Tablas</th>
                <th>Resultado</th>
              </tr>
            </thead>
            <tbody>
              {log.map((e, i) => (
                <tr key={i}>
                  <td>{new Date(e.at).toLocaleTimeString('es-CL')}</td>
                  <td>{e.kind === 'mutate' ? `Guardado (${e.count ?? 1} cambio${e.count === 1 ? '' : 's'})` : 'Sincronización'}</td>
                  <td className="muted sm">{e.tables.join(', ')}</td>
                  <td className={e.ok ? undefined : 'sin-r'}>{e.ok ? 'OK' : e.error || 'Error'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
