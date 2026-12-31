import { useState } from 'react';
import { normText } from '../../../lib/banco';
import { cicloDeNivel } from '../../../lib/bancoCiclos';
import { compareCursos } from '../../../lib/historialPlan';
import { fmtNum, fmtPct, periodoDia, logroTono, UMBRAL_CRITICO, type DiaReport, type DiaOa, type PrioridadOa } from '../../../lib/informesMaterial';
import { can } from '../../../lib/nav';
import { downloadBytes, XLSX_MIME } from '../../../lib/descarga';
import { buildXlsx } from '../../../lib/xlsx';
import { useApp } from '../../../ui/context';
import { useRecordado } from '../../../ui/recordar';
import { MtDialog, MtField, MtPills, useCopy } from '../bancoComun';
import { openBancoWith } from '../BancoCiclo';
import { openPlanificadorWith } from '../planTarget';
import type { CatalogIndex } from '../../../lib/useCatalog';
import { Mapa } from './Resumen';
import { Niveles } from './Simce';
import { Pestanas } from '../../../ui/elegir';

const unicos = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
const momento = (d: Pick<DiaReport, 'periodo' | 'anio'>) => periodoDia(d.periodo) + ' ' + d.anio;
const debil = (n: number) => n === 1 || n === 2;
const contiene = (texto: string, q: string) => normText(texto).replace(/\s/g, '').includes(normText(q).replace(/\s/g, ''));

function Selector({
  label,
  value,
  options,
  change,
  nombre = (x) => x,
}: {
  label: string;
  value: string;
  options: string[];
  change: (s: string) => void;
  nombre?: (s: string) => string;
}) {
  return (
    <MtField label={label}>
      <select value={value} onChange={(e) => change(e.target.value)}>
        <option value="">Todos</option>
        {options.map((x) => (
          <option key={x} value={x}>
            {nombre(x)}
          </option>
        ))}
      </select>
    </MtField>
  );
}

function useFiltros(index: CatalogIndex, datos: Pick<DiaReport, 'curso' | 'asignatura'>[]) {
  const [ciclo, setCiclo] = useRecordado('material/Resultados.ciclo', '');
  const [curso, setCurso] = useRecordado('material/Resultados.curso', '');
  const [asig, setAsig] = useRecordado('material/Resultados.asig', '');
  const aplica = (x: Pick<DiaReport, 'curso' | 'asignatura'>) =>
    (!ciclo || cicloDeNivel(x.curso) === ciclo) && (!curso || x.curso === curso) && (!asig || x.asignatura === asig);
  const campos = (
    <>
      <Selector
        label="Ciclo"
        value={ciclo}
        options={unicos(datos.map((x) => cicloDeNivel(x.curso)))}
        change={(v) => {
          setCiclo(v);
          setCurso('');
        }}
      />
      <Selector
        label="Curso"
        value={curso}
        options={unicos(datos.filter((x) => !ciclo || cicloDeNivel(x.curso) === ciclo).map((x) => x.curso)).sort(compareCursos)}
        change={setCurso}
        nombre={index.cursoName}
      />
      <Selector label="Asignatura" value={asig} options={unicos(datos.map((x) => x.asignatura))} change={setAsig} nombre={index.asigName} />
    </>
  );
  const elegir = (c: string, a: string) => {
    setCiclo('');
    setCurso(c);
    setAsig(a);
  };
  return { campos, aplica, elegir };
}

export function Dia({ index, dia, abrir }: { index: CatalogIndex; dia: DiaReport[]; abrir: (id: string) => void }) {
  const { campos, aplica } = useFiltros(index, dia);
  const [letra, setLetra] = useState('');
  const visibles = dia.filter((d) => aplica(d) && (!letra || letra === d.letra));
  return (
    <>
      <div className="mt-form-grid c4">
        {campos}
        <Selector label="Letra" value={letra} options={unicos(dia.map((d) => d.letra))} change={setLetra} />
      </div>
      {!visibles.length && <p>No hay informes DIA para esta selección.</p>}
      <div className="mt-rs-grid">
        {visibles.map((d) => (
          <article className="mt-rs-card" key={d.id}>
            <span className="mt-muted">{momento(d)}</span>
            <h2>
              {index.cursoName(d.curso)} {d.letra} · {index.asigName(d.asignatura)}
            </h2>
            <span>
              {fmtNum(d.estudiantes)} estudiantes · {d.oas.length} OA
            </span>
            <button className="mt-btn" onClick={() => abrir(d.id)}>
              Ver detalle
            </button>
          </article>
        ))}
      </div>
    </>
  );
}

function Oa({ index, o, recursos }: { index: CatalogIndex; o: DiaOa; recursos: number }) {
  const { user } = useApp();
  const copy = useCopy();
  const info = index.oa.get(o.oa);
  const codigo = o.codigo || info?.codigo || 'Sin código';
  return (
    <article className="mt-rs-card">
      <div className="mt-rs-row">
        <h3>
          {codigo} · {o.eje || info?.eje}
        </h3>
        <strong className={o.logro === null ? '' : 'mt-rs-' + logroTono(o.logro)}>{fmtPct(o.logro)}</strong>
      </div>
      <div>
        {fmtNum(o.preguntas)} {o.preguntas === 1 ? 'pregunta' : 'preguntas'}{' '}
        {debil(o.preguntas) && <span className="mt-badge warn">señal débil</span>}
      </div>
      {info ? (
        <>
          <div>{info.descripcion}</div>
          {!!info.estandares_simce.length && (
            <details>
              <summary>Estándares SIMCE ({info.estandares_simce.length})</summary>
              {info.estandares_simce.map((e) => {
                const std = index.std.get(e.id);
                return (
                  <p key={e.id}>
                    <b>
                      {std?.codigo ?? e.id} · {std?.tema} ({e.vinculo})
                    </b>{' '}
                    {std?.descriptor_adecuado}
                  </p>
                );
              })}
            </details>
          )}
          <div className="mt-muted">
            {recursos ? fmtNum(recursos) + ' recursos publicados' : 'Sin material'}
            {!info.estandares_simce.length && ' · Sin estándar vinculado'}
          </div>
          <div className="mt-rs-actions">
            <button className="mt-btn sm" onClick={() => openBancoWith({ curso: info.curso, asignatura: info.asignatura, oa: info.id })}>
              Ver material
            </button>
            {can(user, 'material.plan_edit') && (
              <button
                className="mt-btn sm primary"
                onClick={() => openPlanificadorWith({ curso: info.curso, asignatura: info.asignatura, unidad: info.unidades[0], oas: [info.id] })}
              >
                Planificar este OA
              </button>
            )}
            <button className="mt-btn sm" onClick={() => copy(codigo + ' · ' + info.descripcion, 'OA copiado.')}>
              Copiar OA
            </button>
          </div>
        </>
      ) : (
        <span>Sin vínculo con el catálogo.</span>
      )}
    </article>
  );
}

export function Detalle({
  d,
  index,
  cerrar,
  materiales,
}: {
  d: DiaReport;
  index: CatalogIndex;
  cerrar: () => void;
  materiales: Map<string, number>;
}) {
  const [eje, setEje] = useState('');
  const [oa, setOa] = useState('');
  const [q, buscar] = useState('');
  const [bajo, setBajo] = useState(false);
  const [orden, ordenar] = useState('codigo');
  const preguntas = d.preguntas.filter(
    (p) =>
      (!eje || p.eje === eje) &&
      (!oa || p.codigo === oa) &&
      (!bajo || (p.logro !== null && p.logro < UMBRAL_CRITICO)) &&
      contiene(p.indicador + ' ' + p.n, q),
  );
  const titulo = index.cursoName(d.curso) + ' ' + d.letra + ' · ' + index.asigName(d.asignatura);
  const oas = [...d.oas].sort((a, b) =>
    orden === 'codigo' ? a.codigo.localeCompare(b.codigo, 'es', { numeric: true }) : (a.logro ?? Infinity) - (b.logro ?? Infinity),
  );
  return (
    <MtDialog
      label={titulo}
      head={
        <b>
          {titulo} · {momento(d)}
        </b>
      }
      onClose={cerrar}
    >
      <div className="mt-rs mt-rs-detalle">
        <div className="mt-rs-row">
          <b>{fmtNum(d.estudiantes)} estudiantes</b>
          <span>Logro promedio · {fmtPct(d.logro_promedio)}</span>
          <span>Avanzó de nivel · {fmtPct(d.avanza)}</span>
        </div>
        {d.niveles && (
          <Niveles
            datos={[
              ['Nivel I', d.niveles.I],
              ['Nivel II', d.niveles.II],
              ['Nivel III', d.niveles.III],
            ]}
          />
        )}
        <h2>Logro por eje</h2>
        <div className="mt-rs-grid">
          {d.ejes.map((e) => (
            <div className="mt-rs-card" key={e.eje}>
              {e.eje}
              <strong>{fmtPct(e.logro)}</strong>
            </div>
          ))}
        </div>
        <div className="mt-rs-row">
          <h2>Objetivos de aprendizaje ({oas.length})</h2>
          <MtPills
            label="Orden de OA"
            value={orden}
            onChange={ordenar}
            options={[
              { value: 'codigo', label: 'Código' },
              { value: 'logro', label: 'Menor logro' },
            ]}
          />
        </div>
        {oas.map((o, i) => (
          <Oa key={o.oa || i} {...{ index, o }} recursos={materiales.get(o.oa) ?? 0} />
        ))}
        <h2>Preguntas ({preguntas.length})</h2>
        <div className="mt-form-grid c4">
          <Selector label="OA de la pregunta" options={unicos(d.preguntas.map((p) => p.codigo))} value={oa} change={setOa} />
          <Selector label="Eje" options={unicos(d.preguntas.map((p) => p.eje))} value={eje} change={setEje} />
          <MtField label="Buscar indicador">
            <input type="search" value={q} onChange={(e) => buscar(e.target.value)} />
          </MtField>
          <label className="mt-check">
            <input type="checkbox" checked={bajo} onChange={(e) => setBajo(e.target.checked)} />
            Bajo {fmtPct(UMBRAL_CRITICO)}
          </label>
        </div>
        {!preguntas.length ? (
          <p>Sin preguntas para mostrar.</p>
        ) : (
          <div className="mt-rs-scroll">
            <table className="mt-table">
              <thead>
                <tr>
                  {['N.º', 'OA', 'Eje', 'Indicador', 'Logro', 'Parcial'].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preguntas.map((p, i) => (
                  <tr key={i}>
                    <td>{p.n}</td>
                    <td>{p.codigo}</td>
                    <td>{p.eje}</td>
                    <td>{p.indicador}</td>
                    <td>{fmtPct(p.logro)}</td>
                    <td>{fmtPct(p.parcial)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </MtDialog>
  );
}

function exportar(filas: PrioridadOa[], index: CatalogIndex) {
  const rows = [
    ['Curso', 'Asignatura', 'Medición', 'OA', 'Eje', 'Descripción', 'Logro (%)', 'Preguntas', 'Señal débil', 'Recursos', 'Estándares SIMCE'],
    ...filas.map((x) => [
      index.cursoName(x.curso),
      index.asigName(x.asignatura),
      momento(x),
      x.codigo,
      x.eje,
      x.info.descripcion,
      x.logro,
      x.preguntas,
      debil(x.preguntas) ? 'Sí' : 'No',
      x.materiales,
      x.info.estandares_simce.map((e) => index.std.get(e.id)?.codigo ?? e.id).join(', '),
    ]),
  ];
  downloadBytes('prioridades-dia.xlsx', buildXlsx([{ name: 'Prioridades', rows }]), XLSX_MIME);
}

export function Prioridades({ filas, index }: { filas: PrioridadOa[]; index: CatalogIndex }) {
  const { campos, aplica, elegir } = useFiltros(index, filas);
  const [vista, setVista] = useRecordado<'lista' | 'mapa'>('material/Resultados.prioridades', 'lista');
  const [umbral, setUmbral] = useRecordado('material/Resultados.umbral', String(UMBRAL_CRITICO));
  const [material, setMaterial] = useRecordado('material/Resultados.material', '');
  const [estandar, setEstandar] = useRecordado('material/Resultados.estandar', false);
  const [q, buscar] = useState('');
  const visibles = filas.filter(
    (x) =>
      aplica(x) &&
      (!umbral || x.logro < +umbral) &&
      (!material || (material === 'Con material') === x.materiales > 0) &&
      (!estandar || x.info.estandares_simce.length) &&
      contiene([x.codigo, x.eje, x.info.descripcion].join(' '), q),
  );
  const selector = (
    <Pestanas
      menor
      label="Cómo ver las prioridades"
      value={vista}
      onChange={setVista}
      opciones={[
        { id: 'lista', label: 'Lista' },
        { id: 'mapa', label: 'Mapa' },
      ]}
    />
  );
  if (vista === 'mapa')
    return (
      <>
        {selector}
        <Mapa
          index={index}
          filas={filas}
          onElegir={(curso, asignatura) => {
            elegir(curso, asignatura);
            setUmbral('');
            setVista('lista');
          }}
        />
      </>
    );
  return (
    <>
      {selector}
      <div className="mt-form-grid c4">
        {campos}
        <Selector label="Umbral de logro" value={umbral} options={['40', '50', '60']} change={setUmbral} nombre={(x) => 'Bajo ' + x + ' %'} />
        <Selector label="Material del banco" value={material} options={['Con material', 'Sin material']} change={setMaterial} />
        <MtField label="Buscar OA o eje">
          <input type="search" value={q} onChange={(e) => buscar(e.target.value)} />
        </MtField>
        <label className="mt-check">
          <input type="checkbox" checked={estandar} onChange={(e) => setEstandar(e.target.checked)} />
          Con estándar SIMCE
        </label>
        <button className="mt-btn" disabled={!visibles.length} onClick={() => exportar(visibles, index)}>
          Exportar a Excel
        </button>
      </div>
      <h2>OA de menor a mayor logro ({visibles.length})</h2>
      <p>Última medición de cada OA, ponderada por la cantidad de estudiantes. Una o dos preguntas dan una señal débil.</p>
      {!visibles.length && <p>No hay OA con estos filtros.</p>}
      {visibles.map((o) => (
        <div className="mt-rs-prioridad" key={o.oa}>
          <b>
            {index.cursoName(o.curso)} · {index.asigName(o.asignatura)} · {momento(o)}
          </b>
          <Oa {...{ index, o }} recursos={o.materiales} />
        </div>
      ))}
    </>
  );
}
