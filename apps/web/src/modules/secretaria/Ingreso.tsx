/** C2 · Ingreso individual: primero se busca en todo el padrón; recién después se puede crear la ficha. */
import { useState, type FormEvent } from 'react';
import type { EnrollmentAction, EnrollmentListResult, EnrollmentStudentRecord } from '../../../../../backends/shared/enrollment';
import { todayIso } from '../../lib/dates';
import type { Rec } from '../../lib/sync';
import { useApp } from '../../ui/context';
import { Badge, Card, Check } from '../../ui/kit';
import { Fallo, useEnvio } from './envio';
import { FichaEditor } from './FichaEditor';
import {
  ACCIONES,
  accionesDisponibles,
  armarSolicitud,
  claveId,
  coincidencias,
  coincideBusqueda,
  ESTADOS,
  fichaDesde,
  matriculaDe,
  nombreVisible,
  texto,
  validarFicha,
  type Errores,
  type FichaForm,
  type GestorEnvio,
} from './matricula';

interface Props {
  datos: EnrollmentListResult;
  anio: number;
  cursos: Rec[];
  gestor: GestorEnvio;
  onAbrir: (studentId: string) => void;
  onCreado: (studentId: string) => Promise<void>;
  onRecargar: () => Promise<EnrollmentListResult | undefined | void>;
}

function Personas({ lista, datos, anio, onAbrir }: { lista: EnrollmentStudentRecord[]; datos: EnrollmentListResult; anio: number; onAbrir: (id: string) => void }) {
  return (
    <ul className="sec-personas">
      {lista.map((s) => {
        const m = matriculaDe(datos.enrollments, s.id, anio);
        const anteriores = s.rutes_anteriores ?? [];
        return (
          <li key={s.id}>
            <span>
              <strong>{nombreVisible(s)}</strong>
              <small className="muted block">
                {texto(s.rut)}
                {anteriores.length ? ` · antes: ${anteriores.join(', ')}` : ''}
              </small>
            </span>
            {s.status === 'retirado' || s.status === 'egresado' ? <Badge tone="warn">{s.status === 'retirado' ? 'Retirado' : 'Egresado'}</Badge> : null}
            <Badge>{m ? `${ESTADOS[m.status]} ${anio}` : `Sin matrícula ${anio}`}</Badge>
            <button type="button" className="ghost small" onClick={() => onAbrir(s.id)}>
              Abrir ficha
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function Ingreso({ datos, anio, cursos, gestor, onAbrir, onCreado, onRecargar }: Props) {
  const { user, info } = useApp();
  const [q, setQ] = useState('');
  const [buscado, setBuscado] = useState('');
  const [nueva, setNueva] = useState<{ base: FichaForm; ficha: FichaForm } | null>(null);
  const [errores, setErrores] = useState<Errores>({});
  const [revisado, setRevisado] = useState('');
  const { enviar, ocupado, fallo, limpiar } = useEnvio(gestor);
  const acciones = accionesDisponibles(user, undefined, anio, info.activeYear);

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    setBuscado(q.trim());
    setNueva(null);
  };
  const halladas = buscado.length >= 3 ? datos.students.filter((s) => !s.deleted_at && coincideBusqueda(s, matriculaDe(datos.enrollments, s.id, anio), buscado)) : [];

  const crear = () => {
    const base = { ...fichaDesde(), fecha_matricula: todayIso() };
    // Lo buscado parte como identificador si trae números.
    setNueva({ base, ficha: /\d/.test(buscado) && claveId(buscado).length >= 5 ? { ...base, rut: buscado } : base });
    setErrores({});
    limpiar();
  };

  const posibles = nueva ? coincidencias(datos.students, nueva.ficha) : [];
  const mismoId = posibles.filter((c) => c.motivo === 'identificador');
  const parecidos = posibles.filter((c) => c.motivo === 'nombre');
  const firma = parecidos.map((c) => c.student.id).join();

  const guardar = (accion: EnrollmentAction) => {
    if (!nueva) return;
    const errs = validarFicha(accion, nueva.ficha, { nuevo: true });
    if (mismoId.length) errs.rut = 'Ese identificador ya está en el padrón: abra la ficha existente.';
    if (parecidos.length && revisado !== firma) errs.coincidencias = 'Revise las coincidencias y confirme que es otra persona.';
    setErrores(errs);
    if (Object.keys(errs).length) return;
    const solicitud = armarSolicitud({ accion, anio, ficha: nueva.ficha, base: nueva.base, hoy: todayIso() });
    void enviar(solicitud, `${ACCIONES[accion]}: listo.`, async (r) => {
      await onRecargar();
      await onCreado(r.student_id);
    });
  };

  return (
    <>
      <Card title="1. Buscar en todo el padrón">
        <form className="row wrap" onSubmit={buscar}>
          <input type="search" aria-label="Nombre o RUN a ingresar" placeholder="RUN, identificador o nombre y apellidos" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" disabled={q.trim().length < 3}>
            Buscar
          </button>
        </form>
        <p className="muted small">Incluye estudiantes retirados, egresados y RUN anteriores.</p>
        {buscado.length >= 3 ? (
          <>
            {halladas.length ? <Personas lista={halladas.slice(0, 20)} datos={datos} anio={anio} onAbrir={onAbrir} /> : <p className="empty">Nadie coincide con «{buscado}».</p>}
            {halladas.length > 20 ? <p className="muted small">Hay {halladas.length} coincidencias: afine la búsqueda.</p> : null}
            {!nueva && acciones.length ? (
              <button type="button" className="ghost" onClick={crear}>
                No está: crear estudiante nuevo
              </button>
            ) : null}
          </>
        ) : null}
      </Card>

      {nueva ? (
        <>
          <h2 className="section-title">2. Ficha del estudiante nuevo</h2>
          {mismoId.length ? (
            <div className="alert error" role="alert">
              Ese identificador ya está en el padrón. No se puede crear otra ficha.
              <Personas lista={mismoId.map((c) => c.student)} datos={datos} anio={anio} onAbrir={onAbrir} />
            </div>
          ) : null}
          {parecidos.length ? (
            <div className="alert warn" role="alert">
              Puede que esta persona ya exista:
              <Personas lista={parecidos.map((c) => c.student)} datos={datos} anio={anio} onAbrir={onAbrir} />
              <Check label="Revisé las coincidencias: es otra persona" checked={revisado === firma} onChange={(v) => setRevisado(v ? firma : '')} />
              {errores.coincidencias ? <small className="error-text block">{errores.coincidencias}</small> : null}
            </div>
          ) : null}
          <FichaEditor
            ficha={nueva.ficha}
            base={nueva.base}
            onChange={(ficha) => {
              setNueva({ ...nueva, ficha });
              limpiar();
            }}
            errores={errores}
            anio={anio}
            cursos={cursos}
            enrollments={datos.enrollments}
            nuevo
            bloqueada={ocupado}
          />
          <Fallo fallo={fallo} onRecargar={() => void onRecargar().then(limpiar)} />
          {Object.keys(errores).length ? (
            <div className="alert error" role="alert">
              Revise: {Object.values(errores).join(' ')}
            </div>
          ) : null}
          <div className="sec-acciones">
            {acciones.map((a) => (
              <button key={a} type="button" className={a === 'formalizar' ? '' : 'ghost'} disabled={ocupado || mismoId.length > 0} onClick={() => guardar(a)}>
                {ocupado ? 'Enviando…' : ACCIONES[a]}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
