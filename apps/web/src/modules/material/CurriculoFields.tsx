/** Selectores curriculares compartidos (planificador y aporte de material): catálogo oficial de OA. */
import { useState } from 'react';
import { VINCULO_LABEL } from '../../lib/catalog';
import { estandaresDeOas } from '../../lib/estandaresPlan';
import { unidadLabel } from '../../lib/historialPlan';
import { fmtPct, logroTono, periodoDia, UMBRAL_CRITICO } from '../../lib/informesMaterial';
import { basePorReforzar, oasReutilizables } from '../../lib/oaPlanificacion';
import { Check, Empty, Select, TextInput } from '../../ui/kit';
import type { CatalogIndex } from '../../lib/useCatalog';
import type { OaContexto } from './useOaContexto';
import './curriculo.css';

/** Curso, asignatura y unidad desde el catálogo oficial (conserva valores antiguos que no estén en él). */
export function CurriculoFields({ index, curso, asignatura, unidad, onChange }: { index: CatalogIndex | null; curso: string; asignatura: string; unidad: string; onChange: (p: { curso?: string; asignatura?: string; unidad?: string }) => void }) {
  if (!index) {
    return (
      <>
        <TextInput label="Curso" value={curso} onChange={(v) => onChange({ curso: v })} />
        <TextInput label="Asignatura" value={asignatura} onChange={(v) => onChange({ asignatura: v })} />
        <TextInput label="Unidad" value={unidad} onChange={(v) => onChange({ unidad: v })} />
      </>
    );
  }
  const withCurrent = (opts: { value: string; label: string }[], v: string) => (v && !opts.some((o) => o.value === v) ? [{ value: v, label: v }, ...opts] : opts);
  return (
    <>
      <Select label="Curso" value={curso} placeholder="Elegir curso…" onChange={(v) => onChange({ curso: v, asignatura: '', unidad: '' })} options={withCurrent(index.cat.cursos.map((c) => ({ value: c.id, label: c.nombre })), curso)} />
      <Select label="Asignatura" value={asignatura} placeholder="Elegir asignatura…" onChange={(v) => onChange({ asignatura: v, unidad: '' })} options={withCurrent(index.asignaturasDe(curso).map((a) => ({ value: a.id, label: a.nombre })), asignatura)} />
      <Select label="Unidad" value={unidad} placeholder="Elegir unidad…" onChange={(v) => onChange({ unidad: v })} options={withCurrent(index.unidadesDe(curso, asignatura), unidad)} />
    </>
  );
}

interface OaPickerProps {
  index: CatalogIndex | null;
  curso: string;
  asignatura: string;
  unidad: string;
  value: string[];
  onChange: (v: string[]) => void;
  disabled: boolean;
  /** Al planificar: logro DIA, material e historial de cada OA, y atajos para reutilizarlos. */
  contexto?: OaContexto;
}

export function OaPicker({ index, curso, asignatura, unidad, value, onChange, disabled, contexto }: OaPickerProps) {
  const [all, setAll] = useState(false);
  const [bajo, setBajo] = useState(false);
  const [std, setStd] = useState('');
  if (!index) return <p className="muted">Cargando catálogo curricular…</p>;
  if (!curso || !asignatura) return <Empty>Elija curso y asignatura para ver sus Objetivos de Aprendizaje.</Empty>;
  const suyo = (o: { curso: string; asignatura: string }) => o.curso === curso && o.asignatura === asignatura;
  const estandares = contexto ? estandaresDeOas(index.cat.oas.filter(suyo), index.std).sort((a, b) => a.std.codigo.localeCompare(b.std.codigo, 'es')) : [];
  // Al elegir un estándar se ven todos los OA de la asignatura que tributan a él, sean o no de la unidad.
  const filtro = estandares.find((e) => e.std.id === std);
  const deEstandar = new Set(filtro?.oas.map((o) => o.oa.id));
  const base = index.cat.oas.filter((o) => (filtro ? deEstandar.has(o.id) || value.includes(o.id) : suyo(o) ? all || !unidad || o.unidades.includes(unidad) || value.includes(o.id) : Boolean(contexto) && value.includes(o.id)));
  const hayLogro = Boolean(contexto) && base.some((o) => contexto!.logro.has(o.id));
  const list = bajo && hayLogro ? base.filter((o) => value.includes(o.id) || (contexto!.logro.get(o.id)?.logro ?? 100) < UMBRAL_CRITICO) : base;
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((x) => x !== id));
  return (
    <>
      {contexto && !disabled ? <Reutilizar index={index} curso={curso} asignatura={asignatura} unidad={unidad} value={value} onChange={onChange} contexto={contexto} /> : null}
      {estandares.length ? (
        <Select
          label="Buscar OA por estándar SIMCE"
          value={filtro ? std : ''}
          placeholder="Todos los estándares"
          onChange={setStd}
          options={estandares.map((e) => ({ value: e.std.id, label: `${e.std.codigo} · ${e.std.tema} (${index.cursoName(e.std.curso)}, ${e.oas.length} OA)` }))}
        />
      ) : null}
      <div className="row wrap">
        {unidad && !filtro ? <Check label="Mostrar todos los OA de la asignatura" checked={all} onChange={setAll} /> : null}
        {hayLogro ? <Check label={`Solo los de menor logro en el DIA (bajo ${UMBRAL_CRITICO} %)`} checked={bajo} onChange={setBajo} /> : null}
      </div>
      <div className="oa-pick" role="group" aria-label="Objetivos de Aprendizaje">
        {list.map((o) => (
          <label key={o.id}>
            <input type="checkbox" checked={value.includes(o.id)} disabled={disabled} onChange={(e) => toggle(o.id, e.target.checked)} aria-label={`${o.codigo}: ${o.descripcion}`} />
            <span className="oa-code">{o.codigo}</span>
            <span>
              {suyo(o) ? null : <strong>{`${index.cursoName(o.curso)} · ${index.asigName(o.asignatura)}: `}</strong>}
              {o.descripcion}
              {contexto ? <OaEstandares index={index} oa={o} sugerencia={value.includes(o.id) ? contexto.sugerencias[o.id] : undefined} /> : o.estandares_simce.length ? <span className="muted small"> · SIMCE {o.estandares_simce.map((e) => index.std.get(e.id)?.codigo ?? e.id).join(', ')}</span> : null}
              {contexto ? <OaDatos id={o.id} contexto={contexto} /> : null}
            </span>
          </label>
        ))}
        {list.length === 0 ? <p className="muted">Sin OA para esta selección.</p> : null}
      </div>
    </>
  );
}

/** A qué estándares tributa el OA y, si está elegido, su sugerencia para guías. */
function OaEstandares({ index, oa, sugerencia }: { index: CatalogIndex; oa: CatalogIndex['cat']['oas'][number]; sugerencia?: string }) {
  const es = estandaresDeOas([oa], index.std);
  if (!es.length) return null;
  const pruebas = [...new Set(es.map((e) => `${e.std.asignatura} ${index.cursoName(e.std.curso)}`))].join(', ');
  return (
    <span className="oa-tributa">
      Tributa a SIMCE {pruebas}: {es.slice(0, 2).map((e) => `${e.std.codigo} ${e.std.tema} (${VINCULO_LABEL[e.oas[0]!.vinculo].toLowerCase()})`).join('; ')}
      {es.length > 2 ? ` y ${es.length - 2} más` : ''}
      {sugerencia ? (
        <span>
          <strong>Sugerencia para guías:</strong> {sugerencia}
        </span>
      ) : null}
    </span>
  );
}

/** Logro DIA, material del banco y uso en años anteriores de un OA. */
function OaDatos({ id, contexto }: { id: string; contexto: OaContexto }) {
  const logro = contexto.logro.get(id);
  const material = contexto.material.get(id) ?? 0;
  const previo = contexto.previo.get(id) ?? [];
  const anios = [...new Set(previo.map((p) => p.anio))].map((a) => `${a}: ${previo.filter((p) => p.anio === a).map((p) => unidadLabel(p.unidad, 'unidad')).join(', ')}`);
  return (
    <span className="oa-datos">
      {logro ? (
        <span className={`oa-dato ${logroTono(logro.logro)}`} title={`${periodoDia(logro.periodo)} ${logro.anio}, ${logro.preguntas} ${logro.preguntas === 1 ? 'pregunta' : 'preguntas'}`}>
          DIA {fmtPct(logro.logro)}
          {logro.preguntas < 3 ? ' (señal débil)' : ''}
        </span>
      ) : null}
      <span className={`oa-dato ${material ? '' : 'warn'}`}>{material ? `${material} ${material === 1 ? 'recurso' : 'recursos'}` : 'Sin material'}</span>
      {anios.length ? <span className="oa-dato">Planificado en {anios.join(' · ')}</span> : null}
    </span>
  );
}

function Reutilizar({ index, curso, asignatura, unidad, value, onChange, contexto }: Omit<Required<OaPickerProps>, 'disabled' | 'index'> & { index: CatalogIndex }) {
  const conjuntos = oasReutilizables(index.cat, contexto.history, curso, asignatura, unidad);
  const base = basePorReforzar(index.cat, contexto.logro, curso, asignatura);
  const faltan = (oas: string[]) => oas.filter((id) => !value.includes(id));
  if (!conjuntos.length && !base.length) return null;
  return (
    <div className="oa-reusar">
      {conjuntos.length ? (
        <div className="row wrap" role="group" aria-label="Reutilizar OA">
          <span className="small muted">Agregar los OA:</span>
          {conjuntos.map((c) => {
            const n = faltan(c.oas).length;
            const nombre = c.origen === 'programa' ? 'del programa' : `planificados en ${c.origen}`;
            return (
              <button key={c.origen} type="button" className="ghost small" disabled={!n} onClick={() => onChange([...value, ...faltan(c.oas)])}>
                {n ? `${nombre} (${n})` : `${nombre} ✓`}
              </button>
            );
          })}
        </div>
      ) : null}
      {base.length ? (
        <details>
          <summary>
            Base del curso anterior por reforzar ({base.length} OA bajo {UMBRAL_CRITICO} % en el DIA)
          </summary>
          <div className="oa-pick" role="group" aria-label="OA del curso anterior">
            {base.map(({ oa }) => (
              <label key={oa.id}>
                <input type="checkbox" checked={value.includes(oa.id)} onChange={(e) => onChange(e.target.checked ? [...value, oa.id] : value.filter((x) => x !== oa.id))} aria-label={`${index.cursoName(oa.curso)}, ${oa.codigo}: ${oa.descripcion}`} />
                <span className="oa-code">{oa.codigo}</span>
                <span>
                  <strong>{index.cursoName(oa.curso)}: </strong>
                  {oa.descripcion}
                  <OaDatos id={oa.id} contexto={contexto} />
                </span>
              </label>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
