/**
 * Prematrícula familiar vista por Inspectoría (V3.2, docs/15g): invitar, revocar, ver en qué va y revisar lo enviado.
 * Solo aparece si el servidor la tiene habilitada para el año. El código se muestra una vez y no se guarda en ninguna parte.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Enrollment, EnrollmentForm, EnrollmentListResult, EnrollmentStudentRecord } from '../../../../../backends/shared/enrollment';
import { compromisos, DIAS_INVITACION, type DeclaracionFamiliar, type ResumenInvitacion } from '../../../../../backends/shared/prematricula';
import { ApiError, friendlyError } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/dates';
import { can } from '../../lib/nav';
import { useApp, useOnce } from '../../ui/context';
import { Badge, Card, Check, Modal, Status, Table, TextArea } from '../../ui/kit';
import { Fallo } from './envio';
import { Campo } from './FichaEditor';
import { comparaDeclaracion, ESTADOS_INVITACION, huella, nombreVisible, nuevoRequestId, situacionPrematricula, tramiteCerrado } from './matricula';

export interface Prematriculas {
  habilitada: boolean;
  lista: ResumenInvitacion[];
  cargando: boolean;
  error: string | null;
  recargar: () => Promise<void>;
}

/** Última invitación de cada estudiante. Se vuelve a pedir cada vez que se actualiza el panel. */
export function usePrematricula(anio: number, panel: EnrollmentListResult | null): Prematriculas {
  const { api } = useApp();
  const habilitada = panel?.prematricula === true;
  const [datos, setDatos] = useState<{ anio: number; lista: ResumenInvitacion[] } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pedido = useRef(0);
  const recargar = useCallback(async () => {
    const n = ++pedido.current;
    setCargando(true);
    try {
      const lista = (await api.call<ResumenInvitacion[]>('API_CORE', 'enrollment.inviteList', { anio })).data;
      if (n !== pedido.current) return;
      setDatos({ anio, lista });
      setError(null);
    } catch (err) {
      if (n === pedido.current) setError(friendlyError(err));
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }, [api, anio]);
  useEffect(() => {
    if (habilitada) void recargar();
  }, [habilitada, panel, recargar]);
  return { habilitada, lista: habilitada && datos?.anio === anio ? datos.lista : [], cargando: habilitada && (cargando || datos?.anio !== anio), error: habilitada ? error : null, recargar };
}

export function ResumenPrematricula({ prematricula, enrollments, students, onAbrir }: { prematricula: Prematriculas; enrollments: Enrollment[]; students: EnrollmentStudentRecord[]; onAbrir: (studentId: string) => void }) {
  if (!prematricula.habilitada) return null;
  const cerrados = new Set(enrollments.filter((e) => tramiteCerrado(e)).map((e) => e.student_id));
  const porRevisar = prematricula.lista.filter((i) => i.declaracion?.estado === 'enviada' && !cerrados.has(i.student_id)).sort((a, b) => (a.declaracion!.enviada_at ?? 0) - (b.declaracion!.enviada_at ?? 0));
  const cuenta = new Map<string, number>();
  for (const i of prematricula.lista) {
    const { label } = situacionPrematricula(i, cerrados.has(i.student_id));
    cuenta.set(label, (cuenta.get(label) ?? 0) + 1);
  }
  const nombre = (id: string) => nombreVisible(students.find((s) => s.id === id)) || id;
  return (
    <Card title="Prematrícula familiar">
      <Status loading={prematricula.cargando && !prematricula.lista.length} error={prematricula.error} onRetry={() => void prematricula.recargar()} />
      {prematricula.lista.length ? (
        <div className="sec-chips">
          {[...cuenta].map(([label, n]) => (
            <Badge key={label}>
              {label}: {n}
            </Badge>
          ))}
        </div>
      ) : prematricula.cargando || prematricula.error ? null : (
        <p className="muted">Aún no hay invitaciones. Se crean desde la ficha de cada estudiante.</p>
      )}
      {porRevisar.length ? (
        <ul className="sec-personas" aria-label="Declaraciones por revisar">
          {porRevisar.map((i) => (
            <li key={i.id}>
              <span>
                {nombre(i.student_id)}
                <small className="muted block">Enviada el {formatDateTime(i.declaracion!.enviada_at)}</small>
              </span>
              <button type="button" className="ghost small" onClick={() => onAbrir(i.student_id)}>
                Abrir
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

interface Props {
  prematricula: Prematriculas;
  student: EnrollmentStudentRecord;
  matricula: Enrollment | undefined;
  form: EnrollmentForm | undefined;
  anio: number;
  /** Hay cambios sin guardar en la ficha, que aceptar descartaría. */
  sucia: boolean;
  /** Vuelve a leer panel, invitaciones y matrícula. */
  onRecargar: () => Promise<void>;
}

const comoError = (err: unknown) => (err instanceof ApiError ? err : new ApiError('INTERNAL_ERROR', 'Ocurrió un error inesperado.'));

export function PrematriculaEstudiante({ prematricula, student, matricula, form, anio, sucia, onRecargar }: Props) {
  const { user, call, toast } = useApp();
  const invitacion = prematricula.lista.find((i) => i.student_id === student.id);
  const puede = can(user, 'core.enrollment_edit');
  const cerrada = tramiteCerrado(matricula);
  const [ocupado, once] = useOnce();
  const [fallo, setFallo] = useState<ApiError | null>(null);
  const [invitando, setInvitando] = useState(false);
  const [dias, setDias] = useState(String(DIAS_INVITACION.porDefecto));
  const [continuar, setContinuar] = useState(false);
  const [entrega, setEntrega] = useState<{ codigo: string; vence: number } | null>(null);
  const situacion = situacionPrematricula(invitacion, cerrada);
  const d = invitacion?.declaracion;

  const hacer = (fn: () => Promise<void>) =>
    once(async () => {
      setFallo(null);
      try {
        await fn();
      } catch (err) {
        setFallo(comoError(err));
      }
    });

  const invitar = () =>
    hacer(async () => {
      const r = await call<{ codigo: string; vence: number }>('API_CORE', 'enrollment.inviteCreate', { student_id: student.id, anio, anterior: invitacion?.id ?? '', dias: Number(dias), ...(invitacion && continuar ? { continuar: true } : {}) });
      setInvitando(false);
      setEntrega(r);
      await prematricula.recargar();
    });
  const revocar = () => {
    if (!invitacion || !window.confirm('¿Revocar el código? La familia dejará de tener acceso de inmediato. Lo que ya envió se conserva.')) return;
    void hacer(async () => {
      await call('API_CORE', 'enrollment.inviteRevoke', { id: invitacion.id, expectedRev: invitacion.rev });
      toast('Código revocado.', 'ok');
      setEntrega(null);
      await prematricula.recargar();
    });
  };
  const diasValidos = /^\d{1,2}$/.test(dias) && Number(dias) >= 1 && Number(dias) <= DIAS_INVITACION.max;

  return (
    <>
      <Card
        title={`Invitación ${anio}`}
        actions={
          puede && !cerrada ? (
            <span className="row wrap">
              {invitacion?.estado === 'activa' ? (
                <button type="button" className="ghost small danger" disabled={ocupado} onClick={revocar}>
                  Revocar código
                </button>
              ) : null}
              <button
                type="button"
                className="ghost small"
                disabled={ocupado || prematricula.cargando || !!prematricula.error}
                onClick={() => {
                  setFallo(null);
                  setContinuar(false);
                  setInvitando(true);
                }}
              >
                {invitacion ? 'Reemplazar código' : 'Crear invitación'}
              </button>
            </span>
          ) : null
        }
      >
        <Status loading={prematricula.cargando && !invitacion} error={prematricula.error} onRetry={() => void prematricula.recargar()} />
        <p>
          <Badge tone={situacion.tone}>{situacion.label}</Badge>{' '}
          {invitacion ? (
            <span className="muted small">
              {ESTADOS_INVITACION[invitacion.estado]} · creada el {formatDateTime(invitacion.creada_at)} · vence el {formatDateTime(invitacion.vence)}
            </span>
          ) : null}
        </p>
        {cerrada ? <p className="muted">La matrícula ya está formalizada: los cambios se hacen en la ficha.</p> : null}
        {(d?.estado === 'devuelta' || d?.estado === 'borrador') && d.mensaje ? <p className="small">Se pidió a la familia: {d.mensaje}</p> : null}
        {entrega ? <Entrega codigo={entrega.codigo} vence={entrega.vence} onCerrar={() => setEntrega(null)} /> : null}
        {invitando ? null : <Fallo fallo={fallo} onRecargar={() => void hacer(onRecargar)} />}
      </Card>

      {d && d.estado !== 'borrador' ? <Revision key={`${d.id}:${d.rev}`} declaracionId={d.id} rev={d.rev} student={student} matricula={matricula} form={form} anio={anio} puede={puede && !cerrada} sucia={sucia} onRecargar={onRecargar} /> : null}

      {invitando ? (
        <Modal title={invitacion ? 'Reemplazar código' : 'Crear invitación'} onClose={() => setInvitando(false)}>
          <p>
            Entregue el código solo a quien Dirección autorice a declarar por <strong>{nombreVisible(student)}</strong>.
          </p>
          <Campo label="Días de vigencia" type="number" value={dias} onChange={setDias} error={diasValidos ? undefined : `Entre 1 y ${DIAS_INVITACION.max} días.`} />
          {invitacion ? (
            <>
              <Check label="Es para la misma persona: seguirá viendo lo que ya escribió" checked={continuar} onChange={setContinuar} />
              <p className="muted small">{continuar ? 'El código anterior deja de servir.' : 'El código anterior deja de servir y el formulario parte vacío: así una persona no ve lo que declaró otra.'}</p>
            </>
          ) : null}
          <Fallo fallo={fallo} />
          <div className="row end wrap">
            <button type="button" className="ghost" onClick={() => setInvitando(false)}>
              Cancelar
            </button>
            <button type="button" disabled={ocupado || !diasValidos} onClick={() => void invitar()}>
              {ocupado ? 'Creando…' : 'Crear código'}
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

function Entrega({ codigo, vence, onCerrar }: { codigo: string; vence: number; onCerrar: () => void }) {
  const { toast } = useApp();
  const direccion = `${window.location.origin}${window.location.pathname}#/prematricula`;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(`Prematrícula\n1. Abra ${direccion}\n2. Escriba este código: ${codigo}\nVence el ${formatDateTime(vence)}. Es personal: no lo comparta.`);
      toast('Instrucciones copiadas.', 'ok');
    } catch {
      toast('No se pudo copiar: anote el código.', 'error');
    }
  };
  return (
    <div className="alert ok no-print" role="status">
      <strong>Código creado. Cópielo ahora: no se vuelve a mostrar.</strong>
      <p className="sec-codigo">{codigo}</p>
      <p className="small">La familia lo escribe en {direccion}</p>
      <div className="row end wrap">
        <button type="button" className="ghost" onClick={onCerrar}>
          Ya lo copié
        </button>
        <button type="button" onClick={() => void copiar()}>
          Copiar instrucciones
        </button>
      </div>
    </div>
  );
}

const ESTADO_VERSION = { borrador: 'Borrador', enviada: 'Por revisar', devuelta: 'Devuelta', aceptada: 'Aceptada' } as const;

function Revision({ declaracionId, rev, student, matricula, form, anio, puede, sucia, onRecargar }: Pick<Props, 'student' | 'matricula' | 'form' | 'anio' | 'sucia' | 'onRecargar'> & { declaracionId: string; rev: number; puede: boolean }) {
  const { api, call, toast } = useApp();
  const [versiones, setVersiones] = useState<DeclaracionFamiliar[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [devolviendo, setDevolviendo] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [fallo, setFallo] = useState<ApiError | null>(null);
  const [ocupado, once] = useOnce();
  /** La misma decisión reutiliza su número: repetir tras un corte no la aplica dos veces. */
  const solicitud = useRef<{ huella: string; id: string } | null>(null);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      setVersiones((await api.call<DeclaracionFamiliar[]>('API_CORE', 'enrollment.declarationGet', { id: declaracionId })).data);
    } catch (err) {
      setError(friendlyError(err));
    }
  }, [api, declaracionId]);
  useEffect(() => void cargar(), [cargar]);

  const d = versiones?.at(-1);
  if (!versiones || !d) return <Status loading={!error && !versiones} error={error} onRetry={() => void cargar()} />;

  const diferencias = comparaDeclaracion(student, form, d);
  const decidir = (decision: 'aceptar' | 'devolver') =>
    once(async () => {
      setFallo(null);
      const clave = huella([decision, mensaje]);
      if (solicitud.current?.huella !== clave) solicitud.current = { huella: clave, id: nuevoRequestId() };
      try {
        await call('API_CORE', 'enrollment.declarationReview', {
          id: d.id,
          requestId: solicitud.current.id,
          expectedRev: rev,
          decision,
          ...(decision === 'devolver' ? { mensaje: mensaje.trim() } : { expectedEnrollmentRev: matricula && matricula.status !== 'anulada' ? matricula.rev : 0, expectedStudentRev: student.rev }),
        });
      } catch (err) {
        setFallo(comoError(err));
        return;
      }
      toast(decision === 'aceptar' ? 'Declaración aceptada.' : 'Declaración devuelta a la familia.', 'ok');
      setDevolviendo(false);
      await onRecargar();
    });

  return (
    <Card title={`Declaración de la familia · versión ${d.version}`}>
      <p className="muted small">
        {ESTADO_VERSION[d.estado]} · enviada el {formatDateTime(d.enviada_at)}
      </p>
      <Table head={['Campo', 'Vigente hoy', 'Declarado']} empty="Coincide con lo que tiene el colegio." rows={diferencias.map((x) => [x.etiqueta, x.mio || '(vacío)', x.servidor || '(no lo declaró)'])} />
      <h3>Compromisos</h3>
      <ul>
        {compromisos(anio).map((c) => (
          <li key={c.codigo}>
            {d.aceptaciones.includes(c.codigo) ? 'Aceptó' : 'No aceptó'}: {c.label}
          </li>
        ))}
      </ul>
      {versiones.length > 1 || d.revisiones.length ? (
        <details>
          <summary>Historial de revisión</summary>
          <ul>
            {versiones.flatMap((v) =>
              v.revisiones.map((r) => (
                <li key={r.requestId}>
                  Versión {v.version}: {r.decision === 'aceptar' ? 'aceptada' : 'devuelta'} el {formatDate(new Date(r.fecha).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' }))}
                  {r.mensaje ? ` · ${r.mensaje}` : ''}
                </li>
              )),
            )}
          </ul>
        </details>
      ) : null}
      {puede && d.estado === 'enviada' ? <p className="small">Aceptar deja la matrícula {anio} como «Enviada», con esta declaración. No la formaliza, no asigna curso ni número y no cambia los contactos vigentes.</p> : null}
      {d.estado === 'aceptada' && diferencias.length ? <p className="small">Estos datos quedaron en la matrícula {anio}, pero no reemplazan a los vigentes: Dirección debe definir desde cuándo rigen.</p> : null}
      {sucia && puede && d.estado === 'enviada' ? <p className="warn-text small">La ficha tiene cambios sin guardar: guárdelos o descártelos antes de revisar.</p> : null}
      {devolviendo ? null : <Fallo fallo={fallo} onRecargar={() => void onRecargar()} />}
      {puede && (d.estado === 'enviada' || d.estado === 'aceptada') ? (
        <div className="sec-acciones">
          <button type="button" className="ghost" disabled={ocupado || sucia} onClick={() => setDevolviendo(true)}>
            {d.estado === 'aceptada' ? 'Reabrir para corrección' : 'Devolver a la familia'}
          </button>
          {d.estado === 'enviada' ? (
            <button type="button" disabled={ocupado || sucia} onClick={() => void decidir('aceptar')}>
              {ocupado ? 'Aceptando…' : 'Aceptar declaración'}
            </button>
          ) : null}
        </div>
      ) : null}
      {devolviendo ? (
        <Modal title="Devolver a la familia" onClose={() => setDevolviendo(false)}>
          <TextArea label="Qué debe corregir (lo leerá la familia)" value={mensaje} onChange={setMensaje} />
          <p className="muted small">No escriba notas internas ni datos de salud. Si el código venció, cree uno nuevo para la misma persona.</p>
          <Fallo fallo={fallo} onRecargar={() => void onRecargar()} />
          <div className="row end wrap">
            <button type="button" className="ghost" onClick={() => setDevolviendo(false)}>
              Cancelar
            </button>
            <button type="button" disabled={ocupado || !mensaje.trim() || mensaje.length > 500} onClick={() => void decidir('devolver')}>
              Devolver
            </button>
          </div>
        </Modal>
      ) : null}
    </Card>
  );
}
