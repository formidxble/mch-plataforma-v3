/** C5 · Movimientos: curso, retiro o traslado, reincorporación, RUN y anulación, con su historial y las versiones. */
import { useState } from 'react';
import type { Enrollment, EnrollmentAction, EnrollmentForm, EnrollmentStudentRecord } from '../../../../../backends/shared/enrollment';
import { formatDate, formatDateTime, todayIso } from '../../lib/dates';
import type { Rec } from '../../lib/sync';
import { personName, useApp, useTables } from '../../ui/context';
import { Card, Check, Modal, Table, TextArea } from '../../ui/kit';
import { Fallo, useEnvio } from './envio';
import { Campo, etiquetaCurso } from './FichaEditor';
import { ACCIONES, ACCIONES_MOVIMIENTO, armarSolicitud, cursosDeNivel, ESTADOS, movimientoVacio, NIVELES, texto, validarMovimiento, type Errores, type GestorEnvio, type Movimiento } from './matricula';

interface Props {
  matricula: Enrollment;
  student: EnrollmentStudentRecord;
  forms: EnrollmentForm[];
  students: EnrollmentStudentRecord[];
  enrollments: Enrollment[];
  cursos: Rec[];
  acciones: EnrollmentAction[];
  gestor: GestorEnvio;
  /** Hay cambios sin guardar en la ficha, que un movimiento descartaría. */
  sucia: boolean;
  onHecho: (enrollmentId: string) => Promise<void>;
  onRecargar: () => Promise<unknown>;
  onVerVersion: (version: number) => void;
}

export function Movimientos({ matricula, student, forms, students, enrollments, cursos, acciones, gestor, sucia, onHecho, onRecargar, onVerVersion }: Props) {
  const [abierta, setAbierta] = useState<EnrollmentAction | null>(null);
  const usuarios = useTables(['users']).data.users ?? [];
  const quien = (id: unknown) => personName(usuarios.find((u) => u.id === id)) || texto(id);
  const curso = (id: string) => texto(cursos.find((c) => c.id === id)?.name) || id;
  const disponibles = acciones.filter((a) => ACCIONES_MOVIMIENTO.includes(a));
  const historial = [...(matricula.movimientos ?? [])].sort((a, b) => a.fecha.localeCompare(b.fecha));

  return (
    <>
      <Card title="Registrar un movimiento">
        {disponibles.length ? (
          <div className="sec-acciones">
            {disponibles.map((a) => (
              <button key={a} type="button" className={a === 'anular' ? 'ghost danger' : 'ghost'} onClick={() => setAbierta(a)}>
                {ACCIONES[a]}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted">No hay movimientos disponibles para esta matrícula con su perfil.</p>
        )}
        {sucia ? <p className="warn-text small">La ficha tiene cambios sin guardar: guárdelos antes de registrar un movimiento, o se perderán.</p> : null}
      </Card>

      <Card title="Historial">
        <Table
          head={['Fecha', 'Movimiento', 'Cambio', 'Motivo', 'Registró']}
          empty="Sin movimientos registrados."
          rows={historial.map((m) => [
            formatDate(m.fecha),
            ACCIONES[m.accion] ?? m.accion,
            [
              `${m.anterior ? ESTADOS[m.anterior.status] : 'Nueva'} → ${ESTADOS[m.resultado.status]}`,
              m.anterior?.course_id ? `desde ${curso(m.anterior.course_id)}` : '',
              m.origen ? `importado (${m.origen.hoja}, fila ${m.origen.fila})` : '',
            ]
              .filter(Boolean)
              .join(' · '),
            m.motivo ?? '',
            quien(m.actor),
          ])}
        />
      </Card>

      <Card title="Versiones de la declaración">
        <Table
          head={['Versión', 'Guardada', 'Por', 'Compromisos', 'Respaldos', '']}
          empty="Todavía no hay declaraciones guardadas."
          rows={[...forms]
            .sort((a, b) => b.version - a.version)
            .map((f) => [
              f.version,
              formatDateTime(f.updated_at),
              quien(f.updated_by),
              f.aceptaciones.length,
              f.documentos.length,
              <button type="button" className="link" onClick={() => onVerVersion(f.version)}>
                Ver ficha
              </button>,
            ])}
        />
      </Card>

      {abierta ? (
        <Dialogo
          accion={abierta}
          matricula={matricula}
          student={student}
          students={students}
          enrollments={enrollments}
          cursos={cursos}
          gestor={gestor}
          onCerrar={() => setAbierta(null)}
          onHecho={onHecho}
          onRecargar={onRecargar}
        />
      ) : null}
    </>
  );
}

function Dialogo({ accion, matricula, student, students, enrollments, cursos, gestor, onCerrar, onHecho, onRecargar }: Pick<Props, 'matricula' | 'student' | 'students' | 'enrollments' | 'cursos' | 'gestor' | 'onHecho' | 'onRecargar'> & { accion: EnrollmentAction; onCerrar: () => void }) {
  const { info } = useApp();
  const [m, setM] = useState<Movimiento>(() => movimientoVacio(todayIso(), matricula.nivel));
  const [errores, setErrores] = useState<Errores>({});
  const { enviar, ocupado, fallo, limpiar } = useEnvio(gestor);
  const set = (patch: Partial<Movimiento>) => {
    setM({ ...m, ...patch });
    limpiar();
  };
  const confirmar = () => {
    const errs = validarMovimiento(accion, m, { matricula, student, students });
    setErrores(errs);
    if (Object.keys(errs).length) return;
    void enviar(armarSolicitud({ accion, anio: matricula.anio, matricula, student, movimiento: m }), `${ACCIONES[accion]}: listo.`, async (r) => {
      onCerrar();
      await onHecho(r.id);
    });
  };

  return (
    <Modal title={ACCIONES[accion]} onClose={onCerrar}>
      {accion === 'asignar' ? (
        <>
          <div className="field">
            <label htmlFor="sec-nivel">Nivel</label>
            <select id="sec-nivel" value={m.nivel} onChange={(e) => set({ nivel: e.target.value, course_id: '' })}>
              {[...new Set([...NIVELES, matricula.nivel, m.nivel].filter(Boolean))].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="sec-curso">Curso</label>
            <select id="sec-curso" value={m.course_id} onChange={(e) => set({ course_id: e.target.value })}>
              <option value="">Elija un curso</option>
              {cursosDeNivel(cursos, m.nivel || matricula.nivel).map((c) => (
                <option key={c.id} value={c.id}>
                  {etiquetaCurso(c, enrollments, matricula.anio)}
                </option>
              ))}
            </select>
            {errores.course_id ? <small className="error-text">{errores.course_id}</small> : null}
            {matricula.anio === info.activeYear && matricula.course_id ? <small className="muted">El equipo del curso anterior deja de ver al estudiante en su nómina.</small> : null}
          </div>
        </>
      ) : null}
      {accion === 'retirar' ? (
        <>
          <div className="alert warn">
            Es la <strong>baja de la matrícula</strong>. Una salida durante la jornada (retiro por el apoderado) se registra en Retiros, en el Libro de Clases.
          </div>
          <Check label="Es un traslado a otro establecimiento" checked={m.traslado} onChange={(traslado) => set({ traslado })} />
        </>
      ) : null}
      {accion === 'retirar' || accion === 'reincorporar' ? <Campo label={accion === 'retirar' ? 'Fecha de retiro' : 'Fecha de reincorporación'} type="date" value={m.fecha} onChange={(fecha) => set({ fecha })} error={errores.fecha} /> : null}
      {accion === 'corregir_run' ? (
        <>
          <p className="muted">
            Identificador actual: <strong>{texto(student.rut)}</strong>. Queda guardado entre los identificadores anteriores.
          </p>
          <Campo label="RUN o identificador correcto" value={m.rut} onChange={(rut) => set({ rut })} error={errores.rut} />
        </>
      ) : null}
      {accion === 'anular' ? <div className="alert error">Anular es definitivo: esta matrícula no se podrá editar ni reactivar. Úsela para registros creados por error o desistimientos.</div> : null}
      {accion !== 'asignar' ? <TextArea label={accion === 'anular' || accion === 'corregir_run' || m.traslado ? 'Motivo' : 'Motivo (opcional)'} value={m.motivo} onChange={(motivo) => set({ motivo })} error={errores.motivo} rows={3} /> : null}
      <Fallo fallo={fallo} onRecargar={() => void onRecargar().then(onCerrar)} />
      <div className="row end wrap">
        <button type="button" className="ghost" onClick={onCerrar}>
          Cancelar
        </button>
        <button type="button" className={accion === 'anular' ? 'danger' : ''} disabled={ocupado} onClick={confirmar}>
          {ocupado ? 'Enviando…' : ACCIONES[accion]}
        </button>
      </div>
    </Modal>
  );
}
