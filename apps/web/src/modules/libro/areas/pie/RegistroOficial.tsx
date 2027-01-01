/** Registro PIE por curso y período, listo para imprimir. Se arma con lo registrado: aquí no se escribe nada. */
import { Printer } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { formatDate } from '../../../../lib/dates';
import { firmantesDe } from '../../../../lib/libroFirmantes';
import { registroPie, type FilaFecha } from '../../../../lib/libroRegistroPie';
import type { Rec } from '../../../../lib/sync';
import { personName, str, useApp, useTables } from '../../../../ui/context';
import { Empty, Select } from '../../../../ui/kit';
import { LineasFirma, Membrete, SelectCurso, useImprimir, type Base } from '../cartas/comun';
import { useRecordado } from '../../../../ui/recordar';

const SIN: Rec[] = [];

function Tabla({ head, rows, vacio }: { head: string[]; rows: ReactNode[][]; vacio: string }) {
  if (!rows.length) return <p>{vacio}</p>;
  return (
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RegistroOficial({ base, plans, events }: { base: Base; plans: Rec[]; events: Rec[] }) {
  const { info } = useApp();
  const y = info.activeYear;
  const ce = useTables(['course_events']);
  const ges = useTables(['schedule_blocks']);
  const [curso, setCurso] = useRecordado('pie.curso', '');
  const [p, setP] = useState('anio');
  const [nodo, imprimir] = useImprimir();
  const PERIODOS = [
    { value: 'anio', label: `Año ${y}`, desde: `${y}-01-01`, hasta: `${y}-12-31` },
    { value: 's1', label: 'Primer semestre', desde: `${y}-01-01`, hasta: `${y}-07-31` },
    { value: 's2', label: 'Segundo semestre', desde: `${y}-08-01`, hasta: `${y}-12-31` },
  ];
  const periodo = PERIODOS.find((x) => x.value === p)!;
  const course = base.courseById.get(curso);
  const r = useMemo(
    () => (course ? registroPie({ students: base.students, users: base.users, course, plans, events, courseEvents: ce.data.course_events ?? SIN, blocks: ges.data.schedule_blocks ?? SIN }, periodo) : null),
    [base.students, base.users, course, plans, events, ce.data.course_events, ges.data.schedule_blocks, periodo.desde, periodo.hasta],
  );
  const filas = (l: FilaFecha[], conEstudiante = true) => l.map((x) => [formatDate(x.fecha), ...(conEstudiante ? [x.estudiante] : []), x.actividad, x.detalle, x.responsable]);
  const hoja =
    r && course ? (
      <article key="r" className="ca-doc">
        <Membrete titulo="Registro de planificación y evaluación de actividades de curso PIE" detalle={`${str(course.name)} · ${periodo.label}${p === 'anio' ? '' : ` ${y}`}`} />
        <h2>1. Equipo de aula</h2>
        <Tabla head={['Nombre', 'Función en el curso']} rows={r.equipo.map((x) => [x.nombre, x.funcion])} vacio="Sin equipo registrado." />
        <h2>2. Estudiantes del programa</h2>
        <Tabla head={['N°', 'Estudiante', 'RUN', 'Plan']} rows={r.estudiantes.map((x, i) => [i + 1, x.nombre, x.run, x.plan || 'Pendiente'])} vacio="Sin estudiantes PIE en el curso." />
        <h2>3. Planificación de los apoyos</h2>
        <Tabla head={['Estudiante', 'Plan', 'Objetivo', 'Estrategias y adecuaciones', 'Apoyos especializados', 'Trabajo colaborativo']} rows={r.apoyos.map((x) => [x.estudiante, x.plan, x.objetivo, x.estrategias.join('\n'), x.apoyos, x.colaborativo])} vacio="Sin planes vigentes." />
        <h2>4. Registro de los apoyos entregados</h2>
        <Tabla head={['Fecha', 'Estudiante', 'Actividad', 'Descripción', 'Responsable']} rows={filas(r.atenciones)} vacio="Sin apoyos anotados en el período." />
        <h2>5. Reuniones del equipo de aula</h2>
        <Tabla head={['Fecha', 'Reunión', 'Temas y acuerdos', 'Responsable']} rows={filas(r.reuniones, false)} vacio="Sin reuniones anotadas en el período." />
        <h2>6. Trabajo con las familias</h2>
        <Tabla head={['Fecha', 'Estudiante', 'Motivo', 'Desarrollo', 'Responsable']} rows={filas(r.familia)} vacio="Sin entrevistas PIE anotadas en el período." />
        <h2>7. Evaluación de los avances</h2>
        <Tabla head={['Fecha', 'Estudiante', 'Asignatura', 'Nivel', 'Observación']} rows={r.avances.map((x) => [formatDate(x.fecha), x.estudiante, x.asignatura, x.nivel, x.observacion])} vacio="Sin seguimiento anotado en el período." />
        {r.reservados ? <p>Hay {r.reservados === 1 ? '1 registro reservado que no se incluye' : `${r.reservados} registros reservados que no se incluyen`}.</p> : null}
        <LineasFirma
          firmas={[
            { cargo: 'Profesor(a) jefe', nombre: personName(base.users.get(str(course.profesor_jefe_id))) },
            { cargo: 'Coordinador(a) PIE', nombre: firmantesDe(base.config, curso, 'pie')[0]?.nombre ?? '' },
          ]}
        />
      </article>
    ) : null;
  return (
    <section className="lib-card">
      <div className="lib-filtros">
        <SelectCurso courses={base.courses} value={curso} onChange={setCurso} todos="Elija un curso" />
        <Select label="Período" value={p} onChange={setP} options={PERIODOS} />
        <button className="lib-primary" disabled={!hoja || ce.loading} onClick={() => hoja && imprimir([hoja])}>
          <Printer size={15} aria-hidden="true" /> Imprimir
        </button>
      </div>
      {r?.falta.length ? (
        <div className="ca-aviso">
          <strong>Antes de imprimir:</strong> {r.falta.join(' · ')}.
        </div>
      ) : null}
      {hoja ? <div className="ca-previa">{hoja}</div> : <Empty>Elija un curso. El registro se arma con los planes, las atenciones y las reuniones que ya están en la plataforma.</Empty>}
      {nodo}
    </section>
  );
}
