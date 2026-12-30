/** Notas adhesivas personales: en «Mi día» y en el inicio del Libro. Solo las ve quien las escribe. */
import { Pin, Plus } from 'lucide-react';
import { useState } from 'react';
import { COLORES, opAdhesiva, opBorrar, ordenadas, porTraer, vencida } from '../lib/adhesivas';
import { formatDate, todayIso } from '../lib/dates';
import { canAny } from '../lib/nav';
import { newId, type Rec } from '../lib/sync';
import { str, useApp, useOnce, useTables } from './context';
import { Modal, TextArea, TextInput } from './kit';
import './adhesivas.css';

export function Adhesivas() {
  const { user, info, queue, sync, run, toast } = useApp();
  const usa = canAny(user, ['libro.view_fichas', 'libro.course_events', 'libro.create_events', 'libro.attendance_edit']);
  const t = useTables(['teacher_records'], { enabled: usa });
  const [abierta, setAbierta] = useState<Rec | 'nueva' | null>(null);
  const [hechas, setHechas] = useState(false);
  const [busy, once] = useOnce();
  if (!usa) return null;
  const hoy = todayIso();
  const lista = ordenadas(t.data.teacher_records ?? [], user.id);
  const visibles = lista.filter((r) => hechas || r.hecha !== true);
  const previo = info.activeYear - 1;
  const conPrevio = (info.archivedYears ?? []).includes(previo) && previo >= 2026;
  const traer = () =>
    void once(async () => {
      await run(async () => {
        await sync.sync(['teacher_records'], { year: previo });
        const ops = porTraer(sync.select('teacher_records', previo), sync.select('teacher_records'), user.id);
        if (ops.length) await sync.mutate(ops);
        toast(ops.length ? `${ops.length} notas traídas de ${previo}.` : `No quedaron notas pendientes de ${previo}.`, 'ok');
      });
    });
  return (
    <section className="card adh" aria-label="Mis notas adhesivas">
      <div className="adh-top">
        <h3>
          <Pin size={15} aria-hidden="true" /> Mis recordatorios
        </h3>
        <button type="button" className="adh-mas" onClick={() => setAbierta('nueva')}>
          <Plus size={14} aria-hidden="true" /> Nota
        </button>
      </div>
      {visibles.length === 0 ? <p className="muted small">Sin recordatorios. Solo usted ve lo que anote aquí.</p> : null}
      <ul className="adh-lista">
        {visibles.map((r) => (
          <li key={r.id} className={`adh-nota ${str(r.color) || 'amarillo'} ${r.hecha === true ? 'hecha' : ''}`}>
            <input
              type="checkbox"
              checked={r.hecha === true}
              aria-label={`Marcar como hecha: ${str(r.texto).slice(0, 60)}`}
              onChange={(e) => void queue([opAdhesiva(r.id, { texto: str(r.texto), color: str(r.color), vence: str(r.vence), hecha: e.target.checked }, user.id, r)])}
            />
            <button type="button" onClick={() => setAbierta(r)}>
              {str(r.texto)}
              {r.vence ? <small className={vencida(r, hoy) ? 'tarde' : ''}>{r.vence === hoy ? 'Hoy' : formatDate(r.vence)}</small> : null}
            </button>
          </li>
        ))}
      </ul>
      <div className="adh-pie">
        {lista.some((r) => r.hecha === true) ? (
          <button type="button" className="link small" onClick={() => setHechas(!hechas)}>
            {hechas ? 'Ocultar hechas' : 'Ver hechas'}
          </button>
        ) : null}
        {conPrevio ? (
          <button type="button" className="link small" disabled={busy} onClick={traer}>
            Traer pendientes de {previo}
          </button>
        ) : null}
      </div>
      {abierta ? <Editor key={abierta === 'nueva' ? 'n' : abierta.id} rec={abierta === 'nueva' ? undefined : abierta} onClose={() => setAbierta(null)} /> : null}
    </section>
  );
}

function Editor({ rec, onClose }: { rec: Rec | undefined; onClose: () => void }) {
  const { user, commit } = useApp();
  const [texto, setTexto] = useState(str(rec?.texto));
  const [color, setColor] = useState(str(rec?.color) || 'amarillo');
  const [vence, setVence] = useState(str(rec?.vence));
  return (
    <Modal title={rec ? 'Editar recordatorio' : 'Nuevo recordatorio'} onClose={onClose}>
      <div className="form">
        <TextArea label="Texto" rows={4} value={texto} onChange={(v) => setTexto(v.slice(0, 2000))} />
        <TextInput label="Para el día (opcional)" type="date" value={vence} onChange={setVence} />
        <div className="adh-colores" role="group" aria-label="Color">
          {COLORES.map((c) => (
            <button key={c.id} type="button" className={`adh-color ${c.id}`} aria-label={c.label} aria-pressed={color === c.id} onClick={() => setColor(c.id)} />
          ))}
        </div>
        <div className="row end">
          {rec ? (
            <button className="ghost danger" onClick={() => (commit([opBorrar(rec)], 'Recordatorio eliminado.'), onClose())}>
              Eliminar
            </button>
          ) : null}
          <button disabled={!texto.trim()} onClick={() => (commit([opAdhesiva(rec?.id ?? newId('trc_'), { texto, color, vence, hecha: rec?.hecha === true }, user.id, rec)]), onClose())}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
