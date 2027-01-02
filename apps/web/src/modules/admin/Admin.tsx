/**
 * Administración / Planificación (carga diferida, solo perfiles autorizados — AGENTS.md §2.4):
 * usuarios y permisos y bitácora. Importar planillas y Año, respaldo y plataforma viven en `modules/dotacion`.
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { ALL_PERMS, ROLES } from '../../../../../backends/shared/rbac';
import { declaredHours, fmtHours, parseHours } from '../../lib/gestionDiaria';
import { formatDateTime } from '../../lib/dates';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { Badge, Check, Modal, Page, Select, Status, Table, TextInput } from '../../ui/kit';
import { enfocarCampo } from '../../ui/enfocarCampo';
import { useParametro, useRecordado } from '../../ui/recordar';

// Importar planillas y Año, respaldo y plataforma son pantallas de Mantenimiento (carga diferida para no arrastrar mantenimiento.css).
const Importar = lazy(() => import('../dotacion/Importar').then((m) => ({ default: m.Importar })));
const Sistema = lazy(() => import('../dotacion/Sistema').then((m) => ({ default: m.Sistema })));

export default function Admin({ path }: { path: string }) {
  if (path === '/admin/usuarios') return <Usuarios />;
  if (path === '/admin/ingresos') return <Ingresos />;
  if (path === '/admin/bitacora') return <Bitacora />;
  return (
    <Suspense fallback={<p className="muted">Cargando…</p>}>
      {path === '/admin/importar' ? <Importar /> : <Sistema vista={path === '/admin/cierre' ? 'cierre' : path === '/admin/estado' ? 'estado' : 'sistema'} />}
    </Suspense>
  );
}

const ROLE_LABEL: Record<string, string> = { admin: 'Administración', secretaria: 'Secretaría', directivo_utp: 'Directivo / UTP', convivencia: 'Convivencia', pie: 'PIE', docente: 'Docente', asistente_enfermeria: 'Enfermería', paradocente: 'Paradocente / Inspectoría' };

function Usuarios() {
  const t = useTables(['users', 'courses']);
  const [q, setQ] = useRecordado('admin/Admin.q', '');
  const [limit, setLimit] = useRecordado('admin/Admin.limit', 40);
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  // Desde Revisión de datos se llega a una persona y un campo; al cerrar se vuelve al hallazgo.
  const [pedido] = useParametro('usuario', '');
  const [campo] = useParametro('campo', '');
  const persona = pedido ? (t.data.users ?? []).find((u) => u.id === pedido) : undefined;
  useEffect(() => {
    if (!persona) return;
    setEditing(persona);
    const espera = setTimeout(() => enfocarCampo(campo), 60);
    return () => clearTimeout(espera);
  }, [persona?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const cerrar = () => {
    setEditing(null);
    if (pedido) window.history.back();
  };
  const courses = byId(t.data.courses ?? []);
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const list = (t.data.users ?? []).filter((u) => norm(`${personName(u)} ${str(u.email)} ${str(u.cargo)}`).includes(norm(q))).sort((a, b) => personName(a).localeCompare(personName(b)));
  return (
    <Page title="Usuarios y permisos" actions={<button onClick={() => setEditing('new')}>Nuevo usuario</button>}>
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <input type="search" placeholder="Buscar por nombre, correo o cargo…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(40); }} aria-label="Buscar usuario" />
      <Table
        head={['Nombre', 'Correo', 'Perfil', 'Cursos', 'Estado', '']}
        rows={list.slice(0, limit).map((u) => [
          personName(u),
          str(u.email),
          ROLE_LABEL[str(u.role)] ?? str(u.role),
          (Array.isArray(u.assigned_courses) ? (u.assigned_courses as string[]) : []).map((c) => str(courses.get(c)?.name) || c).join(', ') || '—',
          <Badge tone={u.status === 'active' ? 'ok' : 'neutral'}>{u.status === 'active' ? 'Activo' : 'Inactivo'}</Badge>,
          <button className="ghost small" onClick={() => setEditing(u)}>
            Editar
          </button>,
        ])}
      />
      {list.length > limit ? <button className="ghost" onClick={() => setLimit((n) => n + 40)}>Mostrar más usuarios · {limit} de {list.length}</button> : null}
      {editing ? <UserEditor record={editing === 'new' ? null : editing} users={t.data.users ?? []} courses={t.data.courses ?? []} onClose={cerrar} /> : null}
    </Page>
  );
}

function UserEditor({ record: original, users, courses, onClose }: { record: Rec | null; users: Rec[]; courses: Rec[]; onClose: () => void }) {
  const { sync, run } = useApp();
  const [record, setRecord] = useState(original);
  const arr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
  const [f, setF] = useState({
    email: str(record?.email),
    nombres: str(record?.nombres),
    apellidos: str(record?.apellidos),
    cargo: str(record?.cargo),
    estamento: str(record?.estamento),
    departamento: str(record?.departamento),
    cumpleanos: str(record?.cumpleanos),
    role: str(record?.role) || 'docente',
    status: str(record?.status) || 'active',
    assigned_courses: arr(record?.assigned_courses),
    perms: arr(record?.perms),
    revoked_perms: arr(record?.revoked_perms),
    replaces_user_id: str(record?.replaces_user_id),
  });
  const h = declaredHours(record ?? undefined);
  const [horas, setHoras] = useState({ contrato: h?.contrato ? fmtHours(h.contrato) : '', lectivas: h?.lectivas ? fmtHours(h.lectivas) : '', no_lectivas: h?.no_lectivas ? fmtHours(h.no_lectivas) : '' });
  const hoursOk = Object.values(horas).every((v) => v.trim() === '' || Number.isFinite(parseHours(v.trim())));
  const birthdayOk = f.cumpleanos.trim() === '' || /^\d{1,2}-\d{1,2}$/.test(f.cumpleanos.trim());
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const toggle = (k: 'assigned_courses' | 'perms' | 'revoked_perms', id: string, on: boolean) => set(k)(on ? [...f[k], id] : f[k].filter((x) => x !== id));
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());

  const revoke = async () => {
    if (!record || !window.confirm('Se cerrarán todas las sesiones de esta persona. Los cambios del formulario seguirán sin guardar. ¿Continuar?')) return;
    const data = { ...record, session_ver: Number(record.session_ver ?? 0) + 1 };
    await run(async () => {
      const [result] = await sync.mutate([{ table: 'users', op: 'upsert', id: record.id, expectedRev: record.rev, data }]);
      if (result) setRecord({ ...data, ...result.record, rev: result.rev });
    }, 'Sesiones revocadas.');
  };

  const save = async () => {
    const data = { ...(record ?? {}), ...f, horas, cumpleanos: f.cumpleanos.trim(), email: f.email.trim().toLowerCase() };
    const ok = await run(() => sync.mutate([{ table: 'users', op: 'upsert', id: record?.id ?? newId('usr_'), expectedRev: record?.rev ?? 0, data }]), 'Usuario guardado.');
    if (ok) onClose();
  };

  return (
    <Modal title={record ? `Editar ${personName(record)}` : 'Nuevo usuario'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <TextInput label="Nombres" value={f.nombres} onChange={set('nombres')} />
          <TextInput label="Apellidos" value={f.apellidos} onChange={set('apellidos')} />
        </div>
        <div className="row wrap">
          <TextInput label="Correo institucional" type="email" value={f.email} onChange={set('email')} error={f.email && !emailOk ? 'Correo inválido' : undefined} />
          <TextInput label="Cargo" value={f.cargo} onChange={set('cargo')} />
        </div>
        <div className="row wrap">
          <Select label="Estamento" value={f.estamento} onChange={set('estamento')} placeholder="—" options={['Docente', 'Asistente', 'Gestión', 'Docente,Gestión'].map((v) => ({ value: v, label: v.replace(',', ' y ') }))} />
          <TextInput label="Departamento" value={f.departamento} onChange={set('departamento')} />
          <TextInput label="Cumpleaños (MM-DD)" value={f.cumpleanos} onChange={set('cumpleanos')} placeholder="03-14" error={birthdayOk ? undefined : 'Use MM-DD'} />
        </div>
        <div className="row wrap">
          <TextInput label="Horas de contrato" value={horas.contrato} onChange={(v) => setHoras((x) => ({ ...x, contrato: v }))} placeholder="44" hint="Semanales; acepta 37,5 o 37:30" />
          <TextInput label="Horas lectivas" value={horas.lectivas} onChange={(v) => setHoras((x) => ({ ...x, lectivas: v }))} placeholder="28:30" />
          <TextInput label="Horas no lectivas" value={horas.no_lectivas} onChange={(v) => setHoras((x) => ({ ...x, no_lectivas: v }))} placeholder="15:30" />
        </div>
        {!hoursOk ? <div className="alert error">Revise las horas: use números como 44, 37,5 o 28:30.</div> : null}
        <div className="row wrap">
          <Select label="Perfil" value={f.role} onChange={set('role')} options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] ?? r }))} />
          <Select label="Estado" value={f.status} onChange={set('status')} options={[{ value: 'active', label: 'Activo' }, { value: 'inactive', label: 'Inactivo' }]} />
          <Select label="Reemplaza a" value={f.replaces_user_id} onChange={set('replaces_user_id')} placeholder="—" options={users.filter((u) => u.id !== record?.id).map((u) => ({ value: u.id, label: personName(u) }))} />
        </div>
        <fieldset className="chips">
          <legend>Cursos asignados (vacío = todo el colegio solo para Administración, Secretaría, UTP, Convivencia y Paradocente)</legend>
          {courses
            .slice()
            .sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0))
            .map((c) => (
              <Check key={c.id} label={str(c.name) || c.id} checked={f.assigned_courses.includes(c.id)} onChange={(v) => toggle('assigned_courses', c.id, v)} />
            ))}
        </fieldset>
        <details>
          <summary>Permisos adicionales y quitados</summary>
          <div className="perm-grid">
            {ALL_PERMS.map((p) => (
              <div key={p} className="perm-row">
                <code>{p}</code>
                <Check label="agregar" checked={f.perms.includes(p)} onChange={(v) => toggle('perms', p, v)} />
                <Check label="quitar" checked={f.revoked_perms.includes(p)} onChange={(v) => toggle('revoked_perms', p, v)} />
              </div>
            ))}
          </div>
        </details>
        <div className="row end">
          {record ? (
            <button className="ghost danger" onClick={() => void revoke()}>
              Revocar sesiones
            </button>
          ) : null}
          <button onClick={() => void save()} disabled={!emailOk || !hoursOk || !birthdayOk}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Bitacora() {
  const { call, run } = useApp();
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useRecordado('admin/bitacora', { service: '', action: '', from: '', until: '' });
  const [draft, setDraft] = useState(filters);
  const [year, setYear] = useState<number>();
  useEffect(() => {
    let active = true;
    const { service, action, from, until } = filters;
    setRows([]);
    void run(() => call<{ rows: Record<string, unknown>[]; total: number; year: number }>('API_CORE', 'admin.audit', {
      offset, limit: 100, service, action,
      ...(from ? { from: new Date(from + 'T00:00:00').getTime() } : {}),
      ...(until ? { until: new Date(until + 'T23:59:59.999').getTime() + 1 } : {}),
    })).then((r) => {
      if (active && r) {
        setYear(r.year);
        setRows(r.rows);
        setTotal(r.total);
      }
    });
    return () => { active = false; };
  }, [call, run, offset, filters]);
  const ts = (v: unknown) => formatDateTime(typeof v === 'number' ? v : Number(v));
  return (
    <Page title="Bitácora" subtitle="Registro inmutable de ingresos, cambios y accesos (sin contenido de los registros)">
          <form className="row wrap" onSubmit={(e) => { e.preventDefault(); setOffset(0); setFilters({ ...draft }); }}>
            <TextInput label="Desde" type="date" value={draft.from} onChange={(from) => setDraft({ ...draft, from })} />
            <TextInput label="Hasta" type="date" value={draft.until} onChange={(until) => setDraft({ ...draft, until })} />
            <Select label="Servicio" value={draft.service} placeholder="Todos" options={['API_CORE', 'API_LIBRO', 'API_MATERIAL'].map((value) => ({ value, label: value }))} onChange={(service) => setDraft({ ...draft, service })} />
            <TextInput label="Acción" value={draft.action} onChange={(action) => setDraft({ ...draft, action })} />
            <button type="submit">Aplicar filtros</button>
          </form>
          <p className="muted small" role="status">Bitácora {year} · {total} resultados en todo el período · Fechas en la zona horaria del navegador</p>
          <Table head={['Fecha', 'Servicio', 'Correo', 'Acción', 'Tabla', 'Registro', 'Detalle']} rows={rows.map((r) => [ts(r.timestamp), str(r.service), str(r.email), str(r.action), str(r.table), <code>{str(r.record_id)}</code>, str(r.summary)])} />
          <div className="row end">
            <button className="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 100))}>
              Más recientes
            </button>
            <button className="ghost" disabled={offset + 100 >= total} onClick={() => setOffset(offset + 100)}>
              Anteriores
            </button>
          </div>
    </Page>
  );
}

/** Último ingreso, cantidad y último rechazo de cada persona. */
function Ingresos() {
  const { call } = useApp();
  const t = useTables(['users']);
  const [q, setQ] = useRecordado('admin/Ingresos.q', '');
  const [state, setState] = useState<Record<string, unknown>[] | 'error' | null>(null);
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let active = true;
    setState(null);
    call<{ rows: Record<string, unknown>[] }>('API_CORE', 'admin.accessSummary').then(
      (r) => active && setState(r.rows.slice().sort((a, b) => Number(b.last_login_at) - Number(a.last_login_at))),
      () => active && setState('error'),
    );
    return () => {
      active = false;
    };
  }, [call, vez]);
  const porCorreo = new Map((t.data.users ?? []).map((u) => [str(u.email).toLowerCase(), u]));
  const ts = (v: unknown) => (Number(v) > 0 ? formatDateTime(Number(v)) : '—');
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const filas = Array.isArray(state)
    ? state.map((r) => ({ r, u: porCorreo.get(str(r.email).toLowerCase()) })).filter(({ r, u }) => norm(`${u ? personName(u) : ''} ${str(r.email)}`).includes(norm(q)))
    : [];
  return (
    <Page
      title="Ingresos"
      subtitle="Último ingreso, cantidad y último rechazo de cada persona"
      actions={
        <button className="ghost" disabled={state === null} onClick={() => setVez((n) => n + 1)}>
          Actualizar
        </button>
      }
    >
      <Status loading={state === null} error={state === 'error' ? 'No se pudo cargar el registro.' : null} onRetry={() => setVez((n) => n + 1)} />
      <input type="search" placeholder="Buscar por nombre o correo…" aria-label="Buscar persona" value={q} onChange={(e) => setQ(e.target.value)} />
      {Array.isArray(state) ? (
        <Table
          head={['Persona', 'Correo', 'Perfil', 'Último ingreso', 'Ingresos', 'Último rechazo', 'Motivo']}
          rows={filas.map(({ r, u }) => [u ? personName(u) : '—', str(r.email), u ? (ROLE_LABEL[str(u.role)] ?? str(u.role)) : '—', ts(r.last_login_at), String(Number(r.login_count) || 0), ts(r.last_failed_at), str(r.last_failed_reason)])}
          empty="Aún no hay ingresos registrados."
        />
      ) : null}
    </Page>
  );
}
