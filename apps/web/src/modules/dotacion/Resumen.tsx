/** Resumen de Mantenimiento: indicadores del año planificado, pasos sugeridos, diagnóstico y cargas. */
import { ChartColumn, CalendarX, CircleAlert, CircleCheck, Circle, ListChecks, TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fmtN } from '../../lib/dotacion';
import { choques, placedByUnit } from '../../lib/horariosCurso';
import { assignedHours, cronoDeAula, DIAG_LABEL, diagnostics, loadLists, pendingUnits, subjectSummary, suggestedSteps, summarizeCourses, type LoadRow } from '../../lib/mantenimiento';
import type { Rec } from '../../lib/sync';
import { navFor } from '../../lib/nav';
import { str, useApp } from '../../ui/context';
import { Status } from '../../ui/kit';
import { recordar, useRecordado } from '../../ui/recordar';
import { navigate } from '../../ui/router';
import { TeacherEditor } from './editors';
import { Chip, MantPage, Note, PanelTitle, Stat } from './parts';
import { abrirVista, celdaDe, horaCelda } from './Bloque';
import { horarioCtx } from './cargaParts';
import { useStaffing } from './useStaffing';

type Caso = 'choques' | 'pendientes' | 'sobre' | 'bajo';
const n0 = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 0 });

export function Resumen() {
  const s = useStaffing();
  const { user } = useApp();
  const { plan, teachers, assignments, units, tbl } = s;
  const [editTeacher, setEditTeacher] = useState<Rec | null>(null);

  const docs = teachers.filter((t) => t.vacante !== true);
  const vacantes = teachers.length - docs.length;
  const required = units.reduce((t, u) => t + u.horas, 0);
  const ubicadas = useMemo(() => placedByUnit(s.sessions), [s.sessions]);
  const placed = units.reduce((t, u) => t + Math.min(u.horas, ubicadas.get(u.key) ?? 0), 0);
  const pend = useMemo(() => pendingUnits(units, ubicadas), [units, ubicadas]);
  const conflictos = useMemo(() => choques(horarioCtx(s)), [s.plan, units, s.sessions, teachers, s.actividades, s.codes, s.fet]); // eslint-disable-line react-hooks/exhaustive-deps
  const nChoques = conflictos.size;
  const { sobre, bajo } = useMemo(() => loadLists(teachers, assignments, tbl), [teachers, assignments, tbl]);
  const diag = useMemo(() => diagnostics(plan, teachers, assignments, units, s.usersById).filter((d) => !d.enCifras), [plan, teachers, assignments, units, s.usersById]);
  // Cada persona ve solo los pasos que puede abrir.
  const steps = suggestedSteps(plan, teachers, assignments, units, { ubicadas: placed, choques: nChoques, actividades: s.actividades.length }).filter((st) => navFor(user).some((i) => i.path === st.path));
  const summary = useMemo(() => subjectSummary(assignments, plan, s.teacherById), [assignments, plan, s.teacherById]);
  const enChoque = s.sessions.filter((x) => conflictos.has(x.id)).sort((a, b) => a.dia - b.dia || a.p - b.p);
  const [verSel, setVer] = useRecordado<Caso | null>('dotacion/Resumen.ver', null);
  const ver: Caso = verSel ?? (nChoques ? 'choques' : pend.length ? 'pendientes' : sobre.length ? 'sobre' : 'choques');
  const tot = summary.rows.reduce((t, r) => t + r.horas, 0);

  return (
    <MantPage
      title={`Mantenimiento ${s.anio}`}
      lede="Colegio Marina de Chile v3 · base de datos de dotación, sedes, asignación docente, horarios y entrega de carga (solo administración/UTP)."
    >
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <div className="m-stats m-stats--7">
        <Stat value={nChoques} label="choques de horario" activo={ver === 'choques'} alerta={nChoques > 0} onClick={() => setVer('choques')} />
        <Stat value={`${placed}/${n0(required)}`} label="horas ubicadas en horarios" activo={ver === 'pendientes'} alerta={pend.length > 0} onClick={() => setVer('pendientes')} />
        <Stat value={sobre.length} label="docentes sobre el máximo 65/35" activo={ver === 'sobre'} alerta={sobre.length > 0} onClick={() => setVer('sobre')} />
        <Stat value={bajo.length} label="docentes con horas de aula disponibles" activo={ver === 'bajo'} onClick={() => setVer('bajo')} />
        <Stat
          value={docs.length}
          label={`docentes${vacantes ? ` (+${vacantes} vacantes)` : ''}`}
          onClick={() => {
            recordar('dotacion/Dotacion.filter', '');
            recordar('dotacion/Dotacion.q', '');
            navigate('/dotacion');
          }}
        />
        <Stat value={plan.cursos.length} label="cursos" onClick={() => navigate('/mantenimiento/cursos')} />
        <Stat value={n0(assignedHours(assignments))} label="horas de aula asignadas" onClick={() => navigate('/mantenimiento/asignacion')} />
      </div>

      <section className="m-panel" aria-label="Casos por resolver">
        {ver === 'choques' ? (
          <>
            <PanelTitle icon={<CalendarX size={18} aria-hidden="true" />}>
              Choques de horario {s.anio} ({nChoques})
            </PanelTitle>
            {enChoque.length ? (
              <ul className="m-list m-casos">
                {enChoque.map((x) => {
                  const celda = celdaDe(s, x);
                  const u = units.find((y) => y.key === x.unidad);
                  return (
                    <li key={x.id}>
                      <button className="m-link" onClick={() => u?.cursos[0] && abrirVista('curso', u.cursos[0], celda)}>
                        {celda ? horaCelda(celda) : 'Bloque'} · {u ? summarizeCourses(u.cursos, plan.cursos) : ''} · {u?.etiqueta}
                      </button>
                      <span className="small muted">{conflictos.get(x.id)}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="m-empty">Sin choques: ningún curso, docente ni sala tiene dos clases a la vez.</p>
            )}
          </>
        ) : ver === 'pendientes' ? (
          <>
            <PanelTitle icon={<CalendarX size={18} aria-hidden="true" />}>Pendiente en horarios ({pend.length})</PanelTitle>
            {pend.length ? (
              <div className="m-table-wrap m-scroll">
                <table className="m-table m-table--dense">
                  <thead>
                    <tr>
                      <th>Cursos</th>
                      <th>Asignatura / franja</th>
                      <th>Docentes</th>
                      <th className="t-num">Horas</th>
                      <th className="t-num">Ubicadas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pend.map(({ unit, ubicadas: puestas }) => (
                      <tr key={unit.key}>
                        <td>
                          <button className="m-link" onClick={() => unit.cursos[0] && abrirVista('curso', unit.cursos[0], null)}>
                            {summarizeCourses(unit.cursos, plan.cursos)}
                          </button>
                        </td>
                        <td>{unit.etiqueta}</td>
                        <td className="small">{unit.docentes.map((d) => s.codes.get(d) ?? '').filter(Boolean).join(', ') || 'sin docente'}</td>
                        <td className="t-num">{unit.horas}</td>
                        <td className="t-num">{puestas}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="m-empty">Todas las horas están en el horario.</p>
            )}
          </>
        ) : ver === 'bajo' ? (
          <>
            <PanelTitle icon={<TrendingDown size={18} aria-hidden="true" />}>Con horas de aula disponibles ({bajo.length})</PanelTitle>
            {bajo.length ? <LoadTable rows={bajo} onOpen={setEditTeacher} /> : <p className="m-empty">No hay docentes con más de 2 h de aula disponibles.</p>}
          </>
        ) : (
          <>
            <PanelTitle icon={<TrendingUp size={18} aria-hidden="true" />}>Sobre el máximo de aula (65/35) ({sobre.length})</PanelTitle>
            {sobre.length ? <LoadTable rows={sobre} onOpen={setEditTeacher} /> : <p className="m-empty">Ningún docente supera el máximo de horas de aula de su contrato.</p>}
          </>
        )}
        {ver === 'sobre' || ver === 'bajo' ? <Note>Aquí la carga se compara con el contrato total (SR + SEP + PIE). En «Docentes y carga» se compara solo con las horas SR: por eso las listas pueden no coincidir.</Note> : null}
      </section>

      <div className="m-grid-2">
        <section className="m-panel">
          <PanelTitle icon={<ListChecks size={18} aria-hidden="true" />}>Pasos sugeridos</PanelTitle>
          <ol className="m-steps">
            {steps.map((st) => (
              <li key={st.label} className={st.ok ? 'is-ok' : ''}>
                {st.ok ? <CircleCheck size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
                <button className="m-link" onClick={() => navigate(st.path)}>
                  {st.label}
                </button>
              </li>
            ))}
          </ol>
        </section>
        <section className="m-panel">
          <PanelTitle icon={<CircleAlert size={18} aria-hidden="true" />}>Para revisar ({diag.length})</PanelTitle>
          {diag.length ? (
            <ul className="m-list m-scroll">
              {diag.slice(0, 80).map((d, i) => (
                <li key={i}>
                  <Chip tone={d.nivel}>{DIAG_LABEL[d.nivel]}</Chip> {d.txt}
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-empty">Sin observaciones.</p>
          )}
        </section>
      </div>

      <section className="m-panel">
        <PanelTitle icon={<ChartColumn size={18} aria-hidden="true" />}>Horas por asignatura y ciclo</PanelTitle>
        {summary.rows.length ? (
          <>
            <div className="m-table-wrap">
              <table className="m-table m-table--dense">
                <thead>
                  <tr>
                    <th>Asignatura</th>
                    {summary.ciclos.map((c) => (
                      <th key={c} className="t-num">
                        {c}
                      </th>
                    ))}
                    <th className="t-num">Total</th>
                    <th className="t-num">Sin docente / vacante</th>
                    <th className="t-num">Contrato requerido*</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map((r) => (
                    <tr key={r.asignatura}>
                      <td>{r.nombre}</td>
                      {summary.ciclos.map((c) => (
                        <td key={c} className="t-num">
                          {r.porCiclo[c] ? fmtN(r.porCiclo[c]!) : ''}
                        </td>
                      ))}
                      <td className="t-num">
                        <strong>{fmtN(r.horas)}</strong>
                      </td>
                      <td className={`t-num ${r.sinDocente ? 'is-high' : ''}`}>{r.sinDocente ? fmtN(r.sinDocente) : ''}</td>
                      <td className="t-num">{fmt1(cronoDeAula(r.horas))}</td>
                    </tr>
                  ))}
                  <tr className="is-muted">
                    <td>
                      <strong>Total</strong>
                    </td>
                    {summary.ciclos.map((c) => (
                      <td key={c} className="t-num">
                        {fmtN(summary.rows.reduce((t, r) => t + (r.porCiclo[c] ?? 0), 0))}
                      </td>
                    ))}
                    <td className="t-num">
                      <strong>{fmtN(tot)}</strong>
                    </td>
                    <td className="t-num">{fmtN(summary.rows.reduce((t, r) => t + r.sinDocente, 0))}</td>
                    <td className="t-num">{fmt1(cronoDeAula(tot))}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <Note>*Horas de contrato que requieren esas horas de aula: (horas × 45 ÷ 0,65) ÷ 60, como en la hoja "Carga {s.anio}". Las franjas compartidas (electivos) se cuentan una vez por asignación.</Note>
          </>
        ) : (
          <p className="m-empty">Importe la dotación o agregue asignaciones para ver el resumen.</p>
        )}
      </section>

      {editTeacher ? <TeacherEditor anio={s.anio} record={editTeacher} users={s.users} onClose={() => setEditTeacher(null)} /> : null}
    </MantPage>
  );
}

const fmt1 = (n: number) => n.toLocaleString('es-CL', { maximumFractionDigits: 1 });

function LoadTable({ rows, onOpen }: { rows: LoadRow[]; onOpen: (t: Rec) => void }) {
  return (
    <div className="m-table-wrap">
      <table className="m-table m-table--dense">
        <thead>
          <tr>
            <th>Docente</th>
            <th className="t-num">Contrato</th>
            <th className="t-num">Máx. aula</th>
            <th className="t-num">Asignadas</th>
            <th className="t-num">Dif.</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.teacher.id}>
              <td>
                <button className="m-link" onClick={() => onOpen(r.teacher)}>
                  {str(r.teacher.nombre) || 'Sin nombre'}
                </button>
              </td>
              <td className="t-num">{fmtN(r.contrato)}</td>
              <td className="t-num">{r.max}</td>
              <td className="t-num">{fmtN(r.aula)}</td>
              <td className={`t-num ${r.dif < 0 ? 'is-high' : ''}`}>{fmtN(r.dif)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
