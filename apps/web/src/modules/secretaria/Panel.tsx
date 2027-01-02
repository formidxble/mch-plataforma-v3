/** C1 · Panel anual: búsqueda (también en el padrón histórico), filtros, resumen y vacantes. */
import { useMemo, useState } from 'react';
import type { EnrollmentListResult } from '../../../../../backends/shared/enrollment';
import type { Rec } from '../../lib/sync';
import { Filtros } from '../../ui/Filtros';
import { useApp } from '../../ui/context';
import { Badge, Card, Table } from '../../ui/kit';
import { Activacion } from './Activacion';
import { capacidadCurso, cursosDeNivel, ESTADOS, esNuevo, filasPanel, NIVELES, nombreVisible, resumenAnio, SIN_FILTROS, sinProceso, texto, TONO_ESTADO, vacantesCurso, type FiltrosPanel } from './matricula';
import { ResumenPrematricula, type Prematriculas } from './prematricula';

const PAGINA = 100;

interface Props {
  datos: EnrollmentListResult;
  anio: number;
  cursos: Rec[];
  filtros: FiltrosPanel;
  onFiltros: (f: FiltrosPanel) => void;
  onAbrir: (studentId: string) => void;
  prematricula: Prematriculas;
  onRecargar: () => Promise<unknown>;
}

export function Panel({ datos, anio, cursos, filtros, onFiltros, onAbrir, prematricula, onRecargar }: Props) {
  const { info } = useApp();
  const siguiente = anio === info.activeYear + 1;
  const [tope, setTope] = useState(PAGINA);
  const porContinuar = useMemo(() => (siguiente ? sinProceso(datos, cursos, anio) : new Set<string>()), [siguiente, datos, cursos, anio]);
  const filas = useMemo(() => filasPanel(datos, filtros, anio, porContinuar), [datos, filtros, anio, porContinuar]);
  const resumen = useMemo(() => resumenAnio(datos, anio), [datos, anio]);
  const nombreCurso = new Map(cursos.map((c) => [c.id, texto(c.name) || c.id]));
  const conCupo = cursosDeNivel(cursos, filtros.nivel).filter((c) => capacidadCurso(c) !== null);
  const presentes = new Set(datos.enrollments.map((e) => e.nivel).filter(Boolean));
  const niveles = [...NIVELES.filter((n) => presentes.has(n)), ...[...presentes].filter((n) => !NIVELES.includes(n))];
  const set = (patch: Partial<FiltrosPanel>) => {
    setTope(PAGINA);
    onFiltros({ ...filtros, ...patch });
  };
  const chip = (k: 'pendientes' | 'sinLetra' | 'nuevos' | 'sinProceso', label: string, n: number) => (
    <button type="button" className={filtros[k] ? 'small' : 'ghost small'} aria-pressed={filtros[k]} onClick={() => set({ [k]: !filtros[k] })}>
      {label} ({n})
    </button>
  );

  return (
    <>
      {siguiente ? (
        <p className="muted">
          Prepara {anio} sin tocar {info.activeYear}: la nómina, los cursos y los estados de este año no cambian hasta que {anio} sea el año activo.
        </p>
      ) : null}
      {anio === info.activeYear ? <Activacion datos={datos} anio={anio} onHecho={onRecargar} /> : null}
      <ResumenPrematricula prematricula={prematricula} enrollments={datos.enrollments.filter((e) => e.anio === anio)} students={datos.students} onAbrir={onAbrir} />
      <div className="stats">
        <div className="stat">
          <strong>{resumen.matriculadas}</strong>
          <span>Matriculadas</span>
        </div>
        <div className="stat">
          <strong>{resumen.pendientes}</strong>
          <span>Pendientes</span>
        </div>
        <div className="stat">
          <strong>{resumen.sinLetra}</strong>
          <span>Sin letra</span>
        </div>
        <div className="stat">
          <strong>{resumen.retiradas}</strong>
          <span>Retiradas</span>
        </div>
      </div>

      <input type="search" aria-label="Buscar estudiante" placeholder="Buscar por nombre, RUN, identificador provisorio o N° de matrícula" value={filtros.q} onChange={(e) => set({ q: e.target.value })} />
      <Filtros
        filtros={[
          { id: 'estado', label: 'Estado', todos: 'Todos', value: filtros.estado, options: [...Object.entries(ESTADOS).map(([value, label]) => ({ value, label })), { value: 'sin_matricula', label: 'Sin matrícula del año' }] },
          { id: 'nivel', label: 'Nivel', todos: 'Todos', value: filtros.nivel, options: niveles.map((n) => ({ value: n, label: n })) },
          { id: 'curso', label: 'Curso', todos: 'Todos', value: filtros.curso, options: [{ value: 'sin', label: 'Sin letra' }, ...cursosDeNivel(cursos, filtros.nivel).map((c) => ({ value: c.id, label: nombreCurso.get(c.id)! }))] },
        ]}
        onChange={(id, v) => set({ [id]: v })}
        onLimpiar={() => set({ estado: '', nivel: '', curso: '' })}
      />
      <div className="sec-chips" role="group" aria-label="Filtros rápidos">
        {chip('pendientes', 'Pendientes', resumen.pendientes)}
        {chip('sinLetra', 'Sin letra', resumen.sinLetra)}
        {chip('nuevos', 'Nuevos', resumen.nuevos)}
        {siguiente ? chip('sinProceso', `Por continuar en ${anio}`, porContinuar.size) : null}
        {Object.entries(filtros).some(([k, v]) => v !== SIN_FILTROS[k as keyof FiltrosPanel]) ? (
          <button type="button" className="link" onClick={() => set(SIN_FILTROS)}>
            Quitar todo
          </button>
        ) : null}
      </div>

      <p className="muted small" role="status">
        {filas.length} {filas.length === 1 ? 'estudiante' : 'estudiantes'}
        {filtros.q.trim() ? ' (la búsqueda incluye a quienes no tienen matrícula este año)' : ''}
      </p>
      <div className="sec-lista">
        <Table
          head={['Estudiante', 'RUN o identificador', 'N°', 'Nivel y curso', 'Estado']}
          empty="No hay matrículas con estos filtros."
          rows={filas.slice(0, tope).map(({ student, matricula }) => [
            <>
              <button type="button" className="link" onClick={() => onAbrir(student.id)}>
                {nombreVisible(student)}
              </button>
              {matricula && esNuevo(student, anio) ? (
                <>
                  {' '}
                  <Badge tone="info">Nuevo</Badge>
                </>
              ) : null}
            </>,
            texto(student.rut),
            matricula?.numero ?? '',
            matricula ? [matricula.nivel, matricula.course_id ? (nombreCurso.get(matricula.course_id) ?? matricula.course_id) : matricula.status === 'matriculada' ? 'sin letra' : ''].filter(Boolean).join(' · ') : siguiente && student.course_id && student.status === 'activo' ? `En ${info.activeYear}: ${nombreCurso.get(student.course_id) ?? student.course_id}` : '',
            matricula ? <Badge tone={TONO_ESTADO[matricula.status]}>{ESTADOS[matricula.status]}</Badge> : <Badge>Sin matrícula {anio}</Badge>,
          ])}
        />
      </div>
      {filas.length > tope ? (
        <button type="button" className="ghost" onClick={() => setTope(tope + PAGINA)}>
          Mostrar más ({filas.length - tope})
        </button>
      ) : null}

      {conCupo.length ? (
        <Card title={`Vacantes ${anio}`}>
          <div className="sec-vacantes">
            {conCupo.map((c) => {
              const v = vacantesCurso(c, datos.enrollments, anio)!;
              return (
                <div key={c.id}>
                  <strong>{nombreCurso.get(c.id)}</strong>
                  <span className="muted small">
                    {v.ocupadas} de {v.capacidad}
                  </span>
                  <Badge tone={v.libres > 0 ? 'ok' : v.libres === 0 ? 'warn' : 'danger'}>{v.libres >= 0 ? `${v.libres} vacantes` : `Excede en ${-v.libres}`}</Badge>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
    </>
  );
}
