/** Módulo Clases y Material (carga diferida): mi planificación, banco por ciclo, buscador, currículo y SIMCE, cobertura, revisión UTP y reubicaciones. */
import { estandaresDeOas, evaluacionDesdeEstandar, nivelesDe } from '../../lib/estandaresPlan';
import type { Nivel } from '../../lib/trayectorias';
import { EstandaresUnidad } from './EstandaresUnidad';
import { useMemo, useState } from 'react';
import { anonymize } from '../../lib/anonymize';
import { displayName, lessonOptions } from '../../lib/banco';
import { can } from '../../lib/nav';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp, useTables } from '../../ui/context';
import { Badge, Card, Check, Empty, Page, Select, Status, Table, TextArea, TextInput } from '../../ui/kit';
import { match, navigate } from '../../ui/router';
import { cicloDePath } from '../../lib/bancoCiclos';
import { BancoCiclo } from './BancoCiclo';
import { useBanco } from './bancoComun';
import { Buscador } from './Buscador';
import { MiPlanificacion } from './MiPlanificacion';
import { ResultadosDia } from './ResultadosDia';
import { Reubicaciones } from './Reubicaciones';
import { VistaPrevia } from './VistaPrevia';
import { Cobertura } from './Cobertura';
import { Cronograma } from './Cronograma';
import { Curriculo } from './Curriculo';
import { CurriculoFields, OaPicker } from './CurriculoFields';
import { Evaluaciones } from './Evaluaciones';
import { HistorialPlanificacion } from './HistorialPlanificacion';
import { Trayectorias } from './Trayectorias';
import { Copias } from './Copias';
import { RevisionDocente } from './RevisionDocente';
import { mesesDe, MESES_CLASES, sesionesDe } from '../../lib/cronograma';
import { objetivoDesdeOa } from '../../lib/oaPlanificacion';
import { planTargetFor } from './planTarget';
import { CopiarPlan, CorrerClases } from './FechasPlan';
import { useOaContexto } from './useOaContexto';
import { useBasket } from './useBasket';
import { useCatalog } from './useCatalog';

export default function Material({ path }: { path: string }) {
  const plan = match('/planificador/:id', path);
  if (plan) return <PlanEditor id={plan.id!} />;
  if (path === '/planificador') return <Planificador />;
  if (path === '/curriculo') return <Curriculo />;
  if (path === '/cobertura') return <Cobertura />;
  if (path === '/trayectorias') return <Trayectorias />;
  if (path === '/copias') return <Copias />;
  if (path === '/revision-material') return <RevisionDocente />;
  if (path === '/cronograma') return <Cronograma />;
  if (path === '/evaluaciones') return <Evaluaciones />;
  if (path === '/mi-planificacion') return <MiPlanificacion />;
  if (path === '/historial-planificacion') return <HistorialPlanificacion />;
  if (path === '/buscador') return <Buscador />;
  if (path === '/resultados-dia') return <ResultadosDia />;
  if (path === '/reubicaciones') return <Reubicaciones />;
  return <BancoCiclo key={path} ciclo={cicloDePath(path)} />;
}

function Planificador() {
  const { user } = useApp();
  const t = useTables(['unit_plannings']);
  const { index } = useCatalog();
  const [mine, setMine] = useState(true);
  const [copiar, setCopiar] = useState<Rec | null>(null);
  const copia = can(user, 'material.plan_edit');
  const list = (t.data.unit_plannings ?? []).filter((p) => !mine || p.author_id === user.id).sort((a, b) => str(a.curso).localeCompare(str(b.curso)) || str(a.unidad).localeCompare(str(b.unidad)));
  return (
    <Page
      title="Planificador de unidades"
      actions={
        <>
          <a className="button-like ghost" href="#/cronograma">
            Cronograma anual
          </a>
          {can(user, 'material.plan_edit') ? <button onClick={() => navigate(`/planificador/${newId('upl_')}`)}>Nueva unidad</button> : null}
        </>
      }
    >
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      <Check label="Solo mis planificaciones" checked={mine} onChange={setMine} />
      <Table
        head={['Unidad', 'Curso', 'Asignatura', 'Año', 'Clases', 'Estado', ...(copia ? [''] : [])]}
        empty="Aún no hay planificaciones."
        rows={list.map((p) => [
          <a href={`#/planificador/${encodeURIComponent(p.id)}`}>{str(p.title) || 'Sin título'}</a>,
          index ? index.cursoName(str(p.curso)) : str(p.curso),
          index ? index.asigName(str(p.asignatura)) : str(p.asignatura),
          str(p.anio),
          String(Array.isArray(p.lessons) ? p.lessons.length : 0),
          <Badge tone={p.status === 'revisada' ? 'ok' : 'neutral'}>{str(p.status) || 'borrador'}</Badge>,
          ...(copia
            ? [
                <button className="ghost small" onClick={() => setCopiar(p)} aria-label={`Copiar ${str(p.title) || 'planificación sin título'}`}>
                  Copiar
                </button>,
              ]
            : []),
        ])}
      />
      {copiar ? <CopiarPlan plan={copiar} onClose={() => setCopiar(null)} /> : null}
    </Page>
  );
}

interface Lesson {
  numero: number;
  fecha_estimada: string;
  objetivo: string;
  actividades: string;
  evaluacion: string;
  material_ids: string[];
}

function PlanEditor({ id }: { id: string }) {
  const { user, sync, run, call } = useApp();
  const t = useTables(['unit_plannings', 'materials']);
  const record = (t.data.unit_plannings ?? []).find((p) => p.id === id);
  const editable = !record || record.author_id === user.id || can(user, 'material.relocate');
  const { index, error: catError } = useCatalog();
  const banco = useBanco();
  const [f, setF] = useState<{ title: string; curso: string; asignatura: string; unidad: string; anio: number; oas: string[]; observations: string; status: string; lessons: Lesson[] } | null>(null);
  const [aiConsent, setAiConsent] = useState(false);
  const [correr, setCorrer] = useState<number | null>(null);
  const [copiar, setCopiar] = useState(false);
  const [preview, setPreview] = useState<Rec | null>(null);
  const basket = useBasket();
  const materials = t.data.materials ?? [];
  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const form = useMemo(() => {
    // Unidad nueva pedida desde resultados, estándares o cobertura: llega con su curso y sus OA.
    const pedido = record ? null : planTargetFor(id);
    return (
      f ?? {
        title: str(record?.title) || (pedido?.title ?? ''),
        curso: str(record?.curso) || (pedido?.curso ?? ''),
        asignatura: str(record?.asignatura) || (pedido?.asignatura ?? ''),
        unidad: str(record?.unidad) || (pedido?.unidad ?? ''),
        anio: Number(record?.anio) || new Date().getFullYear(),
        oas: Array.isArray(record?.oas) ? (record!.oas as string[]) : (pedido?.oas ?? []),
        observations: str(record?.observations),
        status: str(record?.status) || 'borrador',
        lessons: Array.isArray(record?.lessons) ? (record!.lessons as Lesson[]) : [],
      }
    );
  }, [f, record, id]);
  const contexto = useOaContexto(form.curso, form.asignatura);
  const set = (patch: Partial<typeof form>) => setF({ ...form, ...patch });
  /** Material sugerido: el de la cesta y el de la misma unidad (o asignatura) del banco. */
  const matOptions = useMemo(() => lessonOptions(materials, { curso: form.curso, asignatura: form.asignatura, unidad: form.unidad, oas: form.oas }, basket.ids), [materials, form.curso, form.asignatura, form.unidad, form.oas, basket.ids]);
  const conOaElegido = (m: Rec) => Array.isArray(m.oas) && m.oas.some((o) => typeof o === 'string' && form.oas.includes(o));
  const setLesson = (i: number, patch: Partial<Lesson>) => set({ lessons: form.lessons.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const cursoLabel = index ? index.cursoName(form.curso) : form.curso;
  const asigLabel = index ? index.asigName(form.asignatura) : form.asignatura;
  const oaLabels = form.oas.map((id) => index?.oa.get(id)?.codigo ?? id);
  /** Estándares SIMCE de los OA elegidos (se recalculan al guardar). */
  const standards = index ? [...new Set(form.oas.flatMap((id) => index.oa.get(id)?.estandares_simce.map((e) => e.id) ?? []))].sort() : ((record?.standards_simce as string[] | undefined) ?? []);

  const elegidos = index ? form.oas.flatMap((oid) => index.oa.get(oid) ?? []) : [];
  const estandares = index ? estandaresDeOas(elegidos, index.std) : [];

  const previstas = sesionesDe(record ?? null);
  const mesesPrevistos = mesesDe(record ?? null);
  const meses = MESES_CLASES.filter((m) => mesesPrevistos.includes(m.n));

  const save = async () => {
    const data = { ...(record ?? {}), title: form.title.trim(), curso: form.curso.trim(), asignatura: form.asignatura.trim(), unidad: form.unidad.trim(), anio: form.anio, oas: form.oas, observations: form.observations, status: form.status, lessons: form.lessons.map((l, i) => ({ ...l, numero: i + 1 })), school_week_ids: record?.school_week_ids ?? [], standards_simce: standards };
    const ok = await run(() => sync.mutate([{ table: 'unit_plannings', op: 'upsert', id, expectedRev: record?.rev ?? 0, data }]), 'Planificación guardada.');
    if (ok) setF(null);
  };

  const suggest = async () => {
    const prompt = anonymize(
      `Propón una secuencia de ${Math.max(form.lessons.length, 4)} clases para la unidad "${form.title}" de ${asigLabel} en ${cursoLabel}, alineada a los OA ${form.oas.map((id) => { const o = index?.oa.get(id); return o ? `${o.codigo} (${o.descripcion})` : id; }).join('; ') || '(sin indicar)'}${estandares.length ? `. Estándares SIMCE a los que apunta: ${estandares.slice(0, 8).map((e) => evaluacionDesdeEstandar(e.std, nivelesDe(e.std)[0]?.nivel ?? 'adecuado') || e.std.tema).join('; ')}` : ''}. Para cada clase: objetivo, actividades (inicio, desarrollo, cierre) y evaluación formativa. Formato breve en viñetas.`,
      [],
    );
    const res = await run(() => call<{ text: string }>('API_MATERIAL', 'ai.complete', { prompt, anonymized: true, purpose: 'planificacion' }));
    if (res?.text) set({ observations: `${form.observations ? `${form.observations}\n\n` : ''}Sugerencia IA (revisar y adaptar):\n${res.text}` });
  };

  if (!record && t.loading) return <p className="muted">Cargando…</p>;
  return (
    <Page title={record ? 'Editar unidad' : 'Nueva unidad'} actions={
        <>
          {record && can(user, 'material.plan_edit') ? (
            <button className="ghost" disabled={!!f} title={f ? 'Guarde los cambios antes de copiar' : undefined} onClick={() => setCopiar(true)}>
              Copiar a otro curso o año
            </button>
          ) : null}
          <a className="button-like ghost" href="#/planificador">
            Volver
          </a>
        </>
      }
    >
      <Status loading={t.loading} error={t.error} />
      <Card>
        <div className="form">
          <TextInput label="Título de la unidad" value={form.title} onChange={(v) => set({ title: v })} />
          <div className="row wrap">
            <CurriculoFields index={index} curso={form.curso} asignatura={form.asignatura} unidad={form.unidad} onChange={(patch) => set(patch)} />
            {can(user, 'material.relocate') ? (
              <Select label="Estado" value={form.status} onChange={(v) => set({ status: v })} options={[{ value: 'borrador', label: 'Borrador' }, { value: 'revisada', label: 'Revisada por UTP' }]} />
            ) : null}
          </div>
          {catError ? <div className="alert warn">{catError}</div> : null}
        </div>
      </Card>
      <Card title={`Objetivos de Aprendizaje (${form.oas.length})`}>
        <OaPicker index={index} curso={form.curso} asignatura={form.asignatura} unidad={form.unidad} value={form.oas} onChange={(oas) => set({ oas })} disabled={!editable} contexto={contexto} />
        {form.oas.length ? <p className="small muted">Seleccionados: {oaLabels.join(', ')}</p> : null}
        {index ? <EstandaresUnidad index={index} estandares={estandares} /> : null}
      </Card>
      <Card title={`Clases (${form.lessons.length}${previstas ? ` de ${previstas} previstas` : ''})`} actions={editable ? <button className="ghost" onClick={() => set({ lessons: [...form.lessons, { numero: form.lessons.length + 1, fecha_estimada: '', objetivo: '', actividades: '', evaluacion: '', material_ids: [] }] })}>+ Clase</button> : null}>
        {meses.length ? (
          <p className="small muted">
            En el <a href="#/cronograma">cronograma anual</a>: {meses.map((m) => m.largo).join(', ')}.
          </p>
        ) : null}
        {form.lessons.length === 0 ? <Empty>Agregue las clases de la unidad.</Empty> : null}
        {form.lessons.map((l, i) => (
          <div key={i} className="lesson">
            <div className="row between">
              <strong>Clase {i + 1}</strong>
              {editable ? (
                <span className="row">
                  {l.fecha_estimada && form.asignatura ? (
                    <button className="ghost small" onClick={() => setCorrer(i)} aria-label={`Correr clases desde la ${i + 1}`}>
                      Correr desde aquí
                    </button>
                  ) : null}
                  <button className="ghost danger small" onClick={() => set({ lessons: form.lessons.filter((_, j) => j !== i) })}>
                    Quitar
                  </button>
                </span>
              ) : null}
            </div>
            <div className="row wrap">
              <TextInput label="Fecha estimada" type="date" value={l.fecha_estimada} onChange={(v) => setLesson(i, { fecha_estimada: v })} />
              <TextInput label="Objetivo" value={l.objetivo} onChange={(v) => setLesson(i, { objetivo: v })} />
              {editable && index && form.oas.length ? (
                <Select
                  label="Tomar el objetivo de un OA"
                  value=""
                  placeholder="Elegir OA…"
                  onChange={(v) => {
                    const o = index.oa.get(v);
                    if (o) setLesson(i, { objetivo: [l.objetivo.trim(), objetivoDesdeOa(o)].filter(Boolean).join(' / ') });
                  }}
                  options={form.oas.flatMap((oid) => {
                    const o = index.oa.get(oid);
                    return o ? [{ value: oid, label: objetivoDesdeOa(o).slice(0, 110) }] : [];
                  })}
                />
              ) : null}
            </div>
            {editable && elegidos.some((o) => contexto.sugerencias[o.id]) ? (
              <Select
                label="Tomar una sugerencia para guías"
                value=""
                placeholder="Elegir OA…"
                onChange={(v) => contexto.sugerencias[v] && setLesson(i, { actividades: [l.actividades.trim(), contexto.sugerencias[v]].filter(Boolean).join('\n') })}
                options={elegidos.flatMap((o) => (contexto.sugerencias[o.id] ? [{ value: o.id, label: `${o.codigo} · ${contexto.sugerencias[o.id]}`.slice(0, 110) }] : []))}
              />
            ) : null}
            <TextArea label="Actividades" value={l.actividades} onChange={(v) => setLesson(i, { actividades: v })} rows={3} />
            {editable && estandares.length ? (
              <Select
                label="Tomar la evaluación de un estándar SIMCE"
                value=""
                placeholder="Elegir estándar y nivel…"
                onChange={(v) => {
                  const [sid, nivel] = v.split('|');
                  const e = estandares.find((x) => x.std.id === sid);
                  if (e) setLesson(i, { evaluacion: [l.evaluacion.trim(), evaluacionDesdeEstandar(e.std, nivel as Nivel)].filter(Boolean).join(' / ') });
                }}
                options={estandares.flatMap(({ std }) => nivelesDe(std).map((n) => ({ value: `${std.id}|${n.nivel}`, label: `${std.codigo} · ${n.label}: ${n.texto}`.slice(0, 110) })))}
              />
            ) : null}
            <TextInput label="Evaluación" value={l.evaluacion} onChange={(v) => setLesson(i, { evaluacion: v })} />
            <Select
              label="Material del banco (opcional)"
              value=""
              onChange={(v) => v && setLesson(i, { material_ids: [...new Set([...(l.material_ids ?? []), v])] })}
              placeholder={basket.ids.length ? `Agregar material (cesta: ${basket.ids.length})…` : 'Agregar material…'}
              options={matOptions.filter((m) => !(l.material_ids ?? []).includes(m.id)).map((m) => ({ value: m.id, label: `${basket.has(m.id) ? 'Cesta · ' : conOaElegido(m) ? 'Con sus OA · ' : ''}${displayName(m)}` }))}
            />
            {(l.material_ids ?? []).length ? (
              <ul className="lesson-materials">
                {(l.material_ids ?? []).map((mid) => {
                  const m = matById.get(mid);
                  return (
                    <li key={mid}>
                      {m ? (
                        <button className="link small" onClick={() => setPreview(m)}>
                          {displayName(m)}
                        </button>
                      ) : (
                        <span className="small muted">Material no disponible</span>
                      )}
                      {editable ? (
                        <button className="ghost small" onClick={() => setLesson(i, { material_ids: (l.material_ids ?? []).filter((x) => x !== mid) })} aria-label={`Quitar material de la clase ${i + 1}`}>
                          Quitar
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        ))}
      </Card>
      <Card title="Observaciones">
        <TextArea label="Observaciones" value={form.observations} onChange={(v) => set({ observations: v })} rows={5} />
        <div className="ai-box">
          <Check label="Confirmo que no incluyo datos personales en esta planificación" checked={aiConsent} onChange={setAiConsent} />
          <button className="ghost" disabled={!aiConsent || !form.title} onClick={suggest}>
            Sugerir secuencia con IA
          </button>
        </div>
      </Card>
      {copiar && record ? <CopiarPlan plan={record} onClose={() => setCopiar(false)} /> : null}
      {correr !== null ? <CorrerClases lessons={form.lessons} desde={correr} curso={form.curso} asignatura={form.asignatura} autor={str(record?.author_id) || user.id} onClose={() => setCorrer(null)} onAplicar={(lessons) => set({ lessons })} /> : null}
      {preview ? <VistaPrevia material={preview} data={banco} onClose={() => setPreview(null)} /> : null}
      {editable ? (
        <div className="row end sticky-actions">
          <button onClick={save} disabled={!form.title.trim()}>
            Guardar planificación
          </button>
        </div>
      ) : null}
    </Page>
  );
}
