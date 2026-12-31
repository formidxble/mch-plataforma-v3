/** Ficha de una tarea del plan. `codigos` limita los que se pueden elegir (Plan de Gestión de la Convivencia). */
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { CHECKS, CODIGOS, codigoLabel, conDimension, DIMENSIONES, dimensionDe, entregasDe, errorDeFicha, FUENTES, KINDS, type Kind, ordenar, type PlanTask, PROYECTOS, STATUSES } from '../../../lib/planUtp';
import { useApp } from '../../../ui/context';
import { Modal } from '../../../ui/kit';
import { Fld, ModalFoot, Seg } from '../ActForm';

export function Ficha({ task, personas, editable, codigos, onGuardar, onQuitar, onClose }: { task: PlanTask; personas: string[]; editable: boolean; codigos?: string[]; onGuardar: (t: PlanTask) => void; onQuitar: (t: PlanTask) => void; onClose: () => void }) {
  const { toast } = useApp();
  const [t, setT] = useState(task);
  const nueva = !task.id;
  const set = (k: keyof PlanTask) => (e: { target: { value: string } }) => setT((x) => ({ ...x, [k]: e.target.value }));
  const guardar = () => {
    const error = errorDeFicha(t, nueva ? null : task);
    if (error) return toast(error, 'error');
    onGuardar(ordenar({ ...t, evidencias: t.evidencias.map((e) => ({ titulo: e.titulo.trim(), url: e.url.trim() })) }));
  };
  const opciones = (list: { value: string; label: string }[]) =>
    list.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ));
  return (
    <Modal title={nueva ? 'Nueva tarea' : 'Ficha de tarea'} onClose={onClose}>
      <fieldset className="tf-form plan-ficha" disabled={!editable}>
        <Fld label="Reunión, actividad o entrega">{(id) => <input id={id} autoFocus={nueva} maxLength={220} value={t.title} onChange={set('title')} />}</Fld>
        <Fld label="Código de trabajo" w="half" {...(t.drive_ref ? { hint: `Referencia Drive: ${t.drive_ref}` } : {})}>
          {(id) => (
            <select id={id} value={t.codigo} onChange={set('codigo')}>
              {opciones(CODIGOS.filter((c) => !codigos || codigos.includes(c.id)).map((c) => ({ value: c.id, label: codigoLabel(c.id) })))}
            </select>
          )}
        </Fld>
        <Fld label="Acción anual" w="half" hint="Agrupa las fechas que se repiten.">
          {(id) => <input id={id} maxLength={300} value={t.action} placeholder="Vacío para usar el título" onChange={set('action')} />}
        </Fld>
        <Fld label="Proyecto" w="half">
          {(id) => (
            <select id={id} value={t.project} onChange={set('project')}>
              {opciones(PROYECTOS.map((p) => ({ value: p.id, label: p.nombre })))}
            </select>
          )}
        </Fld>
        <Fld label="Dimensión PME" w="half" hint="Vale para todas las fechas de la acción.">
          {(id) => (
            <select id={id} value={dimensionDe(t)} onChange={(e) => setT((x) => conDimension(x, e.target.value))}>
              {opciones(DIMENSIONES.map((d) => ({ value: d.id, label: d.nombre })))}
            </select>
          )}
        </Fld>
        <Fld label="Tipo" w="half">
          {(id) => (
            <select id={id} value={t.kind} onChange={(e) => setT((x) => ({ ...x, kind: e.target.value as Kind }))}>
              {opciones(KINDS)}
            </select>
          )}
        </Fld>
        <Fld label="Inicio" w="half">
          {(id) => <input id={id} type="date" min={`${t.anio}-01-01`} max={`${t.anio}-12-31`} value={t.date_start} onChange={set('date_start')} />}
        </Fld>
        <Fld label="Fin o entrega" w="half" hint="La misma fecha que el inicio la deja como hito.">
          {(id) => <input id={id} type="date" min={`${t.anio}-01-01`} max={`${t.anio}-12-31`} value={t.date_end} onChange={set('date_end')} />}
        </Fld>
        <Fld label="Responsable">
          {(id) => (
            <>
              <input id={id} maxLength={200} list={`${id}-p`} value={t.owner} onChange={set('owner')} />
              <datalist id={`${id}-p`}>
                {personas.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </>
          )}
        </Fld>
        <Seg label="Estado" value={t.status} options={STATUSES} onChange={(status) => setT((x) => ({ ...x, status }))} />
        {t.lane ? (
          <p className="note-box">
            {t.lane === 'espera' ? `Delegada a ${entregasDe(t).map((x) => `${x.persona}${x.lista ? ' (entregó)' : ''}`).join(', ')}.` : `Recibida de ${entregasDe(t).map((x) => x.persona).join(', ')}, por revisar.`}
            {t.expected ? ` Se espera: ${t.expected}` : ''}
          </p>
        ) : null}
        <Fld label="Fuente" w="half">
          {(id) => (
            <select id={id} value={t.source} onChange={set('source')}>
              {opciones(FUENTES.map((x) => ({ value: x.id, label: `${x.id} · ${x.texto}`.slice(0, 90) })))}
            </select>
          )}
        </Fld>
        <Fld label="Validación de fecha" w="half">
          {(id) => (
            <select id={id} value={t.check} onChange={set('check')}>
              {/* «Fin normativo» no se elige a mano: lo trae la tarea que tiene un vencimiento legal. */}
              {opciones(CHECKS.filter((c) => c.value !== 'normativo' || task.check === 'normativo'))}
            </select>
          )}
        </Fld>
        <Fld label="Producto, respaldo y destinatario">{(id) => <textarea id={id} rows={3} maxLength={4000} value={t.product} onChange={set('product')} />}</Fld>
        <div className="tf-fld">
          <span className="tf-l">Evidencias</span>
          {t.evidencias.map((e, i) => {
            const cambia = (p: Partial<typeof e>) => setT((x) => ({ ...x, evidencias: x.evidencias.map((y, j) => (j === i ? { ...y, ...p } : y)) }));
            return (
              <div key={i} className="plan-evid-fila">
                <input aria-label={`Nombre de la evidencia ${i + 1}`} placeholder="Ej.: Acta de la sesión" maxLength={200} value={e.titulo} onChange={(x) => cambia({ titulo: x.target.value })} />
                <input aria-label={`Enlace de la evidencia ${i + 1}`} placeholder="https://…" maxLength={1000} value={e.url} onChange={(x) => cambia({ url: x.target.value })} />
                <button type="button" className="btn sm" aria-label={`Quitar evidencia ${i + 1}`} onClick={() => setT((x) => ({ ...x, evidencias: x.evidencias.filter((_, j) => j !== i) }))}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
            );
          })}
          {t.evidencias.length < 20 ? (
            <button type="button" className="btn sm" onClick={() => setT((x) => ({ ...x, evidencias: [...x.evidencias, { titulo: '', url: '' }] }))}>
              <Plus size={14} aria-hidden="true" /> Agregar enlace
            </button>
          ) : null}
          <small className="tf-hint">Acta, lista o fotos guardadas en Drive.</small>
        </div>
        <Fld label="Observaciones u oficio de respaldo">{(id) => <textarea id={id} rows={2} maxLength={4000} value={t.note} placeholder="Evita incluir datos personales." onChange={set('note')} />}</Fld>
      </fieldset>
      <ModalFoot
        left={
          editable && !nueva ? (
            <button className={`btn${task.trashed ? '' : ' danger'}`} onClick={() => onQuitar(task)}>
              {task.trashed ? 'Restaurar' : 'Quitar'}
            </button>
          ) : null
        }
      >
        {editable ? (
          <button className="btn dark" onClick={guardar}>
            Guardar
          </button>
        ) : (
          <button className="btn" onClick={onClose}>
            Cerrar
          </button>
        )}
      </ModalFoot>
    </Modal>
  );
}
