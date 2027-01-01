/** Reglas del calendario de evaluaciones (`lcf_evaluaciones`): máximo diario, anticipación y días bloqueados. */
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { opConfig } from '../../../../lib/libroConfig';
import { LIMITES, reglasDe, type Bloqueo } from '../../../../lib/reglasEvaluaciones';
import { newId } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Empty, TextInput } from '../../../../ui/kit';
import type { Base } from '../cartas/comun';

const CAMPOS = [
  { k: 'max_diario', label: 'Máximo de evaluaciones sumativas por día', hint: 'Por curso. Las formativas no cuentan.' },
  { k: 'anticipacion', label: 'Días de anticipación', hint: 'Días corridos entre hoy y la evaluación. Con 0 se puede agendar para el mismo día.' },
] as const;

const problema = (b: Bloqueo) => (!b.desde ? 'Falta la fecha.' : b.hasta && b.hasta < b.desde ? 'El último día es anterior al primero.' : !b.motivo.trim() ? 'Falta el motivo.' : '');

export function Evaluaciones({ base }: { base: Base }) {
  const { sync, run } = useApp();
  const r = reglasDe(base.config);
  const [f, setF] = useState<Record<string, string>>({ max_diario: String(r.max_diario), anticipacion: String(r.anticipacion) });
  const [bloqueos, setBloqueos] = useState(r.bloqueos);
  const num = (k: string) => (/^\d+$/.test((f[k] ?? '').trim()) ? Number(f[k]) : NaN);
  const mal = (k: keyof typeof LIMITES) => !(num(k) >= LIMITES[k].min && num(k) <= LIMITES[k].max);
  const set = (id: string, p: Partial<Bloqueo>) => setBloqueos(bloqueos.map((b) => (b.id === id ? { ...b, ...p } : b)));
  const guardar = () =>
    run(
      () => sync.mutate([opConfig(base.config, 'evaluaciones', { max_diario: num('max_diario'), anticipacion: num('anticipacion'), bloqueos: bloqueos.map((b) => ({ ...b, hasta: b.hasta || b.desde, motivo: b.motivo.trim() })) })]),
      'Reglas de evaluaciones guardadas.',
    );
  return (
    <section className="lib-card">
      <div className="ca-form">
        {CAMPOS.map((c) => (
          <TextInput key={c.k} label={c.label} type="number" value={f[c.k] ?? ''} onChange={(x) => setF((y) => ({ ...y, [c.k]: x }))} hint={c.hint} error={mal(c.k) ? `Entre ${LIMITES[c.k].min} y ${LIMITES[c.k].max}.` : undefined} />
        ))}
      </div>
      <p className="muted small">
        Un docente no puede agendar una fecha que no cumpla estas reglas. UTP sí puede, como excepción, desde el <a href="#/evaluaciones">calendario de evaluaciones</a>.
      </p>
      <h2 className="lib-h2">Días bloqueados</h2>
      <p className="muted small">
        Los feriados y días sin clases ya cuentan como bloqueados: se cargan en <a href="#/control-asistencia">Hoy → Control de asistencia</a>. Lo que ya esté agendado no se borra; queda marcado para revisarlo.
      </p>
      {bloqueos.length === 0 ? <Empty>No hay días bloqueados por UTP.</Empty> : null}
      {bloqueos.map((b, i) => (
        <fieldset key={b.id} className="ca-bloqueo">
          <legend className="sr-only">Bloqueo {i + 1}</legend>
          <div className="ca-bloqueo-datos">
            <TextInput label="Desde" type="date" value={b.desde} onChange={(v) => set(b.id, { desde: v })} />
            <TextInput label="Hasta (opcional)" type="date" value={b.hasta === b.desde ? '' : b.hasta} onChange={(v) => set(b.id, { hasta: v })} />
            <TextInput label="Motivo" value={b.motivo} onChange={(v) => set(b.id, { motivo: v.slice(0, 80) })} placeholder="Ej.: Aniversario del colegio" />
            <button type="button" className="icon" aria-label={`Quitar bloqueo ${i + 1}`} onClick={() => setBloqueos(bloqueos.filter((x) => x.id !== b.id))}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </div>
          <details>
            <summary>{b.cursos.length ? `Solo ${b.cursos.map((id) => str(base.courseById.get(id)?.name) || id).join(', ')}` : 'Todo el colegio (elegir cursos)'}</summary>
            <div className="ca-bloqueo-cursos">
              {base.courses.map((c) => (
                <label key={c.id}>
                  <input type="checkbox" checked={b.cursos.includes(c.id)} onChange={(e) => set(b.id, { cursos: e.target.checked ? [...b.cursos, c.id] : b.cursos.filter((x) => x !== c.id) })} /> {str(c.name)}
                </label>
              ))}
            </div>
          </details>
          {problema(b) ? <p className="muted small">{problema(b)}</p> : null}
        </fieldset>
      ))}
      <button type="button" className="ghost small" onClick={() => setBloqueos([...bloqueos, { id: newId('blq_'), desde: '', hasta: '', cursos: [], motivo: '' }])}>
        <Plus size={14} aria-hidden="true" /> Agregar bloqueo
      </button>
      <div className="ca-barra fin">
        <button type="button" className="lib-primary" disabled={CAMPOS.some((c) => mal(c.k)) || bloqueos.some(problema)} onClick={() => void guardar()}>
          Guardar reglas
        </button>
      </div>
    </section>
  );
}
