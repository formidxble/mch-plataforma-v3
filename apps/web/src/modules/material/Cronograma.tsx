/**
 * Cronograma anual: las unidades de un curso y asignatura en los meses del año, con las clases previstas. Escribe en el
 * mismo registro del planificador, así la unidad se completa ahí. UTP consulta e imprime el de cualquier docente.
 */
import { ChartGantt, History, Info, Plus, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cursosDeNivel, nivelDeCurso } from '../../lib/catalog';
import { anioPorDefecto, cambiadas, conCambio, filas, MAX_SESIONES, MESES_CLASES, opsCronograma, resumenes, totales, type Alcance, type Cambio, type Fila } from '../../lib/cronograma';
import { todayIso } from '../../lib/dates';
import { normalizePlanHistory } from '../../lib/historialPlan';
import { propuestaCronograma } from '../../lib/oaPlanificacion';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useOnce, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { PrintDoc } from '../../ui/PrintDoc';
import { useRecordado } from '../../ui/recordar';
import { MtField, MtHead, MtTabs, PasosPlan } from './bancoComun';
import { useCatalog, type CatalogIndex } from '../../lib/useCatalog';

const SIN: Rec[] = [];
const clases = (n: number) => `${n} ${n === 1 ? 'clase' : 'clases'}`;

/** Cursos del catálogo que corresponden a los cursos de la persona (todos, si ve todo el colegio). */
function cursosDe(index: CatalogIndex, courses: Rec[], mios: string[]) {
  if (mios.includes('*') || !mios.length) return index.cat.cursos;
  const ids = new Set(courses.filter((c) => mios.includes(c.id)).flatMap((c) => cursosDeNivel(index.cat, nivelDeCurso(c.id) || nivelDeCurso(str(c.name))).map((x) => x.id)));
  return ids.size ? index.cat.cursos.filter((c) => ids.has(c.id)) : index.cat.cursos;
}

export function Cronograma() {
  const { user, info } = useApp();
  const t = useTables(['unit_plannings']);
  const core = useTables(['courses', 'users']);
  const { index, error } = useCatalog();
  const utp = can(user, 'material.relocate');
  const edita = can(user, 'material.plan_edit');
  const [vista, setVista] = useRecordado<'mio' | 'todos'>('material/Cronograma.vista', edita ? 'mio' : 'todos');
  const [anio, setAnio] = useRecordado('material/Cronograma.anio', () => anioPorDefecto(info.activeYear, todayIso()));
  // El mismo curso y asignatura que en el planificador.
  const [sel, setSel] = useRecordado('material/plan.sel', { curso: '', asignatura: '' });
  const [ver, setVer] = useRecordado<Alcance | null>('material/Cronograma.ver', null);
  const [cambios, setCambios] = useState<Record<string, Cambio>>({});
  const planes = t.data.unit_plannings ?? SIN;
  const cursos = index ? cursosDe(index, core.data.courses ?? SIN, user.courses) : [];
  const curso = cursos.some((c) => c.id === sel.curso) ? sel.curso : (cursos[0]?.id ?? '');
  const asigs = index ? index.asignaturasDe(curso) : [];
  const asignatura = asigs.some((a) => a.id === sel.asignatura) ? sel.asignatura : (asigs[0]?.id ?? '');
  const alcance = useMemo<Alcance>(() => ({ curso, asignatura, anio, author_id: user.id }), [curso, asignatura, anio, user.id]);
  const sucias = index ? cambiadas(todas(filas(index.cat, planes, alcance), cambios), cambios) : [];

  /** Cambiar de curso, asignatura, año o vista descarta lo que no se guardó: se pregunta antes. */
  const mover = (fn: () => void) => {
    if (sucias.length && !window.confirm('Hay cambios sin guardar en el cronograma. ¿Continuar y descartarlos?')) return;
    setCambios({});
    fn();
  };
  const elegir = (p: Partial<typeof sel>) =>
    mover(() => {
      setSel({ curso, asignatura, ...p });
    });
  const users = useMemo(() => byId(core.data.users ?? SIN), [core.data.users]);
  const docente = (id: string) => personName(users.get(id)) || 'Docente';

  return (
    <section className="mt-page" aria-label="Cronograma anual">
      <MtHead
        title="Cronograma anual"
        subtitle="Las unidades del año por mes y cuántas clases prevé para cada una."
        actions={
          <button className="mt-btn sm" onClick={() => window.print()}>
            <Printer size={14} aria-hidden="true" /> Imprimir
          </button>
        }
      />
      <PasosPlan actual="anio" />
      <div className="mt-infobox no-print">
        <Info size={16} aria-hidden="true" />
        <span>Es la misma unidad del planificador: aquí se marca cuándo va y ahí se escriben sus clases. Úselo si le sirve para organizarse; no genera pendientes.</span>
      </div>
      <Status loading={t.loading} error={t.error ?? error} onRetry={() => void t.refresh()} />

      <div className="mt-panel mt-cro-filtros no-print">
        {utp && edita ? (
          <MtTabs
            label="Vista"
            value={vista}
            onChange={(v) => mover(() => (setVer(null), setVista(v)))}
            tabs={[
              { id: 'mio', label: 'Mi cronograma' },
              { id: 'todos', label: 'De los docentes' },
            ]}
          />
        ) : null}
        <div className="mt-form-grid c4">
          <MtField label="Año">
            <select value={anio} onChange={(e) => mover(() => (setVer(null), setAnio(Number(e.target.value))))}>
              {[info.activeYear, info.activeYear + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </MtField>
          {vista === 'mio' ? (
            <>
              <MtField label="Curso">
                <select value={curso} onChange={(e) => elegir({ curso: e.target.value })}>
                  {cursos.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </MtField>
              <MtField label="Asignatura">
                <select value={asignatura} onChange={(e) => elegir({ asignatura: e.target.value })}>
                  {asigs.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nombre}
                    </option>
                  ))}
                </select>
              </MtField>
            </>
          ) : null}
        </div>
      </div>

      {!index ? null : vista === 'mio' ? (
        curso && asignatura ? (
          <Grilla key={`${curso}|${asignatura}|${anio}`} index={index} planes={planes} alcance={alcance} docente={docente(user.id)} cambios={cambios} setCambios={setCambios} editable cargando={t.loading && !planes.length} />
        ) : null
      ) : ver ? (
        <>
          <button className="mt-btn sm no-print mt-cro-volver" onClick={() => setVer(null)}>
            Volver a la lista
          </button>
          <Grilla index={index} planes={planes} alcance={ver} docente={docente(ver.author_id)} cambios={{}} setCambios={() => {}} editable={false} cargando={false} />
        </>
      ) : (
        <Lista index={index} planes={planes} anio={anio} docente={docente} onVer={setVer} />
      )}
    </section>
  );
}

/** Filas guardadas más las unidades propias que el docente agregó y aún no guarda. */
function todas(fs: Fila[], cambios: Record<string, Cambio>): Fila[] {
  const nuevas = Object.keys(cambios).filter((k) => k.startsWith('nueva:propia_'));
  return [...fs, ...nuevas.map((key) => ({ key, rec: null, unidad: '', titulo: '', meses: [], sesiones: 0, planificadas: 0 }))];
}

function Grilla({ index, planes, alcance, docente, cambios, setCambios, editable, cargando }: { index: CatalogIndex; planes: Rec[]; alcance: Alcance; docente: string; cambios: Record<string, Cambio>; setCambios: (c: Record<string, Cambio>) => void; editable: boolean; cargando: boolean }) {
  const { sync, run, toast } = useApp();
  const [busy, once] = useOnce();
  const his = useTables(['plan_history'], { enabled: editable });
  const history = useMemo(() => (his.data.plan_history ?? SIN).map(normalizePlanHistory), [his.data.plan_history]);
  const base = todas(filas(index.cat, planes, alcance), cambios);
  const list = base.map((f) => conCambio(f, cambios[f.key]));
  const sucias = cambiadas(base, cambios);
  const tot = totales(list);
  const sinTitulo = sucias.some((f) => !f.titulo.trim());
  const set = (key: string, c: Cambio) => setCambios({ ...cambios, [key]: { ...cambios[key], ...c } });
  const mes = (f: Fila, n: number) => set(f.key, { meses: f.meses.includes(n) ? f.meses.filter((x) => x !== n) : [...f.meses, n].sort((a, b) => a - b) });
  const propuesta = editable ? propuestaCronograma(index.cat, history, list, alcance) : null;
  const traer = () => {
    if (!propuesta) return;
    const next = { ...cambios };
    for (const [key, c] of Object.entries(propuesta.cambios)) next[key] = { ...next[key], ...c };
    setCambios(next);
    const n = Object.keys(propuesta.cambios).length;
    toast(`Se propusieron meses para ${n} ${n === 1 ? 'unidad' : 'unidades'} según ${propuesta.anio}. Revíselos antes de guardar.`, 'ok');
  };
  const guardar = () =>
    once(async () => {
      const ok = await run(() => sync.mutate(opsCronograma(sucias, alcance)), 'Cronograma guardado.');
      if (ok) setCambios({});
    });
  /** Solo las unidades que agregó el docente y que aún no tienen clases escritas. */
  const quitar = (f: Fila) => {
    const { [f.key]: _fuera, ...resto } = cambios;
    if (!f.rec) return setCambios(resto);
    if (!window.confirm(`¿Quitar «${f.titulo}» del cronograma y del planificador?`)) return;
    void once(async () => {
      if (await run(() => sync.mutate([{ table: 'unit_plannings', op: 'delete', id: f.rec!.id, expectedRev: f.rec!.rev }]), 'Unidad quitada.')) setCambios(resto);
    });
  };
  const hoy = todayIso();
  const mesHoy = Number(hoy.slice(0, 4)) === alcance.anio ? Number(hoy.slice(5, 7)) : 0;
  const titulo = `${index.cursoName(alcance.curso)} · ${index.asigName(alcance.asignatura)}`;
  return (
    <div className="mt-panel mt-list-panel">
      <div className="mt-panel-head no-print">
        <h2 className="mt-panel-title">
          <ChartGantt size={17} aria-hidden="true" /> {titulo} · {alcance.anio}
          {editable ? null : <span className="mt-muted small">{docente}</span>}
        </h2>
        <span className="mt-summary">
          <strong>{clases(tot.previstas)}</strong> {tot.previstas === 1 ? 'prevista' : 'previstas'} · <strong>{tot.planificadas}</strong> en el planificador
        </span>
      </div>
      <PrintDoc title="Cronograma anual" subtitle={`${titulo} · ${alcance.anio} · ${docente}`} right={`${clases(tot.previstas)} en el año`} landscape printOnlyHead>
        <div className="mt-table-wrap">
          <table className="mt-table mt-cro">
            <thead>
              <tr>
                <th>Unidad</th>
                {MESES_CLASES.map((m) => (
                  <th key={m.n} className={`mt-cro-mes ${m.n === mesHoy ? 'hoy' : ''}`} abbr={m.largo}>
                    {m.corto}
                  </th>
                ))}
                <th className="right">Clases previstas</th>
                <th className="right">En el planificador</th>
              </tr>
            </thead>
            <tbody>
              {list.map((f) => (
                <tr key={f.key}>
                  <th scope="row">
                    {editable && !f.unidad ? (
                      <input aria-label="Nombre de la unidad" value={f.titulo} maxLength={120} placeholder="Nombre de la unidad" onChange={(e) => set(f.key, { titulo: e.target.value })} />
                    ) : (
                      f.titulo
                    )}
                    {f.rec ? (
                      <a className="mt-link small block no-print" href={`#/planificador/${encodeURIComponent(f.rec.id)}`} onClick={(e) => sucias.length && !window.confirm('Hay cambios sin guardar en el cronograma. ¿Salir y descartarlos?') && e.preventDefault()}>
                        {editable ? 'Abrir en el planificador' : 'Ver en el planificador'}
                      </a>
                    ) : null}
                    {editable && !f.unidad && !f.planificadas ? (
                      <button className="mt-link small no-print" disabled={busy} onClick={() => quitar(f)} aria-label={`Quitar ${f.titulo || 'la unidad nueva'}`}>
                        Quitar
                      </button>
                    ) : null}
                  </th>
                  {MESES_CLASES.map((m) => {
                    const on = f.meses.includes(m.n);
                    return (
                      <td key={m.n} className={`mt-cro-mes ${on ? 'on' : ''}`}>
                        {editable ? (
                          <>
                            <button aria-pressed={on} aria-label={`${f.titulo || 'Unidad nueva'}, ${m.largo}`} onClick={() => mes(f, m.n)}>
                              {on ? '●' : ''}
                            </button>
                            {/* Al imprimir los botones se ocultan. */}
                            {on ? <span className="mt-cro-marca" aria-hidden="true">●</span> : null}
                          </>
                        ) : on ? (
                          <span aria-label={m.largo}>●</span>
                        ) : null}
                      </td>
                    );
                  })}
                  <td className="right">
                    {editable ? (
                      <input
                        className="mt-cro-num"
                        type="number"
                        min={0}
                        max={MAX_SESIONES}
                        aria-label={`Clases previstas de ${f.titulo || 'la unidad nueva'}`}
                        value={f.sesiones || ''}
                        onChange={(e) => set(f.key, { sesiones: Math.min(MAX_SESIONES, Math.max(0, Math.trunc(Number(e.target.value)) || 0)) })}
                      />
                    ) : (
                      f.sesiones || '—'
                    )}
                  </td>
                  <td className="right tabular">{f.planificadas || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </PrintDoc>
      {!list.length ? <p className="mt-muted center">Esta asignatura no tiene unidades en el catálogo. Agregue las suyas.</p> : null}
      {editable ? (
        <div className="mt-form-actions mt-cro-pie no-print">
          <button className="mt-btn sm" onClick={() => set(`nueva:propia_${newId('')}`, { titulo: '' })}>
            <Plus size={14} aria-hidden="true" /> Agregar unidad propia
          </button>
          {propuesta ? (
            <button className="mt-btn sm" disabled={busy} onClick={traer} title="Completa solo las unidades sin meses marcados">
              <History size={14} aria-hidden="true" /> Traer meses de {propuesta.anio}
            </button>
          ) : null}
          <span className="mt-muted small push">{sinTitulo ? 'Escriba el nombre de la unidad que agregó.' : sucias.length ? `${sucias.length} ${sucias.length === 1 ? 'unidad sin guardar' : 'unidades sin guardar'}` : ''}</span>
          <button className="mt-btn primary" disabled={!sucias.length || sinTitulo || busy || cargando} onClick={() => void guardar()}>
            Guardar cronograma
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Lista({ index, planes, anio, docente, onVer }: { index: CatalogIndex; planes: Rec[]; anio: number; docente: (id: string) => string; onVer: (a: Alcance) => void }) {
  const [q, setQ] = useRecordado('material/Cronograma.q', '');
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const list = resumenes(planes, anio)
    .map((r) => ({ ...r, nombre: docente(r.author_id), cursoN: index.cursoName(r.curso), asigN: index.asigName(r.asignatura) }))
    .filter((r) => !q.trim() || norm(`${r.nombre} ${r.cursoN} ${r.asigN}`).includes(norm(q.trim())))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.cursoN.localeCompare(b.cursoN, 'es', { numeric: true }) || a.asigN.localeCompare(b.asigN, 'es'));
  return (
    <div className="mt-panel mt-list-panel">
      <div className="mt-panel-head">
        <h2 className="mt-panel-title">Cronogramas de {anio}</h2>
        <div className="mt-panel-tools">
          <input type="search" aria-label="Buscar docente, curso o asignatura" placeholder="Buscar docente, curso o asignatura" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {list.length ? (
        <div className="mt-table-wrap">
          <table className="mt-table">
            <thead>
              <tr>
                <th>Docente</th>
                <th>Curso</th>
                <th>Asignatura</th>
                <th className="right">Unidades</th>
                <th className="right">Clases previstas</th>
                <th className="right">En el planificador</th>
                <th aria-label="Acción" />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.key}>
                  <td>{r.nombre}</td>
                  <td>{r.cursoN}</td>
                  <td>{r.asigN}</td>
                  <td className="right tabular">{r.unidades}</td>
                  <td className="right tabular">{r.previstas || '—'}</td>
                  <td className="right tabular">{r.planificadas || '—'}</td>
                  <td className="right">
                    <button className="mt-link" onClick={() => onVer({ curso: r.curso, asignatura: r.asignatura, anio, author_id: r.author_id })} aria-label={`Ver cronograma de ${r.nombre}, ${r.cursoN}, ${r.asigN}`}>
                      Ver
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-muted center">{q.trim() ? 'Ningún cronograma coincide con la búsqueda.' : `Todavía no hay cronogramas de ${anio}.`}</p>
      )}
    </div>
  );
}
