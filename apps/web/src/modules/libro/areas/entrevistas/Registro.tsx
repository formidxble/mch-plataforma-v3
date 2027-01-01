/** Registro de entrevistas por periodo, perfil y funcionario, con el avance de las metas. */
import { Download, FileUp, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { formatDate } from '../../../../lib/dates';
import { avanceMeta, conteosPapel, ESTAMENTOS, estamentoLabel, filasRegistro, firmadasPorEntrevista, metasDe, papelPorCurso, MESES_ESCOLARES, PERIODOS, SEMESTRES_Y_ANIO, rangoPeriodo, resumenPersonas, type FilaRegistro } from '../../../../lib/libroEntrevistas';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { buildXlsx } from '../../../../lib/xlsx';
import { str, useApp } from '../../../../ui/context';
import { Badge, downloadBase64, Table } from '../../../../ui/kit';
import { PrintDoc } from '../../../../ui/PrintDoc';
import { recordar, usePedido, useRecordado } from '../../../../ui/recordar';
import { Barra, EnlaceEstudiante, href, SelectCurso, veTodas, type Datos } from './datos';
import { SubirFirmadas } from './Firmadas';
import { EnTitulo, Periodos } from '../../../../ui/Fecha';

const PAGINA = 100;

/** Filas del registro del año y conteo en papel, una sola vez por cambio de datos. */
export function useRegistro(d: Datos, periodo: string) {
  const { info } = useApp();
  const year = info.activeYear;
  const { events, agreements, users, coursesById, results } = d;
  const filas = useMemo(() => filasRegistro(events, agreements, { users, courses: coursesById }, rangoPeriodo(year, periodo)), [events, agreements, users, coursesById, year, periodo]);
  const recs = useMemo(() => papelPorCurso(results, year), [results, year]);
  const papel = useMemo(() => conteosPapel(recs.values()), [recs]);
  return { year, filas, recs, papel };
}

export function Registro({ d }: { d: Datos }) {
  const { user, call, run } = useApp();
  const todas = veTodas(user);
  // `?copia=sin|con`, `?de=mias` y `?para=<entrevista>`: así llegan los pendientes y la ficha de una entrevista.
  const pedido = usePedido((p) => {
    recordar('entrevistas/Registro.copia', ['sin', 'con'].includes(p.get('copia') ?? '') ? p.get('copia') : '');
    recordar('entrevistas/Registro.periodo', 'anio');
    recordar('entrevistas/Registro.perfil', '');
    recordar('entrevistas.curso', '');
    recordar('entrevistas/Registro.quien', todas && p.get('de') !== 'mias' ? '' : user.id);
  });
  const [para, setPara] = useState<string | null>(pedido.get('para'));
  const [copia, setCopia] = useRecordado<'' | 'sin' | 'con'>('entrevistas/Registro.copia', '');
  const [periodo, setPeriodo] = useRecordado('entrevistas/Registro.periodo', 'anio');
  const [perfil, setPerfil] = useRecordado('entrevistas/Registro.perfil', '');
  const [quien, setQuien] = useRecordado('entrevistas/Registro.quien', todas ? '' : user.id);
  const [curso, setCurso] = useRecordado('entrevistas.curso', '');
  const [n, setN] = useRecordado('entrevistas/Registro.n', PAGINA);
  const { year, filas, papel } = useRegistro(d, periodo);
  const visibles = filas.filter((f) => (todas || f.userId === user.id) && (!perfil || f.estamento === perfil) && (!curso || f.courseId === curso));
  const deQuien = visibles.filter((f) => !quien || (quien === 'reservadas' ? !f.userId : f.userId === quien));
  const copias = useMemo(() => firmadasPorEntrevista(d.evidences), [d.evidences]);
  // Lo reservado no dice si tiene copia, y a una cita sin asistencia no le corresponde.
  const conCopia = (f: FilaRegistro): '' | 'sin' | 'con' => (f.tipo !== 'entrevista' || f.reservada ? '' : copias.has(f.id) ? 'con' : 'sin');
  const lista = deQuien.filter((f) => !copia || conCopia(f) === copia);
  const resumen = resumenPersonas(visibles);
  const metas = metasDe(d.config);
  const conMeta = Object.keys(metas).filter((id) => (todas || id === user.id) && d.users.get(id)?.status === 'active' && (!quien || id === quien));
  const nombrePeriodo = PERIODOS.find((p) => p.value === periodo)!.label;
  const realizadas = lista.filter((f) => f.tipo === 'entrevista').length;
  const quienes = (f: FilaRegistro) => (f.userId ? d.persona(f.userId) || str(f.rec.responsible_name) || 'Funcionario' : 'Reservada');

  // Se imprime la lista completa, no solo la parte que se está mostrando.
  const abrirCopia = async (a: Rec) => {
    const r = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: a.id }));
    if (r) downloadBase64(r.name, r.mimeType, r.dataBase64);
  };
  const imprimir = () => {
    flushSync(() => setN(Infinity));
    window.print();
  };
  const exportar = () =>
    downloadBytes(
      `entrevistas-${year}-${periodo}.xlsx`,
      buildXlsx([
        { name: 'Entrevistas', rows: [['Fecha', 'Resultado', 'Estudiante', 'Curso', 'Entrevistador(a)', 'Perfil', 'Motivo', 'Copia firmada'], ...lista.map((f) => [f.date, f.tipo === 'entrevista' ? 'Realizada' : 'No asistió', d.estudiante(f.studentId), d.curso(f.courseId), quienes(f), estamentoLabel(f.estamento), f.reservada ? 'Reservada' : f.motivo, { con: 'Sí', sin: 'No', '': '' }[conCopia(f)]])] },
        { name: 'Por funcionario', rows: [['Funcionario', 'Realizadas', 'No asistió', 'Total', 'Estudiantes', 'Última'], ...resumen.map((r) => [r.userId ? d.persona(r.userId) : 'Reservadas (sin autor visible)', r.realizadas, r.noAsistio, r.realizadas + r.noAsistio, r.estudiantes, r.ultima])] },
      ]),
      XLSX_MIME,
    );

  return (
    <>
      <EnTitulo>
        <Periodos label="Período" value={periodo} onChange={(p) => (setPeriodo(p), setN(PAGINA))} opciones={SEMESTRES_Y_ANIO} mas={{ label: 'Un mes', opciones: MESES_ESCOLARES }} />
      </EnTitulo>
      <div className="lib-filtros filters">
        <select aria-label="Perfil" value={perfil} onChange={(e) => setPerfil(e.target.value)}>
          <option value="">Todos los perfiles</option>
          {ESTAMENTOS.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
            </option>
          ))}
        </select>
        {todas ? (
          <select aria-label="Funcionario" value={quien} onChange={(e) => (setQuien(e.target.value), setN(PAGINA))}>
            <option value="">Todos los funcionarios</option>
            {d.staff.map((u) => (
              <option key={u.id} value={u.id}>
                {d.persona(u.id)}
              </option>
            ))}
            <option value="reservadas">Reservadas (sin autor visible)</option>
          </select>
        ) : null}
        <SelectCurso d={d} value={curso} onChange={setCurso} />
        <select aria-label="Copia firmada" value={copia} onChange={(e) => (setCopia(e.target.value as '' | 'sin' | 'con'), setN(PAGINA))}>
          <option value="">Con y sin copia firmada</option>
          <option value="sin">Sin copia firmada ({deQuien.filter((f) => conCopia(f) === 'sin').length})</option>
          <option value="con">Con copia firmada ({deQuien.filter((f) => conCopia(f) === 'con').length})</option>
        </select>
        {can(user, 'libro.create_events') && para === null ? (
          <button className="ghost" onClick={() => setPara('')}>
            <FileUp size={16} aria-hidden="true" /> Subir copias firmadas
          </button>
        ) : null}
        <button className="ghost" onClick={exportar} disabled={!lista.length}>
          <Download size={16} aria-hidden="true" /> Excel
        </button>
        <button className="ghost" onClick={imprimir}>
          <Printer size={16} aria-hidden="true" /> Imprimir
        </button>
      </div>
      {para !== null && can(user, 'libro.create_events') ? <SubirFirmadas d={d} para={para} onClose={() => setPara(null)} /> : null}
      <PrintDoc title="Registro de entrevistas" subtitle={`${nombrePeriodo} ${year}${quien && quien !== 'reservadas' ? ` · ${d.persona(quien)}` : ''}${perfil ? ` · ${estamentoLabel(perfil)}` : ''}${curso ? ` · ${d.curso(curso)}` : ''}`} printOnlyHead>
        <div className="stats">
          <div className="stat">
            <strong>{realizadas}</strong>
            <span>Realizadas</span>
          </div>
          <div className="stat">
            <strong>{lista.length - realizadas}</strong>
            <span>No asistió</span>
          </div>
          <div className="stat">
            <strong>{new Set(lista.filter((f) => f.tipo === 'entrevista').map((f) => f.studentId)).size}</strong>
            <span>Estudiantes</span>
          </div>
        </div>
        {conMeta.length ? (
          <section className="lib-card ent-sep-b">
            <h2 className="lib-h2">Metas{/^\d/.test(periodo) ? '' : ` · ${nombrePeriodo.toLowerCase()}`}</h2>
            {/^\d/.test(periodo) ? (
              <p className="muted small">Las metas son por semestre: elija un semestre o el año.</p>
            ) : (
              <Table
                head={['Funcionario', 'Avance', 'Estudiantes con la meta']}
                rows={conMeta.map((id) => {
                  const a = avanceMeta(id, metas[id]!, { periodo, filas, papel, students: d.students, courses: d.courses, users: d.users });
                  return [d.persona(id), a.estudiantes ? <Barra pct={a.pct} /> : <span className="muted small">Sin estudiantes a cargo</span>, `${a.completos} de ${a.estudiantes}`];
                })}
              />
            )}
          </section>
        ) : null}
        {todas && !quien ? (
          <section className="lib-card ent-sep-b">
            <h2 className="lib-h2">Por funcionario</h2>
            <Table
              head={['Funcionario', 'Realizadas', 'No asistió', 'Estudiantes', 'Última']}
              empty="Sin entrevistas en este periodo."
              rows={resumen.map((r) => [
                r.userId ? (
                  <button className="link ent-persona" onClick={() => setQuien(r.userId)}>
                    {d.persona(r.userId) || 'Funcionario'}
                  </button>
                ) : (
                  <span className="muted">Reservadas (sin autor visible)</span>
                ),
                r.realizadas,
                r.noAsistio,
                r.estudiantes,
                formatDate(r.ultima),
              ])}
            />
          </section>
        ) : null}
        <section className="lib-card">
          <h2 className="lib-h2">Detalle ({lista.length})</h2>
          <Table
            head={['Fecha', 'Estudiante', 'Entrevistador(a)', 'Motivo', '']}
            empty={copia === 'sin' ? 'Todas las entrevistas tienen copia firmada.' : copia === 'con' ? 'Aún no hay copias firmadas.' : 'Sin entrevistas en este periodo.'}
            rows={lista.slice(0, n).map((f) => [
              formatDate(f.date),
              <EnlaceEstudiante d={d} id={f.studentId} />,
              <span>
                {quienes(f)}
                <span className="muted small block">{estamentoLabel(f.estamento)}</span>
              </span>,
              f.reservada ? <span className="muted">Reservada</span> : f.motivo,
              f.tipo === 'no_asistio' ? <Badge tone="danger">No asistió</Badge> : (
                <div className="ent-acciones">
                  <a href={href('ficha', f.id)}>Ver</a>
                  {f.reservada
                    ? null
                    : (copias.get(f.id) ?? []).map((a, i, l) => (
                        <button key={a.id} className="ghost small no-print" onClick={() => void abrirCopia(a)}>
                          Copia firmada{l.length > 1 ? ` ${i + 1}` : ''}
                        </button>
                      ))}
                </div>
              ),
            ])}
          />
          {lista.length > n ? (
            <button className="lib-btn" onClick={() => setN(n + PAGINA)}>
              Mostrar más
            </button>
          ) : null}
        </section>
      </PrintDoc>
    </>
  );
}
