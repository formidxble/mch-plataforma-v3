/** Hojas del plan de trabajo para imprimir o guardar en PDF: las tareas de la semana por responsable y el tablero. */
import { addDays } from '../../../lib/dates';
import { conDia, corta, dimensionDe, dimensionLabel, estadoDe, faltanDe, type PlanTask, porResponsable, type Tablero } from '../../../lib/planUtp';
import { PrintDoc } from '../../../ui/PrintDoc';

export type HojaPlan = 'semana' | 'tablero';

interface Props {
  b: Tablero;
  week: string;
  today: string;
  /** Equipo principal, que va primero. */
  team: string[];
  /** Filtros aplicados, para que la hoja diga qué muestra. */
  filtro: string;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const semana = (week: string) => `Semana del ${corta(week)} al ${corta(addDays(week, 4))} ${addDays(week, 4).slice(0, 4)}`;
const plazo = (t: PlanTask, week: string) => `${t.status !== 'hecha' && t.date_end < week ? 'Venció' : 'Vence'} ${conDia(t.date_end)}`;
const masPlazo = (b: Tablero) => (b.conPlazo.length ? <p className="ph-nota">Además, {plural(b.conPlazo.length, 'tarea abierta', 'tareas abiertas')} con más plazo.</p> : null);

export function HojaSemana({ b, week, today, team, filtro }: Props) {
  const grupos = porResponsable(b, team);
  const total = grupos.reduce((n, g) => n + g.tareas.length, 0);
  return (
    <PrintDoc title="Plan de trabajo · Tareas de la semana" subtitle={[semana(week), plural(total, 'tarea', 'tareas'), filtro].filter(Boolean).join(' · ')}>
      <table className="ph-tabla">
        <thead>
          <tr>
            <th>Tarea y producto</th>
            <th>Dimensión PME</th>
            <th>Plazo</th>
            <th>Estado</th>
          </tr>
        </thead>
        {grupos.map((g) => (
          <tbody key={g.persona}>
            <tr className="ph-grupo">
              <th colSpan={4}>
                {g.persona} ({g.tareas.length})
              </th>
            </tr>
            {g.tareas.map((t) => (
              <tr key={t.id}>
                <td>
                  <b>{t.title}</b>
                  {t.product ? <small>{t.product}</small> : null}
                </td>
                <td>{dimensionLabel(dimensionDe(t))}</td>
                <td className={t.status !== 'hecha' && t.date_end < week ? 'p-mal' : undefined}>{plazo(t, week)}</td>
                <td>{estadoDe(t, today)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      {total ? null : <p className="ph-nota">Sin tareas para esta semana.</p>}
      {masPlazo(b)}
    </PrintDoc>
  );
}

export function HojaTablero({ b, week, filtro }: Props) {
  const tarjeta = (t: PlanTask) => (
    <div key={t.id} className={`ph-card k-${t.kind}`}>
      <b>{t.title}</b>
      <small>
        {t.owner}
        {t.lane ? ` → ${faltanDe(t)}` : ''}
      </small>
      {t.total ? (
        <small>
          Recibidas {t.count || 0} de {t.total}
        </small>
      ) : null}
      <small className={t.status !== 'hecha' && t.date_end < week ? 'p-mal' : undefined}>{plazo(t, week)}</small>
    </div>
  );
  const columnas = [
    { titulo: 'Por tomar', n: b.tomar.reduce((n, g) => n + g.tareas.length, 0), grupos: b.tomar },
    { titulo: 'En curso', n: b.curso.length, grupos: [{ titulo: '', tareas: b.curso }] },
    { titulo: 'Esperando a otros', n: b.espera.length, grupos: [{ titulo: '', tareas: b.espera }] },
    { titulo: 'Por revisar', n: b.revisar.length, grupos: [{ titulo: '', tareas: b.revisar }] },
  ];
  const lista = (titulo: string, l: PlanTask[], detalle: (t: PlanTask) => string) =>
    l.length ? (
      <section className="ph-lista">
        <h3>
          {titulo} ({l.length})
        </h3>
        <ul>
          {l.map((t) => (
            <li key={t.id}>
              {t.title} <small>{detalle(t)}</small>
            </li>
          ))}
        </ul>
      </section>
    ) : null;
  return (
    <PrintDoc title="Plan de trabajo · Estado del tablero" subtitle={[semana(week), filtro].filter(Boolean).join(' · ')} landscape>
      <div className="ph-tablero">
        {columnas.map((c) => (
          <section key={c.titulo}>
            <h3>
              {c.titulo} <span>{c.n}</span>
            </h3>
            {c.grupos.map((g) => (
              <div key={g.titulo}>
                {g.titulo ? <h4>{g.titulo}</h4> : null}
                {g.tareas.map(tarjeta)}
              </div>
            ))}
            {c.n ? null : <p className="ph-nota">—</p>}
          </section>
        ))}
      </div>
      {lista('Hechas con plazo esta semana', b.hechasSemana, (t) => t.owner)}
      {lista('Dormidas', b.dormidas, (t) => `${t.owner} · vuelve ${conDia(t.sleep_until)}`)}
      {masPlazo(b)}
    </PrintDoc>
  );
}
