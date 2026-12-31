/**
 * Cobertura Curricular OA y Preparación de Material, como en la plataforma anterior: avance por ciclo, verificador de
 * privacidad antes de subir un archivo y tabla por curso, asignatura y unidad con los OA cubiertos y las brechas.
 */
import { ArrowRight, ChevronDown, Copy, FolderOpen, ShieldCheck } from 'lucide-react';
import { Fragment, useMemo, useState } from 'react';
import { cicloSummary, coverageRows, privacyCheck } from '../../lib/coberturaOa';
import { can, veApuntes } from '../../lib/nav';
import { useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { useRecordado } from '../../ui/recordar';
import { textoDeArchivo } from '../../lib/revisarArchivo';
import { MtHead, MtTabs, useCopy } from './bancoComun';
import { openBancoWith } from './BancoCiclo';
import { Ensenado } from './Ensenado';
import { openPlanificadorWith } from './planTarget';
import { AportarMaterial, type ContextoAporte } from './AportarMaterial';
import { useCatalog } from '../../lib/useCatalog';
import './trayectorias.css';

const CICLOS_COV = ['1° Ciclo', '2° Ciclo', 'Enseñanza Media'];
const fmtN = (n: number) => n.toLocaleString('es-CL');
const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** Como la plataforma anterior: «41.2%», «75%». */
const fmtPct = (n: number) => `${Math.round(n * 10) / 10}%`;
const PAGE = 120;

export function Cobertura() {
  const { user, info } = useApp();
  const [aporte, setAporte] = useState<ContextoAporte | null>(null);
  const [vista, setVista] = useRecordado<'material' | 'ensenado'>('material/Cobertura.vista', 'material');
  const planifica = can(user, 'material.plan_edit');
  const t = useTables(['materials']);
  const { index, error } = useCatalog();
  const copy = useCopy();
  const materials = t.data.materials ?? [];
  const cat = index?.cat ?? null;
  const rows = useMemo(() => (cat ? coverageRows(cat, materials) : []), [cat, materials]);
  const summary = useMemo(() => (cat ? cicloSummary(cat, materials, CICLOS_COV) : []), [cat, materials]);
  // Carpeta de Drive más frecuente del material de cada unidad (para el botón de carpeta de la fila).
  const folders = useMemo(() => {
    const count = new Map<string, Map<string, number>>();
    for (const m of materials) {
      const k = `${str(m.curso)}|${str(m.asignatura)}|${str(m.unidad)}`;
      const f = str(m.folder_id);
      if ((str(m.status) || 'activo') !== 'activo' || !/^[A-Za-z0-9_-]{10,120}$/.test(f)) continue;
      const c = count.get(k) ?? new Map<string, number>();
      c.set(f, (c.get(f) ?? 0) + 1);
      count.set(k, c);
    }
    return new Map([...count.entries()].map(([k, c]) => [k, [...c.entries()].sort((a, b) => b[1] - a[1])[0]![0]]));
  }, [materials]);
  const [ciclo, setCiclo] = useRecordado('material/Cobertura.ciclo', '');
  const [curso, setCurso] = useRecordado('material/Cobertura.curso', '');
  const [asignatura, setAsignatura] = useRecordado('material/Cobertura.asignatura', '');
  const [onlyGaps, setOnlyGaps] = useRecordado('material/Cobertura.onlyGaps', true);
  const [porBrecha, setPorBrecha] = useRecordado('material/Cobertura.porBrecha', false);
  const [unidadAbierta, setUnidadAbierta] = useRecordado('material/Cobertura.unidadAbierta', '');
  const [detalle, setDetalle] = useRecordado('material/Cobertura.detalle', false);
  const [limit, setLimit] = useRecordado('material/Cobertura.limit', PAGE);
  const cursos = cat ? cat.cursos.filter((c) => rows.some((r) => r.curso === c.id && (!ciclo || r.ciclo === ciclo))) : [];
  const opciones = [...new Set(rows.filter((r) => (!ciclo || r.ciclo === ciclo) && (!curso || r.curso === curso)).map((r) => r.asignatura))];
  const filtradas = rows.filter((r) => (!asignatura || asignatura === r.asignatura) && (!ciclo || r.ciclo === ciclo) && (!curso || r.curso === curso) && (!onlyGaps || r.covered < r.oas.length));
  const shown = porBrecha ? [...filtradas].sort((a, b) => b.oas.length - b.covered - (a.oas.length - a.covered)) : filtradas;
  const grupos = new Map<string, typeof shown>();
  for (const r of shown) {
    const key = r.curso + '|' + r.asignatura;
    if (!grupos.has(key)) grupos.set(key, []);
    grupos.get(key)!.push(r);
  }
  const sinMaterial = new Set(shown.flatMap((r) => r.oas.filter((o) => !o.count).map((o) => o.id))).size;

  return (
    <section className="mt-page" aria-label="Cobertura OA y privacidad">
      {aporte ? <AportarMaterial index={index} inicial={aporte} onClose={() => setAporte(null)} /> : null}
      <MtHead title="Cobertura Curricular OA y Preparación de Material" subtitle="Identifica rápidamente qué Objetivos de Aprendizaje aún no tienen guías o pruebas, y verifica tu archivo nuevo con la barrera de privacidad antes de subirlo a Drive." />
      {veApuntes(user, info.activeYear) ? <MtTabs label="Vista de cobertura" value={vista} onChange={setVista} tabs={[{ id: 'material', label: 'Material disponible' }, { id: 'ensenado', label: 'Lo enseñado' }]} /> : null}
      <Status loading={t.loading} error={t.error ?? error} onRetry={() => void t.refresh()} />
      {!index ? (
        !error ? <p className="mt-muted">Cargando catálogo curricular…</p> : null
      ) : vista === 'ensenado' ? (
        <Ensenado index={index} />
      ) : (
        <>
          <div className="mt-cov-cards">
            {summary.map((s) => (
              <button key={s.ciclo} className={`mt-panel mt-cov-card ${ciclo === s.ciclo ? 'active' : ''}`} aria-pressed={ciclo === s.ciclo} onClick={() => (setCiclo(ciclo === s.ciclo ? '' : s.ciclo), setCurso(''), setAsignatura(''), setLimit(PAGE))}>
                <span className="mt-cov-card-top">
                  <strong>{s.ciclo}</strong>
                  <span className="mono tabular">{fmtPct(s.pct)}</span>
                </span>
                <span className={`mt-progress ${s.pct >= 40 ? 'ok' : ''}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.pct} aria-label={`Cobertura de ${s.ciclo}`}>
                  <span style={{ width: `${s.pct}%` }} />
                </span>
                <span className="mt-cov-card-foot tabular">
                  <span>
                    {fmtN(s.covered)} / {fmtN(s.total)} OA cubiertos
                  </span>
                  <span>{fmtN(s.recursos)} recursos</span>
                </span>
              </button>
            ))}
          </div>
          <Verificador />
          <div className="mt-panel mt-list-panel">
            <div className="mt-panel-head">
              <div className="mt-panel-tools left mt-cov-tools">
                <select aria-label="Ciclo" value={ciclo} onChange={(e) => (setCiclo(e.target.value), setCurso(''), setAsignatura(''), setLimit(PAGE))}>
                  <option value="">Todos los ciclos</option>
                  {CICLOS_COV.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select aria-label="Curso" value={curso} onChange={(e) => (setCurso(e.target.value), setAsignatura(''), setLimit(PAGE))}>
                  <option value="">Todos los cursos</option>
                  {cursos.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
                <select aria-label="Asignatura" value={asignatura} onChange={(e) => { setAsignatura(e.target.value); setLimit(PAGE); }}>
                  <option value="">Todas las asignaturas</option>
                  {opciones.map((id) => <option key={id} value={id}>{index.asigName(id)}</option>)}
                </select>
                <label className="mt-check">
                  <input type="checkbox" checked={onlyGaps} onChange={(e) => (setOnlyGaps(e.target.checked), setLimit(PAGE))} /> Solo unidades con OA faltantes
                </label>
                <label className="mt-check">
                  <input type="checkbox" checked={porBrecha} onChange={(e) => (setPorBrecha(e.target.checked), setLimit(PAGE))} /> Mayor brecha primero
                </label>
              </div>
              <label className="mt-check">
                <input type="checkbox" checked={detalle} onChange={(e) => setDetalle(e.target.checked)} /> Ver todas las unidades en detalle
              </label>
              <span className="mt-summary" role="status">
                Mostrando {fmtN(shown.length)} unidades · {fmtN(sinMaterial)} OA sin material
              </span>
            </div>
            {shown.length === 0 ? (
              <p className="mt-muted center">No hay unidades con estos filtros.</p>
            ) : (
              <div className="mt-table-wrap">
                <table className="mt-table mt-cov-table">
                  <thead>
                    <tr>
                      <th>Curso / Asignatura</th>
                      {detalle ? <>
                        <th>Unidad</th>
                        <th>Avance OA</th>
                        <th>OA cubiertos y brechas (clic para copiar OA)</th>
                        <th className="right">Acción</th>
                      </> : <th colSpan={4}>OA sin material por unidad · Elige una para ver el detalle</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(detalle ? shown.slice(0, limit).map((r) => [r.key, [r]] as const) : [...grupos.entries()].slice(0, limit)).map(([key, unidades]) => {
                      const primera = unidades[0]!;
                      const rotulo = `${index.cursoName(primera.curso)} · ${index.asigName(primera.asignatura)}`;
                      return <Fragment key={key}>
                        {!detalle ? <tr className="mt-cov-grupo">
                          <th scope="row">{rotulo}</th>
                          <td colSpan={4}>
                            {unidades.map((u) => (
                              <button key={u.key} type="button" className="mt-btn sm" aria-expanded={unidadAbierta === u.key} aria-label={`${rotulo} · ${u.etiqueta} · ${u.oas.length - u.covered} OA sin material`} onClick={() => setUnidadAbierta(unidadAbierta === u.key ? '' : u.key)}>
                                {u.etiqueta} · {u.oas.length - u.covered}
                              </button>
                            ))}
                          </td>
                        </tr> : null}
                        {unidades.filter((r) => detalle || r.key === unidadAbierta).map((r) => {
                      const label = `${index.cursoName(r.curso)} · ${index.asigName(r.asignatura)}`;
                      return (
                        <tr key={r.key}>
                          <td>
                            <strong className="block">{index.cursoName(r.curso)}</strong>
                            <span className="mt-muted small">{index.asigName(r.asignatura)}</span>
                          </td>
                          <td>
                            <span className="mt-badge neutral">{r.etiqueta}</span>
                          </td>
                          <td className="mt-cov-progress">
                            <span className="mt-cov-pct">
                              <span className={`mt-progress sm ${r.pct >= 70 ? 'ok' : ''}`}>
                                <span style={{ width: `${r.pct}%` }} />
                              </span>
                              <span className="mono tabular">{fmtPct(r.pct)}</span>
                            </span>
                            <span className="mt-muted small tabular">
                              {r.covered}/{r.oas.length} OA · {r.archivos === 1 ? '1 archivo' : `${r.archivos} archivos`}
                            </span>
                          </td>
                          <td>
                            <span className="mt-cov-oas">
                              {r.oas.map((o) => (
                                <button key={o.id} className={`mt-cov-oa ${o.count ? 'ok' : 'gap'}`} title={o.descripcion} onClick={() => copy(`${label} · ${o.codigo}: ${o.descripcion}`, 'OA copiado.')} aria-label={`Copiar ${o.codigo} de ${label} ${r.etiqueta}${o.count ? '' : ' (sin material)'}`}>
                                  {o.codigo}
                                  {o.count ? ` (${o.count})` : ''}
                                  {!o.count ? <Copy size={10} aria-hidden="true" /> : null}
                                </button>
                              ))}
                            </span>
                          </td>
                          <td className="right">
                            <span className="mt-row-actions">
                              <button className="mt-btn sm" onClick={() => openBancoWith({ curso: r.curso, asignatura: r.asignatura, unidad: r.unidad })} aria-label={`Explorar ${label} ${r.etiqueta}`}>
                                Explorar <ArrowRight size={12} aria-hidden="true" />
                              </button>
                              {(planifica || can(user, 'material.relocate')) && r.covered < r.oas.length ? (
                                <button className="mt-btn sm" aria-label={`Aportar a los OA sin material de ${label} ${r.etiqueta}`} onClick={() => setAporte({ curso: r.curso, asignatura: r.asignatura, unidad: r.unidad, oas: r.oas.filter((o) => !o.count).map((o) => o.id) })}>Aportar</button>
                              ) : null}
                              {planifica ? (
                                <button className="mt-btn sm" onClick={() => openPlanificadorWith({ curso: r.curso, asignatura: r.asignatura, unidad: r.unidad, title: `${index.asigName(r.asignatura)} · ${r.etiqueta}`, oas: r.oas.map((o) => o.id) })} aria-label={`Planificar ${label} ${r.etiqueta}`}>
                                  Planificar
                                </button>
                              ) : null}
                              {folders.get(r.key) ? (
                                <a className="mt-btn sm icon" href={`https://drive.google.com/drive/folders/${folders.get(r.key)}`} target="_blank" rel="noopener noreferrer" title="Abrir carpeta en Drive" aria-label={`Abrir carpeta de ${label} ${r.etiqueta} en Drive`}>
                                  <FolderOpen size={13} aria-hidden="true" />
                                </a>
                              ) : null}
                            </span>
                          </td>
                        </tr>
                      );
                        })}
                      </Fragment>;
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {(detalle ? shown.length : grupos.size) > limit ? (
              <button className="mt-btn sm mt-center" onClick={() => setLimit((n) => n + PAGE)}>
                Mostrar más {detalle ? 'unidades' : 'asignaturas'} ({fmtN((detalle ? shown.length : grupos.size) - limit)} restantes)
              </button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

/** Revisa en el navegador el nombre y texto de un archivo antes de subirlo: nada se envía ni se guarda. */
function Verificador() {
  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState('');
  const [text, setText] = useState('');
  const [fileNotice, setFileNotice] = useState('');
  const [checked, setChecked] = useState(false);
  const found = checked ? privacyCheck(text, fileName) : [];
  const canCheck = Boolean(text.trim() || fileName.trim());
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const leido = await textoDeArchivo(file);
    setText(leido ?? '');
    setFileNotice(leido === null ? `Se revisó el nombre «${file.name}». De un PDF o una imagen no se lee el contenido: pegue además el texto del documento.` : `Se revisó el nombre y el texto de «${file.name}».`);
    setChecked(true);
  };
  return (
    <div className="mt-panel mt-privacy">
      <button className="mt-collapsible-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <ShieldCheck size={17} aria-hidden="true" />
        <strong>Verificador de Privacidad (PII/NEE) antes de subir a Drive</strong>
        <span className="mt-badge navy">Regla UTP</span>
        <span className="mt-btn sm push">
          Verificar archivo <ChevronDown size={13} aria-hidden="true" />
        </span>
      </button>
      {open ? (
        <div className="mt-privacy-body">
          <p className="mt-muted">Pegue el texto del documento, escriba su nombre o elija un archivo. La revisión ocurre solo en este navegador: busca RUN, correos, teléfonos, términos clínicos (Conners, anamnesis, psicopedagógica), planes PACI/PAI/PAEC, fichas de observación o retroalimentación de aula y campos de ficha personal.</p>
          <label className="mt-field">
            <span className="mt-flabel">Nombre del archivo (opcional)</span>
            <input type="text" value={fileName} onChange={(e) => (setFileName(e.target.value), setFileNotice(''), setChecked(false))} placeholder="Ej.: Guia_U2_Fracciones_4B.docx" aria-label="Nombre del archivo a verificar" />
          </label>
          <textarea rows={5} value={text} onChange={(e) => (setText(e.target.value), setChecked(false))} placeholder="Pegue aquí el texto del documento…" aria-label="Texto a verificar" />
          {fileNotice ? <p className="mt-muted small" role="status">{fileNotice}</p> : null}
          <div className="mt-form-actions">
            <button className="mt-btn primary" onClick={() => setChecked(true)} disabled={!canCheck}>
              <ShieldCheck size={14} aria-hidden="true" /> Verificar texto y nombre
            </button>
            <label className="mt-btn">
              Elegir archivo
              <input type="file" accept=".txt,.csv,.md,.docx,.xlsx,.pptx,.pdf,text/plain" className="sr-only" onChange={(e) => void readFile(e.target.files?.[0])} />
            </label>
          </div>
          {checked ? (
            found.length === 0 ? (
              <div className="mt-okbox" role="status">
                Sin datos personales ni documentos internos detectados. Revise igual el contenido antes de subirlo.
              </div>
            ) : (
              <div className="mt-warnbox column" role="status">
                <strong>No lo suba todavía: se detectaron posibles datos personales o contenido sensible.</strong>
                <ul>
                  {found.map((f) => (
                    <li key={f.kind}>
                      {f.label}: {f.count === 1 ? '1 coincidencia' : `${f.count} coincidencias`}
                    </li>
                  ))}
                </ul>
                <span>Quite o reemplace esos datos (por ejemplo, «Estudiante 1») o cambie el archivo antes de volver a verificar.</span>
              </div>
            )
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
