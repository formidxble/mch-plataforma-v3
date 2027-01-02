/**
 * Prematrícula familiar (V3.2, docs/15g). Página pública aparte de la plataforma: la familia entra con el código que le
 * entregó Inspectoría. El código y lo escrito viven solo en la memoria de esta página: ni en la dirección, ni en el
 * almacenamiento del navegador. Al recargar o cerrar hay que escribir el código otra vez; lo guardado está en el servidor.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { compromisos, normalizarCodigo, type DatosFamilia, type PersonaDeclarada, type ResultadoFamilia, type VistaFamilia } from '../../../../../backends/shared/prematricula';
import { ApiClient, ApiError, type Transport } from '../../lib/api';
import { Brand, Card, Check, Field } from '../../ui/kit';
import './prematricula.css';

const fecha = (ms: number) => new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const mensajeDe = (err: unknown) => (err instanceof ApiError ? err.message : 'Ocurrió un error inesperado. Intente de nuevo.');
const nuevoId = () => `fam-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/** Algunos mensajeros abren enlaces con datos añadidos: la dirección queda siempre limpia. */
function limpiarDireccion() {
  if (window.location.hash !== '#/prematricula' || window.location.search) window.history.replaceState(null, '', `${window.location.pathname}#/prematricula`);
}

export default function Prematricula({ transport }: { transport: Transport }) {
  const api = useMemo(() => new ApiClient(transport, () => null), [transport]);
  const [disponible, setDisponible] = useState<number | 'cargando' | 'no' | 'sin_conexion'>('cargando');
  const [abierta, setAbierta] = useState<{ codigo: string; vista: VistaFamilia } | null>(null);

  const consultar = () => {
    setDisponible('cargando');
    api.call<{ anio: number }>('API_CORE', 'family.status').then(
      ({ data }) => setDisponible(data.anio),
      (err) => setDisponible(err instanceof ApiError && err.code === 'UPSTREAM_ERROR' ? 'sin_conexion' : 'no'),
    );
  };
  useEffect(() => {
    limpiarDireccion();
    document.title = 'Prematrícula · Colegio Marina de Chile';
    consultar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="pre">
      <header className="pre-cabecera">
        <Brand />
        <div>
          <h1>{typeof disponible === 'number' ? `Prematrícula ${disponible}` : 'Prematrícula'}</h1>
          <p className="muted">Colegio Marina de Chile</p>
        </div>
      </header>
      {disponible === 'cargando' ? <p role="status">Cargando…</p> : null}
      {disponible === 'no' ? <div className="alert info">La prematrícula en línea no está disponible. Comuníquese con Inspectoría del colegio.</div> : null}
      {disponible === 'sin_conexion' ? (
        <div className="alert error" role="alert">
          Sin conexión con el servidor.{' '}
          <button type="button" className="link" onClick={consultar}>
            Reintentar
          </button>
        </div>
      ) : null}
      {typeof disponible === 'number' ? (
        abierta ? (
          <Formulario key={abierta.codigo} api={api} codigo={abierta.codigo} inicial={abierta.vista} onSalir={() => setAbierta(null)} />
        ) : (
          <Entrada api={api} onAbrir={(codigo, vista) => setAbierta({ codigo, vista })} />
        )
      ) : null}
    </main>
  );
}

function Entrada({ api, onAbrir }: { api: ApiClient; onAbrir: (codigo: string, vista: VistaFamilia) => void }) {
  const [texto, setTexto] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    const codigo = normalizarCodigo(texto);
    // Se revisa aquí la forma para que un error de tipeo no cuente como intento.
    if (!codigo) return setError('El código tiene 25 letras y números, en 5 grupos de 5. Revíselo.');
    setOcupado(true);
    setError('');
    try {
      const { data } = await api.call<VistaFamilia>('API_CORE', 'family.open', { codigo });
      onAbrir(codigo, data);
    } catch (err) {
      setError(mensajeDe(err));
      setOcupado(false);
    }
  };
  return (
    <Card title="Ingrese su código">
      <form onSubmit={(e) => void entrar(e)}>
        <Field label="Código de invitación" hint="Se lo entregó Inspectoría. Es personal: no lo comparta.">
          {(id) => <input id={id} className="pre-codigo" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={80} aria-invalid={!!error} aria-describedby={error ? 'pre-error' : undefined} />}
        </Field>
        {error ? (
          <p id="pre-error" className="error-text" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={ocupado || !texto.trim()}>
          {ocupado ? 'Revisando…' : 'Continuar'}
        </button>
      </form>
    </Card>
  );
}

type Persona = 'apoderado_titular' | 'apoderado_suplente' | 'madre' | 'padre';
const PERSONAS: [Persona, string][] = [
  ['apoderado_titular', 'Apoderado titular'],
  ['apoderado_suplente', 'Apoderado suplente (opcional)'],
  ['madre', 'Madre (opcional)'],
  ['padre', 'Padre (opcional)'],
];
const CAMPOS_PERSONA: [keyof PersonaDeclarada, string, string?][] = [
  ['nombre', 'Nombre completo'],
  ['run', 'RUN o identificador'],
  ['parentesco', 'Parentesco'],
  ['telefono', 'Teléfono', 'tel'],
  ['telefono2', 'Segundo teléfono', 'tel'],
  ['correo', 'Correo', 'email'],
  ['direccion', 'Dirección'],
  ['comuna', 'Comuna'],
];

interface Contenido {
  datos: DatosFamilia;
  aceptaciones: string[];
}

function Formulario({ api, codigo, inicial, onSalir }: { api: ApiClient; codigo: string; inicial: VistaFamilia; onSalir: () => void }) {
  const [vista, setVista] = useState(inicial);
  const [c, setC] = useState<Contenido>({ datos: inicial.datos, aceptaciones: inicial.aceptaciones });
  const [guardado, setGuardado] = useState(() => JSON.stringify({ datos: inicial.datos, aceptaciones: inicial.aceptaciones }));
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [conflicto, setConflicto] = useState<VistaFamilia | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const enCurso = useRef(false);
  /** Mismo contenido, misma solicitud: un doble clic o un reintento tras un corte no se aplica dos veces. */
  const solicitud = useRef<{ huella: string; id: string } | null>(null);
  const sucio = JSON.stringify(c) !== guardado;

  useEffect(() => {
    if (!sucio) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [sucio]);

  const cambiar = (datos: DatosFamilia) => {
    setC({ ...c, datos });
    setAviso(null);
  };
  const { datos } = c;

  const mandar = async (accion: 'save' | 'submit', rev = vista.rev) => {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(true);
    setAviso(null);
    const huella = JSON.stringify([accion, rev, c]);
    if (solicitud.current?.huella !== huella) solicitud.current = { huella, id: nuevoId() };
    try {
      const { data } = await api.call<ResultadoFamilia>('API_CORE', `family.${accion}`, { codigo, requestId: solicitud.current.id, expectedRev: rev, datos: c.datos, aceptaciones: c.aceptaciones });
      setGuardado(JSON.stringify(c));
      setConflicto(null);
      const { mensaje, ...resto } = vista;
      setVista({ ...resto, ...(accion === 'save' && mensaje ? { mensaje } : {}), rev: data.rev, estado: data.estado, editable: accion === 'save', ...(accion === 'submit' ? { enviada_at: Date.now() } : {}) });
      setAviso({ tipo: 'ok', texto: accion === 'save' ? 'Avance guardado. Puede cerrar y seguir después con el mismo código.' : 'Declaración enviada a Inspectoría.' });
      if (accion === 'submit') window.scrollTo(0, 0);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONFLICT') {
        try {
          setConflicto((await api.call<VistaFamilia>('API_CORE', 'family.open', { codigo })).data);
        } catch (otro) {
          setAviso({ tipo: 'error', texto: mensajeDe(otro) });
        }
      } else setAviso({ tipo: 'error', texto: mensajeDe(err) });
    } finally {
      enCurso.current = false;
      setOcupado(false);
    }
  };

  const usarServidor = () => {
    if (!conflicto) return;
    const suyo = { datos: conflicto.datos, aceptaciones: conflicto.aceptaciones };
    setVista(conflicto);
    setC(suyo);
    setGuardado(JSON.stringify(suyo));
    setConflicto(null);
  };
  const conservarMio = () => {
    if (!conflicto) return;
    setVista(conflicto);
    setConflicto(null);
    setAviso({ tipo: 'ok', texto: 'Conservamos lo que usted escribió. Revise y guarde.' });
  };

  const salir = () => {
    if (!sucio || window.confirm('Hay cambios sin guardar. ¿Salir y descartarlos?')) onSalir();
  };

  const avisos = (
    <>
      {aviso ? (
        <div className={`alert ${aviso.tipo}`} role={aviso.tipo === 'error' ? 'alert' : 'status'}>
          {aviso.texto}
        </div>
      ) : null}
      {conflicto ? (
        <div className="alert warn" role="alert">
          <strong>El formulario cambió desde otro dispositivo.</strong> {conflicto.editable ? 'Elija con cuál seguir.' : 'Ya se envió a Inspectoría y no admite cambios.'}
          <div className="row end wrap">
            <button type="button" className="ghost" onClick={usarServidor}>
              Ver lo último guardado
            </button>
            {conflicto.editable ? (
              <button type="button" onClick={conservarMio}>
                Seguir con lo que escribí aquí
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );

  return (
    <>
      <div className="pre-estado">
        <div>
          <strong>{vista.estudiante}</strong>
          <small className="muted block">El código vence el {fecha(vista.vence)}</small>
        </div>
        <button type="button" className="ghost" onClick={salir}>
          Salir
        </button>
      </div>

      {vista.editable && vista.mensaje ? (
        <div className="alert warn">
          <strong>Inspectoría pidió una corrección:</strong> {vista.mensaje}
        </div>
      ) : null}
      {vista.editable ? (
        <p className="muted">Complete los datos y envíelos. Puede guardar y seguir otro día. Enviar no es matricular: Inspectoría revisa la información y le avisará cómo formalizar.</p>
      ) : (
        <div className="alert info">
          {vista.estado === 'enviada' ? 'Su declaración está en revisión.' : vista.estado === 'aceptada' ? 'Inspectoría recibió conforme su declaración.' : 'El trámite continúa en Inspectoría.'}
          {vista.enviada_at ? ` Enviada el ${fecha(vista.enviada_at)}.` : ''} Si necesita cambiar algo, comuníquese con Inspectoría.
        </div>
      )}
      {vista.editable ? null : avisos}

      <fieldset className="pre-form" disabled={!vista.editable || ocupado || !!conflicto}>
        <legend className="sr-only">Declaración de la familia</legend>
        <Card title="Domicilio del estudiante">
          <div className="pre-campos">
            <Texto label="Dirección" value={datos.domicilio?.direccion} onChange={(v) => cambiar({ ...datos, domicilio: { ...datos.domicilio, direccion: v } })} />
            <Texto label="Comuna" value={datos.domicilio?.comuna} onChange={(v) => cambiar({ ...datos, domicilio: { ...datos.domicilio, comuna: v } })} />
            <Texto label="Teléfono del estudiante" type="tel" value={datos.contacto_estudiante?.telefono} onChange={(v) => cambiar({ ...datos, contacto_estudiante: { ...datos.contacto_estudiante, telefono: v } })} />
            <Texto label="Correo del estudiante" type="email" value={datos.contacto_estudiante?.correo} onChange={(v) => cambiar({ ...datos, contacto_estudiante: { ...datos.contacto_estudiante, correo: v } })} />
            <Texto label="Vive con" value={datos.vive_con} onChange={(v) => cambiar({ ...datos, vive_con: v })} />
          </div>
        </Card>

        {PERSONAS.map(([q, titulo]) => (
          <Card key={q} title={titulo}>
            <div className="pre-campos" role="group" aria-label={titulo}>
              {CAMPOS_PERSONA.map(([k, label, type]) => (
                <Texto key={k} label={label} {...(type ? { type } : {})} value={datos[q]?.[k]} onChange={(v) => cambiar({ ...datos, [q]: { ...datos[q], [k]: v } })} />
              ))}
            </div>
          </Card>
        ))}

        <Lista
          titulo="Contactos de emergencia"
          agregar="Agregar contacto"
          max={5}
          filas={datos.contactos_emergencia ?? []}
          campos={[
            ['nombre', 'Nombre'],
            ['parentesco', 'Parentesco'],
            ['telefono', 'Teléfono', 'tel'],
          ]}
          onChange={(contactos_emergencia) => cambiar({ ...datos, contactos_emergencia })}
        />
        <Lista
          titulo="Autorizados para retirar"
          agregar="Agregar persona"
          max={10}
          filas={datos.autorizados_retiro ?? []}
          campos={[
            ['nombre', 'Nombre'],
            ['parentesco', 'Relación'],
            ['run', 'RUN o identificador'],
            ['telefono', 'Teléfono', 'tel'],
          ]}
          onChange={(autorizados_retiro) => cambiar({ ...datos, autorizados_retiro })}
        />
        <p className="muted small">No escriba aquí enfermedades, medicamentos ni diagnósticos: eso se conversa directamente con el colegio.</p>

        <Card title="Compromisos">
          <div className="pre-checks">
            {compromisos(vista.anio).map((x) => (
              <Check
                key={x.codigo}
                label={`${x.label}${x.obligatorio ? '' : ' (opcional)'}`}
                checked={c.aceptaciones.includes(x.codigo)}
                onChange={(v) => {
                  setC({ ...c, aceptaciones: v ? [...c.aceptaciones, x.codigo] : c.aceptaciones.filter((y) => y !== x.codigo) });
                  setAviso(null);
                }}
              />
            ))}
          </div>
        </Card>
      </fieldset>

      {vista.editable ? (
        <>
          {avisos}
          <div className="pre-acciones">
            <button type="button" className="ghost" disabled={ocupado || !!conflicto} onClick={() => void mandar('save')}>
              Guardar avance
            </button>
            <button type="button" disabled={ocupado || !!conflicto} onClick={() => void mandar('submit')}>
              {ocupado ? 'Enviando…' : 'Enviar a Inspectoría'}
            </button>
          </div>
        </>
      ) : null}
    </>
  );
}

function Texto({ label, value, onChange, type = 'text' }: { label: string; value: string | undefined; onChange: (v: string) => void; type?: string }): ReactNode {
  return <Field label={label}>{(id) => <input id={id} type={type} value={value ?? ''} autoComplete="off" maxLength={240} onChange={(e) => onChange(e.target.value)} />}</Field>;
}

function Lista<T extends { [k: string]: string | undefined }>({ titulo, agregar, max, filas, campos, onChange }: { titulo: string; agregar: string; max: number; filas: T[]; campos: [keyof T & string, string, string?][]; onChange: (f: T[]) => void }) {
  return (
    <Card title={titulo}>
      {filas.length === 0 ? <p className="muted">Sin registros.</p> : null}
      {filas.map((fila, i) => (
        <div key={i} className="pre-campos pre-fila" role="group" aria-label={`${titulo} ${i + 1}`}>
          {campos.map(([k, label, type]) => (
            <Texto key={k} label={label} {...(type ? { type } : {})} value={fila[k]} onChange={(v) => onChange(filas.map((x, j) => (j === i ? { ...x, [k]: v } : x)))} />
          ))}
          <button type="button" className="ghost small" onClick={() => onChange(filas.filter((_, j) => j !== i))}>
            Quitar
          </button>
        </div>
      ))}
      {filas.length < max ? (
        <button type="button" className="ghost small" onClick={() => onChange([...filas, {} as T])}>
          {agregar}
        </button>
      ) : null}
    </Card>
  );
}
