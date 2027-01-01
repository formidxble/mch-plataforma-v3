/**
 * Plan de Gestión de la Convivencia: las tareas de los códigos 36 (Convivencia escolar) y 50 (Consejo Escolar) del plan
 * de trabajo, con sus evidencias, para ver e imprimir. Son las mismas tareas del plan de trabajo: nada se escribe dos veces.
 */
import { Plus, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isClosedYear } from '../../../lib/anios';
import { addDays, formatDate, todayIso } from '../../../lib/dates';
import { can } from '../../../lib/nav';
import { blankTask, codigoLabel, estadoDe, type PlanTask, roster, toData, toEquipo, toTask } from '../../../lib/planUtp';
import { newId } from '../../../lib/sync';
import { useApp, useTables } from '../../../ui/context';
import { Badge, Card, Empty, ExternalLink, Page, Status } from '../../../ui/kit';
import { LineasFirma, Membrete, useImprimir } from '../../libro/areas/cartas/comun';
import { Ficha } from './Ficha';
import './plan.css';
import '../../libro/libro.css';
import { EnTitulo, PeriodoAnio } from '../../../ui/Fecha';

const CODIGOS_PLAN = ['36', '50'];

export function PlanGestion() {
  const { user, info, commit } = useApp();
  const g = useTables(['plan_tasks', 'plan_config']);
  const today = todayIso();
  const todas = useMemo(() => (g.data.plan_tasks ?? []).map(toTask).filter((t) => CODIGOS_PLAN.includes(t.codigo) && !t.trashed), [g.data.plan_tasks]);
  const [elegido, setElegido] = useState('');
  const [ficha, setFicha] = useState<PlanTask | null>(null);
  const [hoja, imprimir] = useImprimir();
  // En diciembre ya se prepara el año siguiente.
  const year = Number(elegido) || Number(addDays(today, 31).slice(0, 4));
  const years = [...new Set([...todas.map((t) => t.anio), info.activeYear, info.activeYear + 1, year])].sort((a, b) => a - b);
  const editable = (can(user, 'core.pme_edit') || user.role === 'convivencia') && !isClosedYear(year, info.activeYear);
  const tareas = todas.filter((t) => t.anio === year).sort((a, b) => a.date_start.localeCompare(b.date_start) || a.title.localeCompare(b.title, 'es'));
  const hechas = tareas.filter((t) => t.status === 'hecha');
  const sinEvidencia = hechas.filter((t) => !t.evidencias.length).length;
  const equipo = toEquipo((g.data.plan_config ?? []).find((c) => Number(c.anio) === year));
  const personas = [...new Set(['Convivencia escolar', ...roster(equipo), ...tareas.map((t) => t.owner)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
  const guardar = (t: PlanTask) => {
    commit([{ table: 'plan_tasks', op: 'upsert', id: t.id || newId('plt_'), expectedRev: t.rev, data: toData(t) }], 'Acción guardada.');
    setFicha(null);
  };
  const fechas = (t: PlanTask) => (t.date_start === t.date_end ? formatDate(t.date_start) : `${formatDate(t.date_start)} al ${formatDate(t.date_end)}`);
  const partes = CODIGOS_PLAN.map((codigo) => ({ codigo, lista: tareas.filter((t) => t.codigo === codigo) })).filter((p) => p.lista.length);
  // La acción nueva parte hoy; en otro año, al comenzar las clases.
  const inicio = today.startsWith(String(year)) ? today : `${year}-03-01`;
  return (
    <Page
      title="Plan de Gestión de la Convivencia"
      subtitle={tareas.length ? `${hechas.length} de ${tareas.length} acciones hechas${sinEvidencia ? ` · ${sinEvidencia} sin evidencia` : ''}` : 'Acciones de Convivencia y Consejo Escolar'}
      actions={
        <>
          <button type="button" className="lib-btn" disabled={!tareas.length} onClick={() => imprimir([<Hoja key="plan" year={year} partes={partes} fechas={fechas} today={today} />])}>
            <Printer size={16} aria-hidden="true" /> Imprimir
          </button>
          {editable ? (
            <button type="button" className="lib-primary" onClick={() => setFicha(blankTask(year, { codigo: '36', project: 'CON', kind: 'C', owner: 'Convivencia escolar', date_start: inicio, date_end: inicio }))}>
              <Plus size={16} aria-hidden="true" /> Agregar acción
            </button>
          ) : null}
        </>
      }
    >
      {hoja}
      <Status loading={g.loading} error={g.error} onRetry={() => void g.refresh()} />
      <EnTitulo>
        <PeriodoAnio year={year} years={years} onChange={(y) => setElegido(String(y))} />
      </EnTitulo>
      {!partes.length && !g.loading ? <Empty>Aún no hay acciones en {year}. Aquí aparecen también las que se registren en el Plan de trabajo con los códigos 36 y 50.</Empty> : null}
      {partes.map((p) => (
        <Card key={p.codigo} title={codigoLabel(p.codigo).replace(/^\d+ · /, '')}>
          <ul className="ca-lista">
            {p.lista.map((t) => (
              <li key={t.id} className="sin-marca">
                <div className="dato">
                  <strong>{t.title}</strong>
                  <span className="muted small">
                    {fechas(t)} · {t.owner}
                  </span>
                  {t.product ? <span className="small">{t.product}</span> : null}
                  {t.evidencias.length ? (
                    <span className="plan-evid">
                      {t.evidencias.map((e, i) => (
                        <ExternalLink key={i} href={e.url}>
                          {e.titulo}
                        </ExternalLink>
                      ))}
                    </span>
                  ) : null}
                </div>
                <div className="ca-acc">
                  <Badge tone={t.status === 'hecha' ? (t.evidencias.length ? 'ok' : 'warn') : t.date_end < today ? 'danger' : 'info'}>{t.status === 'hecha' && !t.evidencias.length ? 'Hecha, sin evidencia' : t.status !== 'hecha' && t.date_end < today ? 'Atrasada' : estadoDe(t, today)}</Badge>
                  <button type="button" className="ghost small" aria-label={`${editable ? 'Editar' : 'Ver'} ${t.title}`} onClick={() => setFicha(t)}>
                    {editable ? 'Editar' : 'Ver'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ))}
      {ficha ? <Ficha task={ficha} personas={personas} editable={editable} codigos={CODIGOS_PLAN} onGuardar={guardar} onQuitar={(t) => guardar({ ...t, trashed: true })} onClose={() => setFicha(null)} /> : null}
    </Page>
  );
}

function Hoja({ year, partes, fechas, today }: { year: number; partes: { codigo: string; lista: PlanTask[] }[]; fechas: (t: PlanTask) => string; today: string }) {
  return (
    <article className="ca-doc">
      <Membrete titulo="Plan de Gestión de la Convivencia Escolar" detalle={`Año ${year} · Impreso el ${formatDate(today)}`} />
      {partes.map((p) => (
        <section key={p.codigo}>
          <h2>{codigoLabel(p.codigo).replace(/^\d+ · /, '')}</h2>
          <table>
            <thead>
              <tr>
                <th>Acción</th>
                <th>Fechas</th>
                <th>Responsable</th>
                <th>Producto</th>
                <th>Estado</th>
                <th>Evidencia</th>
              </tr>
            </thead>
            <tbody>
              {p.lista.map((t) => (
                <tr key={t.id}>
                  <td>{t.title}</td>
                  <td>{fechas(t)}</td>
                  <td>{t.owner}</td>
                  <td>{t.product}</td>
                  <td>{estadoDe(t, today)}</td>
                  <td>{t.evidencias.map((e) => e.titulo).join('; ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <LineasFirma firmas={[{ cargo: 'Encargado o encargada de Convivencia', nombre: '' }, { cargo: 'Dirección', nombre: '' }]} />
    </article>
  );
}
