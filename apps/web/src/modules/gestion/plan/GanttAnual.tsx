/** Vista «Año» del plan: Gantt por grupo de trabajo o dimensión del PME, con las fechas de cada acción anual en una sola fila. */
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Trash2 } from 'lucide-react';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { type Accion, agrupar, barras, CHECKS, codigoLabel, conDimension, corta, DIMENSIONES, dimensionDe, dimensionLabel, divisiones, estadoDe, KINDS, labelIn, type Orden, type PlanTask, posicionHoy } from '../../../lib/planUtp';
import type { Cambiar } from './Plan';

interface Props {
  visible: PlanTask[];
  year: number;
  month: string;
  today: string;
  papelera: boolean;
  enPapelera: number;
  orden: Orden;
  /** Áreas y códigos contraídos. */
  contraidas: ReadonlySet<string>;
  editable: boolean;
  onFicha: (t: PlanTask) => void;
  onFecha: (t: PlanTask) => void;
  onSemana: (iso: string) => void;
  onPapelera: () => void;
  onOrden: (o: Orden) => void;
  onContraer: (keys: ReadonlySet<string>) => void;
  cambiar: Cambiar;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function GanttAnual({ visible, year, month, today, papelera, enPapelera, orden, contraidas, editable, onFicha, onFecha, onSemana, onPapelera, onOrden, onContraer, cambiar }: Props) {
  const [detalle, setDetalle] = useState(false);
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());
  const [marcadas, setMarcadas] = useState<ReadonlySet<string>>(new Set());
  const bloques = agrupar(visible, orden);
  const acciones = bloques.reduce((n, b) => n + b.codigos.reduce((m, c) => m + c.acciones.length, 0), 0);
  const todasLasAreas = bloques.flatMap((b) => [b.key, ...b.codigos.map((c) => c.key)]);
  const todoContraido = bloques.length > 0 && bloques.every((b) => contraidas.has(b.key));
  const contraer = (key: string) => {
    const next = new Set(contraidas);
    if (!next.delete(key)) next.add(key);
    onContraer(next);
  };
  const aLaVista = bloques.filter((b) => !contraidas.has(b.key)).flatMap((b) => b.codigos.filter((c) => !contraidas.has(c.key)).flatMap((c) => c.acciones.flatMap((a) => a.tareas)));
  // Solo cuentan las marcadas que siguen a la vista: nunca se cambia algo que oculta el filtro o un área contraída.
  const elegidas = aLaVista.filter((t) => marcadas.has(t.id));
  const marcar = (list: PlanTask[], on: boolean) => {
    const next = new Set(marcadas);
    for (const t of list) next[on ? 'add' : 'delete'](t.id);
    setMarcadas(next);
  };
  const quitar = () => {
    cambiar(papelera ? `Restauradas: ${elegidas.length}` : `En la papelera: ${elegidas.length}`, elegidas.map((t) => ({ ...t, trashed: !papelera })));
    setMarcadas(new Set());
  };
  const clasificar = (dimension: string) => {
    cambiar(`Dimensión PME: ${dimensionLabel(dimension)} (${plural(elegidas.length, 'fecha', 'fechas')})`, elegidas.map((t) => conDimension(t, dimension)));
    setMarcadas(new Set());
  };

  const div = divisiones(year, month);
  const hoy = posicionHoy(today, year, month);
  // Líneas de los meses o días: un fondo por división, para no agregar cientos de elementos por fila.
  const lineas = {
    '--plan-lineas': div.map(() => 'linear-gradient(var(--line), var(--line))').join(','),
    '--plan-pos': div.map((d) => `${d.left}% 0`).join(','),
  } as CSSProperties;

  const pista = (list: PlanTask[]) => {
    const bs = barras(list, year, month);
    const alto = 18 + 15 * (1 + Math.max(...bs.map((b) => b.carril)));
    return (
      <td className="pg-pista">
        <div className="pg-track" style={{ height: alto }}>
          {bs.map(({ t, left, width, carril, hito }) => (
            <button
              key={t.id}
              type="button"
              // La ficha también se abre desde el título: las barras no suman paradas de teclado.
              tabIndex={-1}
              className={`pg-barra k-${t.kind}${hito ? ' hito' : ''}${t.status === 'hecha' ? ' hecha' : ''}`}
              style={{ top: 10 + carril * 15, left: `min(${left}%, calc(100% - 10px))`, ...(hito ? {} : { width: `${width}%` }) }}
              title={`${t.title} · ${corta(t.date_start)}${hito ? '' : ` – ${corta(t.date_end)}`} · ${estadoDe(t, today)}`}
              aria-label={`Abrir ${t.title}`}
              onClick={() => onFicha(t)}
            />
          ))}
        </div>
        {hoy === null ? null : <span className="pg-hoy" style={{ left: `${hoy}%` }} />}
      </td>
    );
  };
  const casilla = (list: PlanTask[], label: string) => {
    if (!editable) return null;
    const n = list.filter((t) => marcadas.has(t.id)).length;
    return <input type="checkbox" aria-label={label} checked={n === list.length} ref={(el) => void (el && (el.indeterminate = n > 0 && n < list.length))} onChange={(e) => marcar(list, e.target.checked)} />;
  };
  const masFecha = (t: PlanTask) =>
    editable && !papelera ? (
      <button type="button" className="lnk" aria-label={`Agregar fecha a ${t.action}`} onClick={() => onFecha(t)}>
        + Fecha
      </button>
    ) : null;

  const filaTarea = (t: PlanTask, sangria: boolean) => (
    <tr key={t.id}>
      <th scope="row">
        <div className={`pg-tit${sangria ? ' sub' : ''}`}>
          {casilla([t], `Seleccionar ${t.title}`)}
          <div>
            <button type="button" className="plan-tit" onClick={() => onFicha(t)}>
              {t.title}
            </button>
            <small>
              <span className={`dot k-${t.kind}`} /> {labelIn(KINDS, t.kind)} · {t.source}
            </small>
            {sangria || orden === 'pme' ? null : <small>{dimensionLabel(dimensionDe(t))}</small>}
          </div>
        </div>
      </th>
      <td>
        {t.owner}
        <small>{estadoDe(t, today)}</small>
      </td>
      {pista([t])}
      <td className="pg-periodo">
        {corta(t.date_start)}
        {t.date_end !== t.date_start ? ` – ${corta(t.date_end)}` : ''}
        <small className={t.check === 'propuesta' ? 'p-ojo' : 'p-ok'}>{labelIn(CHECKS, t.check)}</small>
        {sangria ? null : masFecha(t)}
      </td>
    </tr>
  );
  const filasAccion = (a: Accion): ReactNode => {
    if (detalle || a.tareas.length === 1) return a.tareas.map((t) => filaTarea(t, false));
    const abierta = abiertas.has(a.key);
    const toggle = () => {
      const next = new Set(abiertas);
      if (!next.delete(a.key)) next.add(a.key);
      setAbiertas(next);
    };
    return [
      <tr key={a.key}>
        <th scope="row">
          <div className="pg-tit">
            {casilla(a.tareas, `Seleccionar ${a.nombre}`)}
            <div>
              <button type="button" className="plan-tit" aria-expanded={abierta} onClick={toggle}>
                {abierta ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                {a.nombre}
              </button>
              <small>
                {a.tareas.length} fechas · {a.tareas.filter((t) => t.status === 'hecha').length} hechas
              </small>
              {orden === 'pme' ? null : <small>{[...new Set(a.tareas.map((t) => dimensionLabel(dimensionDe(t))))].join(' / ')}</small>}
            </div>
          </div>
        </th>
        <td>{[...new Set(a.tareas.map((t) => t.owner))].join(' / ')}</td>
        {pista(a.tareas)}
        <td className="pg-periodo">{masFecha(a.tareas[0]!)}</td>
      </tr>,
      ...(abierta ? a.tareas.map((t) => filaTarea(t, true)) : []),
    ];
  };

  return (
    <>
      <div className="plan-barra">
        <div className="seg-act plan-orden" role="group" aria-label="Agrupar por">
          {(
            [
              ['grupo', 'Por grupo de trabajo'],
              ['pme', 'Por dimensión PME'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" className={orden === k ? 'on' : ''} aria-pressed={orden === k} onClick={() => onOrden(k)}>
              {label}
            </button>
          ))}
        </div>
        <button type="button" className="btn sm" disabled={!bloques.length} onClick={() => onContraer(new Set(todoContraido ? [] : todasLasAreas))}>
          {todoContraido ? <ChevronsUpDown size={14} aria-hidden="true" /> : <ChevronsDownUp size={14} aria-hidden="true" />}
          {todoContraido ? 'Expandir todo' : 'Contraer todo'}
        </button>
        <button type="button" className="btn sm" aria-pressed={detalle} onClick={() => setDetalle((x) => !x)}>
          {detalle ? 'Agrupar acciones' : 'Ver detalle'}
        </button>
        {editable ? (
          <>
            <button type="button" className="btn sm" disabled={!aLaVista.length} onClick={() => marcar(aLaVista, elegidas.length < aLaVista.length)}>
              {elegidas.length && elegidas.length === aLaVista.length ? 'Desmarcar' : 'Seleccionar visibles'}
            </button>
            <button type="button" className="btn sm" disabled={!elegidas.length} onClick={quitar}>
              {papelera ? 'Restaurar' : 'Quitar'} ({elegidas.length})
            </button>
            {elegidas.length && !papelera ? (
              <select aria-label="Dimensión PME de las seleccionadas" value="" onChange={(e) => clasificar(e.target.value)}>
                <option value="" disabled>
                  Dimensión PME…
                </option>
                {DIMENSIONES.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nombre}
                  </option>
                ))}
              </select>
            ) : null}
          </>
        ) : null}
        <button type="button" className="btn sm" aria-pressed={papelera} onClick={onPapelera}>
          <Trash2 size={14} aria-hidden="true" /> {papelera ? 'Volver al plan' : `Papelera (${enPapelera})`}
        </button>
        <span className="plan-cuenta">
          {plural(acciones, 'acción', 'acciones')} · {plural(visible.length, 'fecha', 'fechas')} · {plural(visible.filter((t) => t.status === 'hecha').length, 'hecha', 'hechas')} · {visible.filter((t) => t.check === 'propuesta').length} por validar
        </span>
      </div>
      <div className="card nopad">
        <div className="pg-caja">
          <table className="pg-tabla" style={lineas}>
            <thead>
              <tr>
                <th>Actividad / producto</th>
                <th>Responsable · estado</th>
                <th className="pg-pista">
                  <div className="pg-track">
                    {div.map((d) => (
                      <button key={d.date} type="button" className="pg-eje" style={{ left: `${d.left}%`, width: `${d.width}%` }} title="Abrir esta semana en el tablero" onClick={() => onSemana(d.date)}>
                        {d.label}
                      </button>
                    ))}
                  </div>
                </th>
                <th>Período</th>
              </tr>
            </thead>
            {bloques.map((b) => {
              const cerrado = contraidas.has(b.key);
              return (
                <tbody key={b.key}>
                  <tr className="pg-grupo">
                    <th colSpan={4}>
                      <Area nombre={b.nombre} acciones={b.codigos.flatMap((c) => c.acciones)} cerrado={cerrado} onToggle={() => contraer(b.key)} />
                    </th>
                  </tr>
                  {cerrado
                    ? null
                    : b.codigos.map((c) => [
                        <tr key={c.key} className="pg-codigo">
                          <th colSpan={4}>
                            <Area nombre={codigoLabel(c.codigo)} acciones={c.acciones} cerrado={contraidas.has(c.key)} onToggle={() => contraer(c.key)} />
                          </th>
                        </tr>,
                        ...(contraidas.has(c.key) ? [] : c.acciones.map(filasAccion)),
                      ])}
                </tbody>
              );
            })}
          </table>
          {visible.length ? null : <p className="plan-vacio">{papelera ? 'La papelera está vacía.' : 'Sin tareas con estos filtros.'}</p>}
        </div>
      </div>
      <p className="legend">
        {KINDS.map((k) => (
          <span key={k.value} className="pg-ley">
            <span className={`dot k-${k.value}`} /> {k.label}
          </span>
        ))}
        <span>Presiona un mes para abrir su primera semana en el tablero.</span>
      </p>
    </>
  );
}

/** Encabezado de un área: contrae o muestra sus acciones y resume su avance. */
function Area({ nombre, acciones, cerrado, onToggle }: { nombre: string; acciones: Accion[]; cerrado: boolean; onToggle: () => void }) {
  const tareas = acciones.flatMap((a) => a.tareas);
  return (
    <button type="button" className="pg-area" aria-expanded={!cerrado} onClick={onToggle}>
      {cerrado ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
      <span>
        {nombre}{' '}
        <i>
          {plural(acciones.length, 'acción', 'acciones')} · {tareas.filter((t) => t.status === 'hecha').length} de {plural(tareas.length, 'fecha hecha', 'fechas hechas')}
        </i>
      </span>
    </button>
  );
}
