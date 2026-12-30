/**
 * Panel directivo: cifras del día y del año por área, cada una con un enlace a su pantalla. Cada tarjeta pide sus propias
 * tablas: si una tarda o falla, las demás se ven igual. No muestra nombres de estudiantes ni de funcionarios.
 */
import { useMemo, type ReactNode } from 'react';
import { todayIso } from '../../lib/dates';
import { variablesDe } from '../../lib/libroConfig';
import { diasDeClases } from '../../lib/libroConsejo';
import { estaActivo } from '../../lib/pasoCurso';
import { can, canAny } from '../../lib/nav';
import { apoyos, convivencia, evaluaciones, operacion, planUtp, rendimiento, salidas, seguimiento, type Cifra } from '../../lib/panelDirectivo';
import { useBooks } from '../../ui/books';
import { useApp, useTables, type TablesState } from '../../ui/context';
import { Page, Status } from '../../ui/kit';
import { useCasos } from '../libro/areas/casos/datos';
import './panel.css';

const nf = new Intl.NumberFormat('es-CL');

function Tarjeta({ titulo, cifras, listo, error, onRetry, nota }: { titulo: string; cifras: Cifra[]; listo: boolean; error: string | null; onRetry: () => void; nota?: ReactNode }) {
  return (
    <section className="card g-card pd-card" aria-label={titulo}>
      <h2>{titulo}</h2>
      {/* Con la carga a medias, un cero sería falso: no se muestran cifras hasta tenerlas todas. */}
      {listo ? (
        <ul>
          {cifras.map((c) => (
            <li key={c.label} className={c.alerta && c.valor > 0 ? 'alerta' : ''}>
              <a href={c.href}>
                <span>{c.label}</span>
                <strong>{nf.format(c.valor)}</strong>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <Status loading={!error} error={error} onRetry={onRetry} />
      )}
      {listo && nota ? <p className="muted small">{nota}</p> : null}
    </section>
  );
}

const estado = (...t: Pick<TablesState, 'loading' | 'error' | 'refresh'>[]) => ({
  listo: t.every((x) => !x.loading && !x.error),
  error: t.find((x) => x.error)?.error ?? null,
  onRetry: () => t.forEach((x) => void x.refresh()),
});

function Operacion({ hoy }: { hoy: string }) {
  const core = useTables(['users', 'courses']);
  const g = useBooks(['schedule_blocks', 'absences', 'weekly_matrix', 'class_suspensions', 'space_bookings', 'leave_requests'], [hoy]);
  const cifras = useMemo(
    () =>
      operacion(
        {
          users: core.data.users ?? [],
          courses: core.data.courses ?? [],
          blocks: g.data.schedule_blocks ?? [],
          absences: g.data.absences ?? [],
          suspensions: g.data.class_suspensions ?? [],
          matrix: g.data.weekly_matrix ?? [],
          bookings: g.data.space_bookings ?? [],
          requests: g.data.leave_requests ?? [],
        },
        hoy,
      ),
    [core.data, g.data, hoy],
  );
  return <Tarjeta titulo="Hoy en el colegio" cifras={cifras} {...estado(core, g)} />;
}

const useActivos = () => {
  const t = useTables(['students']);
  const students = useMemo(() => (t.data.students ?? []).filter(estaActivo), [t.data.students]);
  return { t, students };
};

function Rendimiento() {
  const { t, students } = useActivos();
  const l = useTables(['grades', 'attendance']);
  const c = useTables(['variables']);
  const conf = useTables(['libro_config']);
  const r = useMemo(
    () => rendimiento({ students, grades: l.data.grades ?? [], attendance: l.data.attendance ?? [] }, { n: diasDeClases(c.data.variables ?? [], conf.data.libro_config ?? []) }),
    [students, l.data, c.data, conf.data],
  );
  return (
    <Tarjeta
      titulo="Rendimiento y asistencia"
      cifras={r.cifras}
      {...estado(t, l, c, conf)}
      nota={r.sinDatos ? `${nf.format(r.sinDatos)} estudiantes no se cuentan: aún no tienen notas ni asistencia cargadas.` : 'Según las notas y la asistencia cargadas a la fecha.'}
    />
  );
}

function Seguimiento({ hoy }: { hoy: string }) {
  const { t, students } = useActivos();
  const l = useTables(['student_events', 'agreements']);
  const cifras = useMemo(() => seguimiento({ students, events: l.data.student_events ?? [], agreements: l.data.agreements ?? [] }, hoy), [students, l.data, hoy]);
  return <Tarjeta titulo="Seguimiento de estudiantes" cifras={cifras} {...estado(t, l)} />;
}

function Apoyos({ hoy }: { hoy: string }) {
  const { t, students } = useActivos();
  const l = useTables(['plans', 'evidences', 'student_events']);
  const conf = useTables(['libro_config']);
  const cifras = useMemo(
    () => apoyos({ students, plans: l.data.plans ?? [], evidences: l.data.evidences ?? [], events: l.data.student_events ?? [] }, hoy, variablesDe(conf.data.libro_config).dias_aviso),
    [students, l.data, conf.data, hoy],
  );
  return <Tarjeta titulo="PIE y planes" cifras={cifras} {...estado(t, l, conf)} />;
}

function Convivencia({ hoy }: { hoy: string }) {
  const d = useCasos();
  const cifras = useMemo(() => convivencia(d.casos, d.reglas, hoy), [d.casos, d.reglas, hoy]);
  return <Tarjeta titulo="Convivencia" cifras={cifras} listo={!d.loading && !d.error} error={d.error} onRetry={d.refresh} />;
}

function Salidas({ hoy }: { hoy: string }) {
  const l = useTables(['student_events', 'course_events']);
  const cifras = useMemo(() => salidas({ events: l.data.student_events ?? [], courseEvents: l.data.course_events ?? [] }, hoy), [l.data, hoy]);
  return <Tarjeta titulo="Retiros y salidas" cifras={cifras} {...estado(l)} />;
}

function Evaluaciones({ hoy }: { hoy: string }) {
  const l = useTables(['evaluations']);
  const cifras = useMemo(() => evaluaciones(l.data.evaluations ?? [], hoy), [l.data, hoy]);
  return <Tarjeta titulo="Evaluaciones" cifras={cifras} {...estado(l)} />;
}

function PlanDeTrabajo({ hoy }: { hoy: string }) {
  const l = useTables(['plan_tasks']);
  const cifras = useMemo(() => planUtp(l.data.plan_tasks ?? [], hoy), [l.data, hoy]);
  return <Tarjeta titulo="Plan de trabajo UTP" cifras={cifras} {...estado(l)} />;
}

export function PanelDirectivo() {
  const { user } = useApp();
  const hoy = todayIso();
  const libro = can(user, 'libro.view_fichas');
  return (
    <Page title="Panel directivo" subtitle="Lo que pide atención hoy. Cada cifra abre su pantalla.">
      <div className="pd-grid">
        <Operacion hoy={hoy} />
        {libro ? (
          <>
            <Seguimiento hoy={hoy} />
            <Rendimiento />
            <Apoyos hoy={hoy} />
            {user.perms.includes('libro.protocolos') ? <Convivencia hoy={hoy} /> : null}
            <Salidas hoy={hoy} />
            <Evaluaciones hoy={hoy} />
          </>
        ) : null}
        {canAny(user, ['core.pme_view', 'core.pme_edit']) ? <PlanDeTrabajo hoy={hoy} /> : null}
      </div>
    </Page>
  );
}
