/**
 * Asignación de profesores (reemplaza la hoja SR): por ciclo, cada celda es una asignatura del curso con su
 * docente y horas; aparte, las franjas (electivos y grupos que van a la misma hora).
 */
import { Layers, LayoutGrid, Pencil, Plus, Printer, Shuffle, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { fmtN } from '../../lib/dotacion';
import { asignacionTabs, assignmentText, cicloGrid, distributeElectives, FRANJAS_TAB, franjaGroups, longElectives, multiWithoutFranja, sugerirElectivosHc, summarizeCourses, validarFranjasElectivos, type CicloGrid, type FranjaGroup } from '../../lib/mantenimiento';
import { newId, type MutateOp, type Rec } from '../../lib/sync';
import { str } from '../../ui/context';
import { Modal, Status } from '../../ui/kit';
import { useCatalog } from '../../lib/useCatalog';
import { AssignmentEditor, franjaParecida, type AssignmentPreset } from './editors';
import { Chip, MantPage, Note, teacherOptions } from './parts';
import { useStaffing, type Staffing } from './useStaffing';

const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const TAB_KEY = 'mch.mant.asignacion';
const readTab = () => {
  try {
    return sessionStorage.getItem(TAB_KEY);
  } catch {
    return null;
  }
};

/** Datos de una asignación para reescribirla (sin columnas del motor). */
export function assignmentData(a: Rec): Record<string, unknown> {
  const { id: _i, rev: _r, updated_at: _u, updated_by: _b, deleted_at: _d, schema_v: _s, ...rest } = a;
  return rest;
}

export function Asignacion() {
  const s = useStaffing();
  const { plan, assignments, units } = s;
  const { tabs, initial } = asignacionTabs(plan);
  const [tabSel, setTab] = useState<string | null>(readTab);
  const tab = tabSel && tabs.includes(tabSel) ? tabSel : initial;
  const [edit, setEdit] = useState<{ rec: Rec | null; preset?: AssignmentPreset } | null>(null);
  const [printing, setPrinting] = useState<'one' | 'all' | null>(null);
  const choose = (t: string) => {
    setTab(t);
    try {
      sessionStorage.setItem(TAB_KEY, t);
    } catch {
      /* sin almacenamiento de sesión */
    }
  };
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing]);

  const ciclos = tabs.filter((t) => t !== FRANJAS_TAB);
  const printList = printing === 'all' ? tabs : [tab];

  return (
    <MantPage
      title="Asignación de profesores"
      lede='Reemplaza la hoja SR: cada celda es una asignatura del curso con su docente y horas. Haga clic para editar; use "+" para dividir entre dos docentes o agregar horas SEP/PIE.'
    >
      <Status loading={s.loading} error={s.error} onRetry={() => void s.refresh()} />
      <div className="m-actions m-actions--left">
        <button className="m-btn" onClick={() => setPrinting('one')}>
          <Printer size={16} aria-hidden="true" /> Imprimir {tab === FRANJAS_TAB ? 'franjas' : 'ciclo'} (Oficio)
        </button>
        <button className="m-btn" onClick={() => setPrinting('all')}>
          <Printer size={16} aria-hidden="true" /> Imprimir todos los ciclos
        </button>
        <button className="m-btn m-btn--primary" onClick={() => setEdit({ rec: null })}>
          <Plus size={16} aria-hidden="true" /> Nueva asignación
        </button>
      </div>
      <div className="m-tabs" role="tablist" aria-label="Ciclo">
        {tabs.map((t) => (
          <button key={t} role="tab" className="m-tab" aria-selected={t === tab} onClick={() => choose(t)}>
            {t}
          </button>
        ))}
      </div>

      <div className="m-screen-only">{tab === FRANJAS_TAB ? <Franjas s={s} onEdit={(rec, preset) => setEdit({ rec, ...(preset ? { preset } : {}) })} /> : <Grid s={s} grid={cicloGrid(tab, plan, assignments, units)} onEdit={(rec, preset) => setEdit({ rec, ...(preset ? { preset } : {}) })} />}</div>

      {printing ? (
        <div className="m-print-only">
          <style>{'@page { size: legal landscape; margin: 8mm; }'}</style>
          {printList.map((t) => (
            <div key={t} className="m-print-page">
              <h2>
                Asignación de profesores {s.anio} · {t}
              </h2>
              {t === FRANJAS_TAB ? <PrintFranjas s={s} /> : <PrintGrid s={s} grid={cicloGrid(t, plan, assignments, units)} />}
            </div>
          ))}
        </div>
      ) : null}

      {edit ? <AssignmentEditor anio={s.anio} record={edit.rec} {...(edit.preset ? { preset: edit.preset } : {})} teachers={teacherOptions(s)} courses={plan.cursos} subjects={plan.asignaturas} spaces={plan.espacios} onClose={() => setEdit(null)} /> : null}
      {ciclos.length === 0 && !s.loading ? <p className="m-empty">Agregue los cursos del año en «Cursos, sedes y bloques» para ver la hoja por ciclo.</p> : null}
    </MantPage>
  );
}

function cellLabel(s: Staffing, a: Rec): { code: string; vac: boolean; sin: boolean } {
  const doc = str(a.docente_id);
  const t = doc ? s.teacherById.get(doc) : undefined;
  return { code: doc ? (s.codes.get(doc) ?? '¿?') : 'Sin doc.', vac: t?.vacante === true, sin: !doc };
}

function Grid({ s, grid, onEdit }: { s: Staffing; grid: CicloGrid; onEdit: (rec: Rec | null, preset?: AssignmentPreset) => void }) {
  const { plan } = s;
  if (!grid.cursos.length) return null;
  return (
    <section className="m-panel">
      <div className="m-table-wrap m-sr-wrap">
        <table className="m-table m-sr">
          <thead>
            <tr>
              <th className="m-sr__curso">Curso</th>
              {grid.cols.map((c) => (
                <th key={c.id}>{c.corto || c.nombre}</th>
              ))}
              <th>Franjas</th>
              <th className="t-num">Total</th>
              <th className="t-num">Plan</th>
            </tr>
          </thead>
          <tbody>
            {grid.cursos.map((c) => {
              const total = grid.total(c.id);
              return (
                <tr key={c.id}>
                  <th className="m-sr__curso">{c.nombre}</th>
                  {grid.cols.map((col) => (
                    <td key={col.id} className="m-sr__c">
                      {grid.cell(c.id, col.id).map((a) => {
                        const l = cellLabel(s, a);
                        const comp = arr(a.cursos).length > 1;
                        const sub = [comp ? 'comp.' : '', str(a.nombre)].filter(Boolean).join(' · ');
                        return (
                          <button key={a.id} className={`m-sr__a ${l.sin ? 'is-sin' : ''} ${l.vac ? 'is-vac' : ''}`} onClick={() => onEdit(a)} title={assignmentText(a, plan.cursos, plan.asignaturas)}>
                            <span className="m-sr__doc">{l.code}</span>
                            <span className="m-sr__h">
                              {fmtN(Number(a.horas) || 0)}
                              {str(a.tipo) && a.tipo !== 'SR' ? ` ${str(a.tipo)}` : ''}
                            </span>
                            {sub ? <span className="m-sr__n">{sub}</span> : null}
                          </button>
                        );
                      })}
                      <button className="m-sr__mas" aria-label={`Agregar ${col.nombre} en ${c.nombre}`} title={`Agregar ${col.nombre} en ${c.nombre}`} onClick={() => onEdit(null, { cursos: [c.id], asignatura: col.id })}>
                        +
                      </button>
                    </td>
                  ))}
                  <td className="small">
                    {grid.franjas(c.id).map((f) => (
                      <Chip key={f} tone="plan">
                        {f}
                      </Chip>
                    ))}
                  </td>
                  <td className="t-num">
                    <strong>{fmtN(total)}</strong>
                  </td>
                  <td className={`t-num ${c.horas_plan && total !== c.horas_plan ? 'is-high' : ''}`}>{fmtN(c.horas_plan)}</td>
                </tr>
              );
            })}
            <tr className="is-muted">
              <th className="m-sr__curso">Total</th>
              {grid.cols.map((col) => (
                <td key={col.id} className="t-num-l">
                  {fmtN(grid.colTotal(col.id))}
                </td>
              ))}
              <td />
              <td className="t-num">
                <strong>{fmtN(grid.grandTotal)}</strong>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      {grid.extra.length ? (
        <div className="m-actions m-actions--left m-extra">
          <span className="small muted">Agregar otra asignatura a este ciclo:</span>
          {grid.extra.slice(0, 12).map((a) => (
            <button key={a.id} className="m-chip-btn" onClick={() => onEdit(null, { cursos: grid.cursos[0] ? [grid.cursos[0].id] : [], asignatura: a.id })}>
              {a.corto || a.nombre}
            </button>
          ))}
        </div>
      ) : null}
      <Note>Rojo en "Plan": el total no coincide con las horas del plan de estudio del curso (se editan en Cursos). Celdas amarillas: sin docente; grises: docente vacante.</Note>
    </section>
  );
}

function PrintGrid({ s, grid }: { s: Staffing; grid: CicloGrid }) {
  return (
    <table className="m-print-table">
      <thead>
        <tr>
          <th>Curso</th>
          {grid.cols.map((c) => (
            <th key={c.id}>{c.corto || c.nombre}</th>
          ))}
          <th>Franjas</th>
          <th>Total</th>
          <th>Plan</th>
        </tr>
      </thead>
      <tbody>
        {grid.cursos.map((c) => (
          <tr key={c.id}>
            <th>{c.nombre}</th>
            {grid.cols.map((col) => (
              <td key={col.id}>
                {grid.cell(c.id, col.id).map((a) => (
                  <div key={a.id}>
                    {cellLabel(s, a).code} {fmtN(Number(a.horas) || 0)}
                    {str(a.nombre) ? <small> {str(a.nombre)}</small> : null}
                  </div>
                ))}
              </td>
            ))}
            <td>{grid.franjas(c.id).join(', ')}</td>
            <td>{fmtN(grid.total(c.id))}</td>
            <td>{fmtN(c.horas_plan)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PrintFranjas({ s }: { s: Staffing }) {
  const groups = franjaGroups(s.assignments, s.units);
  return (
    <>
      {groups.map((g) => (
        <table key={g.nombre} className="m-print-table">
          <caption>
            {g.nombre} · {summarizeCourses(g.cursos, s.plan.cursos)} · {g.horasHorario} h en el horario
          </caption>
          <tbody>
            {g.miembros.map((a) => (
              <tr key={a.id}>
                <td>{str(a.nombre) || s.plan.asignaturas.find((x) => x.id === a.asignatura)?.nombre}</td>
                <td>{str(s.teacherById.get(str(a.docente_id))?.nombre) || 'Sin docente'}</td>
                <td>{fmtN(Number(a.horas) || 0)} h</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </>
  );
}

const NEW_FRANJA = '__nueva';
const NO_FRANJA = '__sin';

function Franjas({ s, onEdit }: { s: Staffing; onEdit: (rec: Rec | null, preset?: AssignmentPreset) => void }) {
  const { plan, assignments, units } = s;
  const groups = useMemo(() => franjaGroups(assignments, units), [assignments, units]);
  const multi = multiWithoutFranja(assignments);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [distribute, setDistribute] = useState<'reorganizar' | 'repartir' | null>(null);
  const [asistente, setAsistente] = useState(false);
  const cursos34 = plan.cursos.filter((c) => /^[34]\s*°?\s*medio/i.test(c.nombre) || /^[34]M/i.test(c.id)).map((c) => c.id);
  const names = groups.map((g) => g.nombre);

  const [nueva, setNueva] = useState<Rec | null>(null);
  const move = async (a: Rec, dest: string) => {
    if (!dest) return;
    if (dest === NEW_FRANJA) return setNueva(a);
    const franja = dest === NO_FRANJA ? '' : dest;
    await s.mutate([{ table: 'staffing_assignments', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...assignmentData(a), franja, horas_franja: franja ? (a.horas_franja ?? null) : null } }], 'Asignación movida.');
  };

  const sugerida = (() => {
    for (let k = names.length + 1; ; k++) if (!franjaParecida(`Electivo ${k}`, names) && !names.includes(`Electivo ${k}`)) return `Electivo ${k}`;
  })();
  const renombrar = (de: string, n: string) => {
    const ops: MutateOp[] = s.assignments.filter((a) => a.franja === de).map((a) => ({ table: 'staffing_assignments', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...assignmentData(a), franja: n } }));
    s.commit(ops, 'Franja renombrada.');
  };

  return (
    <>
      <section className="m-panel">
        <Note>
          Una <strong>franja</strong> agrupa asignaciones que ocurren a la misma hora para un grupo de cursos (electivos de 3° y 4° medio, Artes/Música, Religión/Taller). En el horario es un solo bloque que ocupa a todos sus docentes y cursos.
        </Note>
        <div className="m-actions m-actions--left">
          <button className="m-btn m-btn--sm m-btn--primary" onClick={() => setAsistente(true)}>
            <LayoutGrid size={15} aria-hidden="true" /> Asistente Electivos 7 + 7 + 7
          </button>
          <button className="m-btn m-btn--sm" onClick={() => setDistribute('reorganizar')}>
            <Shuffle size={15} aria-hidden="true" /> Reorganizar existentes (7 + 7 + 7)
          </button>
          <button className="m-btn m-btn--sm" onClick={() => onEdit(null, { asignatura: 'ele', cursos: cursos34, franja: 'Electivo 1', horas: 6 })}>
            <Plus size={15} aria-hidden="true" /> Agregar electivo
          </button>
          <button className="m-btn m-btn--sm" onClick={() => setDistribute('repartir')}>
            <Shuffle size={15} aria-hidden="true" /> Repartir electivos automáticamente
          </button>
        </div>
      </section>
      {groups.length ? (
        groups.map((g) => <FranjaCard key={g.nombre} s={s} g={g} others={names.filter((n) => n !== g.nombre)} onRename={() => setRenaming(g.nombre)} onMove={move} onEdit={onEdit} />)
      ) : (
        <section className="m-panel">
          <p className="m-empty">No hay franjas todavía. Al importar la DOTACIÓN, los electivos se reparten en franjas automáticamente.</p>
        </section>
      )}
      {multi.length ? (
        <section className="m-panel">
          <h2 className="m-h2">Asignaciones de varios cursos sin franja</h2>
          <ul className="m-list">
            {multi.map((a) => (
              <li key={a.id}>
                <button className="m-link" onClick={() => onEdit(a)}>
                  {assignmentText(a, plan.cursos, plan.asignaturas)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {renaming ? <NombreFranja title="Renombrar franja" inicial={renaming} existentes={names} onSave={(n) => renombrar(renaming, n)} onClose={() => setRenaming(null)} /> : null}
      {nueva ? <NombreFranja title="Nueva franja" inicial={sugerida} existentes={names} nueva onSave={(n) => void move(nueva, n)} onClose={() => setNueva(null)} /> : null}
      {distribute ? <DistributeElectives s={s} mode={distribute} onClose={() => setDistribute(null)} /> : null}
      {asistente ? <AsistenteElectivos777 s={s} cursos34={cursos34} onClose={() => setAsistente(false)} /> : null}
    </>
  );
}

function FranjaCard({ s, g, others, onRename, onMove, onEdit }: { s: Staffing; g: FranjaGroup; others: string[]; onRename: () => void; onMove: (a: Rec, dest: string) => void; onEdit: (rec: Rec) => void }) {
  const { plan } = s;
  const unequal = g.horas.length > 1 && !g.miembros.some((a) => a.horas_franja !== null && a.horas_franja !== undefined);
  return (
    <section className="m-panel" aria-label={g.nombre}>
      <div className="m-panel__head">
        <h2>
          <Layers size={18} aria-hidden="true" />
          {g.nombre}
        </h2>
        <div className="m-panel__acts">
          <Chip>
            {g.miembros.length} {g.miembros.length === 1 ? 'opción' : 'opciones'}
          </Chip>
          <Chip tone="ink">{summarizeCourses(g.cursos, plan.cursos)}</Chip>
          <Chip tone={unequal ? 'proto' : 'neutral'}>{g.horas.map((h) => String(h)).join(' / ')} h c/u</Chip>
          <Chip tone="plan">{g.horasHorario} h en el horario</Chip>
          {g.repetidos.length ? <Chip tone="proto">Docente repetido: {g.repetidos.map((d) => s.codes.get(d) ?? d).join(', ')}</Chip> : null}
          <button className="m-btn m-btn--sm m-btn--ghost" onClick={onRename}>
            <Pencil size={15} aria-hidden="true" /> Renombrar
          </button>
        </div>
      </div>
      <div className="m-table-wrap">
        <table className="m-table">
          <thead>
            <tr>
              <th>Electivo / asignatura</th>
              <th>Docente</th>
              <th className="t-num">Horas</th>
              <th>Sala</th>
              <th>Cursos</th>
              <th>Mover a</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {g.miembros.map((a) => (
              <tr key={a.id}>
                <td>{str(a.nombre) || plan.asignaturas.find((x) => x.id === a.asignatura)?.nombre || str(a.asignatura)}</td>
                <td>{str(a.docente_id) ? str(s.teacherById.get(str(a.docente_id))?.nombre) || '¿?' : 'Sin docente'}</td>
                <td className="t-num">{fmtN(Number(a.horas) || 0)}</td>
                <td className="small">{plan.espacios.find((e) => e.id === a.espacio)?.nombre ?? ''}</td>
                <td className="small">{summarizeCourses(arr(a.cursos), plan.cursos)}</td>
                <td>
                  <select className="m-input m-input--sm" aria-label={`Mover ${str(a.nombre) || 'asignación'} a otra franja`} value="" onChange={(e) => onMove(a, e.target.value)}>
                    <option value="">—</option>
                    {others.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                    <option value={NEW_FRANJA}>Nueva franja…</option>
                    <option value={NO_FRANJA}>Sin franja</option>
                  </select>
                </td>
                <td>
                  <button className="m-icon-btn" aria-label="Editar" onClick={() => onEdit(a)}>
                    <Pencil size={15} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Nombre de una franja (nueva o que se renombra): avisa en el campo si ya existe, para no mezclar dos franjas sin querer. */
function NombreFranja({ title, inicial, existentes, nueva, onSave, onClose }: { title: string; inicial: string; existentes: string[]; nueva?: boolean; onSave: (n: string) => void; onClose: () => void }) {
  const [v, setV] = useState(inicial);
  const n = v.trim();
  const otras = nueva ? existentes : existentes.filter((x) => x !== inicial);
  const repetida = otras.includes(n) ? n : franjaParecida(n, otras);
  return (
    <Modal title={title} onClose={onClose}>
      <label className="m-field">
        <span className="m-field__label">Nombre</span>
        <input className="m-input" value={v} aria-invalid={!!repetida} aria-describedby={repetida ? 'franja-rep' : undefined} onChange={(e) => setV(e.target.value)} autoFocus />
      </label>
      {repetida ? (
        <p className="m-error" id="franja-rep">
          Ya existe la franja «{repetida}». Elija otro nombre{nueva ? ' o mueva la asignación a esa franja' : ''}.
        </p>
      ) : null}
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button
          disabled={!n || !!repetida}
          onClick={() => {
            if (nueva || n !== inicial) onSave(n);
            onClose();
          }}
        >
          Guardar
        </button>
      </div>
    </Modal>
  );
}

/**
 * «Reorganizar (7 + 7 + 7)»: los electivos de 6 h en 3 franjas parejas; «Repartir»: todos los electivos en las
 * franjas que se indiquen. En ambos casos sin repetir docente dentro de una franja.
 */
function DistributeElectives({ s, mode, onClose }: { s: Staffing; mode: 'reorganizar' | 'repartir'; onClose: () => void }) {
  const pool = mode === 'reorganizar' ? longElectives(s.assignments) : s.assignments.filter((a) => a.asignatura === 'ele');
  const [n, setN] = useState(3);
  const plan = useMemo(() => distributeElectives(pool, mode === 'reorganizar' ? 3 : n), [pool, n, mode]);
  const byFranja = new Map<string, Rec[]>();
  for (const a of pool) {
    const f = plan.get(a.id)!;
    byFranja.set(f, [...(byFranja.get(f) ?? []), a]);
  }
  const apply = async () => {
    const ops: MutateOp[] = pool.filter((a) => a.franja !== plan.get(a.id)).map((a) => ({ table: 'staffing_assignments', op: 'upsert', id: a.id, expectedRev: a.rev, data: { ...assignmentData(a), franja: plan.get(a.id)! } }));
    s.commit(ops, `Electivos repartidos en ${byFranja.size} franjas.`);
    onClose();
  };
  return (
    <Modal title={mode === 'reorganizar' ? `Reorganizar Electivos ${s.anio} (7 + 7 + 7)` : 'Repartir electivos'} onClose={onClose} wide>
      {pool.length === 0 ? (
        <p className="m-empty">No hay electivos (asignatura «Electivo»{mode === 'reorganizar' ? ' de 4 h o más' : ''}).</p>
      ) : (
        <>
          {mode === 'repartir' ? (
            <label className="m-field m-field--inline">
              <span className="m-field__label">Cantidad de franjas</span>
              <input className="m-input m-input--num" type="number" min={1} max={8} value={n} onChange={(e) => setN(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} />
            </label>
          ) : null}
          <Note>
            Se reparten {pool.length} electivos {mode === 'reorganizar' ? 'de 6 h en 3 franjas parejas' : `en ${n} franjas`} sin repetir docente en una misma franja. Revise el resultado antes de aplicar; luego puede moverlos uno a uno con «Mover a».
          </Note>
          <div className="m-grid-3">
            {[...byFranja.entries()]
              .sort((a, b) => a[0].localeCompare(b[0], 'es', { numeric: true }))
              .map(([f, xs]) => (
                <div key={f} className="m-mini">
                  <strong>
                    {f} · {xs.length} opciones
                  </strong>
                  <ul>
                    {xs.map((a) => (
                      <li key={a.id}>
                        {str(a.nombre) || 'Electivo'} <span className="muted">({s.codes.get(str(a.docente_id)) || 'sin docente'})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        </>
      )}
      <div className="row end">
        <button className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button onClick={() => void apply()} disabled={!pool.length}>
          Aplicar
        </button>
      </div>
    </Modal>
  );
}

interface FilaElectivo {
  key: string;
  id?: string;
  nombre: string;
  docente_id: string;
  horas: number;
  franja: string;
}

const FRANJAS_777 = ['Electivo 1', 'Electivo 2', 'Electivo 3'] as const;
const FRANJA_OPT_2H = 'Electivo 2 h';

/**
 * Asistente de Electivos 7 + 7 + 7: 3 franjas simultáneas de 6 h + electivo opcional de 2 h,
 * con sugerencias del catálogo oficial `oa-catalog.json` y validación en vivo de docente repetido.
 */
function AsistenteElectivos777({ s, cursos34, onClose }: { s: Staffing; cursos34: string[]; onClose: () => void }) {
  const { index } = useCatalog();
  // Foto al abrir: lo que otra persona agregue después no se toca, y lo que edite da conflicto en vez de pisarse.
  const [initialRecords] = useState(() => s.assignments.filter((a) => a.asignatura === 'ele'));
  const initialIds = useMemo(() => new Set(initialRecords.map((a) => a.id)), [initialRecords]);
  const [cursos, setCursos] = useState<string[]>(() => (cursos34.length ? cursos34 : s.plan.cursos.map((c) => c.id)));
  const [cursosCambiados, setCursosCambiados] = useState(false);
  const [filas, setFilas] = useState<FilaElectivo[]>(() => {
    const base: FilaElectivo[] = initialRecords.map((a, idx) => ({
      key: a.id,
      id: a.id,
      nombre: str(a.nombre),
      docente_id: str(a.docente_id),
      horas: Number(a.horas) || 6,
      franja: str(a.franja) || FRANJAS_777[idx % 3]!,
    }));
    return base;
  });
  const [seq, setSeq] = useState(0);

  const catalogoHc = useMemo(() => {
    const oficiales = index ? index.asignaturasDe('hc').map((a) => a.nombre) : [];
    const existentes = [
      ...s.plan.asignaturas.filter((a) => a.id === 'ele' || a.id === 'dif').map((a) => a.nombre),
      ...s.assignments.filter((a) => a.asignatura === 'ele').map((a) => str(a.nombre)),
    ];
    return [...new Set([...oficiales, ...existentes].map((x) => x.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  }, [index, s.plan.asignaturas, s.assignments]);

  const docentes = useMemo(
    () => s.teachers.slice().sort((a, b) => str(a.nombre).localeCompare(str(b.nombre), 'es')),
    [s.teachers],
  );

  const grupos = useMemo(
    () =>
      [...FRANJAS_777, FRANJA_OPT_2H].map((franja) => ({
        franja,
        horas: franja === FRANJA_OPT_2H ? 2 : 6,
        items: filas.filter((f) => f.franja === franja),
      })),
    [filas],
  );
  /** Electivos en franjas con otro nombre: se muestran para no pasarlos por alto. */
  const otras = useMemo(() => {
    const conocidas = new Set<string>([...FRANJAS_777, FRANJA_OPT_2H]);
    return [...new Set(filas.map((f) => f.franja).filter((x) => !conocidas.has(x)))].map((franja) => ({ franja, horas: 6, items: filas.filter((f) => f.franja === franja) }));
  }, [filas]);
  const visibles = useMemo(() => [...grupos, ...otras], [grupos, otras]);

  const conflictos = useMemo(() => validarFranjasElectivos(visibles), [visibles]);
  const conflictoSet = useMemo(() => new Set(conflictos.map((c) => `${c.franja}|${c.docente_id}`)), [conflictos]);

  const addFila = (franja: string, horas: number, nombre = '') => {
    const k = `n_${seq + 1}`;
    setSeq((n) => n + 1);
    setFilas((prev) => [...prev, { key: k, nombre, docente_id: '', horas, franja }]);
  };
  const patchFila = (key: string, patch: Partial<FilaElectivo>) =>
    setFilas((prev) => prev.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  const removeFila = (key: string) => setFilas((prev) => prev.filter((f) => f.key !== key));

  const completar7 = () => {
    const usados = filas.map((f) => f.nombre);
    const extras: FilaElectivo[] = [];
    let localSeq = seq;
    for (const franja of FRANJAS_777) {
      const faltan = Math.max(0, 7 - filas.filter((f) => f.franja === franja).length);
      if (!faltan) continue;
      const nombres = sugerirElectivosHc(catalogoHc, [...usados, ...extras.map((x) => x.nombre)], faltan);
      for (let i = 0; i < faltan; i++) {
        localSeq++;
        extras.push({
          key: `n_${localSeq}`,
          nombre: nombres[i] ?? '',
          docente_id: '',
          horas: 6,
          franja,
        });
      }
    }
    setSeq(localSeq);
    if (extras.length) setFilas((prev) => [...prev, ...extras]);
  };

  const autoRepartir = () => {
    const de6 = filas.filter((f) => f.franja !== FRANJA_OPT_2H);
    const mapa = distributeElectives(
      de6.map((f) => ({ id: f.key, docente_id: f.docente_id, horas: f.horas })),
      3,
    );
    setFilas((prev) => prev.map((f) => (mapa.has(f.key) ? { ...f, franja: mapa.get(f.key)! } : f)));
  };

  const toggleCurso = (id: string) => {
    setCursosCambiados(true);
    setCursos((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const aplicar = async () => {
    if (conflictos.length > 0 || !cursos.length) return;
    const ops: MutateOp[] = [];
    const keptIds = new Set<string>();
    const byId = new Map(initialRecords.map((a) => [a.id, a]));
    for (const f of filas) {
      if (!f.nombre.trim() && !f.docente_id && !f.id) continue;
      if (f.id && byId.has(f.id)) {
        keptIds.add(f.id);
        const orig = byId.get(f.id)!;
        const antes = assignmentData(orig);
        const data = {
          ...antes,
          asignatura: 'ele',
          nombre: f.nombre.trim(),
          docente_id: f.docente_id,
          horas: f.horas,
          franja: f.franja,
          cursos: !cursosCambiados && arr(orig.cursos).length ? arr(orig.cursos) : cursos,
        };
        // Solo se envía lo que cambió.
        if (JSON.stringify(data) === JSON.stringify(antes)) continue;
        ops.push({ table: 'staffing_assignments', op: 'upsert', id: f.id, expectedRev: orig.rev, data });
      } else {
        ops.push({
          table: 'staffing_assignments',
          op: 'upsert',
          id: newId('sta_'),
          expectedRev: 0,
          data: {
            anio: s.anio,
            asignatura: 'ele',
            tipo: 'SR',
            nombre: f.nombre.trim(),
            docente_id: f.docente_id,
            horas: f.horas,
            franja: f.franja,
            cursos,
          },
        });
      }
    }
    for (const id of initialIds) {
      if (!keptIds.has(id)) {
        const orig = byId.get(id)!;
        ops.push({ table: 'staffing_assignments', op: 'delete', id, expectedRev: orig.rev });
      }
    }
    s.commit(ops, 'Electivos 7 + 7 + 7 guardados.');
    onClose();
  };

  return (
    <Modal title={`Asistente Electivos 7 + 7 + 7 (${s.anio})`} onClose={onClose} wide>
      <div className="form">
        <Note>
          Configure 3 franjas simultáneas de 6 h (hasta 7 opciones por franja) más un electivo opcional de 2 h. Los nombres se sugieren desde el catálogo oficial MINEDUC (HC).
        </Note>
        <div className="field">
          <span className="field-label">Cursos participantes ({cursos.length})</span>
          <div className="chips-row" role="group" aria-label="Cursos participantes">
            {s.plan.cursos.map((c) => (
              <button key={c.id} type="button" className={`chip ${cursos.includes(c.id) ? 'active' : ''}`} aria-pressed={cursos.includes(c.id)} onClick={() => toggleCurso(c.id)}>
                {c.nombre}
              </button>
            ))}
          </div>
        </div>
        <div className="m-actions m-actions--left">
          <button type="button" className="m-btn m-btn--sm" onClick={completar7}>
            <Plus size={14} aria-hidden="true" /> Completar 7 por franja
          </button>
          <button type="button" className="m-btn m-btn--sm" onClick={autoRepartir} disabled={!filas.length}>
            <Shuffle size={14} aria-hidden="true" /> Auto-repartir sin repetir docente
          </button>
        </div>
        {conflictos.length ? (
          <div className="alert error" role="alert">
            <strong>Docente repetido en la misma franja:</strong>{' '}
            {conflictos
              .map((c) => `${s.codes.get(c.docente_id) ?? teacherLabel(s, c.docente_id)} en ${c.franja} (${c.veces}×)`)
              .join(' · ')}
          </div>
        ) : null}
        <datalist id="m-ele-catalogo">
          {catalogoHc.map((nom) => (
            <option key={nom} value={nom} />
          ))}
        </datalist>
        <div className="m-ele-grid">
          {visibles.map((g) => (
            <div key={g.franja} className="m-mini">
              <div className="m-panel__head">
                <strong>
                  {g.franja} · {g.horas} h ({g.items.length}{g.franja === FRANJA_OPT_2H ? ' opcional' : otras.some((o) => o.franja === g.franja) ? ' en otra franja' : '/7'})
                </strong>
                <button type="button" className="m-btn m-btn--sm" onClick={() => addFila(g.franja, g.horas)}>
                  <Plus size={13} aria-hidden="true" /> Opción
                </button>
              </div>
              {g.items.length ? (
                <div className="m-ele-rows">
                  {g.items.map((it) => {
                    const conf = !!it.docente_id && conflictoSet.has(`${it.franja}|${it.docente_id}`);
                    return (
                      <div key={it.key} className={`m-ele-row ${conf ? 'is-conflict' : ''}`}>
                        <input
                          className="m-input m-input--sm"
                          list="m-ele-catalogo"
                          aria-label={`Nombre del electivo en ${it.franja}`}
                          placeholder="Asignatura electiva HC…"
                          value={it.nombre}
                          onChange={(e) => patchFila(it.key, { nombre: e.target.value })}
                        />
                        <select
                          className="m-input m-input--sm"
                          aria-label={`Docente de ${it.nombre || it.franja}`}
                          value={it.docente_id}
                          onChange={(e) => patchFila(it.key, { docente_id: e.target.value })}
                        >
                          <option value="">Sin docente</option>
                          {docentes.map((t) => (
                            <option key={t.id} value={t.id}>
                              {s.codes.get(t.id) || str(t.nombre)}
                            </option>
                          ))}
                        </select>
                        <button type="button" className="m-icon-btn" aria-label={`Quitar ${it.nombre || 'opción'}`} onClick={() => removeFila(it.key)}>
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="small muted">Sin opciones todavía.</p>
              )}
            </div>
          ))}
        </div>
        <div className="row end">
          <button type="button" className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" onClick={() => void aplicar()} disabled={conflictos.length > 0 || !cursos.length}>
            Aplicar
          </button>
        </div>
      </div>
    </Modal>
  );
}

const teacherLabel = (s: Staffing, id: string) => str(s.teacherById.get(id)?.nombre) || id;
