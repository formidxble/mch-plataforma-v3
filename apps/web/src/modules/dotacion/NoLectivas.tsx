/** Actividades no lectivas fijas del año (consejo, reuniones, colaborativo PIE, atención de apoderados). */
import { CalendarClock, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { ACTIVIDAD_TIPOS, actividadAplica, actividadTipoLabel, DIAS, destinoLabel, diasLabel, normalizeActividadTipo, type Actividad, type ActividadTipo } from '../../lib/horarioDocente';
import { shortId } from '../../lib/mantenimiento';
import { str } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { MantPage } from './parts';
import { useStaffing, type Staffing } from './useStaffing';

export function NoLectivas() {
  const s = useStaffing();
  const [edit, setEdit] = useState<Actividad | 'new' | null>(null);
  const [modelo, setModelo] = useState<Actividad | null>(null);
  const cuantos = (a: Pick<Actividad, 'destino' | 'docentes'>) => s.teachers.filter((t) => actividadAplica(a, t)).length;
  const remove = (a: Actividad) => {
    if (!window.confirm(`¿Quitar «${a.titulo}» del horario de los docentes?`)) return;
    void s.saveConfigFields(() => ({ actividades: s.actividades.filter((x) => x.id !== a.id) }), 'Actividad quitada.');
  };
  return (
    <MantPage
      title="Actividades no lectivas"
      lede="Consejo de profesores, reuniones de departamento o ciclo, trabajo colaborativo PIE, atención de apoderados... Aparecen en el horario de cada docente y el generador no ubica clases encima."
      actions={
        <button className="m-btn m-btn--primary" onClick={() => setEdit('new')}>
          <Plus size={16} aria-hidden="true" /> Nueva actividad
        </button>
      }
    >
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <section className="m-panel">
        {s.actividades.length ? (
          <div className="m-table-wrap">
            <table className="m-table">
              <thead>
                <tr>
                  <th>Actividad</th>
                  <th>Tipo</th>
                  <th>Días</th>
                  <th>Horario</th>
                  <th>Participan</th>
                  <th aria-label="Acciones" />
                </tr>
              </thead>
              <tbody>
                {s.actividades.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>{a.titulo}</strong>
                    </td>
                    <td>{actividadTipoLabel(a.tipo)}</td>
                    <td>{diasLabel(a.dias)}</td>
                    <td className="t-nowrap">
                      {a.ini}–{a.fin}
                    </td>
                    <td>
                      {destinoLabel(a)}
                      {a.destino === 'lista' ? null : <span className="small muted"> · {cuantos(a)}</span>}
                    </td>
                    <td className="t-actions">
                      <button className="m-icon-btn m-icon-btn--plain" aria-label={`Usar ${a.titulo} como modelo`} title="Usar como modelo" onClick={() => setModelo(a)}>
                        <Copy size={15} aria-hidden="true" />
                      </button>
                      <button className="m-icon-btn m-icon-btn--plain" aria-label={`Editar ${a.titulo}`} onClick={() => setEdit(a)}>
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                      <button className="m-icon-btn" aria-label={`Quitar ${a.titulo}`} onClick={() => remove(a)}>
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="m-blank">
            <CalendarClock size={28} aria-hidden="true" />
            <p>Todavía no hay actividades. Agregue, por ejemplo, el consejo de profesores.</p>
          </div>
        )}
      </section>
      {edit ? <ActividadEditor s={s} record={edit === 'new' ? null : edit} onClose={() => setEdit(null)} /> : null}
      {modelo ? <ActividadEditor s={s} record={null} modelo={modelo} onClose={() => setModelo(null)} /> : null}
    </MantPage>
  );
}

type Destino = 'todos' | 'depto' | 'ciclo' | 'lista';

/** `modelo`: actividad de la que se parte; se guarda como otra y la original no cambia. */
function ActividadEditor({ s, record, modelo, onClose }: { s: Staffing; record: Actividad | null; modelo?: Actividad; onClose: () => void }) {
  const base = record ?? modelo;
  const [kind0, ...rest] = (base?.destino ?? 'todos').split(':');
  const [f, setF] = useState({
    titulo: base?.titulo ?? '',
    tipo: (base ? normalizeActividadTipo(base.tipo) : 'consejo') as ActividadTipo,
    dias: base?.dias ?? [],
    ini: base?.ini ?? '',
    fin: base?.fin ?? '',
    destino: (kind0 as Destino) || 'todos',
    valor: rest.join(':'),
    docentes: base?.docentes ?? [],
  });
  const deptos = [...new Set(s.teachers.map((t) => str(t.depto).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const ciclos = [...new Set([...s.teachers.map((t) => str(t.ciclo).trim()), ...s.plan.cursos.map((c) => c.ciclo)].filter(Boolean))];
  const timeOk = /^\d{2}:\d{2}$/.test(f.ini) && /^\d{2}:\d{2}$/.test(f.fin) && f.fin > f.ini;
  const destinoOk = f.destino === 'todos' || (f.destino === 'lista' ? f.docentes.length > 0 : !!f.valor);
  const destino = f.destino === 'todos' || f.destino === 'lista' ? f.destino : `${f.destino}:${f.valor}`;
  const integrantes = destinoOk ? s.teachers.filter((t) => actividadAplica({ destino, docentes: f.docentes }, t)).map((t) => str(t.nombre)).sort((a, b) => a.localeCompare(b, 'es')) : [];
  const repetida = s.actividades.some((a) => a.id !== record?.id && a.titulo.trim() === f.titulo.trim() && a.ini === f.ini && a.fin === f.fin && a.destino === destino && a.dias.join() === f.dias.join() && a.docentes.join() === (f.destino === 'lista' ? f.docentes : []).join());
  const ok = f.titulo.trim() && f.dias.length && timeOk && destinoOk && !repetida;
  const toggleDia = (d: number, on: boolean) => setF((x) => ({ ...x, dias: on ? [...new Set([...x.dias, d])].sort() : x.dias.filter((y) => y !== d) }));
  const save = async () => {
    const data: Actividad = {
      id: record?.id ?? shortId('a', s.actividades.map((a) => a.id)),
      titulo: f.titulo.trim(),
      tipo: f.tipo,
      dias: f.dias,
      ini: f.ini,
      fin: f.fin,
      destino,
      docentes: f.destino === 'lista' ? f.docentes : [],
    };
    const next = record ? s.actividades.map((a) => (a.id === record.id ? data : a)) : [...s.actividades, data];
    if (await s.saveConfigFields(() => ({ actividades: next }), record ? 'Actividad guardada.' : 'Actividad agregada.')) onClose();
  };
  return (
    <Modal title={record ? 'Editar actividad' : modelo ? `Nueva actividad a partir de «${modelo.titulo}»` : 'Nueva actividad'} onClose={onClose} wide>
      <div className="form">
        <div className="row wrap">
          <div className="field">
            <label htmlFor="act-titulo">Nombre</label>
            <input id="act-titulo" value={f.titulo} placeholder="Consejo de profesores" onChange={(e) => setF((x) => ({ ...x, titulo: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor="act-tipo">Tipo</label>
            <select id="act-tipo" value={f.tipo} onChange={(e) => setF((x) => ({ ...x, tipo: e.target.value as ActividadTipo }))}>
              {ACTIVIDAD_TIPOS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <fieldset className="chips">
          <legend>Días</legend>
          {DIAS.map((d, i) => (
            <label key={d} className="check">
              <input type="checkbox" checked={f.dias.includes(i)} onChange={(e) => toggleDia(i, e.target.checked)} /> {d}
            </label>
          ))}
        </fieldset>
        <div className="row wrap">
          <div className="field">
            <label htmlFor="act-ini">Desde</label>
            <input id="act-ini" type="time" value={f.ini} onChange={(e) => setF((x) => ({ ...x, ini: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor="act-fin">Hasta</label>
            <input id="act-fin" type="time" value={f.fin} onChange={(e) => setF((x) => ({ ...x, fin: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor="act-destino">Participan</label>
            <select id="act-destino" value={f.destino} onChange={(e) => setF((x) => ({ ...x, destino: e.target.value as Destino, valor: '' }))}>
              <option value="todos">Todos los docentes</option>
              <option value="depto">Un departamento</option>
              <option value="ciclo">Un ciclo</option>
              <option value="lista">Docentes elegidos</option>
            </select>
          </div>
          {f.destino === 'depto' || f.destino === 'ciclo' ? (
            <div className="field">
              <label htmlFor="act-valor">{f.destino === 'depto' ? 'Departamento' : 'Ciclo'}</label>
              <select id="act-valor" value={f.valor} onChange={(e) => setF((x) => ({ ...x, valor: e.target.value }))}>
                <option value="">Elegir…</option>
                {(f.destino === 'depto' ? deptos : ciclos).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        {f.ini && f.fin && !timeOk ? <div className="alert error">La hora de término debe ser posterior a la de inicio.</div> : null}
        {f.destino === 'lista' ? (
          <fieldset className="chips m-teacher-picks">
            <legend>Docentes ({f.docentes.length})</legend>
            {s.teachers
              .slice()
              .sort((a, b) => str(a.nombre).localeCompare(str(b.nombre), 'es'))
              .map((t) => (
                <label key={t.id} className="check">
                  <input type="checkbox" checked={f.docentes.includes(t.id)} onChange={(e) => setF((x) => ({ ...x, docentes: e.target.checked ? [...x.docentes, t.id] : x.docentes.filter((d) => d !== t.id) }))} /> {str(t.nombre) || t.id}
                </label>
              ))}
          </fieldset>
        ) : null}
        {repetida ? <p className="alert warn">Es igual a una actividad que ya existe. Cambie el día, la hora o el grupo.</p> : null}
        {destinoOk ? (
          <details>
            <summary>
              Integrantes: {integrantes.length} {integrantes.length === 1 ? 'persona' : 'personas'}
            </summary>
            <p className="small">{integrantes.join(' · ') || 'Nadie de la dotación calza con ese grupo.'}</p>
          </details>
        ) : null}
        <div className="row end">
          <button className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button onClick={() => void save()} disabled={!ok}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
