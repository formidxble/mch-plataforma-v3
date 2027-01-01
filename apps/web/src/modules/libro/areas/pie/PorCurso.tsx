/** Planes de un curso, estudiante por estudiante: qué tienen, qué falta y qué vence. */
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { formatDate, longDate, todayIso } from '../../../../lib/dates';
import { variablesDe } from '../../../../lib/libroConfig';
import { equipoPlan, estadoPlan, ESTADOS_PLAN, filasPie, TIPO_PLAN, tipoPlan, tiposDeEquipo, tiposPosibles, type FilaPie } from '../../../../lib/libroPlanes';
import { nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Badge, Modal } from '../../../../ui/kit';
import { useRecordado } from '../../../../ui/recordar';
import { ElegirEstudiantes, Membrete, SelectCurso, useImprimir, type Base } from '../cartas/comun';
import { titularDe, type Abierto } from './comun';
import Documentos from './Documentos';

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** `pie`: la página del equipo PIE, con sus planes, documentos y atenciones. Sin él, el monitoreo de los planes de todos los equipos. */
export function PorCurso({ base, plans: todos, evidences, events, abrir, pie: soloPie = false }: { base: Base; plans: Rec[]; evidences: Rec[]; events: Rec[]; abrir: (a: Abierto) => void; pie?: boolean }) {
  const { user, sync, run } = useApp();
  const [curso, setCurso] = useRecordado('pie.curso', '');
  const [pendientes, setPendientes] = useRecordado('pie.pendientes', false);
  const [docs, setDocs] = useState<Rec | null>(null);
  const [nodo, imprimir] = useImprimir();
  const hoy = todayIso();
  const courseId = curso || (base.courses.length === 1 ? base.courses[0]!.id : '');
  const course = base.courseById.get(courseId);
  const marca = can(user, 'libro.edit_fichas');
  const plans = soloPie ? todos.filter((p) => equipoPlan(p) === 'pie') : todos;
  const filas = filasPie(
    base.students.filter((s) => s.course_id === courseId),
    { plans, evidences, events },
    hoy,
    variablesDe(base.config).dias_aviso,
  ).filter((f) => soloPie || f.pie || f.planes.length || f.falta.length || f.vence.length);
  const lista = pendientes ? filas.filter((f) => f.falta.length || f.vence.length) : filas;
  const marcar = (s: Rec, k: 'pie' | 'riesgo_repitencia', v: boolean) => {
    const { id, rev, ...data } = s;
    void run(() => sync.mutate([{ table: 'students', op: 'upsert', id, expectedRev: rev, data: { ...data, flags: { ...obj(s.flags), [k]: v } } }]), 'Ficha actualizada.');
  };
  const nuevoTipo = (soloPie ? tiposDeEquipo(user, 'student', 'pie') : tiposPosibles(user, 'student')).length > 0;
  const corto = (p: Rec) => (p.restricted === true ? 'Reservado' : `${TIPO_PLAN[tipoPlan(p)].corto} (${ESTADOS_PLAN.find((e) => e.value === estadoPlan(p))?.label.toLowerCase()})`);
  const ultima = (f: FilaPie) => formatDate(f.atenciones.map((e) => str(e.date)).sort().at(-1));

  return (
    <section className="lib-card">
      <div className="lib-filtros">
        <SelectCurso courses={base.courses} value={courseId} todos="Elija un curso" onChange={setCurso} />
        <label className="lib-check">
          <input type="checkbox" checked={pendientes} onChange={(e) => setPendientes(e.target.checked)} /> Solo con pendientes
        </label>
        <span className="muted small">
          {soloPie ? `${filas.filter((f) => f.pie).length} con PIE` : `${filas.filter((f) => f.planes.length).length} con planes`} · {filas.filter((f) => f.falta.length || f.vence.length).length} con pendientes
        </span>
        <button
          type="button"
          className="lib-btn"
          disabled={!lista.length}
          onClick={() =>
            imprimir([
              <article key="r" className="ca-doc">
                <Membrete titulo={`${soloPie ? 'Apoyos PIE' : 'Planes de acompañamiento'} · ${str(course?.name)}`} detalle={longDate(hoy)} />
                <table>
                  <thead>
                    <tr>
                      <th>Estudiante</th>
                      <th>PIE</th>
                      <th>Planes</th>
                      {soloPie ? (
                        <>
                          <th>Documentos</th>
                          <th>Atenciones</th>
                        </>
                      ) : null}
                      <th>Falta</th>
                      <th>Vence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lista.map((f) => (
                      <tr key={f.student.id}>
                        <td>{nombreLista(f.student)}</td>
                        <td>{f.pie ? 'Sí' : ''}</td>
                        <td>{f.planes.map(corto).join(', ')}</td>
                        {soloPie ? (
                          <>
                            <td>{f.documentos.length || ''}</td>
                            <td>{f.atenciones.length || ''}</td>
                          </>
                        ) : null}
                        <td>{f.falta.join('; ')}</td>
                        <td>{f.vence.map((v) => v.texto).join('; ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </article>,
            ])
          }
        >
          <Printer size={15} aria-hidden="true" /> Imprimir
        </button>
      </div>
      {lista.length ? (
        <table className="lib-t ca-pie-t ca-apilada">
          <thead>
            <tr>
              <th>Estudiante</th>
              <th>Planes</th>
              {soloPie ? (
                <>
                  <th>Documentos</th>
                  <th>Atenciones</th>
                </>
              ) : null}
              <th>Qué falta</th>
              <th>Qué vence</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((f) => (
              <tr key={f.student.id}>
                <td className="nom">
                  <a href={`#/estudiantes/${encodeURIComponent(f.student.id)}`}>{nombreLista(f.student)}</a>
                  <div className="ca-chips">
                    {marca ? (
                      <>
                        <label className="lib-check">
                          <input type="checkbox" checked={f.pie} onChange={(e) => marcar(f.student, 'pie', e.target.checked)} /> PIE
                        </label>
                        <label className="lib-check">
                          <input type="checkbox" checked={obj(f.student.flags).riesgo_repitencia === true} onChange={(e) => marcar(f.student, 'riesgo_repitencia', e.target.checked)} /> Riesgo de repitencia
                        </label>
                      </>
                    ) : (
                      <>
                        {f.pie ? <Badge tone="info">PIE</Badge> : null}
                        {obj(f.student.flags).riesgo_repitencia === true ? <Badge tone="warn">Riesgo de repitencia</Badge> : null}
                      </>
                    )}
                  </div>
                </td>
                <td data-l="Planes">
                  <div className="ca-chips">
                    {f.planes.map((p) =>
                      p.restricted === true ? (
                        <span key={p.id} className="muted small">
                          Reservado
                        </span>
                      ) : (
                        <button key={p.id} type="button" className="ghost small" onClick={() => abrir({ plan: p, titular: titularDe(p) })}>
                          {corto(p)}
                        </button>
                      ),
                    )}
                    {nuevoTipo ? (
                      <button type="button" className="ghost small" aria-label={`Nuevo plan para ${nombreLista(f.student)}`} onClick={() => abrir({ plan: null, titular: { scope: 'student', id: f.student.id, courseId, ...(soloPie ? { equipo: 'pie' as const } : {}) } })}>
                        + Nuevo
                      </button>
                    ) : null}
                  </div>
                </td>
                {soloPie ? (
                  <>
                    <td data-l="Documentos">
                      <button type="button" className="ghost small" aria-label={`Documentos PIE de ${nombreLista(f.student)}`} onClick={() => setDocs(f.student)}>
                        {f.documentos.length}
                      </button>
                    </td>
                    <td data-l="Atenciones">
                      {f.atenciones.length ? (
                        <>
                          {f.atenciones.length} <small className="muted">última {ultima(f)}</small>
                        </>
                      ) : (
                        '0'
                      )}
                    </td>
                  </>
                ) : null}
                <td data-l="Qué falta">{f.falta.length ? <ul>{f.falta.map((x) => <li key={x}>{x}</li>)}</ul> : ''}</td>
                <td data-l="Qué vence">
                  <div className="ca-chips">
                    {f.vence.map((v, i) => (
                      <Badge key={i} tone={v.tono}>
                        {v.texto}
                      </Badge>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="lib-vacio">{pendientes ? 'Sin pendientes en este curso.' : courseId ? (soloPie ? 'Ningún estudiante del curso tiene marca PIE, planes ni atenciones PIE.' : 'Ningún estudiante del curso tiene planes ni marca PIE.') : 'Elija un curso.'}</p>
      )}
      {filas.some((f) => f.reservados) ? <p className="muted small">Los registros reservados se cuentan, pero su contenido solo lo ve su equipo.</p> : null}
      {marca && soloPie && courseId ? (
        <div style={{ marginTop: 14 }}>
          <strong className="small">Marcar como PIE a otro estudiante del curso</strong>
          <ElegirEstudiantes
            base={base}
            ids={[]}
            soloCurso={courseId}
            label="Estudiante que ingresa al PIE"
            onChange={([id]) => {
              const s = id ? base.studentById.get(id) : undefined;
              if (s && obj(s.flags).pie !== true) marcar(s, 'pie', true);
            }}
          />
        </div>
      ) : null}
      {nodo}
      {docs ? (
        <Modal title={`Documentos PIE · ${nombreLista(docs)}`} onClose={() => setDocs(null)} wide>
          <Documentos studentId={docs.id} courseId={str(docs.course_id)} evidences={evidences} soloArea="pie" />
        </Modal>
      ) : null}
    </section>
  );
}
