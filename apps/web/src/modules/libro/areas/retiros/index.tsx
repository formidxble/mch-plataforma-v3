/** Retiros durante la jornada: quién salió, con quién, y las personas autorizadas de cada estudiante. */
import { Ban, DoorOpen, Pencil, Plus, Printer, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { addDays, longDate, todayIso } from '../../../../lib/dates';
import { autorizadosDe, autorizadosEnFicha, detalleRetiro, faltaRetiro, opAnularRetiro, opAutorizados, opNuevoRetiro, opRegreso, puedeRetirar, restriccionDe, retirosDe, sinRegreso, type FormRetiro, type Persona } from '../../../../lib/libroRetiros';
import { nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { estaActivo } from '../../../../lib/pasoCurso';
import { newId, type Rec } from '../../../../lib/sync';
import { byId, personName, str, useApp, useOnce, useTables } from '../../../../ui/context';
import { Badge, Check, Empty, Modal, Page, Status, TextArea, TextInput } from '../../../../ui/kit';
import { ElegirEstudiantes, Membrete, useImprimir } from '../cartas/comun';
import { horaActual } from '../enfermeria/comun';
import { EnTitulo, NavFecha } from '../../../../ui/Fecha';

const SIN: Rec[] = [];

function useDatos() {
  const { user } = useApp();
  const core = useTables(['courses', 'users']);
  const st = useTables(['students']);
  const ev = useTables(['student_events']);
  const { courses = SIN, users = SIN } = core.data;
  const todos = st.data.students ?? SIN;
  const base = useMemo(() => {
    const ve = (id: string) => user.role === 'admin' || user.courses.includes('*') || user.courses.includes(id);
    return { students: todos.filter((s) => estaActivo(s) && ve(str(s.course_id))).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b), 'es')), studentById: byId(todos), courseById: byId(courses), users: byId(users) };
  }, [courses, users, todos, user]);
  return { ...base, eventos: ev.data.student_events ?? SIN, loading: ev.loading || st.loading, error: ev.error ?? st.error ?? core.error, refresh: () => void Promise.all([ev.refresh(), st.refresh(), core.refresh()]) };
}
type Datos = ReturnType<typeof useDatos>;

export default function Retiros({ path: _path }: { path: string }) {
  const { user, sync, run } = useApp();
  const d = useDatos();
  const hoy = todayIso();
  const [fecha, setFecha] = useState(hoy);
  const [nuevo, setNuevo] = useState(false);
  const [editar, setEditar] = useState('');
  const [quien, setQuien] = useState<string[]>([]);
  const [busy, once] = useOnce();
  const [nodo, imprimir] = useImprimir();
  const lista = retirosDe(d.eventos, fecha);
  const vigentes = lista.filter((e) => e.status !== 'anulado');
  const registra = puedeRetirar(user);
  const editaFicha = can(user, 'libro.edit_fichas');
  const curso = (e: Rec) => str(d.courseById.get(str(e.course_id))?.name);
  const regreso = (e: Rec, hora: string) => void once(() => run(() => sync.mutate([opRegreso(e, hora)]), hora ? 'Regreso anotado.' : 'Regreso quitado.'));
  const anular = (e: Rec) => window.confirm('¿Anular este retiro? Queda en la lista como anulado.') && void once(() => run(() => sync.mutate([opAnularRetiro(e)]), 'Retiro anulado.'));
  const consultado = d.studentById.get(quien[0] ?? '');
  const estudianteEditar = d.studentById.get(editar);

  const hoja = () => (
    <article key="h" className="ca-doc">
      <Membrete titulo="Retiros durante la jornada" detalle={longDate(fecha)} />
      <table>
        <thead>
          <tr>
            <th>Salida</th>
            <th>Regreso</th>
            <th>Estudiante</th>
            <th>Curso</th>
            <th>Retira</th>
            <th>Motivo</th>
          </tr>
        </thead>
        <tbody>
          {[...vigentes].reverse().map((e) => {
            const x = detalleRetiro(e);
            return (
              <tr key={e.id}>
                <td>{x.hora_salida}</td>
                <td>{x.hora_regreso}</td>
                <td>{nombreLista(d.studentById.get(str(e.student_id)))}</td>
                <td>{curso(e)}</td>
                <td>{[x.retira_nombre, x.retira_relacion].filter(Boolean).join(', ')}</td>
                <td>{x.motivo}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </article>
  );

  return (
    <Page
      title="Retiros"
      subtitle="Salidas de estudiantes durante la jornada"
      actions={
        <>
          <button className="lib-btn" disabled={!vigentes.length} onClick={() => imprimir([hoja()])}>
            <Printer size={15} aria-hidden="true" /> Imprimir
          </button>
          {registra ? (
            <button className="lib-primary" onClick={() => (setFecha(hoy), setNuevo(true))}>
              <DoorOpen size={17} aria-hidden="true" /> Registrar retiro
            </button>
          ) : null}
        </>
      }
    >
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <EnTitulo>
        <NavFecha date={fecha} max={hoy} onChange={setFecha} prev={{ label: 'Día anterior', date: addDays(fecha, -1) }} next={{ label: 'Día siguiente', date: addDays(fecha, 1) }} hoy={hoy} esHoy={fecha === hoy}>{longDate(fecha).replace(/ de \d{4}$/, '')}</NavFecha>
      </EnTitulo>
      <section className="lib-card">
        <div className="lib-filtros">
          <span className="muted small">
            {vigentes.length} {vigentes.length === 1 ? 'retiro' : 'retiros'} · {vigentes.filter(sinRegreso).length} sin regreso anotado
          </span>
        </div>
        {lista.length === 0 ? <Empty>{fecha === hoy ? 'Hoy no hay retiros registrados.' : 'Sin retiros ese día.'}</Empty> : null}
        <ul className="ca-lista">
          {lista.map((e) => {
            const x = detalleRetiro(e);
            const nombre = nombreLista(d.studentById.get(str(e.student_id))) || 'Estudiante';
            const anulado = e.status === 'anulado';
            return (
              <li key={e.id} className="sin-marca">
                <div className="dato">
                  <strong>
                    {x.hora_salida} · {nombre}
                  </strong>
                  <span className="linea1">
                    {curso(e)}
                    <span>
                      Retira: {x.retira_nombre}
                      {x.retira_relacion ? ` (${x.retira_relacion})` : ''}
                    </span>
                    {anulado ? <Badge>Anulado</Badge> : x.autorizado ? null : <Badge tone="warn">No figura en la ficha</Badge>}
                    {!anulado && x.hora_regreso ? <Badge tone="ok">Volvió a las {x.hora_regreso}</Badge> : null}
                  </span>
                  <span className="muted small">
                    {x.motivo}
                    {x.observacion ? ` · ${x.observacion}` : ''} · Registró {personName(d.users.get(str(e.author_id))) || 'otra persona'}
                  </span>
                </div>
                {registra && !anulado ? (
                  <div className="ca-acc">
                    {x.hora_regreso ? (
                      <button className="lib-btn sm" disabled={busy} onClick={() => regreso(e, '')} aria-label={`Quitar el regreso de ${nombre}`}>
                        <Undo2 size={14} aria-hidden="true" /> Quitar regreso
                      </button>
                    ) : fecha === hoy ? (
                      <button className="lib-btn sm" disabled={busy} onClick={() => regreso(e, horaActual())} aria-label={`Anotar que volvió ${nombre}`}>
                        Volvió
                      </button>
                    ) : null}
                    <button className="lib-btn sm" disabled={busy} onClick={() => anular(e)} aria-label={`Anular el retiro de ${nombre}`}>
                      <Ban size={14} aria-hidden="true" /> Anular
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="lib-card">
        <h2 className="lib-h2">Quién puede retirar a un estudiante</h2>
        <ElegirEstudiantes base={d} ids={quien} max={1} onChange={setQuien} label="Consultar estudiante" />
        {consultado ? (
          <>
            <Autorizados student={consultado} />
            {editaFicha ? (
              <button className="lib-btn" onClick={() => setEditar(consultado.id)}>
                <Pencil size={14} aria-hidden="true" /> Editar personas autorizadas
              </button>
            ) : null}
          </>
        ) : null}
      </section>
      {nuevo ? <NuevoRetiro d={d} onClose={() => setNuevo(false)} /> : null}
      {estudianteEditar ? <EditarAutorizados key={editar} student={estudianteEditar} onClose={() => setEditar('')} /> : null}
      {nodo}
    </Page>
  );
}

export function Autorizados({ student, onElegir }: { student: Rec; onElegir?: (p: Persona) => void }) {
  const l = autorizadosDe(student);
  const r = restriccionDe(student);
  return (
    <>
      {r.hay ? (
        <p className="ca-aviso err" role="alert">
          <strong>Hay una restricción de retiro.</strong> {r.texto || 'Consulte a inspectoría o UTP antes de entregar al estudiante.'}
        </p>
      ) : null}
      {l.length === 0 ? <p className="muted">La ficha no tiene personas autorizadas.</p> : null}
      <ul className="ca-lista">
        {l.map((p) => (
          <li key={p.nombre} className="sin-marca">
            <div className="dato">
              <strong>{p.nombre}</strong>
              <span className="linea1">
                {p.relacion}
                {p.telefono ? <a href={`tel:${p.telefono.replace(/\s+/g, '')}`}>{p.telefono}</a> : null}
              </span>
            </div>
            {onElegir ? (
              <button type="button" className="lib-btn sm" onClick={() => onElegir(p)} aria-label={`Lo retira ${p.nombre}`}>
                Lo retira
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function NuevoRetiro({ d, onClose }: { d: Datos; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [f, setF] = useState<FormRetiro>({ student_id: '', date: todayIso(), hora_salida: horaActual(), motivo: '', retira_nombre: '', retira_relacion: '', documento: false, observacion: '' });
  const [intento, setIntento] = useState(false);
  const [busy, once] = useOnce();
  const student = d.studentById.get(f.student_id);
  const set = (p: Partial<FormRetiro>) => setF((x) => ({ ...x, ...p }));
  const falta = faltaRetiro(f, student);
  const guardar = () => {
    setIntento(true);
    if (falta.length || !student) return;
    void once(async () => {
      if (await run(() => sync.mutate([opNuevoRetiro(newId('sev_'), f, student, user)]), 'Retiro registrado.')) onClose();
    });
  };
  return (
    <Modal title="Registrar retiro" onClose={onClose} wide>
      <ElegirEstudiantes base={d} ids={f.student_id ? [f.student_id] : []} max={1} onChange={(ids) => set({ student_id: ids[0] ?? '', retira_nombre: '', retira_relacion: '' })} />
      {student ? <Autorizados student={student} onElegir={(p) => set({ retira_nombre: p.nombre, retira_relacion: p.relacion })} /> : null}
      <div className="ca-form">
        <TextInput label="Quién lo retira" value={f.retira_nombre} onChange={(v) => set({ retira_nombre: v })} />
        <TextInput label="Relación con el estudiante" value={f.retira_relacion} onChange={(v) => set({ retira_relacion: v })} />
        <TextInput label="Hora de salida" type="time" value={f.hora_salida} onChange={(v) => set({ hora_salida: v })} />
        <TextInput label="Motivo" value={f.motivo} onChange={(v) => set({ motivo: v })} placeholder="Ej.: control médico" />
        <TextArea label="Observación" rows={2} value={f.observacion} onChange={(v) => set({ observacion: v })} />
      </div>
      <Check label="Mostró su cédula de identidad" checked={f.documento} onChange={(v) => set({ documento: v })} />
      {intento && falta.length ? (
        <div className="ca-aviso" role="alert">
          {falta.join(' ')}
        </div>
      ) : null}
      <div className="ca-barra fin">
        <button className="lib-btn" onClick={onClose}>
          Cancelar
        </button>
        <button className="lib-primary" disabled={busy} onClick={guardar}>
          Guardar retiro
        </button>
      </div>
    </Modal>
  );
}

function EditarAutorizados({ student, onClose }: { student: Rec; onClose: () => void }) {
  const { sync, run } = useApp();
  const [l, setL] = useState<Persona[]>(() => (autorizadosEnFicha(student).length ? autorizadosEnFicha(student) : [{ nombre: '', relacion: '', telefono: '' }]));
  const [r, setR] = useState(restriccionDe(student).texto);
  const [busy, once] = useOnce();
  const set = (i: number, p: Partial<Persona>) => setL(l.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <Modal title={`Autorizados a retirar · ${nombreLista(student)}`} onClose={onClose} wide>
      <p className="muted small">El apoderado titular y el suplente ya figuran por la matrícula. Agregue aquí a las demás personas.</p>
      {l.map((p, i) => (
        <div key={i} className="ca-fila">
          <input aria-label={`Nombre ${i + 1}`} placeholder="Nombre" value={p.nombre} onChange={(e) => set(i, { nombre: e.target.value })} />
          <input aria-label={`Relación ${i + 1}`} placeholder="Relación" value={p.relacion} onChange={(e) => set(i, { relacion: e.target.value })} />
          <input aria-label={`Teléfono ${i + 1}`} placeholder="Teléfono" value={p.telefono} onChange={(e) => set(i, { telefono: e.target.value })} />
          <button className="lib-btn sm" onClick={() => setL(l.filter((_, j) => j !== i))} aria-label={`Quitar persona ${i + 1}`}>
            Quitar
          </button>
        </div>
      ))}
      <button className="lib-btn" disabled={l.length >= 10} onClick={() => setL([...l, { nombre: '', relacion: '', telefono: '' }])}>
        <Plus size={14} aria-hidden="true" /> Agregar persona
      </button>
      <TextArea label="Restricción de retiro (si existe)" rows={3} value={r} onChange={setR} />
      <p className="muted small">El texto de la restricción lo leen inspectoría, UTP y administración. Los demás perfiles solo ven que hay una.</p>
      <div className="ca-barra fin">
        <button className="lib-btn" onClick={onClose}>
          Cancelar
        </button>
        <button
          className="lib-primary"
          disabled={busy}
          onClick={() =>
            void once(async () => {
              if (await run(() => sync.mutate([opAutorizados(sync.get('students', student.id) ?? student, l, r)]), 'Ficha actualizada.')) onClose();
            })
          }
        >
          Guardar
        </button>
      </div>
    </Modal>
  );
}
