/** Informe al hogar: comentario por estudiante y semestre, con asistencia y notas oficiales si están cargadas. */
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { semestreDe } from '../../../../lib/apuntes';
import { formatDate, todayIso } from '../../../../lib/dates';
import { editaInforme, escribeInformes, idInforme, leerInforme, opInforme, SEMESTRES, vacio, type Comentario, type Semestre } from '../../../../lib/informesHogar';
import { anioEscolar, resumen } from '../../../../lib/libroAsistencia';
import { academicoDe } from '../../../../lib/libroCartas';
import { esPrebasica } from '../../../../lib/libroPlanillas';
import { variablesDe } from '../../../../lib/libroConfig';
import { nombreLegal, nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { byId, personName, str, useApp, useOnce, useTables } from '../../../../ui/context';
import { Badge, Check, Empty, Modal, Page, Status, TextArea } from '../../../../ui/kit';
import { LineasFirma, Membrete, SelectCurso, useBase, useImprimir } from '../cartas/comun';

const coma = (n: number) => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');

export default function Area({ path: _path }: { path: string }) {
  return <InformeHogar />;
}

/** Con `cursoFijo` va dentro de la ficha del curso; con `estudiante`, en la del estudiante. */
export function InformeHogar({ cursoFijo = '', estudiante = '' }: { cursoFijo?: string; estudiante?: string }) {
  const { user, info } = useApp();
  const base = useBase();
  const t = useTables(['student_events', 'grades', 'attendance'], { enabled: can(user, 'libro.view_fichas') });
  const v = useTables(['variables']);
  const [curso, setCurso] = useState('');
  const [p, setP] = useState<Semestre>(() => semestreDe(todayIso()));
  const [conNotas, setConNotas] = useState(true);
  const [abierto, setAbierto] = useState('');
  const [nodo, imprimir] = useImprimir();
  const courseId = cursoFijo || curso || (base.courses.length === 1 ? base.courses[0]!.id : '');
  const course = base.courseById.get(courseId);
  const students = base.students.filter((s) => s.course_id === courseId && (!estudiante || s.id === estudiante));
  // En Prekínder y Kínder no hay calificaciones: este informe reemplaza al de notas.
  const parvularia = esPrebasica(course);
  const recs = byId((t.data.student_events ?? []).filter((e) => e.kind === 'informe_hogar'));
  const rec = (s: Rec) => recs.get(idInforme(s.id, p));
  const listos = students.filter((s) => rec(s)?.status === 'listo');
  const anio = anioEscolar(v.data.variables ?? [], info.activeYear, base.config.find((x) => x.id === 'lcf_calendario'));
  const riesgo = variablesDe(base.config).nota_riesgo;

  const hoja = (s: Rec) => {
    const c = leerInforme(rec(s));
    const notas = academicoDe(t.data.grades ?? [], s.id, riesgo);
    const mias = (t.data.attendance ?? []).filter((a) => a.student_id === s.id);
    const parte = (titulo: string, texto: string) =>
      texto ? (
        <>
          <h2>{titulo}</h2>
          <p>{texto}</p>
        </>
      ) : null;
    return (
      <article key={s.id} className="ca-doc">
        <Membrete titulo="Informe al hogar" detalle={`${SEMESTRES.find((x) => x.id === p)!.label} ${info.activeYear}`} />
        <p>
          <strong>{nombreLegal(s)}</strong> · {str(course?.name)}
          {mias.length ? ` · Asistencia: ${coma(resumen(mias, anio).real)} %` : ''}
        </p>
        {conNotas && !parvularia && notas.asignaturas.length ? (
          <>
            <h2>Calificaciones</h2>
            <table>
              <thead>
                <tr>
                  <th>Asignatura</th>
                  <th>Promedio</th>
                </tr>
              </thead>
              <tbody>
                {notas.asignaturas.map((a) => (
                  <tr key={a.nombre}>
                    <td>{a.nombre}</td>
                    <td>{coma(a.nota)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : null}
        {parte('Comentario', c.comentario)}
        {parte('Fortalezas', c.fortalezas)}
        {parte('Cómo apoyar en casa', c.sugerencias)}
        <LineasFirma firmas={[{ cargo: 'Profesor(a) jefe', nombre: personName(base.users.get(str(course?.profesor_jefe_id))) }, { cargo: 'Apoderado(a)', nombre: '' }]} />
      </article>
    );
  };
  const student = base.studentById.get(abierto);
  const imprimirListos = (
        <button className="lib-btn" disabled={!listos.length} onClick={() => imprimir(listos.map(hoja))}>
          <Printer size={15} aria-hidden="true" /> Imprimir los listos ({listos.length})
        </button>
  );
  const cuerpo = (
    <>
      <Status loading={t.loading || base.loading} error={t.error ?? base.error} onRetry={() => (void t.refresh(), base.refresh())} />
      <section className="lib-card">
        <div className="lib-filtros">
          {cursoFijo ? null : <SelectCurso courses={base.courses} value={courseId} onChange={setCurso} todos="Elija un curso" />}
          <select aria-label="Semestre" value={p} onChange={(e) => setP(e.target.value as Semestre)}>
            {SEMESTRES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
          {parvularia ? null : <Check label="Incluir las calificaciones cargadas" checked={conNotas} onChange={setConNotas} />}
          {cursoFijo && !estudiante ? imprimirListos : null}
        </div>
        <p className="muted small">{parvularia ? 'En Prekínder y Kínder este informe reemplaza al de notas.' : 'Las calificaciones salen de las notas oficiales importadas. «Mis apuntes» es personal y nunca se incluye.'}</p>
        {!courseId ? <Empty>Elija un curso.</Empty> : students.length === 0 && !base.loading ? <Empty>Sin estudiantes visibles en este curso.</Empty> : null}
        <ul className="ca-lista">
          {students.map((s) => {
            const r = rec(s);
            return (
              <li key={s.id} className="sin-marca">
                <div className="dato">
                  <strong>{nombreLista(s)}</strong>
                  <span className="linea1">
                    <Badge tone={r?.status === 'listo' ? 'ok' : r ? 'warn' : 'neutral'}>{r?.status === 'listo' ? 'Listo' : r ? 'Borrador' : 'Sin escribir'}</Badge>
                    {r ? <span className="muted small">{personName(base.users.get(str(r.author_id)))} · {formatDate(r.date)}</span> : null}
                  </span>
                </div>
                <div className="ca-acc">
                  {r && !vacio(leerInforme(r)) ? (
                    <button className="lib-btn sm" onClick={() => imprimir([hoja(s)])} aria-label={`Imprimir el informe de ${nombreLista(s)}`}>
                      <Printer size={14} aria-hidden="true" /> Imprimir
                    </button>
                  ) : null}
                  {escribeInformes(user) ? (
                    <button className="lib-btn sm" onClick={() => setAbierto(s.id)} aria-label={`${editaInforme(user, r) ? 'Escribir' : 'Ver'} el informe de ${nombreLista(s)}`}>
                      {editaInforme(user, r) ? 'Escribir' : 'Ver'}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      {student ? (
        <Editor
          key={`${student.id}${p}`}
          student={student}
          p={p}
          rec={rec(student)}
          onClose={() => setAbierto('')}
          siguiente={() => setAbierto(students[students.findIndex((x) => x.id === student.id) + 1]?.id ?? '')}
          haySiguiente={students.findIndex((x) => x.id === student.id) < students.length - 1}
        />
      ) : null}
      {nodo}
    </>
  );
  if (cursoFijo) return cuerpo;
  return (
    <Page title="Informe al hogar" subtitle="Un comentario por estudiante y semestre, para entregar a la familia. En Prekínder y Kínder reemplaza al informe de notas." actions={imprimirListos}>
      {cuerpo}
    </Page>
  );
}

function Editor({ student, p, rec, onClose, siguiente, haySiguiente }: { student: Rec; p: Semestre; rec: Rec | undefined; onClose: () => void; siguiente: () => void; haySiguiente: boolean }) {
  const { user, info, sync, run } = useApp();
  const [c, setC] = useState<Comentario>(() => leerInforme(rec));
  const [busy, once] = useOnce();
  const edita = editaInforme(user, rec);
  const hoy = todayIso();
  const fecha = hoy.startsWith(String(info.activeYear)) ? hoy : `${info.activeYear}-${p === 's1' ? '07-01' : '12-01'}`;
  const set = (x: Partial<Comentario>) => setC((y) => ({ ...y, ...x }));
  const guardar = (status: 'borrador' | 'listo', despues: () => void) =>
    void once(async () => {
      if (await run(() => sync.mutate([opInforme(student, p, c, status, user, rec, fecha)]), status === 'listo' ? 'Informe listo.' : 'Borrador guardado.')) despues();
    });
  return (
    <Modal title={`Informe al hogar · ${nombreLista(student)}`} onClose={onClose} wide>
      <TextArea label="Comentario" rows={5} value={c.comentario} onChange={(x) => set({ comentario: x.slice(0, 2000) })} />
      <TextArea label="Fortalezas" rows={3} value={c.fortalezas} onChange={(x) => set({ fortalezas: x.slice(0, 1000) })} />
      <TextArea label="Cómo apoyar en casa" rows={3} value={c.sugerencias} onChange={(x) => set({ sugerencias: x.slice(0, 1000) })} />
      <p className="muted small">Lo lee la familia: no incluya diagnósticos ni datos de otros estudiantes.</p>
      {edita ? (
        <div className="ca-barra fin">
          <button className="lib-btn" disabled={busy || vacio(c)} onClick={() => guardar('borrador', onClose)}>
            Guardar borrador
          </button>
          <button className="lib-primary" disabled={busy || !c.comentario.trim()} onClick={() => guardar('listo', haySiguiente ? siguiente : onClose)}>
            {haySiguiente ? 'Listo y seguir' : 'Listo'}
          </button>
        </div>
      ) : (
        <p className="ca-aviso">Lo escribió otra persona: puede leerlo, pero no cambiarlo.</p>
      )}
    </Modal>
  );
}
