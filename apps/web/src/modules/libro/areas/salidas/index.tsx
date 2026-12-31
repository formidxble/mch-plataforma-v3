/** Salidas pedagógicas: solicitud, aprobación, autorizaciones por estudiante y nómina para llevar. */
import { Bus, CalendarOff, Check as Ok, Pencil, Plus, Printer, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate, longDate, todayIso } from '../../../../lib/dates';
import { conAviso, idSalud } from '../../../../lib/fichaSalud';
import { nombreLegal, nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { adultosDe, apruebaSalidas, autorizacionDe, editaSalida, ESTADOS_SALIDA, esSalida, estadoSalida, faltaSalida, idSuspension, leerSalida, opSalida, opSuspension, pideSalidas, ponerAutorizacion, salidaVacia, vuelveARevision, type Autorizacion, type EstadoSalida, type Salida } from '../../../../lib/salidasPedagogicas';
import { newId, type Rec } from '../../../../lib/sync';
import { byId, personName, str, useApp, useOnce, useTables } from '../../../../ui/context';
import { Badge, Empty, Modal, Page, Status, TextArea, TextInput } from '../../../../ui/kit';
import { LineasFirma, Membrete, SelectCurso, useBase, useImprimir, type Base } from '../cartas/comun';
import { useRecordado } from '../../../../ui/recordar';

const SIN: Rec[] = [];
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const telefonoDe = (s: Rec) => {
  const t = obj(obj(s.contacto).titular);
  return [str(t.nombre), str(t.telefono)].filter(Boolean).join(' · ');
};

export default function Salidas({ path: _path }: { path: string }) {
  const { user, info, sync, run } = useApp();
  const base = useBase();
  const t = useTables(['course_events']);
  const ges = useTables(['class_suspensions']);
  const sal = useTables(['student_health'], { enabled: can(user, 'libro.view_fichas') });
  const salud = useMemo(() => byId(sal.data.student_health ?? []), [sal.data.student_health]);
  const [curso, setCurso] = useRecordado('salidas.curso', '');
  const [anteriores, setAnteriores] = useRecordado('salidas.anteriores', false);
  const [abierta, setAbierta] = useState<{ rec?: Rec } | null>(null);
  const [lista, setLista] = useState('');
  const [resolver, setResolver] = useState<{ e: Rec; status: 'aprobada' | 'rechazada' } | null>(null);
  const [nota, setNota] = useState('');
  const [busy, once] = useOnce();
  const [nodo, imprimir] = useImprimir();
  const hoy = todayIso();
  const todas = (t.data.course_events ?? SIN).filter((e) => esSalida(e) && (!curso || e.course_id === curso));
  const visibles = todas.filter((e) => anteriores || (str(e.date) >= hoy && !['anulada', 'rechazada'].includes(estadoSalida(e)))).sort((a, b) => str(a.date).localeCompare(str(b.date)));
  const aprueba = apruebaSalidas(user);
  const gestion = can(user, 'core.gestion_edit');
  const suspension = (e: Rec) => (ges.data.class_suspensions ?? SIN).find((x) => x.id === idSuspension(e.id));
  const delCurso = (id: string) => base.students.filter((s) => s.course_id === id);
  const cambiar = (e: Rec, status: EstadoSalida, ok: string, texto = '') => once(() => run(() => sync.mutate([opSalida(e.id, leerSalida(e), user, e, status, texto)]), ok));
  const recLista = todas.find((e) => e.id === lista);

  const hoja = (e: Rec) => {
    const f = leerSalida(e);
    const van = delCurso(f.course_id).filter((s) => autorizacionDe(f, s.id) !== 'no_asiste');
    return (
      <article key={e.id} className="ca-doc">
        <Membrete titulo={`Salida pedagógica: ${f.title}`} detalle={`${str(base.courseById.get(f.course_id)?.name)} · ${longDate(f.date)}`} />
        <table>
          <tbody>
            <tr>
              <th>Destino</th>
              <td>{f.destino}</td>
              <th>Horario</th>
              <td>
                {f.hora_salida} a {f.hora_regreso}
              </td>
            </tr>
            <tr>
              <th>Transporte</th>
              <td>{f.transporte}</td>
              <th>Acompañan</th>
              <td>{[...f.acompanantes.map((id) => personName(base.users.get(id))), ...f.apoderados.map((a) => `${a.nombre}${a.telefono ? ` (${a.telefono})` : ''}`)].filter(Boolean).join(', ')}</td>
            </tr>
          </tbody>
        </table>
        <table>
          <thead>
            <tr>
              <th>N°</th>
              <th>Estudiante</th>
              <th>RUN</th>
              <th>Autorización</th>
              <th>Apoderado y teléfono</th>
              <th>Qué hacer (salud)</th>
              <th>Va</th>
              <th>Vuelve</th>
            </tr>
          </thead>
          <tbody>
            {van.map((s, i) => {
              const r = salud.get(idSalud(s.id));
              return (
                <tr key={s.id}>
                  <td>{i + 1}</td>
                  <td>{nombreLegal(s)}</td>
                  <td>{str(s.rut)}</td>
                  <td>{autorizacionDe(f, s.id) === 'autorizado' ? 'Sí' : 'Falta'}</td>
                  <td>{telefonoDe(s)}</td>
                  <td>{conAviso(r) ? str(r!.que_hacer) : ''}</td>
                  <td />
                  <td />
                </tr>
              );
            })}
          </tbody>
        </table>
        <LineasFirma firmas={[{ cargo: 'Responsable de la salida', nombre: personName(base.users.get(str(e.author_id))) }, { cargo: 'Autoriza', nombre: personName(base.users.get(str(obj(e.aprobacion).by))) }]} />
      </article>
    );
  };

  return (
    <Page
      title="Salidas pedagógicas"
      subtitle="Solicitud, aprobación y nómina con autorizaciones"
      actions={
        pideSalidas(user) ? (
          <button className="lib-primary" onClick={() => setAbierta({})}>
            <Plus size={17} aria-hidden="true" /> Nueva salida
          </button>
        ) : null
      }
    >
      <Status loading={t.loading || base.loading} error={t.error ?? base.error} onRetry={() => (void t.refresh(), base.refresh())} />
      <section className="lib-card">
        <div className="lib-filtros">
          <SelectCurso courses={base.courses} value={curso} onChange={setCurso} />
          <label className="lib-check">
            <input type="checkbox" checked={anteriores} onChange={(e) => setAnteriores(e.target.checked)} /> Ver anteriores y anuladas
          </label>
        </div>
        {visibles.length === 0 && !t.loading ? <Empty>Sin salidas {anteriores ? 'registradas' : 'próximas'}.</Empty> : null}
        <ul className="ca-lista">
          {visibles.map((e) => {
            const f = leerSalida(e);
            const est = ESTADOS_SALIDA[estadoSalida(e)];
            const alumnos = delCurso(f.course_id);
            const faltan = alumnos.filter((s) => autorizacionDe(f, s.id) === 'pendiente').length;
            const edita = editaSalida(user, e);
            const nombre = f.title;
            return (
              <li key={e.id} className="sin-marca">
                <div className="dato">
                  <strong>{nombre}</strong>
                  <span className="linea1">
                    {str(base.courseById.get(f.course_id)?.name)} · {formatDate(f.date)} · {f.hora_salida} a {f.hora_regreso} · {f.destino}
                    <Badge tone={est.tone}>{est.label}</Badge>
                    {estadoSalida(e) === 'aprobada' && alumnos.length ? faltan ? <Badge tone="warn">Faltan {faltan} autorizaciones</Badge> : <Badge tone="ok">Autorizaciones completas</Badge> : null}
                  </span>
                  <span className="muted small">
                    Pide {personName(base.users.get(str(e.author_id)))} · {adultosDe(f)} {adultosDe(f) === 1 ? 'adulto acompaña' : 'adultos acompañan'}
                    {str(obj(e.aprobacion).nota) ? ` · Nota: ${str(obj(e.aprobacion).nota)}` : ''}
                  </span>
                </div>
                <div className="ca-acc">
                  {aprueba && estadoSalida(e) === 'solicitada' ? (
                    <>
                      <button className="lib-btn sm" disabled={busy} onClick={() => (setNota(''), setResolver({ e, status: 'aprobada' }))} aria-label={`Aprobar ${nombre}`}>
                        <Ok size={14} aria-hidden="true" /> Aprobar
                      </button>
                      <button className="lib-btn sm" disabled={busy} onClick={() => (setNota(''), setResolver({ e, status: 'rechazada' }))} aria-label={`Rechazar ${nombre}`}>
                        <X size={14} aria-hidden="true" /> Rechazar
                      </button>
                    </>
                  ) : null}
                  {edita && estadoSalida(e) === 'borrador' ? (
                    <button className="lib-btn sm" disabled={busy} onClick={() => void cambiar(e, 'solicitada', 'Salida enviada a UTP.')} aria-label={`Solicitar ${nombre}`}>
                      Solicitar aprobación
                    </button>
                  ) : null}
                  {edita ? (
                    <button className="lib-btn sm" onClick={() => setAbierta({ rec: e })} aria-label={`Editar ${nombre}`}>
                      <Pencil size={14} aria-hidden="true" /> Editar
                    </button>
                  ) : null}
                  {alumnos.length ? (
                    <button className="lib-btn sm" onClick={() => setLista(e.id)} aria-label={`Autorizaciones de ${nombre}`}>
                      Autorizaciones
                    </button>
                  ) : null}
                  {alumnos.length ? (
                    <button className="lib-btn sm" onClick={() => imprimir([hoja(e)])} aria-label={`Imprimir la nómina de ${nombre}`}>
                      <Printer size={14} aria-hidden="true" /> Nómina
                    </button>
                  ) : null}
                  {gestion && estadoSalida(e) === 'aprobada' && !suspension(e) ? (
                    <button className="lib-btn sm" disabled={busy} onClick={() => void once(() => run(() => sync.mutate([opSuspension(e, undefined)]), 'El curso quedó sin clases en el horario de ese día.'))} aria-label={`Marcar al curso sin clases por ${nombre}`}>
                      <CalendarOff size={14} aria-hidden="true" /> Marcar curso sin clases
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      {abierta ? <Editor base={base} rec={abierta.rec} year={info.activeYear} onClose={() => setAbierta(null)} /> : null}
      {recLista ? <Autorizaciones key={recLista.id} e={recLista} students={delCurso(str(recLista.course_id))} edita={editaSalida(user, recLista)} onClose={() => setLista('')} /> : null}
      {resolver ? (
        <Modal title={`${resolver.status === 'aprobada' ? 'Aprobar' : 'Rechazar'}: ${str(resolver.e.title)}`} onClose={() => setResolver(null)}>
          <TextArea label={resolver.status === 'aprobada' ? 'Nota (opcional)' : 'Motivo'} rows={2} value={nota} onChange={setNota} />
          {resolver.status === 'aprobada' && gestion ? <p className="muted small">Al aprobar, el curso queda sin clases ese día en el horario ({formatDate(resolver.e.date)}).</p> : null}
          <div className="ca-barra fin">
            <button className="lib-btn" onClick={() => setResolver(null)}>
              Cancelar
            </button>
            <button
              className="lib-primary"
              disabled={busy || (resolver.status === 'rechazada' && !nota.trim())}
              onClick={() =>
                void once(async () => {
                  const { e, status } = resolver;
                  if (!(await run(() => sync.mutate([opSalida(e.id, leerSalida(e), user, e, status, nota.trim())]), status === 'aprobada' ? 'Salida aprobada.' : 'Salida rechazada.'))) return;
                  setResolver(null);
                  if (status === 'aprobada' && gestion) await run(() => sync.mutate([opSuspension(e, suspension(e))]));
                })
              }
            >
              {resolver.status === 'aprobada' ? 'Aprobar' : 'Rechazar'}
            </button>
          </div>
        </Modal>
      ) : null}
      {nodo}
    </Page>
  );
}

function Editor({ base, rec, year, onClose }: { base: Base; rec: Rec | undefined; year: number; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const hoy = todayIso();
  const [f, setF] = useState<Salida>(() => (rec ? leerSalida(rec) : salidaVacia(base.courses.length === 1 ? base.courses[0]!.id : '', hoy.startsWith(String(year)) ? hoy : `${year}-03-01`)));
  const [intento, setIntento] = useState(false);
  const [busy, once] = useOnce();
  const [persona, setPersona] = useState('');
  const set = (p: Partial<Salida>) => setF((x) => ({ ...x, ...p }));
  const falta = faltaSalida(f);
  const estado = rec ? estadoSalida(rec) : 'borrador';
  const revisa = vuelveARevision(user, rec, f);
  const guardar = (status: EstadoSalida, ok: string) => {
    setIntento(true);
    if (falta.length && status !== 'anulada') return;
    void once(async () => {
      if (await run(() => sync.mutate([opSalida(rec?.id ?? newId('cev_'), f, user, rec, status, str(obj(rec?.aprobacion).nota))]), ok)) onClose();
    });
  };
  return (
    <Modal title={rec ? 'Editar salida' : 'Nueva salida pedagógica'} onClose={onClose} wide>
      <div className="ca-form">
        <TextInput label="Nombre de la salida" value={f.title} onChange={(title) => set({ title })} />
        <div className="field">
          <span>Curso</span>
          <SelectCurso courses={base.courses} value={f.course_id} onChange={(course_id) => !rec && set({ course_id })} todos="Elija un curso" />
        </div>
        <TextInput label="Fecha" type="date" value={f.date} onChange={(date) => set({ date })} />
        <TextInput label="Destino" value={f.destino} onChange={(destino) => set({ destino })} />
        <TextInput label="Hora de salida" type="time" value={f.hora_salida} onChange={(hora_salida) => set({ hora_salida })} />
        <TextInput label="Hora de regreso" type="time" value={f.hora_regreso} onChange={(hora_regreso) => set({ hora_regreso })} />
        <TextInput label="Transporte" value={f.transporte} onChange={(transporte) => set({ transporte })} placeholder="Ej.: bus contratado, a pie" />
        <TextArea label="Objetivo pedagógico" rows={2} value={f.objetivo} onChange={(objetivo) => set({ objetivo })} />
        <TextArea label="Actividades" rows={3} value={f.summary} onChange={(summary) => set({ summary })} />
      </div>
      <h3 className="lib-h2">Acompañan</h3>
      <div className="reg-chips">
        {f.acompanantes.map((id) => (
          <span key={id} className="reg-chip">
            {personName(base.users.get(id)) || 'Funcionario'}
            <button type="button" onClick={() => set({ acompanantes: f.acompanantes.filter((x) => x !== id) })} aria-label={`Quitar a ${personName(base.users.get(id))}`}>
              <X size={13} aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
      <select aria-label="Agregar funcionario" value={persona} onChange={(e) => (e.target.value && set({ acompanantes: [...f.acompanantes, e.target.value] }), setPersona(''))}>
        <option value="">Agregar funcionario…</option>
        {base.staff
          .filter((u) => !f.acompanantes.includes(u.id))
          .map((u) => (
            <option key={u.id} value={u.id}>
              {personName(u)}
            </option>
          ))}
      </select>
      {f.apoderados.map((a, i) => (
        <div key={i} className="ca-fila" style={{ marginTop: 6 }}>
          <input aria-label={`Apoderado ${i + 1}`} placeholder="Apoderado(a)" value={a.nombre} onChange={(e) => set({ apoderados: f.apoderados.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)) })} />
          <input aria-label={`Teléfono del apoderado ${i + 1}`} placeholder="Teléfono" value={a.telefono} onChange={(e) => set({ apoderados: f.apoderados.map((x, j) => (j === i ? { ...x, telefono: e.target.value } : x)) })} />
          <button className="lib-btn sm" onClick={() => set({ apoderados: f.apoderados.filter((_, j) => j !== i) })} aria-label={`Quitar apoderado ${i + 1}`}>
            Quitar
          </button>
        </div>
      ))}
      <button className="lib-btn sm" style={{ marginTop: 6 }} disabled={f.apoderados.length >= 15} onClick={() => set({ apoderados: [...f.apoderados, { nombre: '', telefono: '' }] })}>
        <Plus size={14} aria-hidden="true" /> Agregar apoderado
      </button>
      {revisa ? <p className="ca-aviso">Cambió algo que ya estaba aprobado: al guardar, UTP deberá aprobarla de nuevo.</p> : null}
      {intento && falta.length ? (
        <div className="ca-aviso" role="alert">
          {falta.join(' ')}
        </div>
      ) : null}
      <div className="ca-barra fin">
        {rec && estado !== 'anulada' ? (
          <button className="lib-btn" disabled={busy} onClick={() => window.confirm('¿Anular esta salida?') && guardar('anulada', 'Salida anulada.')}>
            Anular salida
          </button>
        ) : null}
        <button className="lib-btn" disabled={busy} onClick={() => guardar(estado, 'Salida guardada.')}>
          Guardar
        </button>
        {estado === 'borrador' ? (
          <button className="lib-primary" disabled={busy} onClick={() => guardar('solicitada', 'Salida enviada a UTP.')}>
            <Bus size={15} aria-hidden="true" /> Solicitar aprobación
          </button>
        ) : null}
      </div>
    </Modal>
  );
}

const OPCIONES: { id: Autorizacion; label: string }[] = [
  { id: 'autorizado', label: 'Autorizado' },
  { id: 'pendiente', label: 'Falta' },
  { id: 'no_asiste', label: 'No va' },
];

function Autorizaciones({ e, students, edita, onClose }: { e: Rec; students: Rec[]; edita: boolean; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [f, setF] = useState(() => leerSalida(e));
  const [busy, once] = useOnce();
  const n = (a: Autorizacion) => students.filter((s) => autorizacionDe(f, s.id) === a).length;
  return (
    <Modal title={`Autorizaciones · ${f.title}`} onClose={onClose} wide>
      <p className="muted small">
        Marque quién entregó la autorización firmada en papel. {n('autorizado')} autorizados · {n('pendiente')} faltan · {n('no_asiste')} no van
      </p>
      {edita ? (
        <button className="lib-btn sm" onClick={() => setF((x) => students.filter((s) => autorizacionDe(x, s.id) === 'pendiente').reduce((y, s) => ponerAutorizacion(y, s.id, 'autorizado'), x))}>
          Marcar como autorizados a los que faltan
        </button>
      ) : null}
      <ul className="ca-lista">
        {students.map((s) => (
          <li key={s.id} className="sin-marca">
            <div className="dato">
              <strong>{nombreLista(s)}</strong>
            </div>
            <div className="lib-seg" role="group" aria-label={`Autorización de ${nombreLista(s)}`}>
              {OPCIONES.map((o) => (
                <button key={o.id} type="button" disabled={!edita} aria-pressed={autorizacionDe(f, s.id) === o.id} className={autorizacionDe(f, s.id) === o.id ? 'on' : ''} onClick={() => setF((x) => ponerAutorizacion(x, s.id, o.id))}>
                  {o.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <div className="ca-barra fin">
        <button className="lib-btn" onClick={onClose}>
          {edita ? 'Cancelar' : 'Cerrar'}
        </button>
        {edita ? (
          <button
            className="lib-primary"
            disabled={busy}
            onClick={() =>
              void once(async () => {
                const cur = sync.get('course_events', e.id) ?? e;
                const { autorizados, no_asisten } = f;
                if (await run(() => sync.mutate([opSalida(e.id, { ...leerSalida(cur), autorizados, no_asisten }, user, cur, estadoSalida(cur), str(obj(cur.aprobacion).nota))]), 'Autorizaciones guardadas.')) onClose();
              })
            }
          >
            Guardar
          </button>
        ) : null}
      </div>
    </Modal>
  );
}
