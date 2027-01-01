/**
 * Estado y componentes compartidos del portal docente (Mi día, Mi semana, Inicio, Pedir espacio, Permisos).
 * Separado de `Docente.tsx` para evitar importaciones estáticas desde `Hoy.tsx` o `Datos.tsx`.
 */
import { useSyncExternalStore } from 'react';
import { itemText, parseDetail, sectionRank, startMinutes } from '../../../lib/detalle';
import { can } from '../../../lib/nav';
import { shortName } from '../../../lib/semana';
import { dayMonth } from '../../../lib/semanas';
import type { Rec } from '../../../lib/sync';
import { onLogout, useViewProfile } from '../../../lib/vista';
import { useBooks } from '../../../ui/books';
import { str, useApp, useTables } from '../../../ui/context';
import { navigate } from '../../../ui/router';
import { useClase } from '../semanaComun';

// ---------- quién soy (o a quién ve UTP) ----------

const VER_COMO = 'mch:ver-como';
let verComo = (() => {
  try {
    return sessionStorage.getItem(VER_COMO) ?? '';
  } catch {
    return '';
  }
})();
const listeners = new Set<() => void>();
export function setVerComo(id: string) {
  verComo = id;
  try {
    sessionStorage.setItem(VER_COMO, id);
  } catch {
    /* sin sessionStorage */
  }
  for (const l of listeners) l();
}

onLogout(() => {
  verComo = '';
  for (const l of listeners) l();
});

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => verComo;

/** Funcionario cuya vista se muestra: el propio o, para UTP, el elegido en «Ver como». */
export function useMe(): { me: string; preview: boolean } {
  const { user } = useApp();
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  const preview = can(user, 'core.gestion_edit');
  return { me: preview ? current || user.id : user.id, preview };
}

/** Tarjeta «Vista previa · Ver como» (solo UTP). */
export function VerComo({ users }: { users: Rec[] }) {
  const { me, preview } = useMe();
  const [, setProfile] = useViewProfile();
  if (!preview) return null;
  const list = users.filter((u) => u.status !== 'inactive').sort((a, b) => shortName(a).localeCompare(shortName(b), 'es'));
  return (
    <div className="card dc-prev">
      <span className="tag blue">Vista previa</span>
      <label className="fld grow">
        <span>Ver como</span>
        <select value={me} onChange={(e) => setVerComo(e.target.value)}>
          {list.map((u) => (
            <option key={u.id} value={u.id}>
              {shortName(u)}
            </option>
          ))}
        </select>
      </label>
      <button
        className="btn"
        onClick={() => {
          setProfile('utp');
          navigate('/hoy');
        }}
      >
        Volver a la gestión
      </button>
    </div>
  );
}

const CORE = ['users', 'courses', 'spaces'];
const GESTION = ['schedule_blocks', 'calendar_events', 'absences', 'class_suspensions', 'space_bookings', 'leave_requests', 'school_weeks', 'weekly_matrix'];
const GESTION_NO_MATRIX = ['schedule_blocks', 'calendar_events', 'absences', 'class_suspensions', 'space_bookings', 'leave_requests', 'school_weeks'];

/** Datos de las fechas que se miran: cada día sale del libro de su año (ver `useBooks`). */
export function useDocenteData(dates: string[], includeMatrix = true) {
  const core = useTables(CORE);
  const g = useBooks(includeMatrix ? GESTION : GESTION_NO_MATRIX, dates);
  return {
    g,
    ready: g.ready,
    active: g.active,
    loading: core.loading || g.loading,
    error: core.error ?? g.error,
    refresh: () => void g.refresh(),
    users: core.data.users ?? [],
    courses: core.data.courses ?? [],
    spaces: core.data.spaces ?? [],
    blocks: g.data.schedule_blocks ?? [],
    events: g.data.calendar_events ?? [],
    absences: g.data.absences ?? [],
    suspensions: g.data.class_suspensions ?? [],
    bookings: g.data.space_bookings ?? [],
    requests: g.data.leave_requests ?? [],
    weeks: g.data.school_weeks ?? [],
    matrix: (g.data.weekly_matrix ?? []).filter((m) => !m.deleted_at),
  };
}
export type DocData = ReturnType<typeof useDocenteData>;

/** Ids cuyo horario se muestra: el propio y el del titular a quien reemplaza. */
export function idsFor(me: string, user: { id: string; replacesUserId: string | null }): string[] {
  return me === user.id && user.replacesUserId ? [me, user.replacesUserId] : [me];
}

// ---------- actividades ----------

/** Actividad del calendario en la lista del docente: hora, título, lugar y detalle por hora. */
export function DocEvent({ e, mine, spaces }: { e: Rec; mine?: boolean; spaces: Map<string, Rec> }) {
  const clase = useClase();
  const items = parseDetail(e.detail_lines);
  const time = str(e.time).replace('-', '–');
  const place = !items.length ? str(spaces.get(str(e.space_id))?.name) : '';
  return (
    <li className={`ev ${clase(e)} ${mine ? 'mia' : ''}`}>
      {time ? <b>{time}</b> : null} {str(e.title)}
      {mine ? <span className="tag blue">tus cursos</span> : null}
      {place ? <small>{place}</small> : null}
      {items.length ? (
        <div className="det">
          {items.map((i, n) =>
            'sub' in i ? (
              <div key={n} className="gsub">
                {i.sub}
              </div>
            ) : (
              <div key={n} className="gl">
                {i.hora ? <b>{i.hora}</b> : null} {itemText(i)}
              </div>
            ),
          )}
        </div>
      ) : null}
    </li>
  );
}

export const byEventOrder = (a: Rec, b: Rec) => sectionRank(a.section) - sectionRank(b.section) || startMinutes(a) - startMinutes(b);

export function Field({ label, value, onChange, placeholder, max, area }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; max: number; area?: boolean }) {
  return (
    <label className="fld">
      <span>{label}</span>
      {area ? <textarea value={value} maxLength={max} rows={2} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /> : <input value={value} maxLength={max} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}

export const KIND_LABEL: Record<string, string> = { administrativo: 'Día administrativo', admin_medio: '½ día administrativo', permiso: 'Otro permiso' };
export const STATUS: Record<string, [string, string]> = { pendiente: ['Pendiente', 'amber'], aprobada: ['Aprobada', 'green'], rechazada: ['Rechazada', 'pink'] };
export const StatusTag = ({ r }: { r: Rec }) => {
  const [n, k] = STATUS[str(r.status)] ?? STATUS.pendiente!;
  return <span className={`tag ${k}`}>{n}</span>;
};

export function periodText(r: Rec): string {
  const to = str(r.date_to);
  const from = str(r.date_from);
  return `${dayMonth(from)}${to && to !== from ? ` al ${dayMonth(to)}` : ''}${r.kind === 'admin_medio' ? (r.jornada === 'tarde' ? ' · tarde' : ' · mañana') : ''}`;
}
