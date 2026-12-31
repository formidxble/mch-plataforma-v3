/** Copiar una planificación a otro curso o año, y correr las clases que siguen usando el horario real del docente. */
import { useMemo, useState } from 'react';
import { cursosDeNivel, nivelDeCurso } from '../../lib/catalog';
import { bloquesDe, fechasDeClase } from '../../lib/clasesHorario';
import { clasesPlan, copiaDePlan, correrClases, porCorrer, type ClasePlan } from '../../lib/copiarPlan';
import { formatDate, todayIso } from '../../lib/dates';
import { anioEscolar } from '../../lib/libroAsistencia';
import { configDe } from '../../lib/libroConfig';
import { catalogCourseFor, subjectsForCourse } from '../../lib/evaluaciones';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp, useOnce, useTables } from '../../ui/context';
import { Modal, Select, Status, TextInput } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { useCatalog } from '../../lib/useCatalog';

const SIN: Rec[] = [];

/** Horario y calendario del año activo. */
function useHorario() {
  const { info } = useApp();
  const core = useTables(['courses', 'variables', 'libro_config']);
  const g = useTables(['schedule_blocks', 'school_weeks', 'class_suspensions']);
  const { index, error } = useCatalog();
  const courses = useMemo(() => (core.data.courses ?? SIN).filter((c) => c.status !== 'inactivo').sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name), 'es')), [core.data.courses]);
  const sinClases = useMemo(() => anioEscolar(core.data.variables ?? SIN, info.activeYear, configDe(core.data.libro_config, 'calendario')).sinClases, [core.data.variables, core.data.libro_config, info.activeYear]);
  const bloques = (userId: string, curso: Rec | undefined, asignatura: string) => (curso && index ? bloquesDe(g.data.schedule_blocks ?? SIN, { userId, courseId: curso.id, asignatura, catalogo: subjectsForCourse(index.cat, curso) }) : []);
  const fechas = (userId: string, curso: Rec | undefined, asignatura: string, desde: string, cuantas: number) => fechasDeClase(bloques(userId, curso, asignatura), { weeks: g.data.school_weeks ?? SIN, suspensions: g.data.class_suspensions ?? SIN, sinClases }, desde, cuantas);
  return { index, courses, bloques, fechas, listo: !!index && !core.loading && !g.loading, error: core.error ?? g.error ?? error };
}

export function CopiarPlan({ plan, onClose }: { plan: Rec; onClose: () => void }) {
  const { user, info, sync, run } = useApp();
  const h = useHorario();
  const [busy, once] = useOnce();
  const [anio, setAnio] = useState(info.activeYear);
  const [elegido, setElegido] = useState('');
  const hoy = todayIso();
  const [desde, setDesde] = useState(hoy.startsWith(String(info.activeYear)) ? hoy : `${info.activeYear}-03-01`);
  const asignatura = str(plan.asignatura);
  const cat = h.index?.cat;
  // Un docente copia a sus cursos; UTP, a cualquiera.
  const opciones = cat ? h.courses.filter((c) => (user.courses.includes('*') || user.role === 'admin' || user.courses.includes(c.id)) && catalogCourseFor(cat, c, asignatura)) : [];
  const mismoNivel = cat ? opciones.find((c) => catalogCourseFor(cat, c, asignatura) === plan.curso) : undefined;
  const curso = opciones.find((c) => c.id === elegido) ?? mismoNivel ?? opciones[0];
  const destino = cat && curso ? catalogCourseFor(cat, curso, asignatura) : '';
  const n = clasesPlan(plan).length;
  const conHorario = anio === info.activeYear;
  const fechas = conHorario ? h.fechas(user.id, curso, asignatura, desde, n) : [];
  const copiar = () =>
    void once(async () => {
      const id = newId('upl_');
      const ok = await run(() => sync.mutate([copiaDePlan(plan, { id, userId: user.id, anio, curso: destino, fechas })]), 'Planificación copiada en sus borradores.');
      if (!ok) return;
      onClose();
      navigate(`/planificador/${id}`);
    });
  return (
    <Modal title={`Copiar «${str(plan.title) || 'Sin título'}»`} onClose={onClose}>
      {!h.listo ? (
        <Status loading={!h.error} error={h.error} />
      ) : !curso ? (
        <p className="muted">Ninguno de sus cursos tiene esta asignatura.</p>
      ) : (
        <div className="form">
          <Select label="Para el curso" value={curso.id} onChange={setElegido} options={opciones.map((c) => ({ value: c.id, label: str(c.name) }))} />
          <Select label="Año" value={String(anio)} onChange={(v) => setAnio(Number(v))} options={[info.activeYear, info.activeYear + 1].map((y) => ({ value: String(y), label: String(y) }))} />
          {conHorario && n ? <TextInput label="Repartir las clases desde" type="date" value={desde} onChange={setDesde} /> : null}
          <p className="muted small" role="status">
            {!n
              ? 'Esta planificación aún no tiene clases.'
              : !conHorario
                ? `Se copian ${n} clases sin fecha: el horario ${anio} todavía no está en uso.`
                : fechas.length === 0
                  ? `Se copian ${n} clases sin fecha: su horario no tiene esta asignatura en ${str(curso.name)}.`
                  : `${fechas.length} de ${n} clases con fecha según su horario: del ${formatDate(fechas[0])} al ${formatDate(fechas.at(-1))}.`}
          </p>
          {destino !== plan.curso ? <p className="alert warn">Es de otro nivel: se copian las clases y el material, pero debe elegir de nuevo los objetivos (OA) y la unidad.</p> : null}
          <div className="row end">
            <button disabled={busy} onClick={copiar}>
              Copiar
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Mueve la clase elegida a la siguiente fecha en que hay clases, y las que vienen detrás de ella. No guarda: lo hace el editor. */
export function CorrerClases({ lessons, desde, curso, asignatura, autor, onClose, onAplicar }: { lessons: ClasePlan[]; desde: number; curso: string; asignatura: string; autor: string; onClose: () => void; onAplicar: (l: ClasePlan[]) => void }) {
  const h = useHorario();
  const [elegido, setElegido] = useState('');
  const cat = h.index?.cat;
  const opciones = cat ? h.courses.filter((c) => cursosDeNivel(cat, nivelDeCurso(c.id) || nivelDeCurso(str(c.name))).some((x) => x.id === curso) && h.bloques(autor, c, asignatura).length > 0) : [];
  const real = opciones.find((c) => c.id === elegido) ?? opciones[0];
  const { cuantas, buscarDesde } = porCorrer(lessons, desde);
  const r = correrClases(lessons, desde, h.fechas(autor, real, asignatura, buscarDesde, cuantas));
  const cambios = r.lessons.map((l, i) => ({ i, antes: lessons[i]!.fecha_estimada, ahora: l.fecha_estimada })).filter((x) => x.antes !== x.ahora);
  return (
    <Modal title={`Correr las clases desde la ${desde + 1}`} onClose={onClose}>
      {!h.listo ? (
        <Status loading={!h.error} error={h.error} />
      ) : !real ? (
        <p className="muted">El horario no tiene esta asignatura en un curso de este nivel. Cambie las fechas a mano.</p>
      ) : (
        <div className="form">
          {opciones.length > 1 ? <Select label="Según el horario de" value={real.id} onChange={setElegido} options={opciones.map((c) => ({ value: c.id, label: str(c.name) }))} /> : null}
          <ul className="fp-cambios">
            {cambios.map((x) => (
              <li key={x.i}>
                Clase {x.i + 1}: {formatDate(x.antes)} → <strong>{x.ahora ? formatDate(x.ahora) : 'sin fecha'}</strong>
              </li>
            ))}
          </ul>
          {r.sinFecha ? <p className="alert warn">{r.sinFecha === 1 ? 'Una clase queda sin fecha' : `${r.sinFecha} clases quedan sin fecha`}: no alcanzan los días de clases del calendario.</p> : null}
          <div className="row end">
            <button onClick={() => (onAplicar(r.lessons), onClose())}>Correr clases</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
