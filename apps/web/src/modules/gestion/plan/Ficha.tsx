/** Ficha de una tarea del plan. */
import { useState } from 'react';
import { CHECKS, CODIGOS, codigoLabel, conDimension, DIMENSIONES, dimensionDe, errorDeFicha, FUENTES, KINDS, type Kind, ordenar, type PlanTask, PROYECTOS, STATUSES } from '../../../lib/planUtp';
import { useApp } from '../../../ui/context';
import { Modal } from '../../../ui/kit';
import { Fld, ModalFoot, Seg } from '../ActForm';

export function Ficha({ task, personas, editable, onGuardar, onQuitar, onClose }: { task: PlanTask; personas: string[]; editable: boolean; onGuardar: (t: PlanTask) => void; onQuitar: (t: PlanTask) => void; onClose: () => void }) {
  const { toast } = useApp();
  const [t, setT] = useState(task);
  const nueva = !task.id;
  const set = (k: keyof PlanTask) => (e: { target: { value: string } }) => setT((x) => ({ ...x, [k]: e.target.value }));
  const guardar = () => {
    const error = errorDeFicha(t, nueva ? null : task);
    if (error) return toast(error, 'error');
    onGuardar(ordenar(t));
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
              {opciones(CODIGOS.map((c) => ({ value: c.id, label: codigoLabel(c.id) })))}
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
            {t.lane === 'espera' ? `Delegada a ${t.delegate_to}.` : `Recibida de ${t.delegate_to}, por revisar.`}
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
