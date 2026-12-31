/**
 * «Por revisar» de Datos y nóminas: errores de datos, cosas por revisar y datos por completar, calculados desde
 * las tablas (`lib/revisionDatos.ts`). «Ignorar» vale para esta sesión del navegador (`sessionStorage`);
 * «Corregir» abre aquí mismo el editor de ese registro, en el campo que falta.
 */
import { AlertTriangle, Pencil } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { repeatedPairs } from '../../lib/choques';
import { campoDe, faltaHorario, GROUPS, type Finding, type Group, permisoDe, SEVERITY_LABEL, type Severity, sortFindings } from '../../lib/revisionDatos';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Status } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { useRecordado } from '../../ui/recordar';
import { ActividadForm } from './ActividadForm';
import { AbsenceEditor } from './Ausencia';
import { BlockEditor } from './BlockEditor';
import { EditorDato } from './EditorDato';
import { RepetidosModal } from './Repetidos';
import { REVIEW_GROUP_KEY, type useFindings } from './revisionHooks';
import { enfocarCampo } from '../../ui/enfocarCampo';
import './tramites.css';


const IGNORED_KEY = 'mch:revision-ignoradas';

export const readIgnored = (): Set<string> => {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(IGNORED_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};

const KPI: { sev: Severity; label: [string, string]; cls: string }[] = [
  { sev: 'error', label: ['Errores', 'de datos'], cls: 'err' },
  { sev: 'aviso', label: ['Cosas', 'por revisar'], cls: 'warn' },
  { sev: 'info', label: ['Datos', 'por completar'], cls: 'info' },
];
const SEV_TAG: Record<Severity, string> = { error: 'red', aviso: 'amber', info: 'blue' };

export function RevisionDatos({ r, events }: { r: ReturnType<typeof useFindings>; events: Rec[] }) {
  const { user, info } = useApp();
  const pairs = useMemo(() => repeatedPairs(events), [events]);
  const [repetidos, setRepetidos] = useState(false);
  const [ignored, setIgnored] = useState(readIgnored);
  const [showIgnored, setShowIgnored] = useState(false);
  const [sev, setSev] = useRecordado<Severity | null>('gestion/RevisionDatos.sev', null);
  const [group, setGroup] = useState<Group | null>(() => {
    const g = sessionStorage.getItem(REVIEW_GROUP_KEY);
    sessionStorage.removeItem(REVIEW_GROUP_KEY);
    return GROUPS.includes(g as Group) ? (g as Group) : null;
  });
  const [limit, setLimit] = useRecordado('gestion/RevisionDatos.limit', 60);

  const all = useMemo(() => sortFindings(r.findings), [r.findings]);
  const pool = all.filter((f) => (showIgnored ? ignored.has(f.key) : !ignored.has(f.key)));
  const bySev = pool.filter((f) => !sev || f.severity === sev);
  const shown = bySev.filter((f) => !group || f.group === group);
  const count = (s: Severity) => pool.filter((f) => f.severity === s).length;
  // Los subtotales por tipo de dato respetan la gravedad elegida.
  const groupCount = (g: Group) => bySev.filter((f) => f.group === g).length;

  const toggleIgnore = (f: Finding) => {
    const next = new Set(ignored);
    if (next.has(f.key)) next.delete(f.key);
    else next.add(f.key);
    setIgnored(next);
    try {
      sessionStorage.setItem(IGNORED_KEY, JSON.stringify([...next]));
    } catch {
      /* sin sessionStorage */
    }
  };

  const [abierto, setAbierto] = useState<{ f: Finding; rec: Rec } | null>(null);
  // Al cerrar el editor se sigue en la misma posición: el mismo hallazgo si quedó, o el que ocupa su lugar.
  const pos = useRef<{ key: string; i: number } | null>(null);
  const corregir = (f: Finding) => {
    pos.current = { key: f.key, i: shown.findIndex((x) => x.key === f.key) };
    if (faltaHorario(f)) {
      sessionStorage.setItem('mch:hor-tab', f.table === 'courses' ? 'curso' : 'docente');
      sessionStorage.setItem(f.table === 'courses' ? 'mch:hor-curso' : 'mch:hor-func', f.id);
      return navigate('/horarios');
    }
    if (f.table === 'users') return navigate(`/admin/usuarios?usuario=${encodeURIComponent(f.id)}&campo=${encodeURIComponent(campoDe(f))}`);
    const rec = (r.data as Record<string, Rec[]>)[f.table]?.find((x) => x.id === f.id);
    if (rec) setAbierto({ f, rec });
  };
  const cerrar = () => setAbierto(null);
  useEffect(() => {
    if (!abierto) return;
    const t = setTimeout(() => enfocarCampo(campoDe(abierto.f)), 60);
    return () => clearTimeout(t);
  }, [abierto]);
  const claves = shown.map((f) => f.key).join('\n');
  useEffect(() => {
    const p = pos.current;
    if (abierto || !p || !lista.current) return;
    const lis = lista.current.querySelectorAll<HTMLElement>(':scope > li');
    const i = claves.split('\n').indexOf(p.key);
    const li = lis[i >= 0 ? i : Math.min(p.i, lis.length - 1)];
    li?.querySelector<HTMLElement>('button')?.focus();
    // El guardado llega un instante después de cerrar: si el hallazgo sigue ahí, se espera a que salga.
    if (i < 0) pos.current = null;
  }, [abierto, claves]);
  const lista = useRef<HTMLUListElement>(null);

  return (
    <div className="rev-page">
      <Status loading={r.loading} error={r.error} onRetry={r.refresh} />
      <div className="rev-kpis">
        {KPI.map((k) => (
          <button key={k.sev} className={`rev-kpi ${k.cls}${sev === k.sev ? ' on' : ''}`} aria-pressed={sev === k.sev} onClick={() => setSev((s) => (s === k.sev ? null : k.sev))}>
            <span className="rev-ico" aria-hidden="true">
              {k.sev === 'aviso' ? <AlertTriangle size={18} /> : k.sev === 'info' ? <Pencil size={16} /> : null}
            </span>
            <span className="rev-kl">
              {k.label[0]}
              <br />
              {k.label[1]}
            </span>
            <b className="rev-kn">{count(k.sev)}</b>
          </button>
        ))}
      </div>
      <div className="pills" role="group" aria-label="Tipo de dato">
        <button className={`pill${group === null ? ' on' : ''}`} aria-pressed={group === null} onClick={() => setGroup(null)}>
          Todo <span className="cnt">{pool.length}</span>
        </button>
        {GROUPS.filter((g) => groupCount(g) > 0 || group === g).map((g) => (
          <button key={g} className={`pill${group === g ? ' on' : ''}`} aria-pressed={group === g} onClick={() => setGroup(g)}>
            {g} <span className="cnt">{groupCount(g)}</span>
          </button>
        ))}
        <button className={`pill${showIgnored ? ' on' : ''}`} aria-pressed={showIgnored} onClick={() => setShowIgnored((x) => !x)}>
          {showIgnored ? 'Ver pendientes' : 'Ver ignoradas'}
        </button>
      </div>
      {pairs.length ? (
        <div className="alert warn">
          <span>
            {pairs.length} evento{pairs.length === 1 ? '' : 's'} del calendario aparece{pairs.length === 1 ? '' : 'n'} dos veces el mismo día: como hito del mensual y como actividad de la semana.
          </span>
          <button className="btn sm" onClick={() => setRepetidos(true)}>
            Revisar y unir repetidos
          </button>
        </div>
      ) : null}
      <div className="card g-card rev-card">
        {shown.length === 0 ? <p className="rev-ok">✓ Nada pendiente en esta selección.</p> : null}
        {shown.length ? (
          <p className="muted sm rev-n" role="status">
            {shown.length === pool.length ? `${pool.length} por revisar` : `${shown.length} de ${pool.length} con este filtro`}
          </p>
        ) : null}
        <ul className="rev-l" ref={lista}>
          {shown.slice(0, limit).map((f) => (
            <li key={f.key}>
              <span className={`tag ${SEV_TAG[f.severity]}`}>{SEVERITY_LABEL[f.severity]}</span>
              <div className="rev-t">
                <b>{f.title}</b>
                <span className="muted">{f.detail}</span>
                <small>{f.group}</small>
              </div>
              {can(user, permisoDe(f)) ? (
                <button className="btn dark sm" onClick={() => corregir(f)}>
                  <Pencil size={13} aria-hidden="true" /> {faltaHorario(f) ? 'Abrir horario' : 'Corregir'}
                </button>
              ) : (
                <span className="muted sm">Lo corrige administración</span>
              )}
              <button className="btn sm" onClick={() => toggleIgnore(f)}>
                {showIgnored ? 'Restaurar' : 'Ignorar'}
              </button>
            </li>
          ))}
        </ul>
        {shown.length > limit ? (
          <button className="btn sm rev-more" onClick={() => setLimit((n) => n + 60)}>
            Mostrar {Math.min(60, shown.length - limit)} más (quedan {shown.length - limit})
          </button>
        ) : null}
      </div>
      {abierto?.f.table === 'absences' ? <AbsenceEditor record={abierto.rec} users={r.data.users} defaultDate={str(abierto.rec.date_from)} onClose={cerrar} /> : null}
      {abierto?.f.table === 'calendar_events' ? <ActividadForm record={abierto.rec} defaults={{ date: str(abierto.rec.date) }} onClose={cerrar} /> : null}
      {abierto?.f.table === 'schedule_blocks' ? (
        <BlockEditor record={abierto.rec} users={r.data.users} courses={r.data.courses} spaces={r.data.spaces} blocks={r.data.schedule_blocks} matrix={r.data.weekly_matrix} year={info.activeYear} onClose={cerrar} />
      ) : null}
      {abierto && ['courses', 'spaces', 'weekly_matrix', 'school_weeks'].includes(abierto.f.table) ? <EditorDato table={abierto.f.table} record={abierto.rec} users={r.data.users.filter((u) => u.status !== 'inactive')} spaces={r.data.spaces} onClose={cerrar} /> : null}
      {repetidos ? <RepetidosModal pairs={pairs} onClose={() => setRepetidos(false)} /> : null}
    </div>
  );
}
