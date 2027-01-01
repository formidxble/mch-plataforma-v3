/** Lista de planes con filtros, para revisarlos, aprobarlos e imprimirlos. */
import { Printer, Search } from 'lucide-react';
import { todayIso } from '../../../../lib/dates';
import { variablesDe } from '../../../../lib/libroConfig';
import { equipoPlan, estadoPlan, ESTADOS_PLAN, faltaPlan, leerPlan, tipoPlan, TIPOS_PLAN, vencePlan, type EquipoPlan, type TipoPlanId } from '../../../../lib/libroPlanes';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import type { Rec } from '../../../../lib/sync';
import { str } from '../../../../ui/context';
import { useRecordado } from '../../../../ui/recordar';
import { SelectCurso, useImprimir, type Base } from '../cartas/comun';
import { titularDe, type Abierto } from './comun';
import { datosTitular } from './EditorPlan';
import { HojaPlan } from './HojaPlan';
import { FilaPlan } from './Planes';

const TIPOS_DE: Record<EquipoPlan, TipoPlanId[]> = { pie: ['apoyo', 'pai', 'paci'], convivencia: ['apoyo', 'convivencia'], utp: ['apoyo', 'dec67', 'curso'] };

/** `equipo`: solo los planes de ese equipo; sin él, los de todos. */
export function ListaPlanes({ base, plans: todos, abrir, equipo }: { base: Base; plans: Rec[]; abrir: (a: Abierto) => void; equipo?: EquipoPlan }) {
  const plans = equipo ? todos.filter((p) => equipoPlan(p) === equipo) : todos;
  const tipos = TIPOS_PLAN.filter((t) => !equipo || TIPOS_DE[equipo].includes(t.id));
  const clave = equipo ? `planes.${equipo}` : 'pie';
  const [curso, setCurso] = useRecordado(`${clave}.curso242`, '');
  const [tipo, setTipo] = useRecordado(`${clave}.tipo`, '');
  const [estado, setEstado] = useRecordado(`${clave}.estado`, 'abiertos');
  const [q, setQ] = useRecordado(`${clave}.q`, '');
  const [nodo, imprimir] = useImprimir();
  const hoy = todayIso();
  const dias = variablesDe(base.config).dias_aviso;
  const titular = (p: Rec) => (p.scope_type === 'course' ? str(base.courseById.get(str(p.scope_id))?.name) : `${nombreLista(base.studentById.get(titularDe(p).id)) || 'Estudiante'} · ${str(base.courseById.get(str(p.course_id))?.name)}`);
  const visibles = plans.filter((p) => p.restricted !== true);
  const reservados = plans.length - visibles.length;
  const lista = visibles
    .filter((p) => {
      const t = titularDe(p);
      const s = base.studentById.get(t.id);
      const e = estadoPlan(p);
      const d = leerPlan(p);
      return (
        (!curso || t.courseId === curso) &&
        (!tipo || tipoPlan(p) === tipo) &&
        (estado === 'todos' || (estado === 'abiertos' ? e !== 'cerrado' : estado === 'aprobar' ? e !== 'cerrado' && d.approval?.estado !== 'aprobado' : estado === 'vence' ? vencePlan(d, hoy, dias).length > 0 : estado === 'incompletos' ? faltaPlan(d).length > 0 : e === estado)) &&
        (!q.trim() || (t.scope === 'student' ? !!s && coincideEstudiante(s, q) : titular(p).toLowerCase().includes(q.trim().toLowerCase())))
      );
    })
    .sort((a, b) => titular(a).localeCompare(titular(b)));
  return (
    <section className="lib-card">
      <div className="lib-filtros">
        <div className="lib-buscar">
          <Search size={16} aria-hidden="true" />
          <input type="search" placeholder="Nombre, RUN o curso" aria-label="Buscar plan" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <SelectCurso courses={base.courses} value={curso} onChange={setCurso} />
        <select aria-label="Tipo de plan" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="">Todos los tipos</option>
          {tipos.map((t) => (
            <option key={t.id} value={t.id}>
              {t.corto}
            </option>
          ))}
        </select>
        <select aria-label="Estado del plan" value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="abiertos">Abiertos</option>
          <option value="aprobar">Por aprobar</option>
          <option value="vence">Vencidos o por vencer</option>
          <option value="incompletos">Incompletos</option>
          {ESTADOS_PLAN.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label}
            </option>
          ))}
          <option value="todos">Todos</option>
        </select>
        <span className="muted small">
          {lista.length} {lista.length === 1 ? 'plan' : 'planes'}
        </span>
        <button
          type="button"
          className="lib-btn"
          disabled={!lista.length}
          onClick={() =>
            imprimir(
              lista.map((p) => {
                const q = datosTitular(base, titularDe(p));
                return <HojaPlan key={p.id} d={leerPlan(p)} titular={q.nombre} subtitulo={q.detalle} />;
              }),
            )
          }
        >
          <Printer size={15} aria-hidden="true" /> Imprimir estos planes
        </button>
      </div>
      <ul className="ca-lista">
        {lista.slice(0, 200).map((p) => (
          <FilaPlan key={p.id} plan={p} base={base} titular={titular(p)} onOpen={() => abrir({ plan: p, titular: titularDe(p) })} />
        ))}
      </ul>
      {lista.length === 0 ? <p className="lib-vacio">No hay planes con estos filtros.</p> : null}
      {reservados ? <p className="muted small">{reservados === 1 ? 'Hay 1 plan reservado' : `Hay ${reservados} planes reservados`} que no puede ver.</p> : null}
      {nodo}
    </section>
  );
}
