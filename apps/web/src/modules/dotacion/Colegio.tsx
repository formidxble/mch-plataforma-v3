import { Percent, Save, Settings } from 'lucide-react';
import { useEffect, useState } from 'react';
import { parseTabla, tablaText } from '../../lib/cargas';
import { DEFAULT_6535, fmtN } from '../../lib/dotacion';
import { type Establecimiento } from '../../lib/horarioDocente';
import { DEFAULT_PIE_REGLAS, type PieReglas } from '../../lib/mantenimiento';
import { Modal } from '../../ui/kit';
import { Note, numOrNull, PanelTitle } from './parts';
import type { Staffing } from './useStaffing';

function Tabla6535({ s }: { s: Staffing }) {
  const current = Object.keys(s.plan.tabla6535).length ? s.plan.tabla6535 : DEFAULT_6535;
  const [txt, setTxt] = useState(() => tablaText(current));
  const key = JSON.stringify(s.plan.tabla6535);
  useEffect(() => setTxt(tablaText(Object.keys(s.plan.tabla6535).length ? s.plan.tabla6535 : DEFAULT_6535)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const parsed = parseTabla(txt);
  return (
    <section>
      <h3 className="m-h3">Tabla 65/35 (hoja "6535")</h3>
      <label className="m-field">
        <span className="m-field__label">Horas de contrato = máximo de horas pedagógicas de aula (una por línea)</span>
        <textarea className="m-input m-textarea m-textarea--prose m-tabla" rows={8} value={txt} onChange={(e) => setTxt(e.target.value)} spellCheck={false} />
      </label>
      {parsed.errors.length ? <p className="m-error">Revise: {parsed.errors.slice(0, 3).join(' · ')}</p> : null}
      <div className="m-actions m-actions--left m-tight">
        <button className="m-btn m-btn--sm" disabled={parsed.errors.length > 0 || !Object.keys(parsed.tabla).length} onClick={() => window.confirm(`Cambia el máximo de aula de todos los docentes de ${s.anio}. ¿Guardar la tabla?`) && void s.saveConfig((p) => ({ ...p, tabla6535: parsed.tabla }), 'Tabla 65/35 guardada.')}>
          <Save size={15} aria-hidden="true" /> Guardar tabla
        </button>
        <button className="m-btn m-btn--ghost m-btn--sm" onClick={() => window.confirm('¿Volver a la tabla original?') && void s.saveConfig((p) => ({ ...p, tabla6535: {} }), 'Se usa la tabla original.')}>
          Volver a la tabla original
        </button>
      </div>
      <Note>Se usa para el máximo de aula de cada docente y, al revés, para las horas de contrato que requiere el PIE.</Note>
    </section>
  );
}

function ReglasPie({ s }: { s: Staffing }) {
  const saveRegla = (k: keyof PieReglas, v: string) => {
    const n = numOrNull(v);
    const value = n === null ? DEFAULT_PIE_REGLAS[k] : n;
    if (value === s.plan.pie_reglas[k]) return;
    void s.saveConfig((p) => ({ ...p, pie_reglas: { ...p.pie_reglas, [k]: value } }), 'Datos guardados.');
  };
  const reglas: [keyof PieReglas, string][] = [
    ['base_jec', 'Base con JEC'],
    ['base_sin_jec', 'Base sin JEC'],
    ['por_neep', 'Horas por NEEP'],
    ['neet_jec', 'Prof. PIE NEET con JEC'],
    ['neet_sin_jec', 'Prof. PIE NEET sin JEC'],
  ];
  return (
    <section>
      <h3 className="m-h3 m-h3--pie">PIE (decreto 170)</h3>
      <div className="m-pie-reglas">
        {reglas.map(([k, label]) => (
          <label className="m-field" key={`${k}-${s.plan.pie_reglas[k]}`}>
            <span className="m-field__label">{label}</span>
            <input className="m-input" inputMode="decimal" defaultValue={fmtN(s.plan.pie_reglas[k])} onBlur={(e) => saveRegla(k, e.target.value)} />
          </label>
        ))}
      </div>
    </section>
  );
}

/** Datos del establecimiento del año. La tabla 65/35 y las reglas PIE casi nunca cambian: se corrigen en una ventana. */
export function Colegio({ s }: { s: Staffing }) {
  const est = s.est;
  const saveEst = (patch: Partial<Establecimiento>) => {
    const next = { ...est, ...patch };
    if (JSON.stringify(next) === JSON.stringify(est)) return;
    void s.saveConfigFields(() => ({ establecimiento: next }), 'Datos guardados.');
  };
  const text = (k: keyof Establecimiento, label: string) => (
    <label className="m-field" key={`${k}-${String(est[k])}`}>
      <span className="m-field__label">{label}</span>
      <input className="m-input" defaultValue={String(est[k])} onBlur={(e) => saveEst({ [k]: e.target.value.trim() })} />
    </label>
  );
  const number = (k: 'recreo_min' | 'prep_pct', label: string) => (
    <label className="m-field" key={`${k}-${est[k]}`}>
      <span className="m-field__label">{label}</span>
      <input
        className="m-input"
        inputMode="decimal"
        defaultValue={est[k].toLocaleString('es-CL', { maximumFractionDigits: 3 })}
        onBlur={(e) => {
          const n = numOrNull(e.target.value);
          if (n !== null && n >= 0 && n <= (k === 'prep_pct' ? 100 : 15)) saveEst({ [k]: n });
        }}
      />
    </label>
  );
  const [corregir, setCorregir] = useState(false);
  return (
    <section className="m-panel">
      <PanelTitle icon={<Settings size={18} aria-hidden="true" />}>Datos del establecimiento</PanelTitle>
      <div className="m-grid-2 m-grid-2--form">
        {text('nombre', 'Establecimiento')}
        {text('rbd', 'RBD')}
        {text('comuna', 'Comuna')}
        <label className="m-field">
          <span className="m-field__label">Base para no lectivas (horario del docente)</span>
          <select className="m-input" value={est.base_no_lectivas} onChange={(e) => saveEst({ base_no_lectivas: e.target.value === 'total' ? 'total' : 'sr' })}>
            <option value="sr">Horas de contrato SR (como la planilla actual)</option>
            <option value="total">Total del contrato (SR + SEP + PIE)</option>
          </select>
        </label>
        {number('recreo_min', 'Minutos de recreo por hora de clase')}
        {number('prep_pct', '% de las no lectivas para preparación')}
        {text('firma1', 'Firma de la entrega de carga')}
      </div>
      <label className="m-field" key={`texto-${est.texto_entrega}`}>
        <span className="m-field__label">Texto de la entrega de carga ({'{anio}'} se reemplaza por el año)</span>
        <textarea className="m-input m-textarea m-textarea--prose" rows={3} defaultValue={est.texto_entrega} onBlur={(e) => saveEst({ texto_entrega: e.target.value.trim() })} />
      </label>
      <Note>
        Horario del docente: clases = horas pedagógicas × 45 min; recreo = horas × {est.recreo_min.toLocaleString('es-CL', { maximumFractionDigits: 3 })} min; el resto de la base se divide en preparación ({fmtN(est.prep_pct)} %) y colaboración.
      </Note>
      <div className="m-actions m-actions--left">
        <button className="m-btn m-btn--sm" onClick={() => setCorregir(true)}>
          <Percent size={15} aria-hidden="true" /> Corregir tabla 65/35 y reglas PIE…
        </button>
      </div>
      {corregir ? (
        <Modal title={`Tabla 65/35 y reglas PIE de ${s.anio}`} onClose={() => setCorregir(false)} wide>
          <Tabla6535 s={s} />
          <ReglasPie s={s} />
        </Modal>
      ) : null}
    </section>
  );
}
