/** Piezas de interfaz de Mantenimiento con la estética de la plataforma anterior (clases `m-*`). */
import { Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTitulo, VistasGrupo } from '../../ui/vistas';
import { nameParts } from '../../lib/dotacion';
import { useApp } from '../../ui/context';
import { useAnioMant, type Staffing } from './useStaffing';
import type { TeacherOption } from './editors';

/** Qué dotación se está viendo: la del año en curso o la que se proyecta para el próximo. Vale para todo Mantenimiento. */
function SelectorAnio() {
  const { info } = useApp();
  const { anio, conDatos, listo, setYear } = useAnioMant();
  const actual = info.activeYear;
  const anios = [...new Set([actual, actual + 1, anio, ...conDatos])].sort((a, b) => a - b);
  const rotulo = (y: number) => (y === actual ? 'Actual' : y > actual ? 'Proyección' : 'Anterior');
  return (
    <div className={`m-anio no-print${anio === actual + 1 ? '' : ' m-anio--otro'}`}>
      <span className="m-segs" role="group" aria-label="Año de trabajo">
        {anios.map((y) => (
          <button key={y} type="button" className="m-seg" aria-pressed={y === anio} onClick={() => setYear(y)}>
            {y} · {rotulo(y)}
          </button>
        ))}
      </span>
      <span className="m-anio__txt">
        {listo && !conDatos.includes(anio)
          ? `Todavía no hay dotación de ${anio}: impórtela, o cópiela desde otro año en «Año, respaldo y plataforma».`
          : anio === actual
            ? 'Dotación del año en curso. Lo que cambie aquí no toca la proyección.'
            : anio > actual
              ? `Dotación proyectada para ${anio}. No cambia el horario ni la dotación de ${actual}.`
              : `Dotación de un año anterior.`}
      </span>
    </div>
  );
}

export function MantPage({ title, lede, actions, sinAnio, children }: { title: string; lede?: ReactNode; actions?: ReactNode; /** La página no trabaja sobre un año de la dotación. */ sinAnio?: boolean; children: ReactNode }) {
  const titulo = useTitulo(title);
  return (
    <section className="page mant">
      <header className="m-head">
        <div>
          <h1>{titulo}</h1>
          {lede ? <p className="m-lede">{lede}</p> : null}
        </div>
        {actions ? <div className="m-actions">{actions}</div> : null}
      </header>
      <VistasGrupo />
      {sinAnio ? null : <SelectorAnio />}
      {children}
    </section>
  );
}

/** Pestañas subrayadas en dorado, como en la plataforma anterior. */
export function MTabs({ tabs, value, onChange, label }: { tabs: { id: string; label: string }[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div className="m-tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" className="m-tab" aria-selected={t.id === value} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Indicador; con `onClick` abre los casos que cuenta. */
export function Stat({ value, label, onClick, activo, alerta }: { value: ReactNode; label: ReactNode; onClick?: () => void; activo?: boolean; alerta?: boolean }) {
  if (onClick)
    return (
      <button type="button" className={`m-stat m-stat--btn ${alerta ? 'is-alerta' : ''}`} {...(activo === undefined ? {} : { 'aria-pressed': activo })} onClick={onClick}>
        <span className="m-stat__num">{value}</span>
        <span className="m-stat__label">{label}</span>
      </button>
    );
  return (
    <div className="m-stat">
      <span className="m-stat__num">{value}</span>
      <span className="m-stat__label">{label}</span>
    </div>
  );
}

export function Note({ children, warn, className }: { children: ReactNode; warn?: boolean; className?: string }) {
  return (
    <p className={`m-note ${warn ? 'm-note--warn' : ''} ${className ?? ''}`}>
      {warn ? <TriangleAlert size={15} aria-hidden="true" /> : <Info size={15} aria-hidden="true" />}
      <span>{children}</span>
    </p>
  );
}

export type Tone = 'neutral' | 'ok' | 'warn' | 'proto' | 'plan' | 'ink' | 'pie';
export function Chip({ children, tone = 'neutral', title }: { children: ReactNode; tone?: Tone; title?: string }) {
  return (
    <span className={`m-chip m-chip--${tone}`} title={title}>
      {children}
    </span>
  );
}

/** Título de panel con ícono. */
export function PanelTitle({ icon, children, actions }: { icon: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="m-panel__head">
      <h2>
        {icon}
        {children}
      </h2>
      {actions ? <div className="m-panel__acts">{actions}</div> : null}
    </div>
  );
}

/** Docentes para elegir en una asignación («Nombre Apellido»), ordenables por apellido. */
export function teacherOptions(s: Pick<Staffing, 'teachers' | 'usersById'>): TeacherOption[] {
  return s.teachers.map((t) => {
    const p = nameParts(t, s.usersById.get(String(t.user_id ?? '')));
    return { id: t.id, label: `${p.corto}${t.vacante === true ? ' (vacante)' : ''}`, apellido: p.apellido };
  });
}

/** Lee un número de un campo (acepta coma decimal); vacío → `null`. */
export function numOrNull(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
