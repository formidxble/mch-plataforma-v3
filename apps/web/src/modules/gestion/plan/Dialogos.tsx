/** Diálogos cortos del tablero: tomar, delegar, dormir, avance, recordatorio, equipo y guía. */
import { useState, type FormEvent, type ReactNode } from 'react';
import { addDays } from '../../../lib/dates';
import { alTope, anotarEntregas, conDia, entregasDe, faltanDe, delegar, dormir, enCurso, type Equipo, EQUIPO_PARTES, fechaPreguntar, FUENTES, LIMITE, opcionesDormir, otrosEquipos, type PlanTask, recordatorio, sugerido, tomar } from '../../../lib/planUtp';
import { useApp } from '../../../ui/context';
import { Modal } from '../../../ui/kit';
import { Fld, ModalFoot } from '../ActForm';
import type { Cambiar } from './Plan';

interface Base {
  task: PlanTask;
  cambiar: Cambiar;
  onClose: () => void;
}

/** Formulario en modal: Enter guarda y el pie lleva «Cancelar» y la acción principal. */
function Dialogo({ title, ok, onOk, onClose, children }: { title: string; ok?: string; onOk?: () => void; onClose: () => void; children: ReactNode }) {
  return (
    <Modal title={title} onClose={onClose}>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onOk?.();
        }}
      >
        <div className="tf-form">{children}</div>
        <ModalFoot>
          <button type="button" className="btn" onClick={onClose}>
            {ok ? 'Cancelar' : 'Cerrar'}
          </button>
          {ok ? <button className="btn dark">{ok}</button> : null}
        </ModalFoot>
      </form>
    </Modal>
  );
}

const Grupo = ({ label, items, disabled }: { label: string; items: string[]; disabled?: string }) =>
  items.length ? (
    <optgroup label={label}>
      {items.map((p) => (
        <option key={p} value={p} disabled={p === disabled}>
          {p}
        </option>
      ))}
    </optgroup>
  ) : null;

export function Tomar({ task, tasks, equipo, cambiar, onClose }: Base & { tasks: PlanTask[]; equipo: Equipo }) {
  const elegir = (p: string) => {
    onClose();
    cambiar(`En curso: ${p}`, [tomar(task, p)]);
  };
  return (
    <Dialogo title="¿Quién la toma?" onClose={onClose}>
      <p className="note-box">{task.title}</p>
      <div className="tf-fld plan-opciones">
        {equipo.team.map((p) => (
          <button key={p} type="button" className="btn" disabled={alTope(tasks, equipo, p)} onClick={() => elegir(p)}>
            <span>{p}</span>
            <small>
              {enCurso(tasks, p)} de {LIMITE} en curso
            </small>
          </button>
        ))}
      </div>
      <Fld label="O asignar a">
        {(id) => (
          <select id={id} value="" onChange={(e) => elegir(e.target.value)}>
            <option value="">Elegir…</option>
            <Grupo label="Colaboradores" items={equipo.colab} />
            <Grupo label="Grupos" items={equipo.groups} />
          </select>
        )}
      </Fld>
    </Dialogo>
  );
}

const OTRA = '*';

export function Delegar({ task, tasks, equipo, week, cambiar, onClose }: Base & { tasks: PlanTask[]; equipo: Equipo; week: string }) {
  const otros = otrosEquipos(tasks, equipo);
  const destinos = [...equipo.team, ...equipo.colab, ...equipo.groups, ...otros];
  const [owner, setOwner] = useState(equipo.team.includes(task.owner) ? task.owner : equipo.team[0]!);
  const primero = (o: string) => destinos.find((p) => p !== o) ?? OTRA;
  const [to, setTo] = useState(() => {
    const p = sugerido(task, equipo);
    return p && p !== owner && destinos.includes(p) ? p : primero(owner);
  });
  const [otra, setOtra] = useState('');
  /** Más personas: cada una queda con su propia entrega. */
  const [mas, setMas] = useState<string[]>([]);
  const [total, setTotal] = useState('');
  const [expected, setExpected] = useState(task.expected || task.product);
  const [ask, setAsk] = useState(() => fechaPreguntar(task, week));
  const primera = (to === OTRA ? otra.trim() : to).replace(/;/g, ',');
  const varias = [...new Set([primera, ...mas].filter((x) => x && x !== owner))];
  const largo = varias.join('; ').length > 170;
  const grupo = equipo.groups.includes(to) && varias.length < 2;
  const ok = () => {
    const quien = to === OTRA ? otra.trim() : to;
    if (!quien) return;
    onClose();
    if (varias.length > 1) {
      const d = delegar(task, { owner, to: quien, ask, expected: expected.trim(), total: '' });
      return cambiar(`${varias.length} entregas. Preguntar ${conDia(ask)}`, [anotarEntregas(d, varias.map((persona) => ({ persona, lista: false })))]);
    }
    cambiar(`Delegada a ${quien}. Preguntar ${conDia(ask)}`, [delegar(task, { owner, to: quien, ask, expected: expected.trim(), total: grupo && Number(total) ? Number(total) : '' })]);
  };
  return (
    <Dialogo title="Delegar" ok="Delegar" onOk={ok} onClose={onClose}>
      <p className="note-box">{task.title}</p>
      <Fld label="Quién responde en UTP" w="half">
        {(id) => (
          <select
            id={id}
            value={owner}
            onChange={(e) => {
              setOwner(e.target.value);
              if (to === e.target.value) setTo(primero(e.target.value));
            }}
          >
            {equipo.team.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        )}
      </Fld>
      <Fld label="A quién se delega" w="half">
        {(id) => (
          <select id={id} value={to} onChange={(e) => setTo(e.target.value)}>
            <Grupo label="Equipo principal" items={equipo.team} disabled={owner} />
            <Grupo label="Colaboradores" items={equipo.colab} />
            <Grupo label="Grupos" items={equipo.groups} />
            <Grupo label="Otros equipos" items={otros} />
            <option value={OTRA}>Otra persona…</option>
          </select>
        )}
      </Fld>
      {to === OTRA ? <Fld label="Nombre o cargo">{(id) => <input id={id} required maxLength={200} value={otra} onChange={(e) => setOtra(e.target.value)} />}</Fld> : null}
      <Fld label="Sumar a otra persona (opcional)" hint={largo ? 'Son muchas para una tarea: use un grupo o divida la tarea.' : undefined}>
        {(id) => (
          <select id={id} value="" disabled={largo} onChange={(e) => e.target.value && setMas((l) => [...l, e.target.value])}>
            <option value="">— Elegir —</option>
            {destinos.filter((p) => p !== owner && !varias.includes(p)).map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        )}
      </Fld>
      {grupo ? (
        <Fld label="Entregas esperadas (opcional)" hint="Para contar cuántas faltan.">
          {(id) => <input id={id} type="number" min={1} max={999} value={total} placeholder="Ej.: 24" onChange={(e) => setTotal(e.target.value)} />}
        </Fld>
      ) : null}
      <Fld label="Qué se espera recibir">{(id) => <textarea id={id} rows={2} maxLength={4000} value={expected} onChange={(e) => setExpected(e.target.value)} />}</Fld>
      <Fld label="Preguntar el">{(id) => <input id={id} type="date" required value={ask} onChange={(e) => setAsk(e.target.value)} />}</Fld>
      <div className="note-box plan-previa" role="status">
        <b>
          {varias.length > 1 ? `${varias.length} entregas` : 'Una entrega'} · plazo {conDia(task.date_end)}
        </b>
        <ul>
          {varias.map((p) => (
            <li key={p}>
              {p}
              {mas.includes(p) ? (
                <button type="button" className="lnk" aria-label={`Quitar a ${p}`} onClick={() => setMas((l) => l.filter((x) => x !== p))}>
                  Quitar
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        <span>
          Responde {owner}, que pregunta {ask ? conDia(ask) : 'en la fecha que elija'}.
        </span>
      </div>
    </Dialogo>
  );
}

export function Dormir({ task, week, cambiar, onClose }: Base & { week: string }) {
  const [hasta, setHasta] = useState('');
  const [why, setWhy] = useState('');
  const min = addDays(week, 7);
  const puede = task.date_end >= min;
  const listo = (d: string) => {
    onClose();
    cambiar(`Dormida hasta el ${conDia(d)}`, [dormir(task, d, why.trim())]);
  };
  return (
    <Dialogo title="Dormir hasta…" {...(puede ? { ok: 'Dormir', onOk: () => listo(hasta) } : {})} onClose={onClose}>
      <p className="note-box">
        {task.title}
        <br />
        {puede ? `Vence ${conDia(task.date_end)}. No puede dormir más allá de ese día.` : `Vence ${conDia(task.date_end)}, antes de la próxima semana. Delégala o cambia el plazo en su ficha.`}
      </p>
      {puede ? (
        <>
          <Fld label="¿Qué se está esperando? (opcional)">{(id) => <input id={id} maxLength={1000} value={why} onChange={(e) => setWhy(e.target.value)} />}</Fld>
          <div className="tf-fld plan-opciones">
            {opcionesDormir(week, task.anio).map((o) => (
              <button key={o.date} type="button" className="btn" disabled={o.date > task.date_end} onClick={() => listo(o.date)}>
                <span>{o.label}</span>
                <small>{conDia(o.date)}</small>
              </button>
            ))}
          </div>
          <Fld label="Otra fecha">{(id) => <input id={id} type="date" required min={min} max={task.date_end} value={hasta} onChange={(e) => setHasta(e.target.value)} />}</Fld>
        </>
      ) : null}
    </Dialogo>
  );
}

export function Avance(p: Base) {
  return entregasDe(p.task).length > 1 ? <AvancePersonas {...p} /> : <AvanceNumero {...p} />;
}

/** Quién entregó, persona por persona. */
function AvancePersonas({ task, cambiar, onClose }: Base) {
  const [l, setL] = useState(() => entregasDe(task));
  const faltan = l.filter((x) => !x.lista).length;
  return (
    <Dialogo
      title="Avance de la entrega"
      ok="Guardar"
      onOk={() => {
        onClose();
        cambiar(faltan ? `Faltan ${faltan}` : 'Llegaron todas. Marca «Recibida» para revisarlas', [anotarEntregas(task, l)]);
      }}
      onClose={onClose}
    >
      <p className="note-box">{task.title}</p>
      <fieldset className="tf-fld plan-entregas">
        <legend>
          Recibidas {l.length - faltan} de {l.length}
        </legend>
        {l.map((x, i) => (
          <label key={x.persona}>
            <input type="checkbox" checked={x.lista} onChange={(e) => setL((y) => y.map((z, j) => (j === i ? { ...z, lista: e.target.checked } : z)))} /> {x.persona}
          </label>
        ))}
      </fieldset>
    </Dialogo>
  );
}

function AvanceNumero({ task, cambiar, onClose }: Base) {
  const total = Number(task.total);
  const [n, setN] = useState(String(task.count || 0));
  const ok = () => {
    const v = Number(n);
    onClose();
    cambiar(v === total ? 'Llegaron todas. Marca «Recibida» para revisarlas' : `Faltan ${total - v}`, [{ ...task, count: v }]);
  };
  return (
    <Dialogo title="Avance de la entrega" ok="Guardar" onOk={ok} onClose={onClose}>
      <p className="note-box">
        {task.title} · {task.delegate_to}
      </p>
      <Fld label={`Recibidas de ${total}`}>{(id) => <input id={id} type="number" autoFocus required min={0} max={total} step={1} value={n} onChange={(e) => setN(e.target.value)} />}</Fld>
    </Dialogo>
  );
}

export function Recordar({ task, onClose }: { task: PlanTask; onClose: () => void }) {
  return (
    <Dialogo title={`Recordatorio para ${faltanDe(task)}`} onClose={onClose}>
      <Fld label="Copia este texto">{(id) => <textarea id={id} rows={5} readOnly value={recordatorio(task)} onFocus={(e) => e.target.select()} />}</Fld>
    </Dialogo>
  );
}

export function EditarEquipo({ equipo, onGuardar, onClose }: { equipo: Equipo; onGuardar: (e: Equipo) => void; onClose: () => void }) {
  const { toast } = useApp();
  const [f, setF] = useState(() => Object.fromEntries(EQUIPO_PARTES.map(([k]) => [k, equipo[k].join('\n')])) as Record<keyof Equipo, string>);
  const ok = () => {
    const e = Object.fromEntries(EQUIPO_PARTES.map(([k]) => [k, [...new Set(f[k].split('\n').map((x) => x.trim()).filter(Boolean))]])) as unknown as Equipo;
    if (!e.team.length) return toast('El equipo principal no puede quedar vacío', 'error');
    if (EQUIPO_PARTES.some(([k]) => e[k].length > 100 || e[k].some((x) => x.length > 200))) return toast('Hasta 100 nombres por lista, de 200 letras cada uno', 'error');
    onGuardar(e);
  };
  return (
    <Dialogo title="Equipo" ok="Guardar equipo" onOk={ok} onClose={onClose}>
      <p className="note-box">Un nombre o cargo por línea. Si cambias uno, sus tareas pasan al nombre de la misma línea.</p>
      {EQUIPO_PARTES.map(([k, label]) => (
        <Fld key={k} label={label}>
          {(id) => <textarea id={id} rows={Math.min(10, equipo[k].length + 1)} value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} />}
        </Fld>
      ))}
    </Dialogo>
  );
}

export function Guia({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Cómo usar el plan" onClose={onClose} wide>
      <div className="plan-guia">
        <h3>Semana a semana</h3>
        <ul>
          <li>
            <b>Por tomar</b> muestra lo que vence, parte o vuelve esa semana. Lo que tiene más plazo queda al final, plegado.
          </li>
          <li>
            <b>Tomar</b> asigna a una persona. Cada integrante del equipo principal puede tener hasta {LIMITE} tareas en curso.
          </li>
          <li>
            <b>Delegar</b> mantiene a alguien del equipo como responsable y fija cuándo preguntar. Al recibir la entrega pasa a «Por revisar».
          </li>
          <li>
            <b>Dormir</b> oculta la tarea hasta la semana elegida, sin cambiar su plazo.
          </li>
          <li>Lo que no se cerró aparece como «Pendiente de semanas anteriores» en la semana actual.</li>
          <li>
            En <b>Equipo</b> se escriben los nombres o cargos. Si delegas a un grupo, como Profesores, puedes contar cuántas entregas faltan.
          </li>
        </ul>
        <h3>Vista anual</h3>
        <ul>
          <li>
            Cada acción pertenece a una <b>dimensión del PME</b>. Parte con la de su proyecto y se cambia en la ficha, o en varias a la vez marcándolas en la Gantt.
          </li>
          <li>Ordena las acciones por grupo de trabajo o por dimensión del PME. Presiona el nombre de un área para contraerla, o «Contraer todo» para ver solo los totales.</li>
          <li>Cada fila es una acción del año con todas sus fechas. Ábrela para ver cada una; «+ Fecha» agrega otra.</li>
          <li>Presiona un mes para abrir su primera semana en el tablero, o un día si elegiste un mes.</li>
          <li>Lo que se quita queda en la Papelera y se puede restaurar.</li>
          <li>Una fecha «Propuesta» es orientativa. Para marcarla «Validada», anota en Observaciones el oficio o acuerdo que la respalda.</li>
        </ul>
        <p className="muted">Los cambios se guardan para todo el equipo. Este plan reúne toda la planeación, también la del PME.</p>
        <h3>Fuentes</h3>
        <dl>
          {FUENTES.map((f) => (
            <div key={f.id}>
              <dt>{f.id}</dt>
              <dd>
                {f.url ? (
                  <a href={f.url} target="_blank" rel="noopener noreferrer">
                    {f.texto}
                  </a>
                ) : (
                  f.texto
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Modal>
  );
}
