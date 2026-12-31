/** Acuerdos propios o de los cursos: por plazo, con marcado rápido, reprogramación e historial de cambios. */
import { CheckCircle2, Circle } from 'lucide-react';
import { useState } from 'react';
import { formatDate, formatDateTime, todayIso } from '../../../../lib/dates';
import { isOpen } from '../../../../lib/libroDiario';
import { esCita, ESTADO_ACUERDO, FECHA, grupoAcuerdo, GRUPOS_ACUERDO, historialAcuerdo, opEstadoAcuerdo, opReprogramar, type EstadoAcuerdo } from '../../../../lib/libroEntrevistas';
import { coincideEstudiante } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { str, useApp } from '../../../../ui/context';
import { Badge, Empty, Page, Status, TextInput } from '../../../../ui/kit';
import { recordar, usePedido, useRecordado } from '../../../../ui/recordar';
import { EnlaceEstudiante, SelectCurso, useDatos, useTextoAcuerdo, type Datos } from './datos';

const TONO: Record<string, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { pendiente: 'warn', en_proceso: 'info', cumplido: 'ok', no_cumplido: 'danger' };
const POR_GRUPO = 50;

export function Acuerdos({ d }: { d: Datos }) {
  const { user } = useApp();
  const hoy = todayIso();
  // `?de=mios|cursos&estado=vencidos|semana`: así llegan los avisos y las alertas.
  usePedido((p) => {
    recordar('entrevistas/Acuerdos.mios', p.get('de') !== 'cursos');
    recordar('entrevistas/Acuerdos.estado', 'abiertos');
    recordar('entrevistas/Acuerdos.curso', '');
    recordar('entrevistas/Acuerdos.q', '');
    recordar('entrevistas/Acuerdos.plazo', GRUPOS_ACUERDO.some((g) => g.id === p.get('estado')) ? p.get('estado') : '');
  });
  const [mios, setMios] = useRecordado('entrevistas/Acuerdos.mios', true);
  const [estado, setEstado] = useRecordado('entrevistas/Acuerdos.estado', 'abiertos');
  const [curso, setCurso] = useRecordado('entrevistas/Acuerdos.curso', '');
  const [q, setQ] = useRecordado('entrevistas/Acuerdos.q', '');
  const [plazo, setPlazo] = useRecordado('entrevistas/Acuerdos.plazo', '');
  const [ampliado, setAmpliado] = useRecordado<string[]>('entrevistas/Acuerdos.ampliado', []);
  const lista = d.agreements
    .filter((a) => !esCita(a) && (!mios || a.responsible_id === user.id) && (!curso || a.course_id === curso || a.scope_id === curso))
    .filter((a) => !plazo || grupoAcuerdo(a, hoy) === plazo)
    .filter((a) => (estado === 'abiertos' ? isOpen(a) : estado === 'todos' || a.status === estado))
    .filter((a) => {
      if (!q.trim()) return true;
      const st = d.studentsById.get(str(a.scope_id));
      return !!st && coincideEstudiante(st, q);
    })
    .sort((a, b) => (str(a.due_date) || '9999').localeCompare(str(b.due_date) || '9999'));
  return (
    <>
      <div className="lib-filtros filters">
        <div className="lib-seg" role="group" aria-label="De quién">
          {[true, false].map((x) => (
            <button key={String(x)} type="button" aria-pressed={mios === x} className={mios === x ? 'on' : ''} onClick={() => setMios(x)}>
              {x ? 'A mi cargo' : 'De mis cursos'}
            </button>
          ))}
        </div>
        <select aria-label="Estado" value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="abiertos">Abiertos</option>
          <option value="cumplido">Cumplidos</option>
          <option value="no_cumplido">No cumplidos</option>
          <option value="todos">Todos</option>
        </select>
        <select aria-label="Plazo" value={plazo} onChange={(e) => setPlazo(e.target.value)}>
          <option value="">Todos los plazos</option>
          {GRUPOS_ACUERDO.filter((g) => g.id !== 'cerrados').map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
        <SelectCurso d={d} value={curso} onChange={setCurso} />
        <input type="search" aria-label="Buscar estudiante" placeholder="Buscar estudiante" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!lista.length && !d.loading ? <Empty>No hay acuerdos con estos filtros.</Empty> : null}
      {GRUPOS_ACUERDO.map((g) => {
        const l = lista.filter((a) => grupoAcuerdo(a, hoy) === g.id);
        if (g.id === 'cerrados') l.reverse();
        if (!l.length) return null;
        const todo = ampliado.includes(g.id);
        return (
          <section key={g.id} className="lib-card ent-sep-b" aria-label={g.label}>
            <h2 className={`lib-h2 ${g.id === 'vencidos' ? 'error-text' : ''}`}>
              {g.label} ({l.length})
            </h2>
            <ul className="ent-lista">
              {(todo ? l : l.slice(0, POR_GRUPO)).map((a) => (
                <Acuerdo key={a.id} a={a} d={d} />
              ))}
            </ul>
            {l.length > POR_GRUPO && !todo ? (
              <button className="lib-btn" onClick={() => setAmpliado([...ampliado, g.id])}>
                Mostrar los {l.length}
              </button>
            ) : null}
          </section>
        );
      })}
    </>
  );
}

function Acuerdo({ a, d }: { a: Rec; d: Datos }) {
  const { user, sync, queue } = useApp();
  const texto = useTextoAcuerdo(d.events);
  const [mover, setMover] = useState(false);
  const [plazo, setPlazo] = useState('');
  const [motivo, setMotivo] = useState('');
  const puede = can(user, 'libro.create_events');
  const abierto = isOpen(a);
  const dias = abierto && FECHA.test(str(a.due_date)) ? Math.round((Date.parse(todayIso()) - Date.parse(str(a.due_date))) / 86400000) : 0;
  const hist = historialAcuerdo(a, d.users);
  const marcar = (to: EstadoAcuerdo, ok: string) => {
    const antes = str(a.status) as EstadoAcuerdo;
    const deshacer = () => {
      // Se deshace sobre lo vigente: si alguien lo cambió después, su versión se respeta.
      const ahora = sync.get('agreements', a.id);
      if (ahora?.status === to) void queue([opEstadoAcuerdo(ahora, antes, user.id, Date.now(), todayIso())], { okText: 'Se deshizo el cambio.' });
    };
    void queue([opEstadoAcuerdo(a, to, user.id, Date.now(), todayIso())], { okText: ok, deshacer });
  };
  const guardarPlazo = () => {
    const op = opReprogramar(a, plazo, motivo, user.id, Date.now());
    setMover(false);
    setPlazo('');
    setMotivo('');
    void queue([op], { okText: 'Plazo actualizado.' }).then((ok) => {
      if (ok) return;
      // No se guardó: se devuelve lo escrito.
      setPlazo(plazo);
      setMotivo(motivo);
      setMover(true);
    });
  };
  return (
    <li className="ent-cita ent-acu">
      <button type="button" className="reg-check-btn" disabled={!puede} aria-label={abierto ? 'Marcar como cumplido' : 'Reabrir acuerdo'} title={abierto ? 'Marcar como cumplido' : 'Reabrir acuerdo'} onClick={() => (abierto ? marcar('cumplido', 'Acuerdo cumplido.') : marcar('pendiente', 'Acuerdo reabierto.'))}>
        {a.status === 'cumplido' ? <CheckCircle2 size={20} aria-hidden="true" /> : <Circle size={20} aria-hidden="true" />}
      </button>
      <div>
        <p>
          {texto(a)} {a.status === 'pendiente' ? null : <Badge tone={TONO[str(a.status)] ?? 'neutral'}>{ESTADO_ACUERDO[str(a.status)] ?? str(a.status)}</Badge>}
        </p>
        <p className="muted small">
          {a.scope_type === 'course' ? d.curso(a.scope_id) : <EnlaceEstudiante d={d} id={a.scope_id} />}
          {dias > 0 ? <strong className="error-text"> · {dias} {dias === 1 ? 'día' : 'días'} de atraso</strong> : null}
          {[a.due_date ? ` · plazo ${formatDate(a.due_date)}` : ' · sin plazo', str(a.responsible_name) ? ` · ${str(a.responsible_name)}` : '', a.cerrado_el ? ` · cerrado el ${formatDate(a.cerrado_el)}` : ''].join('')}
        </p>
        {puede && abierto ? (
          <details className="ent-cambios">
            <summary>Cambiar</summary>
            <div className="ent-acciones">
            {a.status === 'pendiente' ? (
              <button className="ghost small" onClick={() => marcar('en_proceso', 'Acuerdo en proceso.')}>
                En proceso
              </button>
            ) : null}
            <button className="ghost small" onClick={() => marcar('no_cumplido', 'Acuerdo marcado como no cumplido.')}>
              No cumplido
            </button>
            <button className="ghost small" onClick={() => setMover(!mover)}>
              Cambiar plazo
            </button>
            </div>
          </details>
        ) : null}
        {mover ? (
          <div className="row wrap">
            <TextInput label="Nuevo plazo" type="date" value={plazo} onChange={setPlazo} />
            <TextInput label="Motivo (opcional)" value={motivo} onChange={setMotivo} />
            <button disabled={!FECHA.test(plazo) || plazo === a.due_date} onClick={guardarPlazo}>
              Guardar plazo
            </button>
          </div>
        ) : null}
        {hist.length ? (
          <details className="ent-hist">
            <summary>Historial ({hist.length})</summary>
            <ul>
              {hist.map((h, i) => (
                <li key={i}>
                  {h.texto} <span className="muted">· {[h.quien, formatDateTime(h.at)].filter(Boolean).join(', ')}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </li>
  );
}

/** Página `/acuerdos` del menú. */
export default function PaginaAcuerdos() {
  const d = useDatos();
  return (
    <Page title="Acuerdos" subtitle="Compromisos con fecha de estudiantes y cursos">
      <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
      <Acuerdos d={d} />
    </Page>
  );
}
