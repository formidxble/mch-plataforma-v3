/**
 * Lo que me falta en el Libro, por grupo y con lo vencido primero: entrevistas, secciones del traspaso, firmas y acciones de
 * planes. Va en el inicio; solo consulta las tablas que necesita, no la historia completa.
 */
import { useMemo, useState } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { faltaDe, GRUPOS_FALTA, type Falta } from '../../../../lib/libroMisAcciones';
import { esTramite, nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { byId, str, useApp, useTables } from '../../../../ui/context';
import { Badge } from '../../ui';
import { puedeAbrir } from '../informes/alcance';
import '../informes/informes.css';

const VISIBLES = 6;

/** `sinAcuerdos`: el inicio ya los muestra con su botón para cerrarlos. */
export default function Pendientes({ sinAcuerdos }: { sinAcuerdos?: boolean }) {
  const { user, info } = useApp();
  const fichas = can(user, 'libro.view_fichas');
  const rapido = !fichas && user.perms.includes('libro.quick_only');
  const libro = useTables(fichas ? ['student_events', 'course_events', 'agreements', 'plans', 'evidences', 'course_sections'] : rapido ? ['student_events', 'evidences'] : ['course_events', 'course_sections']);
  const core = useTables(['courses', 'libro_config']);
  const st = useTables(['students'], { enabled: fichas || rapido });
  const cursos = useMemo(() => (core.data.courses ?? []).filter((c) => c.status !== 'inactivo'), [core.data.courses]);
  const nombres = useMemo(() => new Map(cursos.map((c) => [c.id, str(c.name)])), [cursos]);
  const students = useMemo(() => byId(st.data.students ?? []), [st.data.students]);
  const falta = useMemo(() => {
    const t = (k: string) => libro.data[k] ?? [];
    return faltaDe(user.id, {
      events: t('student_events').filter((e) => !esTramite(e)),
      courseEvents: t('course_events'),
      agreements: t('agreements'),
      plans: t('plans'),
      evidences: t('evidences'),
      sections: t('course_sections'),
      cursos,
      config: core.data.libro_config ?? [],
      year: info.activeYear,
      hoy: todayIso(),
    }).filter((x) => !sinAcuerdos || x.grupo !== 'acuerdos');
  }, [user.id, libro.data, core.data.libro_config, cursos, info.activeYear, sinAcuerdos]);
  return <Lista falta={falta} nombre={(id) => (id ? nombreLista(students.get(id)) : '')} curso={nombres} />;
}

function Lista({ falta, nombre, curso }: { falta: Falta[]; nombre: (id: string) => string; curso: Map<string, string> }) {
  const { user } = useApp();
  const [todo, setTodo] = useState<string[]>([]);
  const grupos = GRUPOS_FALTA.map((g) => ({ ...g, items: falta.filter((x) => x.grupo === g.id) })).filter((g) => g.items.length);
  if (!grupos.length) return null;
  return (
    <div className="mis-pend">
      {grupos.map((g) => (
        <section key={g.id} className="lib-card" aria-label={g.label}>
          <h2 className="lib-h2">
            {g.label} <Badge tone={g.items.some((x) => x.vencida) ? 'danger' : 'neutral'}>{String(g.items.length)}</Badge>
          </h2>
          <ul className="mis-lista">
            {(todo.includes(g.id) ? g.items : g.items.slice(0, VISIBLES)).map((x) => (
              <li key={x.id}>
                <span className="txt">
                  {puedeAbrir(user, x.ruta) ? <a href={`#${x.ruta}`}>{x.texto}</a> : x.texto}
                  <br />
                  <span className="muted small">{[nombre(x.studentId), curso.get(x.courseId)].filter(Boolean).join(' · ')}</span>
                </span>
                {x.plazo ? <Badge tone={x.vencida ? 'danger' : 'neutral'}>{`${x.vencida ? 'Venció' : 'Plazo'} ${formatDate(x.plazo)}`}</Badge> : null}
              </li>
            ))}
          </ul>
          <div className="inf-acciones mis-mas">
            {g.items.length > VISIBLES && !todo.includes(g.id) ? (
              <button className="lib-btn sm" onClick={() => setTodo([...todo, g.id])}>
                Mostrar los {g.items.length}
              </button>
            ) : null}
            {puedeAbrir(user, g.ruta) ? <a href={`#${g.ruta}`}>{g.ver}</a> : null}
          </div>
        </section>
      ))}
    </div>
  );
}
