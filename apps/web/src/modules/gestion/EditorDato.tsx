/**
 * Un editor por entidad: Datos y nóminas y Revisión de datos abren el mismo que usa la pantalla de cada cosa.
 * Aquí solo se escriben los que no tienen pantalla propia (cursos y semanas lectivas).
 */
import { useState } from 'react';
import { fullName } from '../../lib/revisionDatos';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { Fld, ModalFoot, Seg } from './ActForm';
import { MatrixEditor } from './MatrixEditor';
import { SpaceEditor } from './SpaceEditor';

const ID_PREFIX: Record<string, string> = { courses: 'crs_', school_weeks: 'wk_' };
const CICLOS = ['E-Parvularia', 'Primer-Ciclo', 'Segundo-Ciclo', 'E-Media'];

interface PropsEditor {
  table: string;
  record: Rec | null;
  users: Rec[];
  spaces: Rec[];
  onClose: () => void;
}

export function EditorDato(p: PropsEditor) {
  if (p.table === 'spaces') return <SpaceEditor record={p.record} building="ED_MATRIZ" users={p.users} onClose={p.onClose} />;
  if (p.table === 'weekly_matrix') return <MatrixEditor record={p.record} spaces={p.spaces} users={p.users} onClose={p.onClose} />;
  return <FilaSimple {...p} />;
}

function FilaSimple({ table, record, users, spaces, onClose }: PropsEditor) {
  const { toast, commit } = useApp();
  const [f, setF] = useState<Record<string, unknown>>(() => ({ ...(record ?? {}) }));
  const v = (k: string) => str(f[k]);
  const equipo = Array.isArray(f.equipo_pie_ids) ? (f.equipo_pie_ids as string[]) : [];
  const set = (k: string) => (x: unknown) => setF((p) => ({ ...p, [k]: x }));
  const userSelect = (k: string, label: string) => (
    <Fld label={label} w="half">
      {(id) => (
        <select id={id} value={v(k)} onChange={(e) => set(k)(e.target.value)}>
          <option value="">— Sin asignar —</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {fullName(u)}
            </option>
          ))}
        </select>
      )}
    </Fld>
  );
  const text = (k: string, label: string, w?: 'half' | 'third', type = 'text') => (
    <Fld label={label} w={w}>
      {(id) => <input id={id} type={type} value={v(k)} onChange={(e) => set(k)(type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />}
    </Fld>
  );
  const TITLES: Record<string, string> = { courses: 'curso', school_weeks: 'semana' };
  const required: Record<string, string> = { courses: 'name', school_weeks: 'inicio' };

  const save = async () => {
    if (!v(required[table]!).trim()) return toast('Completa el nombre', 'error');
    if (table === 'school_weeks' && (!/^\d{4}-\d{2}-\d{2}$/.test(v('inicio')) || !/^\d{4}-\d{2}-\d{2}$/.test(v('fin')) || v('fin') < v('inicio'))) return toast('Revisa las fechas de la semana', 'error');
    const data = { ...f };
    delete data.id;
    delete data.rev;
    commit([{ table, op: 'upsert', id: record?.id ?? newId(ID_PREFIX[table] ?? `${table.slice(0, 3)}_`), expectedRev: record?.rev ?? 0, data }], 'Guardado.');
    onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar este registro? Queda marcado como eliminado en la Hoja.')) return;
    commit([{ table, op: 'delete', id: record.id, expectedRev: record.rev }], 'Eliminado.');
    onClose();
  };

  return (
    <Modal title={`${record ? 'Editar' : 'Agregar'} ${TITLES[table] ?? 'registro'}`} onClose={onClose}>
      <div className="tf-form">
        {table === 'courses' ? (
          <>
            {text('name', 'Curso', 'half')}
            <Fld label="Ciclo" w="half">
              {(id) => (
                <select id={id} value={v('ciclo')} onChange={(e) => set('ciclo')(e.target.value)}>
                  <option value="">—</option>
                  {CICLOS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              )}
            </Fld>
            {userSelect('profesor_jefe_id', 'Profesor/a jefe')}
            {userSelect('profesor_pie_id', 'Profesor/a PIE')}
            <Fld label="Sala" w="half">
              {(id) => (
                <select id={id} value={v('sala_id')} onChange={(e) => set('sala_id')(e.target.value)}>
                  <option value="">—</option>
                  {spaces.map((s) => (
                    <option key={s.id} value={s.id}>
                      {str(s.name)}
                    </option>
                  ))}
                </select>
              )}
            </Fld>
          </>
        ) : null}
        {table === 'courses' ? (
          <Fld label="Agregar al equipo PIE">
            {(id) => (
              <>
                <select id={id} value="" onChange={(e) => e.target.value && set('equipo_pie_ids')([...equipo, e.target.value])}>
                  <option value="">— Elegir —</option>
                  {users.filter((u) => !equipo.includes(u.id)).map((u) => (
                    <option key={u.id} value={u.id}>
                      {fullName(u)}
                    </option>
                  ))}
                </select>
                {equipo.length ? (
                  <span className="row wrap">
                    {equipo.map((x) => {
                      const n = fullName(users.find((u) => u.id === x)) || 'Ya no está en la nómina';
                      return (
                        <button key={x} type="button" className="btn sm" aria-label={`Quitar del equipo PIE: ${n}`} onClick={() => set('equipo_pie_ids')(equipo.filter((y) => y !== x))}>
                          {n} ×
                        </button>
                      );
                    })}
                  </span>
                ) : null}
              </>
            )}
          </Fld>
        ) : null}
        {table === 'school_weeks' ? (
          <>
            {text('inicio', 'Inicio (lunes)', 'half', 'date')}
            {text('fin', 'Término', 'half', 'date')}
            <Seg
              label="Tipo"
              value={v('tipo') || 'lectiva'}
              options={[
                { value: 'lectiva', label: 'Lectiva' },
                { value: 'receso', label: 'Receso' },
              ]}
              onChange={set('tipo')}
            />
            {text('semestre', 'Semestre', 'half', 'number')}
            {text('etiqueta', 'Etiqueta', 'half')}
          </>
        ) : null}
      </div>
      <ModalFoot
        left={
          record ? (
            <button className="btn danger" onClick={() => void remove()}>
              Eliminar
            </button>
          ) : null
        }
      >
        <button className="btn dark" onClick={() => void save()}>
          Guardar
        </button>
      </ModalFoot>
    </Modal>
  );
}
