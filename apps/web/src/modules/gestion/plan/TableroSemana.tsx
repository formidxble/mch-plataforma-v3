/** Vista «Semana» del plan: Por tomar → En curso → Esperando a otros → Por revisar, con arrastre entre columnas. */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { addDays } from '../../../lib/dates';
import { esperaA, faltanDe,
  alTope,
  type Columna,
  columnaDe,
  conDia,
  corta,
  devolver,
  dimensionDe,
  dimensionLabel,
  enCurso,
  type Equipo,
  LIMITE,
  type PlanTask,
  reabrir,
  recibir,
  recordatorio,
  roster,
  tablero,
  terminar,
  tomar,
} from '../../../lib/planUtp';
import type { Cambiar, Dialogo } from './Plan';

const COLUMNAS: { id: Exclude<Columna, 'hecha'>; titulo: string; ayuda: string; vacio: string }[] = [
  { id: 'tomar', titulo: 'Por tomar', ayuda: 'Vence, parte o vuelve esta semana.', vacio: 'Nada por tomar esta semana.' },
  { id: 'curso', titulo: 'En curso', ayuda: `Máximo ${LIMITE} por persona.`, vacio: 'Toma una tarea para empezar.' },
  { id: 'espera', titulo: 'Esperando a otros', ayuda: 'Delegadas, con fecha para preguntar.', vacio: 'Nada delegado.' },
  { id: 'revisar', titulo: 'Por revisar', ayuda: 'Entregadas. Falta el visto bueno.', vacio: 'Nada por revisar.' },
];

interface Props {
  tasks: PlanTask[];
  visible: PlanTask[];
  equipo: Equipo;
  weeks: string[];
  week: string;
  semanaActual: string;
  owner: string;
  editable: boolean;
  onWeek: (w: string) => void;
  onOwner: (p: string) => void;
  onAbrir: (d: Dialogo) => void;
  onAnotar: (title: string) => void;
  cambiar: Cambiar;
  onAviso: (texto: string) => void;
}

export function TableroSemana({ tasks, visible, equipo, weeks, week, semanaActual, owner, editable, onWeek, onOwner, onAbrir, onAnotar, cambiar, onAviso }: Props) {
  const [conPlazo, setConPlazo] = useState(false);
  const [nota, setNota] = useState('');
  const [arrastre, setArrastre] = useState('');
  const [sobre, setSobre] = useState<Columna | ''>('');
  const sun = addDays(week, 6);
  const b = tablero(visible, week, week === semanaActual);
  const i = weeks.indexOf(week);

  const pedirTomar = (t: PlanTask) => {
    if (!roster(equipo).includes(t.owner)) return onAbrir({ tipo: 'tomar', task: t });
    if (alTope(tasks, equipo, t.owner)) return onAviso(`${t.owner} ya tiene ${LIMITE} en curso. Termina, delega o duerme una.`);
    cambiar(`En curso: ${t.owner}`, [tomar(t, t.owner)]);
  };
  const recordar = async (t: PlanTask) => {
    try {
      await navigator.clipboard.writeText(recordatorio(t));
      onAviso(`Recordatorio copiado para enviar a ${faltanDe(t)}`);
    } catch {
      onAbrir({ tipo: 'recordar', task: t });
    }
  };
  const soltar = (destino: Columna) => {
    const t = tasks.find((x) => x.id === arrastre);
    setArrastre('');
    setSobre('');
    if (!t) return;
    const origen = columnaDe(t);
    if (origen === destino) return;
    if (destino === 'curso') return pedirTomar(t);
    if (destino === 'espera') return origen === 'revisar' ? cambiar(`Devuelta a ${faltanDe(t)}`, [devolver(t)]) : onAbrir({ tipo: 'delegar', task: t });
    if (destino === 'revisar') return origen === 'espera' ? cambiar('Recibida. Falta revisarla', [recibir(t)]) : onAviso('Solo se revisa lo delegado. Usa «Hecha» para cerrarla.');
    cambiar('Devuelta a Por tomar', [reabrir(t)]);
  };

  const acciones = (t: PlanTask): ReactNode => {
    const boton = (label: string, fn: () => void, principal = false) => (
      <button type="button" className={`btn sm${principal ? ' dark' : ''}`} aria-label={`${label}: ${t.title}`} onClick={fn}>
        {label}
      </button>
    );
    const delegar = boton('Delegar', () => onAbrir({ tipo: 'delegar', task: t }));
    const dormir = boton('Dormir', () => onAbrir({ tipo: 'dormir', task: t }));
    switch (columnaDe(t)) {
      case 'tomar':
        return [<span key="1">{boton('Tomar', () => pedirTomar(t), true)}</span>, <span key="2">{delegar}</span>, <span key="3">{dormir}</span>];
      case 'curso':
        return [<span key="1">{boton('Hecha', () => cambiar('Hecha', [terminar(t)]), true)}</span>, <span key="2">{delegar}</span>, <span key="3">{dormir}</span>];
      case 'espera':
        return [t.total ? <span key="0">{boton('Avance', () => onAbrir({ tipo: 'avance', task: t }))}</span> : null, <span key="1">{boton('Recordar', () => void recordar(t))}</span>, <span key="2">{boton('Recibida', () => cambiar('Recibida. Falta revisarla', [recibir(t)]), true)}</span>];
      case 'revisar':
        return [<span key="1">{boton('Devolver', () => cambiar(`Devuelta a ${faltanDe(t)}`, [devolver(t)]))}</span>, <span key="2">{boton('Visto bueno', () => cambiar('Hecha', [terminar(t)]), true)}</span>];
      default:
        return null;
    }
  };

  const plazo = (t: PlanTask) =>
    t.date_end < week ? <span className="p-mal">Venció el {conDia(t.date_end)}</span> : t.date_end <= sun ? <span className="p-ojo">Vence {conDia(t.date_end)}</span> : <>Vence {conDia(t.date_end)}</>;

  const tarjeta = (t: PlanTask) => (
    <article key={t.id} className={`plan-card k-${t.kind}`} draggable={editable} onDragStart={(e) => (e.dataTransfer.setData('text/plain', t.id), setArrastre(t.id))} onDragEnd={() => (setArrastre(''), setSobre(''))}>
      <button type="button" className="plan-tit" onClick={() => onAbrir({ tipo: 'ficha', task: t })}>
        {t.title}
      </button>
      <small>
        {t.owner}
        {t.lane ? ` → ${faltanDe(t)}` : ''}
      </small>
      {t.total ? (
        <small>
          <b>
            Recibidas {t.count || 0} de {t.total}
          </b>
        </small>
      ) : null}
      <small>
        {t.lane === 'espera' ? <span className={t.ask_date <= sun ? 'p-ojo' : ''}>Preguntar {conDia(t.ask_date)} · </span> : null}
        {plazo(t)}
      </small>
      <small>{dimensionLabel(dimensionDe(t))}</small>
      {t.sleep_until && t.sleep_why && columnaDe(t) === 'tomar' ? <small>Esperaba: {t.sleep_why}</small> : null}
      {editable ? <div className="plan-acc">{acciones(t)}</div> : null}
    </article>
  );

  const contenido = (c: Columna): ReactNode => {
    if (c !== 'tomar') return b[c as 'curso' | 'espera' | 'revisar'].map(tarjeta);
    return [
      ...b.tomar.map((g) => (
        <div key={g.titulo}>
          <h4>
            {g.titulo} ({g.tareas.length})
          </h4>
          {g.tareas.map(tarjeta)}
        </div>
      )),
      b.conPlazo.length ? (
        <div key="plazo">
          <h4>Abiertas con más plazo ({b.conPlazo.length})</h4>
          <button type="button" className="btn sm" aria-expanded={conPlazo} onClick={() => setConPlazo((x) => !x)}>
            {conPlazo ? 'Ocultar' : 'Mostrar'}
          </button>
          {conPlazo ? <div className="plan-plazo">{b.conPlazo.map(tarjeta)}</div> : null}
        </div>
      ) : null,
    ].filter(Boolean);
  };
  const cuenta = (c: Columna) => (c === 'tomar' ? b.tomar.reduce((sum, g) => sum + g.tareas.length, 0) : b[c as 'curso' | 'espera' | 'revisar'].length);

  // Personas: el equipo principal con su carga; el resto, solo si tiene algo esta semana.
  const otros = [...new Set([...equipo.colab, ...equipo.groups, ...(owner ? [owner] : [])])]
    .filter((p) => !equipo.team.includes(p))
    .map((p) => ({ p, n: b.activas.filter((t) => t.owner === p || esperaA(t, p)).length }))
    .filter((x) => x.n || x.p === owner);

  const persona = (p: string, titulo: string, detalle: string, lleno = false) => (
    <button key={p || 'todos'} type="button" className={owner === p ? 'on' : ''} aria-pressed={owner === p} onClick={() => onOwner(p)}>
      {titulo}
      <small className={lleno ? 'p-ojo' : ''}>{detalle}</small>
    </button>
  );

  return (
    <>
      <div className="plan-semana">
        <button type="button" className="ibtn" aria-label="Semana anterior" disabled={i === 0} onClick={() => onWeek(weeks[i - 1]!)}>
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        <select aria-label="Semana" value={week} onChange={(e) => onWeek(e.target.value)}>
          {weeks.map((d) => (
            <option key={d} value={d}>
              {corta(d)} – {corta(addDays(d, 4))} · vencen {tasks.filter((t) => !t.trashed && t.status !== 'hecha' && t.date_end >= d && t.date_end <= addDays(d, 6)).length}
            </option>
          ))}
        </select>
        <button type="button" className="ibtn" aria-label="Semana siguiente" disabled={i === weeks.length - 1} onClick={() => onWeek(weeks[i + 1]!)}>
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <button type="button" className="btn" disabled={week === semanaActual} onClick={() => onWeek(semanaActual)}>
          Semana actual
        </button>
        {editable ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!nota.trim()) return;
              onAnotar(nota.trim());
              setNota('');
            }}
          >
            <input value={nota} maxLength={220} placeholder="Anotar algo para esta semana y presionar Enter" aria-label="Anotar algo para esta semana" onChange={(e) => setNota(e.target.value)} />
          </form>
        ) : null}
      </div>
      <div className="plan-personas" role="group" aria-label="Personas">
        {persona('', 'Todos los equipos', `${b.hechasSemana} ${b.hechasSemana === 1 ? 'hecha' : 'hechas'} con plazo esta semana`)}
        {equipo.team.map((p) => persona(p, p, `${enCurso(tasks, p)} de ${LIMITE} en curso`, enCurso(tasks, p) >= LIMITE))}
        {otros.map(({ p, n }) => persona(p, p, `${n} esta semana`))}
        {editable ? (
          <button type="button" onClick={() => onAbrir({ tipo: 'equipo' })}>
            Equipo…<small>Editar nombres</small>
          </button>
        ) : null}
      </div>
      <div className="plan-tablero">
        {COLUMNAS.map((c) => (
          <section
            key={c.id}
            aria-label={c.titulo}
            className={`plan-col${sobre === c.id ? ' sobre' : ''}`}
            onDragOver={(e) => {
              if (!arrastre) return;
              e.preventDefault();
              if (sobre !== c.id) setSobre(c.id);
            }}
            onDrop={(e) => (e.preventDefault(), soltar(c.id))}
          >
            <h3>
              {c.titulo}
              <span>{cuenta(c.id)}</span>
            </h3>
            <p>{c.ayuda}</p>
            {cuenta(c.id) || (c.id === 'tomar' && b.conPlazo.length) ? contenido(c.id) : <p className="plan-nada">{c.vacio}</p>}
          </section>
        ))}
      </div>
      <Plegable titulo="Dormidas" tareas={b.dormidas} detalle={(t) => `Vuelve ${conDia(t.sleep_until)}${t.sleep_why ? ` · ${t.sleep_why}` : ''}`} accion="Despertar" editable={editable} onAbrir={onAbrir} onAccion={(t) => cambiar('De vuelta en la semana', [reabrir(t)])} />
      <Plegable titulo="Hechas" tareas={b.hechas} detalle={(t) => `Plazo ${conDia(t.date_end)}`} accion="Reabrir" editable={editable} onAbrir={onAbrir} onAccion={(t) => cambiar('Reabierta', [reabrir(t)])} />
    </>
  );
}

function Plegable({ titulo, tareas, detalle, accion, editable, onAbrir, onAccion }: { titulo: string; tareas: PlanTask[]; detalle: (t: PlanTask) => string; accion: string; editable: boolean; onAbrir: (d: Dialogo) => void; onAccion: (t: PlanTask) => void }) {
  if (!tareas.length) return null;
  return (
    <details className="plan-mas">
      <summary>
        {titulo} ({tareas.length})
      </summary>
      {tareas.map((t) => (
        <div key={t.id} className="plan-fila">
          <div>
            <button type="button" className="plan-tit" onClick={() => onAbrir({ tipo: 'ficha', task: t })}>
              {t.title}
            </button>
            <small>
              {t.owner} · {detalle(t)}
            </small>
          </div>
          {editable ? (
            <button type="button" className="btn sm" aria-label={`${accion}: ${t.title}`} onClick={() => onAccion(t)}>
              {accion}
            </button>
          ) : null}
        </div>
      ))}
    </details>
  );
}
