/**
 * Un mismo bloque del horario visto por curso, por docente o por sala: la ventana del bloque explica el choque y la
 * capacidad de la sala, propone huecos compatibles y permite cambiar de vista sin perder el día ni la hora.
 */
import { useState } from 'react';
import { DIAS, sessionInterval, sessionsOf, type Sesion } from '../../lib/horarioDocente';
import { disponibilidad, huecosDe, siguienteLibre, unitRooms, usoEspacio, type Hueco } from '../../lib/horariosCurso';
import { fmtMin } from '../../lib/mantenimiento';
import { useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { recordar, useRecordado } from '../../ui/recordar';
import { navigate } from '../../ui/router';
import { borrarSesionOp, horarioCtx, rememberTeacher, sesionOp } from './cargaParts';
import { teacherName, type Staffing } from './useStaffing';

export const CURSO_KEY = 'mch.mant.curso';
export const SALA_KEY = 'dotacion/Ocupacion.pick';
const CELDA_KEY = 'dotacion/celda';

export type Vista = 'curso' | 'docente' | 'sala';
const RUTA: Record<Vista, string> = { curso: '/mantenimiento/horarios', docente: '/mantenimiento/horario-docente', sala: '/mantenimiento/ocupacion' };

/** Día y hora de referencia, con las personas, cursos y salas del bloque. */
export interface Celda {
  dia: number;
  ini: number;
  fin: number;
  cursos: string[];
  docentes: string[];
  salas: string[];
}
export const enCelda = (c: Pick<Celda, 'dia' | 'ini' | 'fin'> | null, dia: number, ini: number, fin: number) => !!c && c.dia === dia && ini < c.fin && c.ini < fin;
export const horaCelda = (c: Pick<Celda, 'dia' | 'ini' | 'fin'>) => `${DIAS[c.dia]} ${fmtMin(c.ini)}–${fmtMin(c.fin)}`;

export const useCelda = () => useRecordado<Celda | null>(CELDA_KEY, null);

export function celdaDe(s: Staffing, x: Pick<Sesion, 'unidad' | 'dia' | 'p' | 'len'>): Celda | null {
  const u = s.units.find((y) => y.key === x.unidad);
  const iv = u ? sessionInterval(x, u, s.plan) : null;
  return u && iv ? { dia: x.dia, ...iv, cursos: u.cursos, docentes: u.docentes, salas: unitRooms(u, s.plan) } : null;
}

/** Abre la vista del curso, docente o sala en el mismo día y bloque. */
export function abrirVista(vista: Vista, id: string, celda: Celda | null) {
  if (vista === 'curso') sessionStorage.setItem(CURSO_KEY, id);
  else if (vista === 'docente') rememberTeacher(id);
  else {
    recordar(SALA_KEY, id);
    recordar('dotacion/Ocupacion.sedeFilter', '');
  }
  recordar(CELDA_KEY, celda);
  navigate(RUTA[vista]);
}

const enlaces = (s: Staffing, c: Celda): { vista: Vista; id: string; label: string }[] => [
  ...c.cursos.map((id) => ({ vista: 'curso' as const, id, label: s.plan.cursos.find((x) => x.id === id)?.nombre ?? id })),
  ...c.docentes.filter((id) => s.teacherById.has(id)).map((id) => ({ vista: 'docente' as const, id, label: teacherName(s, id) })),
  ...c.salas.map((id) => ({ vista: 'sala' as const, id, label: s.plan.espacios.find((e) => e.id === id)?.nombre ?? id })),
];

/** Aviso del bloque de referencia: sigue marcado al pasar de una vista a otra. */
export function BloqueReferencia({ s, vista, actual }: { s: Staffing; vista: Vista; actual: string }) {
  const [celda, setCelda] = useCelda();
  if (!celda) return null;
  return (
    <div className="m-ref" role="status">
      <strong>{horaCelda(celda)}</strong>
      <span className="m-ref__v" role="group" aria-label="Ver este bloque por curso, docente o sala">
        {enlaces(s, celda).map((e) => {
          const aqui = e.vista === vista && e.id === actual;
          return (
            <button key={`${e.vista}-${e.id}`} className="m-btn m-btn--sm" aria-current={aqui || undefined} disabled={aqui} onClick={() => abrirVista(e.vista, e.id, celda)}>
              {e.vista === 'curso' ? 'Curso' : e.vista === 'docente' ? 'Docente' : 'Sala'}: {e.label}
            </button>
          );
        })}
      </span>
      <button className="m-link" onClick={() => setCelda(null)}>
        Quitar marca
      </button>
    </div>
  );
}

export function BloqueDialog({ s, x, motivo, vista, onClose, onMove }: { s: Staffing; x: Sesion; motivo: string | undefined; vista: Vista; onClose: () => void; onMove?: () => void }) {
  const { sync, run, toast } = useApp();
  const [, setCelda] = useCelda();
  const [verHuecos, setVerHuecos] = useState(!!motivo);
  const [aviso, setAviso] = useState('');
  const [busy, setBusy] = useState(false);
  const u = s.units.find((y) => y.key === x.unidad);
  const celda = celdaDe(s, x);
  const guardar = (ops: Parameters<Staffing['mutate']>[0], ok: string) => {
    s.commit(ops, ok);
    onClose();
  };
  const separar = () => {
    if (x.len < 2) return;
    const ops = [
      sesionOp(s.anio, { unidad: x.unidad, dia: x.dia, p: x.p, len: 1, fijo: x.fijo }, x),
      ...Array.from({ length: x.len - 1 }, (_, k) => sesionOp(s.anio, { unidad: x.unidad, dia: x.dia, p: x.p + k + 1, len: 1, fijo: x.fijo })),
    ];
    guardar(ops, x.len === 2 ? 'Bloque separado en 1+1.' : `Bloque separado en ${x.len} bloques de 1 h.`);
  };
  const huecos = u && verHuecos ? huecosDe(u, x.len, horarioCtx(s), x) : [];

  /** Antes de mover se vuelve a leer el horario: otra persona pudo ocupar el hueco mientras se elegía. */
  const mover = async (h: Hueco) => {
    if (!u || busy) return;
    setBusy(true);
    setAviso('');
    const ok = await run(async () => {
      await sync.sync(['staffing_sessions']);
      const vigentes = sessionsOf(sync.select('staffing_sessions'), s.anio);
      const actual = vigentes.find((y) => y.id === x.id);
      if (!actual || actual.dia !== x.dia || actual.p !== x.p || actual.len !== x.len) {
        setAviso('Este bloque cambió en otro equipo. Cierre la ventana y revise dónde quedó.');
        return false;
      }
      const d = disponibilidad(u, h.dia, h.p, x.len, { ...horarioCtx(s), sessions: vigentes }, x.id);
      if (d.nivel === 'no') {
        setAviso(`${horaCelda(h)} ya no está libre: ${d.motivo} El bloque sigue en su lugar.`);
        return false;
      }
      await sync.mutate([sesionOp(s.anio, { unidad: x.unidad, dia: h.dia, p: h.p, len: x.len, fijo: actual.fijo }, actual)]);
      return true;
    });
    setBusy(false);
    if (!ok) return;
    if (celda) setCelda({ ...celda, dia: h.dia, ini: h.ini, fin: h.fin });
    toast(`Bloque movido a ${horaCelda(h)}.`, 'ok');
    onClose();
  };

  return (
    <Modal title={u?.etiqueta ?? 'Bloque'} onClose={onClose}>
      <div className="form">
        <p>
          {DIAS[x.dia]}, bloque {x.p + 1}
          {x.len > 1 ? ` al ${x.p + x.len}` : ''}
          {celda ? ` (${fmtMin(celda.ini)}–${fmtMin(celda.fin)})` : ''}
        </p>
        {motivo ? (
          <div className="alert warn">
            <strong>Choque.</strong> {motivo}
          </div>
        ) : null}
        {celda ? (
          <ul className="m-list m-bq-salas">
            {celda.salas.map((id) => {
              const uso = usoEspacio(id, x.dia, celda, s);
              const libre = siguienteLibre(id, x.dia, celda.fin, s);
              return (
                <li key={id}>
                  <strong>{s.plan.espacios.find((e) => e.id === id)?.nombre ?? id}</strong>: {uso.usados} de {uso.capacidad} {uso.capacidad === 1 ? 'curso' : 'cursos'} a esta hora ·{' '}
                  {uso.usados > uso.capacidad ? 'sobre su capacidad' : uso.usados === uso.capacidad ? 'capacidad completa' : 'queda lugar'}
                  {libre && uso.usados >= uso.capacidad ? ` · siguiente hora libre: ${horaCelda(libre)}` : ''}
                </li>
              );
            })}
          </ul>
        ) : null}
        {celda ? (
          <div className="m-ref__v" role="group" aria-label="Ver este bloque">
            {enlaces(s, celda)
              .filter((e) => e.vista !== vista)
              .map((e) => (
                <button key={`${e.vista}-${e.id}`} className="ghost small" onClick={() => (onClose(), abrirVista(e.vista, e.id, celda))}>
                  Ver {e.label}
                </button>
              ))}
          </div>
        ) : null}
        {verHuecos ? (
          <section aria-label="Huecos compatibles">
            <h3 className="m-h3">Huecos compatibles</h3>
            {huecos.length ? (
              <>
                <p className="small muted">Libres para el curso, el docente y la sala. Se comprueban otra vez al elegir.</p>
                <div className="m-huecos">
                  {huecos.slice(0, 8).map((h) => (
                    <button key={`${h.dia}-${h.p}`} className="ghost small" disabled={busy} title={h.motivo} onClick={() => void mover(h)}>
                      {horaCelda(h)}
                      {h.nivel === 'mismo' ? ' · ya hay otra ese día' : ''}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="small">No hay otro lugar donde calcen el curso, el docente y la sala.{x.len > 1 ? ' Pruebe separando el bloque.' : ''}</p>
            )}
          </section>
        ) : null}
        {aviso ? (
          <div className="alert error" role="alert">
            {aviso}
          </div>
        ) : null}
        <div className="row between wrap">
          <button className="ghost danger" disabled={busy} onClick={() => guardar([borrarSesionOp(x)], 'Bloque quitado.')}>
            Quitar
          </button>
          <div className="row wrap">
            {verHuecos ? null : (
              <button className="ghost" onClick={() => setVerHuecos(true)}>
                Ver huecos
              </button>
            )}
            {x.len >= 2 ? (
              <button className="ghost" disabled={busy} onClick={separar}>
                {x.len === 2 ? 'Separar bloque doble (1+1)' : `Separar en ${x.len} bloques de 1 h`}
              </button>
            ) : null}
            <button className="ghost" disabled={busy} onClick={() => guardar([sesionOp(s.anio, { ...x, fijo: !x.fijo }, x)], x.fijo ? 'Bloque liberado.' : 'Bloque fijado.')}>
              {x.fijo ? 'Soltar' : 'Fijar'}
            </button>
            {onMove ? (
              <button disabled={busy} onClick={onMove}>
                Mover
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </Modal>
  );
}
