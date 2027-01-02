/** Ficha de una persona en el año elegido: ficha y formalización (C3, C4), movimientos (C5) y documentos (C6). */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Enrollment, EnrollmentAction, EnrollmentDetailResult, EnrollmentForm, EnrollmentListResult, EnrollmentStudentRecord } from '../../../../../backends/shared/enrollment';
import { friendlyError } from '../../lib/api';
import { todayIso } from '../../lib/dates';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { Badge, Status } from '../../ui/kit';
import { Documentos } from './Documentos';
import { Fallo, useEnvio } from './envio';
import { FichaEditor } from './FichaEditor';
import { cambiosDeRetiro, ACCIONES, accionesDisponibles, accionesFicha, armarSolicitud, ESTADOS, fichaDesde, fusionarFicha, huella, matriculaDe, nivelSiguiente, nombreVisible, texto, TONO_ESTADO, ultimaVersion, validarFicha, type Diferencia, type Errores, type FichaForm, type GestorEnvio } from './matricula';
import { Movimientos } from './Movimientos';
import { PrematriculaEstudiante, type Prematriculas } from './prematricula';

interface Props {
  studentId: string;
  datos: EnrollmentListResult;
  anio: number;
  cursos: Rec[];
  gestor: GestorEnvio;
  prematricula: Prematriculas;
  onVolver: () => void;
  /** Vuelve a pedir el panel del año. */
  onRecargar: () => Promise<EnrollmentListResult | undefined | void>;
}

interface Estado {
  student: EnrollmentStudentRecord;
  matricula?: Enrollment | undefined;
  forms: EnrollmentForm[];
  base: FichaForm;
  ficha: FichaForm;
  /** Cambia con cada lectura del servidor: reinicia los formularios dependientes. */
  lectura: number;
}

type Pestana = 'ficha' | 'prematricula' | 'movimientos' | 'documentos';

function fichaInicial(student: EnrollmentStudentRecord, matricula: Enrollment | undefined, forms: EnrollmentForm[]): FichaForm {
  const f = fichaDesde(student, matricula, ultimaVersion(forms));
  const formalizada = matricula?.status === 'matriculada' || matricula?.status === 'retirada';
  return !formalizada && !f.fecha_matricula ? { ...f, fecha_matricula: todayIso() } : f;
}

export function Detalle({ studentId, datos, anio, cursos, gestor, prematricula, onVolver, onRecargar }: Props) {
  const { api, user, info } = useApp();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>('ficha');
  const [version, setVersion] = useState<number | null>(null);
  const [errores, setErrores] = useState<Errores>({});
  const [comparacion, setComparacion] = useState<{ nuevo: Estado; fusion: FichaForm; diferencias: Diferencia[] } | null>(null);
  /** Tras una matrícula anulada se puede ingresar otra, que parte sin registro. */
  const [otra, setOtra] = useState(false);
  const { enviar, ocupado, fallo, limpiar } = useEnvio(gestor);
  const pedido = useRef(0);
  const datosRef = useRef(datos);
  datosRef.current = datos;

  /** Lee del servidor la matrícula (si existe) con sus versiones y la identidad. */
  const leer = useCallback(
    async (enrollmentId: string | undefined, lista: EnrollmentListResult): Promise<Estado> => {
      const n = ++pedido.current;
      if (enrollmentId) {
        const d = (await api.call<EnrollmentDetailResult>('API_CORE', 'enrollment.get', { id: enrollmentId })).data;
        const base = fichaInicial(d.student, d.enrollment, d.forms);
        return { student: d.student, matricula: d.enrollment, forms: d.forms, base, ficha: base, lectura: n };
      }
      const student = lista.students.find((s) => s.id === studentId);
      if (!student) throw new Error('No se encontró la ficha del estudiante.');
      const base = fichaInicial(student, undefined, []);
      return { student, forms: [], base, ficha: base, lectura: n };
    },
    [api, studentId],
  );

  const cargar = useCallback(
    async (enrollmentId: string | undefined) => {
      setError(null);
      try {
        const nuevo = await leer(enrollmentId, datosRef.current);
        if (nuevo.lectura === pedido.current) setEstado(nuevo);
      } catch (err) {
        setError(friendlyError(err));
      }
    },
    [leer],
  );

  const inicial = matriculaDe(datos.enrollments, studentId, anio)?.id;
  const primera = useRef(inicial);
  useEffect(() => void cargar(primera.current), [cargar]);

  if (!estado) {
    return (
      <>
        <button type="button" className="link" onClick={onVolver}>
          Volver al panel
        </button>
        <Status loading={!error} error={error} onRetry={() => void cargar(primera.current)} />
      </>
    );
  }

  const { student, forms, base, ficha } = estado;
  const anulada = estado.matricula?.status === 'anulada';
  const creandoOtra = otra && (!estado.matricula || estado.matricula.status === 'anulada');
  const nuevaTrasAnular = anulada && otra;
  const matricula = nuevaTrasAnular ? undefined : estado.matricula;
  const acciones = accionesDisponibles(user, matricula, anio, info.activeYear);
  const deFicha = accionesFicha(acciones, matricula?.status);
  const sucia = huella(base) !== huella(ficha);
  const curso = texto(cursos.find((c) => c.id === matricula?.course_id)?.name);

  /** Tras un éxito: primero el panel y después la matrícula recién escrita. */
  const hecho = async (enrollmentId: string) => {
    primera.current = enrollmentId;
    setOtra(false);
    setErrores({});
    setComparacion(null);
    await onRecargar();
    await cargar(enrollmentId);
  };

  /** La matrícula pudo crearse recién (al aceptar una prematrícula): se busca en el panel nuevo. */
  const releer = async () => {
    const lista = await onRecargar();
    if (!lista) return;
    const vigente = matriculaDe(lista.enrollments, studentId, anio)?.id;
    primera.current = vigente;
    setOtra(false);
    setComparacion(null);
    datosRef.current = lista;
    await cargar(vigente);
  };

  const siguiente = anio === info.activeYear + 1;
  const cursoHoy = texto(cursos.find((c) => c.id === student.course_id)?.name);
  const sugerido = siguiente && student.status === 'activo' ? nivelSiguiente(cursoHoy) : '';

  const guardar = (accion: EnrollmentAction) => {
    const errs = validarFicha(accion, ficha, { nuevo: false });
    setErrores(errs);
    if (Object.keys(errs).length) return;
    const solicitud = armarSolicitud({ accion, anio, matricula, student, ficha, base, formPrevio: creandoOtra ? undefined : ultimaVersion(forms), hoy: todayIso() });
    const retiro = siguiente && student.status === 'activo' ? cambiosDeRetiro(student, solicitud.student) : [];
    if (retiro.length) {
      const detalle = retiro.map((x) => [x.entra && `${x.entra} podrá retirar al estudiante`, x.sale && `${x.sale} dejará de figurar como apoderado que puede retirarlo`].filter(Boolean).join(' y ')).join('; ');
      if (!window.confirm(`Este cambio de apoderado rige desde hoy, no desde ${anio}: ${detalle}. ¿Guardar igualmente? Si es solo para ${anio}, cancele y hágalo cuando comience ese año.`)) return;
    }
    void enviar(solicitud, `${ACCIONES[accion]}: listo.`, (r) => hecho(r.id));
  };

  const comparar = async () => {
    try {
      const lista = (await onRecargar()) ?? (await api.call<EnrollmentListResult>('API_CORE', 'enrollment.list', { anio })).data;
      const vigente = matriculaDe(lista.enrollments, studentId, anio);
      const idComparar = creandoOtra && vigente?.status === 'anulada' ? undefined : vigente?.id;
      const nuevo = await leer(idComparar, lista);
      const { ficha: fusion, diferencias } = fusionarFicha(base, ficha, nuevo.base);
      setComparacion({ nuevo, fusion, diferencias });
    } catch (err) {
      setError(friendlyError(err));
    }
  };
  const resolver = (conservar: boolean) => {
    if (!comparacion) return;
    const { nuevo, fusion } = comparacion;
    primera.current = nuevo.matricula?.id;
    setEstado({ ...nuevo, ficha: conservar ? fusion : nuevo.base });
    setComparacion(null);
    if (!creandoOtra) setOtra(false);
    else if (nuevo.matricula && nuevo.matricula.status !== 'anulada') setOtra(false);
    else setOtra(true);
    limpiar();
  };

  // La nueva parte de la ficha del estudiante: no hereda número, curso ni declaración de la anulada.
  const ingresarOtra = () => {
    const limpia = fichaInicial(student, undefined, []);
    setEstado({ ...estado, base: limpia, ficha: limpia });
    setOtra(true);
  };

  const volver = () => {
    if (!sucia || window.confirm('Hay cambios sin guardar en la ficha. ¿Salir y descartarlos?')) onVolver();
  };

  return (
    <>
      <div className="sec-cabecera no-print">
        <button type="button" className="link" onClick={volver}>
          Volver al panel
        </button>
        <h2>{nombreVisible(student)}</h2>
        <span className="muted">{texto(student.rut)}</span>
        {matricula ? <Badge tone={TONO_ESTADO[matricula.status]}>{ESTADOS[matricula.status]}</Badge> : <Badge>Sin matrícula {anio}</Badge>}
        {matricula?.numero ? <Badge tone="info">N° {matricula.numero}</Badge> : null}
        {siguiente && student.status === 'retirado' ? <Badge tone="danger">Figura como retirado</Badge> : siguiente && cursoHoy ? <Badge>En {info.activeYear}: {cursoHoy}</Badge> : null}
        {matricula?.status === 'matriculada' && !matricula.course_id ? <Badge tone="warn">Sin letra</Badge> : curso ? <Badge>{curso}</Badge> : null}
      </div>

      <div className="sec-pestanas no-print" role="tablist" aria-label="Secciones de la ficha">
        {(
          [
            ['ficha', 'Ficha'],
            ...(prematricula.habilitada ? ([['prematricula', 'Prematrícula']] as const) : []),
            ['movimientos', 'Movimientos'],
            ['documentos', 'Documentos'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={pestana === id} className={pestana === id ? 'small' : 'ghost small'} onClick={() => setPestana(id)}>
            {label}
          </button>
        ))}
      </div>
      <Status loading={false} error={error} />

      {siguiente && student.status === 'retirado' && matricula?.status === 'matriculada' ? (
        <div className="alert warn no-print">
          Figura como retirado, pero tiene matrícula {anio}: al activar {anio} volverá a la nómina. Si no continuará, retire o anule esta matrícula.
        </div>
      ) : null}

      {pestana === 'prematricula' && prematricula.habilitada ? (
        <PrematriculaEstudiante prematricula={prematricula} student={student} matricula={estado.matricula} form={anulada ? undefined : ultimaVersion(forms)} anio={anio} sucia={sucia} onRecargar={releer} />
      ) : null}

      {pestana === 'ficha' ? (
        <>
          {siguiente ? (
            <div className="alert info no-print">
              El nivel y el curso de esta ficha son solo de {anio}. Los cambios de identidad, domicilio y contactos rigen desde ahora, también en {info.activeYear}.
              {sugerido && !ficha.nivel && deFicha.length ? (
                <>
                  {' '}
                  <button type="button" className="ghost small" onClick={() => setEstado({ ...estado, ficha: { ...ficha, nivel: sugerido, course_id: '' } })}>
                    Usar el nivel que sigue: {sugerido}
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
          {anulada && !otra ? (
            <div className="alert warn">
              Esta matrícula está anulada y no admite cambios.{' '}
              {accionesDisponibles(user, undefined, anio, info.activeYear).length ? (
                <button type="button" className="ghost small" onClick={ingresarOtra}>
                  Ingresar una nueva matrícula {anio}
                </button>
              ) : null}
            </div>
          ) : null}
          {comparacion ? (
            <div className="alert warn" role="alert">
              <strong>Estado actual del servidor.</strong>{' '}
              {comparacion.nuevo.matricula ? `La matrícula figura como ${ESTADOS[comparacion.nuevo.matricula.status].toLowerCase()}.` : 'Todavía no hay matrícula de este año.'}
              {comparacion.diferencias.length ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Campo</th>
                        <th>En el servidor</th>
                        <th>En su formulario</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparacion.diferencias.map((d) => (
                        <tr key={d.campo}>
                          <td>
                            {d.etiqueta} {d.choque ? <Badge tone="danger">Ambos lo cambiaron</Badge> : null}
                          </td>
                          <td>{d.servidor || '(vacío)'}</td>
                          <td>{d.mio || '(vacío)'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>Los datos de la ficha coinciden con lo que usted tiene.</p>
              )}
              <p className="small">Al conservar sus cambios, lo que usted no tocó toma el valor del servidor.</p>
              <div className="row end wrap">
                <button type="button" className="ghost" onClick={() => resolver(false)}>
                  Descartar mis cambios
                </button>
                <button type="button" onClick={() => resolver(true)}>
                  Conservar mis cambios y revisar
                </button>
              </div>
            </div>
          ) : null}
          <FichaEditor
            key={estado.lectura}
            ficha={ficha}
            base={base}
            onChange={(f) => {
              setEstado({ ...estado, ficha: f });
              limpiar();
            }}
            errores={errores}
            anio={anio}
            cursos={cursos}
            enrollments={datos.enrollments}
            matricula={matricula}
            nuevo={false}
            bloqueada={ocupado || deFicha.length === 0 || (anulada && !otra)}
          />
          <Fallo fallo={fallo} onRecargar={() => void comparar()} />
          {Object.keys(errores).length ? (
            <div className="alert error" role="alert">
              Revise: {Object.values(errores).join(' ')}
            </div>
          ) : null}
          {deFicha.includes('formalizar') && prematricula.lista.some((i) => i.student_id === studentId && i.declaracion?.estado === 'enviada') ? (
            <div className="alert warn no-print">
              La familia envió su declaración y nadie la ha revisado. Revísela en «Prematrícula» antes de formalizar: después ya no se podrá aceptar ni devolver.
            </div>
          ) : null}
          {deFicha.length && !(anulada && !otra) ? (
            <div className="sec-acciones">
              {deFicha.map((a) => (
                <button key={a} type="button" className={a === 'formalizar' || deFicha.length === 1 ? '' : 'ghost'} disabled={ocupado} onClick={() => guardar(a)}>
                  {ocupado ? 'Enviando…' : a === 'guardar' && matricula?.status === 'enviada' ? 'Reabrir como borrador' : ACCIONES[a]}
                </button>
              ))}
            </div>
          ) : null}
        </>
      ) : null}

      {pestana === 'movimientos' ? (
        estado.matricula ? (
          <Movimientos
            key={estado.lectura}
            matricula={estado.matricula}
            student={student}
            forms={forms}
            students={datos.students}
            enrollments={datos.enrollments}
            cursos={cursos}
            acciones={accionesDisponibles(user, estado.matricula, anio, info.activeYear)}
            gestor={gestor}
            sucia={sucia}
            onHecho={hecho}
            onRecargar={async () => {
              await onRecargar();
              await cargar(estado.matricula!.id);
            }}
            onVerVersion={(v) => {
              setVersion(v);
              setPestana('documentos');
            }}
          />
        ) : (
          <p className="empty">Todavía no hay matrícula {anio}: guarde la ficha primero.</p>
        )
      ) : null}

      {pestana === 'documentos' ? (
        estado.matricula ? (
          <Documentos matricula={estado.matricula} student={student} forms={forms} curso={texto(cursos.find((c) => c.id === estado.matricula!.course_id)?.name)} version={version} onVersion={setVersion} />
        ) : (
          <p className="empty">Todavía no hay matrícula {anio}: guarde la ficha primero.</p>
        )
      ) : null}
    </>
  );
}
