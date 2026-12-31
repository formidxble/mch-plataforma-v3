/** Agenda de entrevistas: mes y día, con feriados y cursos sin clases, y las citas pasadas que falta cerrar. */
import { CalendarPlus, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { addDays, longDate, todayIso } from '../../../../lib/dates';
import { isOpen } from '../../../../lib/libroDiario';
import { avisosDia, citadores, citasDe, ESTADO_CITA, estadoCita, fechaAnterior, opCitaEnPapel, opReabrirCita, plantillaPara, puedeReabrirCita, valoresCorreo } from '../../../../lib/libroEntrevistas';
import { can } from '../../../../lib/nav';
import { MONTHS, monthGrid } from '../../../../lib/semana';
import { displayName } from '../../../../lib/session';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Badge } from '../../../../ui/kit';
import { recordar, usePedido, useRecordado } from '../../../../ui/recordar';
import { CerrarCitaModal, CitaModal, useCalendario } from './Cita';
import { CorreoModal } from './Correo';
import { EnlaceEstudiante, href, SelectCurso, type Datos } from './datos';

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
type Accion = { que: 'cambiar' | 'no_asistio' | 'cancelar' | 'correo'; cita: Rec };

/** Acciones de una cita según su estado. */
export function AccionesCita({ a, d }: { a: Rec; d: Datos }) {
  const { user, queue } = useApp();
  const [accion, setAccion] = useState<Accion['que'] | ''>('');
  const cerrar = () => setAccion('');
  if (!can(user, 'libro.create_events')) return null;
  const estado = estadoCita(a, todayIso());
  const abierta = isOpen(a);
  return (
    <div className="ent-acciones">
      {abierta ? (
        <>
          <a className="button-like small" href={href('cita', a.id)}>
            Registrar entrevista
          </a>
          {str(a.due_date) <= todayIso() ? (
            <>
              <button className="ghost small" title="Se hizo y la ficha firmada quedó en papel" onClick={() => void queue([opCitaEnPapel(a, user.id, Date.now())], { okText: 'Entrevista cerrada como realizada. La ficha queda en papel.' })}>
                Realizada (ficha en papel)
              </button>
              <button className="ghost small" onClick={() => setAccion('no_asistio')}>
                No asistió
              </button>
            </>
          ) : null}
          <button className="ghost small" onClick={() => setAccion('cambiar')}>
            Cambiar
          </button>
          <button className="ghost small" onClick={() => setAccion('cancelar')}>
            Cancelar cita
          </button>
        </>
      ) : null}
      {estado === 'realizada' && a.event_id ? (
        <a className="button-like ghost small" href={href('ficha', str(a.event_id))}>
          Ver ficha
        </a>
      ) : null}
      {abierta || estado === 'no_asistio' ? (
        <button className="ghost small" onClick={() => setAccion('correo')}>
          Correo
        </button>
      ) : null}
      {puedeReabrirCita(a) ? (
        <button className="ghost small" onClick={() => void queue([opReabrirCita(a, user.id, Date.now())], { okText: 'Cita reabierta.' })}>
          Reabrir
        </button>
      ) : null}
      {accion === 'cambiar' ? <CitaModal cita={a} onClose={cerrar} /> : null}
      {accion === 'no_asistio' || accion === 'cancelar' ? <CerrarCitaModal cita={a} cancelar={accion === 'cancelar'} onClose={cerrar} /> : null}
      {accion === 'correo' ? (
        <CorreoModal
          student={d.studentsById.get(str(a.scope_id))}
          inicial={plantillaPara(a, d.agreements, todayIso())}
          config={d.config}
          valores={valoresCorreo({ student: d.studentsById.get(str(a.scope_id)), curso: d.curso(a.course_id), cita: a, anterior: fechaAnterior(a, d.agreements) || str(a.due_date), funcionario: d.persona(a.responsible_id) || displayName(user) })}
          onClose={cerrar}
        />
      ) : null}
    </div>
  );
}

export function CitaCard({ a, d, conFecha }: { a: Rec; d: Datos; conFecha?: boolean }) {
  const e = ESTADO_CITA[estadoCita(a, todayIso())];
  const o = obj(a.outcome);
  const nueva = str(o.reagendada_a) ? d.agreements.find((x) => x.id === o.reagendada_a) : undefined;
  return (
    <li className="ent-cita">
      <div className="ent-cita-h">
        <strong>{str(a.time) || 'Sin hora'}</strong>
        <EnlaceEstudiante d={d} id={a.scope_id} />
        <Badge tone={e.tono}>{e.label}</Badge>
      </div>
      {conFecha ? <p className="small">{longDate(str(a.due_date))}</p> : null}
      <p>{str(a.motivo) || str(a.text)}</p>
      <p className="muted small">
        {[str(a.with) ? `Con ${str(a.with)}` : '', citadores(a).map((id) => d.persona(id) || (id === a.responsible_id ? str(a.responsible_name) : '')).filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
      </p>
      {o.en_papel === true ? <p className="small">La ficha quedó en papel.</p> : null}
      {o.motivo ? <p className="small">Motivo: {str(o.motivo)}</p> : null}
      {nueva ? <p className="small">Reagendada para el {longDate(str(nueva.due_date)).toLowerCase()}, {str(nueva.time)}.</p> : null}
      <AccionesCita a={a} d={d} />
    </li>
  );
}

type Vista = 'mes' | 'dia' | 'proximas';
const VISTAS: { id: Vista; label: string }[] = [
  { id: 'mes', label: 'Mes' },
  { id: 'dia', label: 'Día' },
  { id: 'proximas', label: 'Próximas' },
];
const DIAS_PROXIMAS = 30;

export function Agenda({ d }: { d: Datos }) {
  const { user } = useApp();
  const cal = useCalendario();
  const hoy = todayIso();
  const [dia, setDia] = useRecordado('entrevistas/Agenda.dia', hoy);
  usePedido((p) => {
    if (VISTAS.some((v) => v.id === p.get('vista'))) recordar('entrevistas/Agenda.vista', p.get('vista'));
  });
  const [vista, setVista] = useRecordado<Vista>('entrevistas/Agenda.vista', 'mes');
  const [quien, setQuien] = useRecordado('entrevistas/Agenda.quien', 'todas');
  const [curso, setCurso] = useRecordado('entrevistas/Agenda.curso', '');
  const [agendar, setAgendar] = useState(false);
  const mes = dia.slice(0, 7);
  const citas = citasDe(d.agreements, { userId: quien === 'todas' ? '' : quien, courseId: curso });
  const delDia = (x: string) => citas.filter((a) => a.due_date === x);
  const porCerrar = citas.filter((a) => estadoCita(a, hoy) === 'por_cerrar');
  const proximas = citas.filter((a) => estadoCita(a, hoy) === 'agendada' && str(a.due_date) <= addDays(hoy, DIAS_PROXIMAS));
  const mover = (n: number) => {
    if (vista === 'dia') return setDia(addDays(dia, n));
    const [y, m] = mes.split('-').map(Number);
    const f = new Date(Date.UTC(y!, m! - 1 + n, 1)).toISOString().slice(0, 10);
    setDia(f.slice(0, 7) === hoy.slice(0, 7) ? hoy : f);
  };
  const nombresCursos = (ids: string[]) => ids.map((c) => d.curso(c)).filter(Boolean).join(', ');
  const conCitas = d.staff.filter((u) => u.id !== user.id && d.agreements.some((a) => a.kind === 'entrevista' && citadores(a).includes(u.id)));
  const lista = delDia(dia);

  return (
    <>
      <div className="ent-barra-sup">
        {vista === 'proximas' ? (
          <h2 className="ent-titulo">Próximos {DIAS_PROXIMAS} días</h2>
        ) : (
        <div className="row">
          <button className="ghost step" aria-label={vista === 'mes' ? 'Mes anterior' : 'Día anterior'} onClick={() => mover(-1)}>
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <h2 className="ent-titulo">{vista === 'mes' ? `${MONTHS[Number(mes.slice(5)) - 1]} ${mes.slice(0, 4)}` : longDate(dia)}</h2>
          <button className="ghost step" aria-label={vista === 'mes' ? 'Mes siguiente' : 'Día siguiente'} onClick={() => mover(1)}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          {dia !== hoy ? (
            <button className="ghost small" onClick={() => setDia(hoy)}>
              Hoy
            </button>
          ) : null}
        </div>
        )}
        <div className="lib-seg" role="group" aria-label="Vista">
          {VISTAS.map((v) => (
            <button key={v.id} aria-pressed={vista === v.id} className={vista === v.id ? 'on' : ''} onClick={() => setVista(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        <select aria-label="Agenda de" value={quien} onChange={(e) => setQuien(e.target.value)}>
          <option value="todas">Todas las entrevistas</option>
          <option value={user.id}>Solo las mías</option>
          {conCitas.map((u) => (
            <option key={u.id} value={u.id}>
              {d.persona(u.id)}
            </option>
          ))}
        </select>
        <SelectCurso d={d} value={curso} onChange={setCurso} />
        {can(user, 'libro.create_events') ? (
          <button className="lib-primary" onClick={() => setAgendar(true)}>
            <CalendarPlus size={17} aria-hidden="true" /> Agendar entrevista
          </button>
        ) : null}
      </div>
      <div className={vista === 'mes' ? 'ent-agenda' : ''}>
        {vista === 'mes' ? (
          <div className="ent-mes" role="group" aria-label="Días del mes">
            {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((x) => (
              <span key={x} className="ent-dow">
                {x}
              </span>
            ))}
            {monthGrid(mes).map((x) => {
              const av = avisosDia(x, cal);
              const feriado = av.find((a) => a.tipo === 'feriado');
              const susp = av.filter((a) => a.tipo === 'suspension');
              const l = delDia(x);
              const cls = ['ent-dia', x.slice(0, 7) !== mes ? 'fuera' : '', x === hoy ? 'hoy' : '', x === dia ? 'sel' : '', feriado ? 'feriado' : ''].filter(Boolean).join(' ');
              return (
                <button key={x} type="button" className={cls} aria-pressed={x === dia} aria-label={[longDate(x), feriado?.label ?? '', susp.length ? 'cursos sin clases' : '', l.length ? `${l.length} ${l.length === 1 ? 'entrevista' : 'entrevistas'}` : ''].filter(Boolean).join(', ')} onClick={() => setDia(x)}>
                  <span className="n">{Number(x.slice(8))}</span>
                  {feriado ? <span className="nota">{feriado.label}</span> : null}
                  {susp.map((s, i) => (
                    <span key={i} className="nota susp" title={`${s.label}: ${nombresCursos(s.courseIds)}`}>
                      Sin clases: {nombresCursos(s.courseIds) || s.label}
                    </span>
                  ))}
                  {l.slice(0, 3).map((a) => (
                    <span key={a.id} className={`ev ${estadoCita(a, hoy)}`}>
                      {str(a.time)} {d.estudiante(a.scope_id)}
                    </span>
                  ))}
                  {l.length > 3 ? <span className="mas">+{l.length - 3}</span> : null}
                  {l.length ? <span className="punto">{l.length}</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}
        {vista === 'proximas' ? (
          <section className="lib-card" aria-label="Próximas entrevistas">
            {proximas.length ? (
              <ul className="ent-lista">
                {proximas.map((a) => (
                  <CitaCard key={a.id} a={a} d={d} conFecha />
                ))}
              </ul>
            ) : (
              <p className="muted">No hay entrevistas agendadas.</p>
            )}
          </section>
        ) : (
        <section className="lib-card" aria-label="Entrevistas del día">
          {vista === 'mes' ? <h2 className="lib-h2">{longDate(dia)}</h2> : null}
          {avisosDia(dia, cal).map((a, i) => (
            <p key={i} className="alert warn">
              {a.label}
              {a.courseIds.length ? ` (${nombresCursos(a.courseIds)})` : ''}
            </p>
          ))}
          {lista.length ? (
            <ul className="ent-lista">
              {lista.map((a) => (
                <CitaCard key={a.id} a={a} d={d} />
              ))}
            </ul>
          ) : (
            <p className="muted">Sin entrevistas este día.</p>
          )}
        </section>
        )}
      </div>
      {porCerrar.length ? (
        <section className="lib-card ent-sep">
          <h2 className="lib-h2">Pasadas sin cerrar ({porCerrar.length})</h2>
          <p className="muted small">Registre la entrevista, ciérrela si la ficha quedó en papel o indique que no asistió.</p>
          <ul className="ent-lista">
            {porCerrar.map((a) => (
              <CitaCard key={a.id} a={a} d={d} conFecha />
            ))}
          </ul>
        </section>
      ) : null}
      {can(user, 'core.gestion_edit') ? (
        <p className="muted small ent-sep">
          Los feriados se editan en el <a href="#/calendario">Calendario</a> de Actividades{can(user, 'core.dotacion') ? <> y los <a href="#/sin-clases">cursos sin clases</a>, en Mantenimiento</> : null}.
        </p>
      ) : null}
      {agendar ? <CitaModal fecha={dia >= hoy ? dia : hoy} onClose={() => setAgendar(false)} /> : null}
    </>
  );
}
