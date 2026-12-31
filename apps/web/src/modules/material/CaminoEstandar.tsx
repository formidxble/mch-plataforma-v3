/**
 * Pestaña «Camino al estándar» de Trayectorias SIMCE: conecta el resultado SIMCE vigente,
 * el eje más bajo, las habilidades del estándar, la progresión de OA curso a curso,
 * el logro DIA (si existe), los recursos del banco y la versión imprimible.
 */
import { BookOpen, NotebookPen, Printer, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import {
  DEFAULT_CURSO_BY_SUBJECT,
  descripcionCorta,
  ejeDeHabilidad,
  enfoqueSimce,
  habilidadesDePrueba,
  orderCaminoSubjects,
  proximoCursoConSimce,
  significanciaTexto,
  skillBarState,
  type HabilidadCamino,
} from '../../lib/caminoEstandar';
import type { CatEstandar, CatOa } from '../../lib/catalog';
import {
  fmtNum,
  fmtPct,
  leerInformes,
  logroPorOa,
  logroTono,
  periodoDia,
  simceDeCurso,
  type LogroOa,
  type SimceReport,
} from '../../lib/informesMaterial';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { descriptor, subjectShortName, type Prueba } from '../../lib/trayectorias';
import { useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { PrintDoc } from '../../ui/PrintDoc';
import { useRecordado } from '../../ui/recordar';
import { openBancoWith } from './BancoCiclo';
import './caminoEstandar.css';
import { openPlanificadorWith } from './planTarget';
import type { CatalogIndex } from '../../lib/useCatalog';

type PaperScope = 'one' | 'all';

const NIVEL_BAR = [
  ['insuficiente', 'Insuficiente'],
  ['elemental', 'Elemental'],
  ['adecuado', 'Adecuado'],
] as const;

export interface CaminoEstandarProps {
  index: CatalogIndex;
  all: Prueba[];
  perOa: Map<string, number>;
  subject: string;
  setSubject: (s: string) => void;
  subjects: string[];
}

export function CaminoEstandar({ index, all, perOa, subject, setSubject, subjects }: CaminoEstandarProps) {
  const { user } = useApp();
  const canPlanEdit = can(user, 'material.plan_edit');
  const reports = useTables(['material_reports']);
  const [pruebaId, setPruebaId] = useRecordado('material/CaminoEstandar.pruebaId', '');
  const [skillId, setSkillId] = useRecordado('material/CaminoEstandar.skillId', '');
  const [stdCode, setStdCode] = useRecordado('material/CaminoEstandar.stdCode', '');
  const [paper, setPaper] = useState<PaperScope | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  const orderedSubjects = useMemo(() => orderCaminoSubjects(subjects), [subjects]);
  const activeSubject = orderedSubjects.includes(subject) ? subject : (orderedSubjects[0] ?? '');

  const informes = useMemo(() => leerSeguros(reports.data.material_reports), [reports.data.material_reports]);
  const diaByOa = useMemo(() => logroPorOa(informes.dia), [informes.dia]);

  const tests = useMemo(() => all.filter((p) => p.asignatura === activeSubject), [all, activeSubject]);
  const prueba = useMemo(() => {
    const exact = tests.find((t) => t.id === pruebaId);
    if (exact) return exact;
    const defCurso = DEFAULT_CURSO_BY_SUBJECT[activeSubject];
    return tests.find((t) => t.curso === defCurso) ?? tests[0] ?? null;
  }, [tests, pruebaId, activeSubject]);

  const data = useMemo(
    () => (prueba ? habilidadesDePrueba(index.cat, prueba, index.oasDeEstandar) : null),
    [index, prueba],
  );

  const skill = useMemo(() => {
    if (!data?.habilidades.length) return null;
    return data.habilidades.find((h) => h.id === skillId) ?? data.habilidades[0]!;
  }, [data, skillId]);

  const indicator = useMemo(() => {
    if (!skill?.standards.length) return null;
    return skill.standards.find((s) => s.codigo === stdCode) ?? skill.standards[0]!;
  }, [skill, stdCode]);

  // Ctrl/Cmd+P desde la vista normal también prepara la versión imprimible.
  useEffect(() => {
    let auto = false;
    const before = () => {
      flushSync(() =>
        setPaper((p) => {
          auto = p === null;
          return p ?? 'one';
        }),
      );
    };
    const after = () => {
      if (auto) setPaper(null);
      auto = false;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

  if (!prueba || !data || !skill || !indicator) return null;

  const shortSubject = subjectShortName(prueba.asignatura);
  const cursoName = index.cursoName(prueba.curso);
  const result = simceDeCurso(informes.simce, prueba.curso, prueba.asignatura);
  const nextMeasured = result ? null : proximoCursoConSimce(index.cat, tests, prueba, informes.simce);
  const focus = enfoqueSimce(result);
  const weakNames = new Set(focus.weak.map((e) => e.eje));

  const coveredCount = data.allOas.filter((o) => (perOa.get(o.id) ?? 0) > 0).length;
  const totalOas = data.allOas.length;
  const materialSummary = `${fmtNum(coveredCount)} de ${fmtNum(totalOas)} OA tienen material para preparar clases`;

  const selectSubject = (s: string) => {
    setSubject(s);
    setPruebaId('');
    setSkillId('');
    setStdCode('');
  };

  const selectPrueba = (id: string) => {
    setPruebaId(id);
    setSkillId('');
    setStdCode('');
  };

  const selectSkill = (id: string) => {
    setSkillId(id);
    setStdCode('');
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches) {
      requestAnimationFrame(() => detailRef.current?.scrollIntoView?.({ block: 'start' }));
    }
  };

  const scoreForSkill = (h: HabilidadCamino) => {
    if (!result) return null;
    const eje = ejeDeHabilidad(h.id, result);
    if (!eje) return null;
    const found = result.ejes.find((e) => e.eje === eje);
    return found && found.valor !== null ? { eje: found.eje, valor: found.valor } : null;
  };

  const title = result ? `${shortSubject} ${cursoName}, SIMCE ${result.anio}` : `${shortSubject}, camino a ${cursoName}`;

  if (paper) {
    const shownSkills = paper === 'all' ? data.habilidades : [skill];
    const docSubtitle = result
      ? `SIMCE ${result.anio}: ${fmtNum(result.puntaje)} puntos${result.niveles ? ` · ${fmtPct(result.niveles.adecuado)} Adecuado · ${fmtPct(result.niveles.insuficiente)} Insuficiente` : ''}`
      : `Sin resultado SIMCE cargado para ${cursoName}`;
    return (
      <section className="mt-ce" aria-label="Versión para imprimir de Camino al estándar">
        <div className="mt-ce-paper-bar no-print">
          <div className="mt-ce-pick" role="group" aria-label="Qué imprimir">
            <button type="button" aria-pressed={paper === 'one'} onClick={() => setPaper('one')}>
              Solo {skill.shortLabel}
            </button>
            <button type="button" aria-pressed={paper === 'all'} onClick={() => setPaper('all')}>
              Todas las habilidades
            </button>
          </div>
          <div className="mt-ce-paper-actions">
            <button type="button" className="mt-btn sm primary" onClick={() => window.print()}>
              <Printer size={14} aria-hidden="true" /> Imprimir
            </button>
            <button type="button" className="mt-btn sm" onClick={() => setPaper(null)}>
              <X size={14} aria-hidden="true" /> Volver
            </button>
          </div>
        </div>

        <PrintDoc title={title} subtitle={docSubtitle} right={`${fmtNum(coveredCount)}/${fmtNum(totalOas)} OA con material`} landscape>
          {focus.weak.length > 0 ? (
            <p className="mt-ce-paper-summary">
              <strong>Por dónde empezar:</strong> {focus.weak.map((e) => e.eje).join(', ')} ({fmtNum(focus.lowest, 1)} de 10).
            </p>
          ) : null}
          <p className="mt-ce-paper-summary">{materialSummary}.</p>

          <div className="mt-ce-paper-table-wrap">
            <table className="mt-ce-paper-table">
              <caption>OA con material sobre el total de OA de cada curso</caption>
              <thead>
                <tr>
                  <th scope="col">Habilidad</th>
                  {data.courses.map((c) => (
                    <th key={c} scope="col">
                      {index.cursoName(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.habilidades.map((h) => (
                  <tr key={h.id} className={paper === 'one' && h.id === skill.id ? 'is-current' : ''}>
                    <th scope="row">{h.shortLabel}</th>
                    {data.courses.map((c) => {
                      const list = h.oaByCourse.get(c) ?? [];
                      const n = list.filter((o) => (perOa.get(o.id) ?? 0) > 0).length;
                      return (
                        <td key={c}>
                          {!list.length ? '—' : n === 0 ? <span className="mt-ce-paper-gap">0/{list.length}</span> : `${n}/${list.length}`}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {shownSkills.map((h) => (
            <div key={h.id} className="mt-ce-paper-skill">
              <h2>{h.info.label}</h2>
              {(paper === 'all' ? h.standards : [indicator]).map((std) => (
                <div key={std.id} className="mt-ce-paper-std">
                  <h3>
                    {std.codigo} · {std.tema}
                  </h3>
                  <Levels std={std} prueba={prueba} />
                </div>
              ))}
              <CourseColumns
                courses={data.courses}
                cursoName={index.cursoName}
                oasOf={(c) => h.oaByCourse.get(c) ?? []}
                perOa={perOa}
                diaByOa={diaByOa}
                directIds={paper === 'one' ? h.directOaByStd.get(indicator.id) : undefined}
                interactive={false}
                canPlanEdit={false}
              />
            </div>
          ))}
          <p className="mt-ce-paper-foot">
            Colegio Marina de Chile · Catálogo curricular {index.cat.catalog_version}. «Sin material» indica que ningún recurso publicado del banco está etiquetado con ese OA.
          </p>
        </PrintDoc>
      </section>
    );
  }

  const firstCourse = data.courses[0] ? index.cursoName(data.courses[0]) : '';
  const lastCourse = data.courses.at(-1) ? index.cursoName(data.courses.at(-1)!) : '';

  return (
    <section className="mt-ce" aria-label="Camino al estándar">
      <Status loading={reports.loading} error={reports.error} onRetry={() => void reports.refresh()} />

      <div className="mt-ce-hero">
        <div className="mt-ce-controls">
          <div className="mt-ce-controls-left">
            <div className="mt-ce-pick" role="group" aria-label="Asignatura">
              {orderedSubjects.map((s) => (
                <button key={s} type="button" aria-pressed={s === activeSubject} onClick={() => selectSubject(s)}>
                  {subjectShortName(s)}
                </button>
              ))}
            </div>
            <div className="mt-ce-pick" role="group" aria-label="Curso evaluado">
              {tests.map((t) => {
                const res = simceDeCurso(informes.simce, t.curso, t.asignatura);
                return (
                  <button key={t.id} type="button" aria-pressed={t.id === prueba.id} onClick={() => selectPrueba(t.id)}>
                    <span>{index.cursoName(t.curso)}</span>
                    {res?.niveles ? <small>{fmtPct(res.niveles.adecuado)}</small> : null}
                  </button>
                );
              })}
            </div>
          </div>
          <button type="button" className="mt-btn sm" onClick={() => setPaper('one')}>
            <Printer size={14} aria-hidden="true" /> Versión para imprimir
          </button>
        </div>

        <h1 className="mt-ce-title">{title}</h1>

        {result ? (
          <SimcePanel report={result} />
        ) : (
          <p className="mt-ce-no-simce">
            No hay resultados SIMCE de {cursoName} cargados.
            {nextMeasured ? ` El avance de este tramo se mide en ${index.cursoName(nextMeasured.curso)}.` : ''}
          </p>
        )}

        <div className="mt-ce-focus-wrap">
          <h2 className="mt-ce-focus">
            {focus.weak.length > 0
              ? `Por dónde empezar: ${focus.weak.map((e) => e.eje).join(', ')}`
              : focus.parejos
                ? 'Los ejes tienen un resultado parejo'
                : 'Habilidades del estándar'}
          </h2>
          <p className="mt-ce-summary">
            {focus.weak.length > 0 ? `Son los ejes con menor resultado (${fmtNum(focus.lowest, 1)} de 10). ` : ''}
            {materialSummary}.
          </p>
        </div>

        <div className="mt-ce-skills" role="group" aria-label="Habilidades del estándar">
          {data.habilidades.map((h) => {
            const sc = scoreForSkill(h);
            const isWeak = sc !== null && weakNames.has(sc.eje);
            const hCovered = h.allOas.filter((o) => (perOa.get(o.id) ?? 0) > 0).length;
            return (
              <button key={h.id} type="button" className="mt-ce-skill" aria-pressed={h.id === skill.id} onClick={() => selectSkill(h.id)}>
                <span className="mt-ce-skill-name">{h.shortLabel}</span>
                {sc ? (
                  <span className={`mt-ce-skill-meta ${isWeak ? 'is-weak' : ''}`}>
                    SIMCE: {fmtNum(sc.valor, 1)} de 10{isWeak ? ' (menor)' : ''}
                  </span>
                ) : null}
                <span className="mt-ce-bars">
                  {data.courses.map((c) => {
                    const st = skillBarState(h.oaByCourse.get(c) ?? [], perOa, index.cursoName(c));
                    return <i key={c} className={`is-${st.state}`} title={st.label} role="img" aria-label={st.label} />;
                  })}
                </span>
                <span className="mt-ce-skill-count">
                  {hCovered}/{h.allOas.length} OA con material
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-ce-key">
          {firstCourse && lastCourse ? (
            <span>
              Cada barra muestra el material de un curso, de {firstCourse} a {lastCourse}.
            </span>
          ) : null}
          <span>
            <i className="mt-ce-key-chip is-full" aria-hidden="true" /> Completo
          </span>
          <span>
            <i className="mt-ce-key-chip is-part" aria-hidden="true" /> Parcial
          </span>
          <span>
            <i className="mt-ce-key-chip is-gap" aria-hidden="true" /> Sin material
          </span>
          <span>
            <i className="mt-ce-key-chip is-none" aria-hidden="true" /> Sin OA
          </span>
        </div>
      </div>

      <div className="mt-ce-body" ref={detailRef}>
        <div className="mt-ce-body-head">
          <h2>{skill.info.label}</h2>
          {skill.info.description ? <p className="mt-ce-body-desc">{skill.info.description}</p> : null}
        </div>

        {skill.standards.length > 1 ? (
          <label className="mt-ce-select">
            <span>Tema del estándar</span>
            <select value={indicator.codigo} onChange={(e) => setStdCode(e.target.value)}>
              {skill.standards.map((s) => (
                <option key={s.id} value={s.codigo}>
                  {s.codigo} · {s.tema}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="mt-ce-topic">
            <span className="mt-badge navy mono">{indicator.codigo}</span> {indicator.tema}
          </p>
        )}

        <div className="mt-ce-std-meta">
          <span className="mt-badge neutral">Eje: {indicator.eje}</span>
          <span className="mt-badge neutral">Exigido desde: {indicator.nivel_minimo}</span>
        </div>

        <Levels std={indicator} prueba={prueba} />

        <CourseColumns
          courses={data.courses}
          cursoName={index.cursoName}
          oasOf={(c) => skill.oaByCourse.get(c) ?? []}
          perOa={perOa}
          diaByOa={diaByOa}
          directIds={skill.directOaByStd.get(indicator.id)}
          interactive
          canPlanEdit={canPlanEdit}
        />
      </div>
    </section>
  );
}

/* ---------- Resultado SIMCE vigente ---------- */

function SimcePanel({ report }: { report: SimceReport }) {
  const serie = report.historia.filter((h): h is typeof h & { adecuado: number } => typeof h.adecuado === 'number' && Number.isFinite(h.adecuado));
  const anterior = serie.filter((h) => h.anio < report.anio).at(-1) ?? null;
  const diff = report.niveles && anterior ? report.niveles.adecuado - anterior.adecuado : null;
  const scoreAnt = significanciaTexto(report.vs_anterior, 'anterior');
  const scoreGse = significanciaTexto(report.vs_gse, 'comparacion');
  const scoreNac = significanciaTexto(report.vs_nacional, 'comparacion');

  return (
    <div className="mt-ce-simce">
      <div className="mt-ce-simce-main">
        {report.niveles ? (
          <>
            <p className="mt-ce-big">
              <strong>{fmtPct(report.niveles.adecuado)}</strong> de estudiantes en nivel Adecuado
            </p>
            {anterior && diff !== null ? (
              <p className="mt-ce-change">
                {fmtPct(anterior.adecuado)} en {anterior.anio}:{' '}
                {Math.abs(diff) < 0.05
                  ? 'se mantiene igual'
                  : `${diff > 0 ? 'sube' : 'baja'} ${fmtNum(Math.abs(diff), 1)} puntos porcentuales`}
              </p>
            ) : null}
            <div className="mt-ce-bar" aria-hidden="true">
              {NIVEL_BAR.map(([key]) => (
                <i key={key} className={`is-${key}`} style={{ flexGrow: Math.max(0, report.niveles![key]) }} />
              ))}
            </div>
            <ul className="mt-ce-legend">
              {NIVEL_BAR.map(([key, label]) => (
                <li key={key}>
                  <i className={`mt-ce-swatch is-${key}`} aria-hidden="true" />
                  <span>
                    {label} {fmtPct(report.niveles![key])}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-ce-big">
            <strong>{fmtNum(report.puntaje)}</strong> puntos. Esta prueba no informa porcentajes por nivel.
          </p>
        )}
      </div>

      <dl className="mt-ce-scores">
        <div>
          <dt>Puntaje del colegio</dt>
          <dd>
            {fmtNum(report.puntaje)}
            {scoreAnt ? <span>{scoreAnt}</span> : null}
          </dd>
        </div>
        {report.gse !== null ? (
          <div>
            <dt>Colegios del mismo grupo</dt>
            <dd>
              {fmtNum(report.gse)}
              {scoreGse ? <span>{scoreGse}</span> : null}
            </dd>
          </div>
        ) : null}
        {report.nacional !== null ? (
          <div>
            <dt>Promedio nacional</dt>
            <dd>
              {fmtNum(report.nacional)}
              {scoreNac ? <span>{scoreNac}</span> : null}
            </dd>
          </div>
        ) : null}
      </dl>

      {report.nota ? <p className="mt-ce-note">{report.nota}</p> : null}

      {serie.length > 1 ? (
        <div className="mt-ce-years">
          <h3>Nivel Adecuado por año</h3>
          <ol>
            {serie.map((h) => {
              const isNow = h.anio === report.anio;
              return (
                <li key={h.anio} className={isNow ? 'is-now' : ''} aria-current={isNow ? 'true' : undefined}>
                  <span>{fmtPct(h.adecuado)}</span>
                  <i style={{ height: `${Math.max(4, Math.round(h.adecuado * 0.9))}px` }} aria-hidden="true" />
                  <b>
                    {h.anio}
                    {isNow ? ' (actual)' : ''}
                  </b>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </div>
  );
}

/* ---------- Niveles del estándar ---------- */

function Levels({ std, prueba }: { std: CatEstandar; prueba: Prueba }) {
  const levels = [
    { key: 'elemental', name: 'Elemental', score: std.puntaje_elemental || prueba.puntajeElemental, text: descriptor(std, 'elemental') },
    { key: 'adecuado', name: 'Adecuado', score: std.puntaje_adecuado || prueba.puntajeAdecuado, text: descriptor(std, 'adecuado') },
    { key: 'sobre', name: 'Sobre Adecuado', score: 'Expectativa curricular', text: descriptor(std, 'sobre') },
  ] as const;

  return (
    <div className="mt-ce-levels">
      {levels.map((lv) => (
        <div key={lv.key} className={`mt-ce-level is-${lv.key}`}>
          <h4>{lv.name}</h4>
          <span className="mt-ce-level-score">{lv.score || '—'}</span>
          <p>{lv.text || 'El estándar no describe este tema en este nivel.'}</p>
        </div>
      ))}
    </div>
  );
}

/* ---------- OA curso a curso ---------- */

function CourseColumns({
  courses,
  cursoName,
  oasOf,
  perOa,
  diaByOa,
  directIds,
  interactive,
  canPlanEdit,
}: {
  courses: string[];
  cursoName: (id: string) => string;
  oasOf: (curso: string) => CatOa[];
  perOa: Map<string, number>;
  diaByOa: Map<string, LogroOa>;
  directIds?: Set<string>;
  interactive: boolean;
  canPlanEdit: boolean;
}) {
  return (
    <div className="mt-ce-courses" style={{ '--mt-ce-cols': Math.max(1, courses.length) } as CSSProperties}>
      {courses.map((c) => {
        const list = oasOf(c);
        return (
          <div key={c} className="mt-ce-course-col">
            <h4>
              <span>{cursoName(c)}</span>
              {list.length ? <small>{list.length} OA</small> : null}
            </h4>
            {!list.length ? <p className="mt-ce-empty">Sin OA de esta habilidad</p> : null}
            {list.map((oa) => {
              const mats = perOa.get(oa.id) ?? 0;
              const isDirect = Boolean(directIds?.has(oa.id));
              const dia = diaByOa.get(oa.id);
              const unidad = oa.unidades[0] ?? '';
              return (
                <article key={oa.id} className={`mt-ce-oa ${mats ? '' : 'is-gap'}`}>
                  <div className="mt-ce-oa-top">
                    <strong className="mono">{oa.codigo}</strong>
                    {isDirect ? <span className="mt-badge warn">Directo al estándar</span> : null}
                  </div>
                  <p>{descripcionCorta(oa.descripcion)}</p>
                  {dia ? (
                    <div className="mt-ce-oa-meta">
                      <span
                        className={`mt-ce-dia is-${logroTono(dia.logro)}`}
                        title={`DIA ${periodoDia(dia.periodo)} ${dia.anio} (${dia.preguntas} ${dia.preguntas === 1 ? 'pregunta' : 'preguntas'})`}
                      >
                        DIA: {fmtPct(dia.logro)}
                        {dia.preguntas > 0 && dia.preguntas <= 2 ? ' (señal débil)' : ''}
                      </span>
                    </div>
                  ) : null}
                  <div className="mt-ce-oa-actions">
                    {mats > 0 ? (
                      interactive ? (
                        <button
                          type="button"
                          className="mt-btn xs"
                          onClick={() => openBancoWith({ curso: oa.curso, asignatura: oa.asignatura, unidad, oa: oa.id })}
                          title="Abrir este OA en el banco"
                        >
                          <BookOpen size={12} aria-hidden="true" /> {mats} {mats === 1 ? 'recurso' : 'recursos'}
                        </button>
                      ) : (
                        <span className="mt-muted small">
                          {mats} {mats === 1 ? 'recurso' : 'recursos'}
                        </span>
                      )
                    ) : (
                      <span className="mt-ce-gap-text">Sin material</span>
                    )}
                    {interactive && canPlanEdit ? (
                      <button
                        type="button"
                        className="mt-btn xs"
                        onClick={() => openPlanificadorWith({ curso: oa.curso, asignatura: oa.asignatura, unidad, oas: [oa.id] })}
                        title={`Planificar ${oa.codigo}`}
                      >
                        <NotebookPen size={12} aria-hidden="true" /> Planificar
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Lectura tolerante ---------- */

function leerSeguros(rows: Rec[] | undefined) {
  return leerInformes(rows ?? []);
}
