import { useState } from 'react';
import { CICLOS, cicloDeNivel } from '../../../lib/bancoCiclos';
import { fmtNum, fmtPct, type DiaReport, type PrioridadOa, type SimceReport, type SimceAnio } from '../../../lib/informesMaterial';
import { mediana, metaValida, resumenOa, serieSimce, correspondeDia } from '../../../lib/resultadosVista';
import { MtField } from '../bancoComun';
import type { CatalogIndex } from '../../../lib/useCatalog';
import { Cifras } from './Resumen';
import { useRecordado } from '../../../ui/recordar';
import { Pestanas } from '../../../ui/elegir';

type Datos = { index: CatalogIndex; pruebas: SimceReport[]; dia: DiaReport[] };
const metaKey = 'material.simce.metaAdecuado';
function leerMeta() {
  try {
    return metaValida(Number(sessionStorage.getItem(metaKey)));
  } catch {
    return 30;
  }
}

export function Barras({ valores, max, actual = valores[0]?.[0] }: { valores: [string, number | null][]; max: number; actual?: string }) {
  return (
    <div className="mt-rs-barras">
      {valores.map(([nombre, n]) => (
        <div key={nombre} className={nombre === actual ? 'actual' : ''}>
          <span>{nombre}</span>
          <svg role="img" aria-label={nombre + ' · ' + fmtNum(n, 1)} viewBox="0 0 100 6" preserveAspectRatio="none">
            <rect width="100" height="6" fill="var(--soft)" />
            <rect width={Math.max(0, Math.min(100, ((n ?? 0) * 100) / max))} height="6" fill="currentColor" />
          </svg>
          <b>{fmtNum(n, 1)}</b>
        </div>
      ))}
    </div>
  );
}

export function Niveles({ datos, meta }: { datos: [string, number | null][]; meta?: number }) {
  const texto = datos.map(([k, v]) => k + ' ' + fmtPct(v)).join(' · ');
  let inicio = 0;
  return (
    <div>
      <svg
        className="mt-rs-stack"
        role="img"
        aria-label={texto + (meta ? ' · Meta ' + fmtPct(meta) : '')}
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
      >
        {datos.map(([k, v], i) => {
          const x = inicio;
          inicio += v ?? 0;
          return <rect key={k} x={x} width={v ?? 0} height="8" fill={['#c57945', '#d9b756', 'var(--ok)'][i]} />;
        })}
        {meta && <path d={'M' + (100 - meta) + ' 0v8'} stroke="var(--navy)" strokeWidth="1" />}
      </svg>
      <div className="mt-muted">{texto}</div>
    </div>
  );
}

function Distribucion({ r, meta }: { r: Pick<SimceAnio, 'adecuado' | 'elemental' | 'insuficiente'>; meta?: number }) {
  if (r.adecuado === null && r.elemental === null && r.insuficiente === null) return <p>Sin datos de niveles.</p>;
  return (
    <Niveles
      datos={[
        ['Insuficiente', r.insuficiente],
        ['Elemental', r.elemental],
        ['Adecuado', r.adecuado],
      ]}
      meta={meta}
    />
  );
}

export function Panorama({ pruebas, index, dia, filas }: Datos & { filas: PrioridadOa[] }) {
  const [meta, setMeta] = useState(leerMeta);
  const total = resumenOa(filas);
  const max = Math.max(300, ...pruebas.flatMap((p) => [p.puntaje ?? 0, p.nacional ?? 0, p.gse ?? 0, p.dependencia ?? 0]));
  return (
    <>
      <Cifras
        datos={[
          ['Pruebas SIMCE', fmtNum(pruebas.length)],
          ['Informes DIA', fmtNum(dia.length)],
          ['OA medidos', fmtNum(filas.length)],
          ['OA críticos', fmtNum(total.criticos)],
          ['Críticos sin material', fmtNum(total.sinMaterial)],
          ['Mediana de avance', fmtPct(mediana(dia.map((d) => d.avanza)))],
        ]}
      />
      {!!pruebas.length && (
        <>
          <h2>Puntaje SIMCE y referencias</h2>
          <div className="mt-rs-grid">
            {pruebas.map((p) => (
              <article key={p.id} className="mt-rs-card">
                <h3>
                  {index.cursoName(p.curso)} · {p.asignatura} · {p.anio}
                </h3>
                {p.historia.some((h) => h.anio === p.anio && h.no_representativo) && (
                  <span className="mt-badge warn">Resultado no representativo</span>
                )}
                <Barras
                  max={max}
                  valores={[
                    ['Colegio', p.puntaje],
                    ['Nacional', p.nacional],
                    ['Grupo socioeconómico (GSE)', p.gse],
                    ['Dependencia', p.dependencia],
                  ]}
                />
              </article>
            ))}
          </div>
          <div className="mt-rs-row">
            <h2>Niveles de aprendizaje SIMCE</h2>
            <MtField label={'Meta de Adecuado · ' + fmtPct(meta)}>
              <input
                type="range"
                min="5"
                max="90"
                value={meta}
                onChange={(e) => {
                  const v = metaValida(+e.target.value);
                  setMeta(v);
                  try {
                    sessionStorage.setItem(metaKey, String(v));
                  } catch {
                    /* Se conserva en esta vista. */
                  }
                }}
              />
            </MtField>
          </div>
          <div className="mt-rs-grid">
            {pruebas.map((p) => (
              <article key={p.id} className="mt-rs-card">
                <h3>
                  {index.cursoName(p.curso)} · {p.asignatura} · {p.anio}
                </h3>
                {p.niveles ? (
                  <>
                    <Distribucion r={p.niveles} meta={meta} />
                    <b>{p.niveles.adecuado >= meta ? 'Meta alcanzada' : 'Bajo la meta'}</b>
                  </>
                ) : (
                  <p>Sin datos de niveles.</p>
                )}
              </article>
            ))}
          </div>
        </>
      )}
      <h2>Mapa por ciclo</h2>
      <div className="mt-rs-grid">
        {CICLOS.slice(0, 3).map(({ id }) => {
          const grupo = filas.filter((x) => x.ciclo === id);
          const resumen = resumenOa(grupo);
          return (
            <article key={id} className="mt-rs-card">
              <h3>{id}</h3>
              {pruebas
                .filter((p) => cicloDeNivel(p.curso) === id)
                .map((p) => (
                  <div key={p.id}>
                    SIMCE {index.cursoName(p.curso)} · {p.asignatura} · <b>{fmtNum(p.puntaje)}</b>
                  </div>
                ))}
              <div>Informes DIA · {dia.filter((d) => cicloDeNivel(d.curso) === id).length}</div>
              {grupo.length > 0 && (
                <>
                  <b>Logro OA · {fmtPct(resumen.promedio)}</b>
                  <span>
                    {resumen.criticos} críticos de {grupo.length} OA · {resumen.sinMaterial} sin material entre los críticos
                  </span>
                </>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}

function Puntajes({ serie }: { serie: SimceAnio[] }) {
  const xs = serie.flatMap((h) => [h.puntaje, h.nacional]).filter((n): n is number => n !== null);
  if (!xs.length) return <p>Sin puntajes.</p>;
  const min = Math.min(...xs) - 5,
    max = Math.max(...xs) + 5;
  const primero = serie[0]!.anio;
  const ancho = Math.max(300, 90 * (serie.at(-1)!.anio - primero + 1));
  const x = (a: number) => (serie.length === 1 ? ancho / 2 : 45 + ((a - primero) * (ancho - 90)) / (serie.at(-1)!.anio - primero));
  const y = (v: number) => 22 + (105 * (max - v)) / (max - min);
  return (
    <div className="mt-rs-scroll">
      <svg
        role="img"
        aria-label={serie
          .map(
            (h) => h.anio + ' colegio ' + fmtNum(h.puntaje) + ', nacional ' + fmtNum(h.nacional) + (h.no_representativo ? ', no representativo' : ''),
          )
          .join('. ')}
        viewBox={'0 0 ' + ancho + ' 175'}
        style={{ minWidth: ancho, width: '100%', maxHeight: 260 }}
      >
        {serie.map((h, i) => (
          <g key={h.anio}>
            <text x={x(h.anio)} y="166" textAnchor="middle">
              {h.anio}
              {h.no_representativo ? '*' : ''}
            </text>
            {(['puntaje', 'nacional'] as const).map((k) => {
              const v = h[k],
                prev = serie[i - 1],
                local = k === 'puntaje',
                otro = h[local ? 'nacional' : 'puntaje'],
                arriba = v !== null && (otro === null || v > otro || (v === otro && local));
              if (v === null) return null;
              return (
                <g key={k} fill={local ? 'var(--navy)' : 'var(--muted)'}>
                  {prev && prev.anio === h.anio - 1 && prev[k] !== null && (
                    <line
                      x1={x(prev.anio)}
                      x2={x(h.anio)}
                      y1={y(prev[k])}
                      y2={y(v)}
                      stroke={local ? 'var(--navy)' : 'var(--muted)'}
                      strokeWidth="2"
                      strokeDasharray={local ? 'none' : '5 3'}
                    />
                  )}
                  {local ? <circle cx={x(h.anio)} cy={y(v)} r="4" /> : <rect x={x(h.anio) - 3} y={y(v) - 3} width="6" height="6" />}
                  <text x={x(h.anio)} y={y(v) + (arriba ? -9 : 19)} textAnchor="middle">
                    {fmtNum(v)}
                  </text>
                </g>
              );
            })}
          </g>
        ))}
      </svg>
      <p>● Colegio · ■ Nacional · Los años sin datos interrumpen la línea.</p>
    </div>
  );
}

export function Simce({ index, pruebas, dia, informes, abrir }: Datos & { informes: SimceReport[]; abrir: (id: string) => void }) {
  const [id, setId] = useRecordado('material/Resultados.simce', '');
  const [modo, cambiar] = useRecordado('material/Resultados.serie', 'puntaje');
  const p = pruebas.find((x) => x.id === id) ?? pruebas[0];
  if (!p) return <p>No hay pruebas SIMCE.</p>;
  const serie = serieSimce(p, informes);
  const puente = dia.filter((d) => correspondeDia(p, d));
  return (
    <>
      <MtField label="Prueba SIMCE">
        <select value={p.id} onChange={(e) => setId(e.target.value)}>
          {pruebas.map((x) => (
            <option key={x.id} value={x.id}>
              {index.cursoName(x.curso)} · {x.asignatura} · {x.anio}
            </option>
          ))}
        </select>
      </MtField>
      <div className="mt-rs-card">
        <div className="mt-rs-row">
          <h2>
            {index.cursoName(p.curso)} · {p.asignatura} · {fmtNum(p.puntaje)} puntos
          </h2>
          <Pestanas menor className="en-fila" label="Serie anual" value={modo} onChange={cambiar} opciones={[{ id: 'puntaje', label: 'Puntaje' }, { id: 'niveles', label: 'Niveles' }]} />
        </div>
        {modo === 'puntaje' ? (
          <Puntajes serie={serie} />
        ) : (
          serie.map((h) => (
            <div key={h.anio}>
              <b>
                {h.anio}
                {h.no_representativo ? '*' : ''}
              </b>
              <Distribucion r={h} />
            </div>
          ))
        )}
        {serie.some((h) => h.no_representativo) && <p>* Resultado no representativo.</p>}
        <h3>Comparaciones oficiales</h3>
        <div className="mt-rs-row">
          <span>
            Nacional ({fmtNum(p.nacional)}) · {p.vs_nacional || '—'}
          </span>
          <span>
            GSE ({fmtNum(p.gse)}) · {p.vs_gse || '—'}
          </span>
          <span>Medición anterior · {p.vs_anterior || '—'}</span>
        </div>
        {p.nota && <p>{p.nota}</p>}
        {p.fuente && <small>Fuente · {p.fuente}</small>}
      </div>
      <h2>Ejes SIMCE · escala de 0 a 10</h2>
      {!p.ejes.length && <p>El informe no incluye ejes.</p>}
      <div className="mt-rs-grid">
        {p.ejes.map((e) => (
          <article key={e.eje} className="mt-rs-card">
            <h3>{e.eje}</h3>
            <Barras
              max={10}
              actual={String(p.anio)}
              valores={[
                ...e.historia
                  .filter((h) => h.anio < p.anio)
                  .sort((a, b) => a.anio - b.anio)
                  .map((h) => [String(h.anio), h.valor] as [string, number]),
                [String(p.anio), e.valor],
              ]}
            />
          </article>
        ))}
      </div>
      <h2>DIA del mismo nivel y asignatura</h2>
      {!puente.length ? (
        <p>Sin informes DIA asociados.</p>
      ) : (
        <div className="mt-rs-row">
          {puente.map((d) => (
            <button className="mt-btn" key={d.id} onClick={() => abrir(d.id)}>
              Ver DIA · {index.cursoName(d.curso)} {d.letra} · {index.asigName(d.asignatura)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
