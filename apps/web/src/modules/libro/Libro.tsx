/**
 * Módulo Libro de Clases (carga diferida), con la organización de la plataforma anterior: Inicio y pendientes,
 * Cursos, ficha de curso, Estudiantes y ficha de estudiante. Conserva las funciones propias de la plataforma
 * nueva (asistencia mensual, notas, acuerdos, paneo y reuniones, documentos, planes y años anteriores) como
 * pestañas de las fichas o en «Más herramientas».
 */
import { ChevronDown, ChevronRight, Circle, ClipboardPlus, FileText, Search, User as UserIcon } from 'lucide-react';
import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { formatDate, todayIso } from '../../lib/dates';
import { adjuntosPorRegistro, coincideEstudiante, conteosPorEstudiante, esTramite, nombreLegal, fechaCorta, nombreLista, opAcuerdo, opsAsistencia, PERFIL, TIPO, anulado, etiquetaEvento, tipoDeEvento, type TipoId } from '../../lib/libroRegistro';
import { dayStatus, findAttendance, isOpen } from '../../lib/libroDiario';
import { ownFields } from '../../lib/horarios';
import { can } from '../../lib/nav';
import { agruparCursos, jefaturasDe, rindeSimce, type GrupoCursos } from '../../lib/misCursos';
import { aplicaDecreto } from '../../lib/libroConsejo';
import { esPrebasica } from '../../lib/libroPlanillas';
import { areaParaCrear } from '../../lib/libroReuniones';
import { comoLector } from '../../lib/lectura';
import { enNomina, fueraDeNomina, historialDe } from '../../lib/pasoCurso';
import type { Rec } from '../../lib/sync';
import { AppProvider, byId, personName, str, studentName, useApp, useTables } from '../../ui/context';
import { match } from '../../ui/router';
import { useParametro, useRecordado } from '../../ui/recordar';
import { areaDe, PESTANAS_CURSO, PESTANAS_ESTUDIANTE } from './areas';
import { EventForm } from './EventForm';
import { Historial } from './Historial';
import { Alertas, Inicio } from './Inicio';
import { AgreementsList, Evidencias, Notas, Timeline } from './parts';
import { agruparAcuerdos, RegistroCard, type CardCtx } from './RegistroCard';
import { RegistroLinea } from './RegistroLinea';
import { LibroProvider, useLibro } from './RegistroModal';
import { Card, Empty, Modal, Page, Status, TextInput } from './ui';
import { Pildoras, Pestanas } from '../../ui/elegir';
import './libro.css';

const AvisoLibro = lazy(() => import('./areas/entrevistas/Aviso').then((m) => ({ default: m.AvisoLibro })));
const AgendarEntrevista = lazy(() => import('./areas/entrevistas/Cita').then((m) => ({ default: m.CitaModal })));
const AsistenciaCurso = lazy(() => import('./areas/asistencia/PestanaCurso'));
const AsistenciaEstudiante = lazy(() => import('./areas/asistencia/PestanaEstudiante'));
const Autorizados = lazy(() => import('./areas/retiros').then((m) => ({ default: m.Autorizados })));
const InformeEstudiante = lazy(() => import('./areas/informe-hogar/PestanaCurso').then((m) => ({ default: m.PestanaEstudiante })));
const Tramites = lazy(() => import('./areas/Tramites'));
const Acuerdos = lazy(() => import('./areas/entrevistas/Acuerdos'));
const Planes = lazy(() => import('./areas/pie/PlanesEstudiante'));
const Documentos = lazy(() => import('./areas/pie/Documentos'));
const AvisoSalud = lazy(() => import('./areas/enfermeria/FichaSalud'));

const LIBRO_TABLES = ['student_events', 'course_events', 'agreements', 'attendance', 'grades', 'plans', 'evidences'];
const BASE_LIBRO_SET = new Set(['student_events', 'agreements', 'attendance', 'evidences']);

/** Tablas del libro que cada perfil puede leer (igual que `canReadTable` del servidor). */
function visibleTables(u: { role: string; perms: string[] }): string[] {
  if (u.role !== 'admin' && u.perms.includes('libro.quick_only') && !u.perms.includes('libro.view_fichas')) return ['student_events', 'attendance', 'evidences'];
  if (!can(u, 'libro.view_fichas')) return ['course_events'];
  return LIBRO_TABLES;
}

export default function Libro({ path }: { path: string }) {
  return (
    <LibroProvider>
      <Suspense fallback={null}>
        <AvisoLibro path={path} />
      </Suspense>
      <Vista path={path} />
    </LibroProvider>
  );
}

/** Quien solo registra atenciones no tiene seguimiento: su inicio es Enfermería. */
function AEnfermeria() {
  useEffect(() => window.location.replace('#/libro/enfermeria'), []);
  return null;
}

function Vista({ path }: { path: string }) {
  const { user } = useApp();
  const course = match('/cursos/:id', path);
  const student = match('/estudiantes/:id', path);
  if (path === '/libro') return user.role !== 'admin' && user.perms.includes('libro.quick_only') && !can(user, 'libro.view_fichas') ? <AEnfermeria /> : <Inicio />;
  if (path === '/libro/panel') return <Alertas />;
  if (course)
    return (
      <Lectura activa={!!user.readCourses?.includes(course.id!)}>
        <Curso id={course.id!} />
      </Lectura>
    );
  if (student) return <FichaEstudiante key={student.id!} id={student.id!} />;
  if (path === '/estudiantes')
    return (
      <Lectura activa={!!user.readCourses?.length}>
        <Estudiantes />
      </Lectura>
    );
  const Area = path === '/acuerdos' ? Acuerdos : areaDe(path);
  if (Area)
    return (
      <Suspense fallback={<p className="muted">Cargando…</p>}>
        <Area path={path} />
      </Suspense>
    );
  return <Cursos />;
}

/** Muestra lo de adentro como lector: incluye los cursos de solo lectura y quita todo lo que escribe. */
function Lectura({ activa, children }: { activa: boolean; children: ReactNode }) {
  const app = useApp();
  const ctx = useMemo(() => ({ ...app, user: comoLector(app.user), lectura: true }), [app]);
  if (!activa) return <>{children}</>;
  return (
    <AppProvider value={ctx}>
      <LibroProvider>{children}</LibroProvider>
    </AppProvider>
  );
}

/** Si el estudiante es de un curso de solo lectura, su ficha se abre así; si no, como siempre. */
function FichaEstudiante({ id }: { id: string }) {
  const app = useApp();
  const ajenos = app.user.readCourses;
  const t = useTables(['students']);
  const propio = !ajenos?.length || t.loading || (t.data.students ?? []).some((s) => s.id === id);
  // Aquí `students` viene sin los cursos de solo lectura: si no está, se busca también en ellos.
  return (
    <Lectura activa={!propio}>
      <Estudiante id={id} />
    </Lectura>
  );
}

const inScope = (courses: string[], id: string) => courses.includes('*') || courses.includes(id);
const ordenCurso = (a: Rec, b: Rec) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name));

function useStudents(): Rec[] {
  const { user } = useApp();
  const t = useTables(['students'], { enabled: can(user, 'libro.view_fichas') || user.perms.includes('libro.quick_only') });
  return t.data.students ?? [];
}

function NuevoBtn({ opts }: { opts?: Parameters<ReturnType<typeof useLibro>['nuevo']>[0] }) {
  const { nuevo, puede } = useLibro();
  if (!puede) return null;
  return (
    <button className="lib-primary" onClick={() => nuevo(opts)}>
      <ClipboardPlus size={17} aria-hidden="true" /> Nuevo registro
    </button>
  );
}

interface Pestana {
  id: string;
  label: string;
}

/** Pestañas de una ficha: las de todos los días a la vista y el resto en «Más», agrupado por tarea. La elegida siempre se ve. */
function SegMas({ tabs, frecuentes, grupos, value, onChange, label }: { tabs: Pestana[]; frecuentes: string[]; grupos: [string, string[]][]; value: string; onChange: (id: string) => void; label: string }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !caja.current?.contains(e.target as Node)) {
        setAbierto(false);
        if (e instanceof KeyboardEvent) caja.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', fuera);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      document.removeEventListener('keydown', fuera);
    };
  }, [abierto]);
  const visibles = frecuentes.map((id) => tabs.find((t) => t.id === id)).filter((t): t is Pestana => !!t);
  const resto = tabs.filter((t) => !visibles.includes(t));
  const elegida = resto.find((t) => t.id === value);
  const conocidos = grupos.flatMap(([, ids]) => ids);
  const porGrupo = [...grupos, ['Otros', resto.filter((t) => !conocidos.includes(t.id)).map((t) => t.id)] as [string, string[]]];
  const boton = (t: Pestana) => (
    <button key={t.id} role="tab" aria-selected={t.id === value} className={t.id === value ? 'on' : ''} onClick={() => (onChange(t.id), setAbierto(false))}>
      {t.label}
    </button>
  );
  return (
    <Pestanas label={label} opciones={elegida ? [...visibles, elegida] : visibles} value={value} onChange={(id) => (onChange(id), setAbierto(false))}>
      {resto.length ? (
        <span className="mas" ref={caja}>
          <button type="button" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
            Más <ChevronDown size={13} aria-hidden="true" />
          </button>
          {abierto ? (
            <div className="mas-menu">
              {porGrupo.map(([g, ids]) => {
                const l = resto.filter((t) => ids.includes(t.id) && t !== elegida);
                return l.length ? (
                  <div key={g}>
                    <h4>{g}</h4>
                    {l.map(boton)}
                  </div>
                ) : null;
              })}
            </div>
          ) : null}
        </span>
      ) : null}
    </Pestanas>
  );
}

function Cursos() {
  const { user, info } = useApp();
  // Un docente ve sus cursos agrupados; los demás perfiles, la lista de su alcance.
  const docente = user.role === 'docente';
  const core = useTables(['courses', 'users']);
  const horario = useTables(['schedule_blocks'], { enabled: docente });
  const students = useStudents().filter((s) => enNomina(s, info.activeYear));
  const users = byId(core.data.users ?? []);
  const courses = (core.data.courses ?? []).filter((c) => c.status !== 'inactivo').sort(ordenCurso);
  const grupos: GrupoCursos[] = docente ? agruparCursos(courses, horario.data.schedule_blocks ?? [], user) : [{ titulo: '', cursos: courses.filter((c) => inScope(user.courses, c.id)) }];
  const total = grupos.reduce((n, g) => n + g.cursos.length, 0);
  const loading = core.loading || (docente && horario.loading);
  const count = (id: string) => students.filter((s) => s.course_id === id).length;
  const tarjeta = (c: Rec) => {
    const jefe = personName(users.get(str(c.profesor_jefe_id)));
    const lee = !!user.readCourses?.includes(c.id);
    const abre = lee || inScope(user.courses, c.id);
    const detalle = [!abre ? 'Sin acceso a sus fichas' : lee ? 'Solo lectura' : students.length ? `${count(c.id)} ${count(c.id) === 1 ? 'estudiante' : 'estudiantes'}` : '', jefe].filter(Boolean).join(' · ');
    const contenido = (
      <>
        <strong>
          {str(c.name) || c.id} {docente && rindeSimce(c) ? <small className="lib-pill">Simce</small> : null}
        </strong>
        <span>{detalle}</span>
      </>
    );
    return abre ? (
      <a key={c.id} className="lib-card lib-curso" href={`#/cursos/${encodeURIComponent(c.id)}`}>
        {contenido}
      </a>
    ) : (
      <div key={c.id} className="lib-card lib-curso sin-acceso">
        {contenido}
      </div>
    );
  };
  return (
    <Page title="Cursos" subtitle={`${total} ${total === 1 ? 'curso' : 'cursos'}`}>
      <Status loading={loading} error={core.error ?? horario.error} onRetry={() => (void core.refresh(), docente ? void horario.refresh() : undefined)} />
      {total === 0 && !loading ? <Empty>No tiene cursos asignados. Pida a administración que los configure.</Empty> : null}
      {grupos.map((g) => (
        <section key={g.titulo} className="lib-cursos-grupo" aria-label={g.titulo || 'Cursos'}>
          {g.titulo ? <h2 className="lib-h2">{g.titulo}</h2> : null}
          <div className="lib-cursos">{g.cursos.map(tarjeta)}</div>
        </section>
      ))}
    </Page>
  );
}

/** Contexto de las tarjetas de registro: estudiantes, cursos, funcionarios y acuerdos por registro. */
function useCardCtx(agreements: Rec[], evidences: Rec[] = []): CardCtx {
  const studentsList = useStudents();
  const core = useTables(['courses', 'users']);
  return useMemo(
    () => ({ students: byId(studentsList), courses: byId(core.data.courses ?? []), users: byId(core.data.users ?? []), acuerdos: agruparAcuerdos(agreements), adjuntos: adjuntosPorRegistro(evidences) }),
    [studentsList, core.data.courses, core.data.users, agreements, evidences],
  );
}

function Curso({ id }: { id: string }) {
  const { user, info, sync, run, lectura } = useApp();
  const tables = visibleTables(user);
  const fichas = tables.includes('student_events');
  const [ver, setTab] = useParametro('ver', fichas ? 'resumen' : 'paneo');
  // Un enlace con una pestaña que no existe abre la primera, no una página vacía.
  const tab = ['resumen', 'asistencia', 'paneo', 'acuerdos', 'documentos', ...PESTANAS_CURSO.map((p) => p.id)].includes(ver) ? ver : fichas ? 'resumen' : 'paneo';
  const baseTables = useMemo(() => tables.filter((t) => BASE_LIBRO_SET.has(t)), [tables.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const core = useTables(['courses', 'users']);
  const libro = useTables(baseTables, { enabled: baseTables.length > 0 });
  const courseEventsT = useTables(['course_events'], { enabled: tab === 'paneo' && tables.includes('course_events') });
  const allStudents = useStudents();
  const [modo, setModo] = useState<'' | 'A' | 'T'>('');
  const [marcados, setMarcados] = useState<string[]>([]);
  const [fecha, setFecha] = useState(todayIso());
  const [adding, setAdding] = useState(false);
  const [cuantos, setCuantos] = useState(20);
  const course = useMemo(() => byId(core.data.courses ?? []).get(id), [core.data.courses, id]);
  const users = useMemo(() => byId(core.data.users ?? []), [core.data.users]);
  const students = useMemo(
    () =>
      allStudents
        .filter((s) => s.course_id === id && enNomina(s, info.activeYear))
        .sort((a, b) => nombreLista(a).localeCompare(nombreLista(b))),
    [allStudents, id, info.activeYear],
  );
  const events = useMemo(() => (libro.data.student_events ?? []).filter((r) => r.course_id === id || (r.scope_type === 'course' && r.scope_id === id)), [libro.data.student_events, id]);
  // También lo que los estudiantes del curso traen de otro paralelo: el mes del cambio sigue en el curso de origen.
  const attendance = useMemo(() => {
    const ids = new Set(students.map((s) => s.id));
    return (libro.data.attendance ?? []).filter((r) => r.course_id === id || (r.scope_type === 'course' && r.scope_id === id) || ids.has(str(r.student_id)));
  }, [libro.data.attendance, id, students]);
  const courseEvents = useMemo(() => (courseEventsT.data.course_events ?? []).filter((r) => r.course_id === id || (r.scope_type === 'course' && r.scope_id === id)), [courseEventsT.data.course_events, id]);
  const courseAgreements = useMemo(() => (libro.data.agreements ?? []).filter((r) => r.course_id === id || (r.scope_type === 'course' && r.scope_id === id)), [libro.data.agreements, id]);
  const conteos = useMemo(() => conteosPorEstudiante(events, attendance), [events, attendance]);
  const ctx = useCardCtx(libro.data.agreements ?? [], libro.data.evidences);
  const recientes = useMemo(
    () =>
      events
        .filter((e) => !anulado(e) && !esTramite(e))
        .sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev),
    [events],
  );
  const editaAsistencia = can(user, 'libro.attendance_edit');
  const rol = str(course?.profesor_jefe_id) === user.id ? 'Profesor jefe' : (PERFIL[user.role] ?? user.role);
  const ya = (sid: string) => modo !== '' && dayStatus(findAttendance(attendance, sid, fecha.slice(0, 7)), fecha) === modo;

  const tabs = [
    ...(fichas ? [{ id: 'resumen', label: 'Resumen' }] : []),
    ...(tables.includes('attendance') && fichas ? [{ id: 'asistencia', label: 'Asistencia' }] : []),
    ...(tables.includes('course_events') ? [{ id: 'paneo', label: 'Paneo y reuniones' }] : []),
    ...(tables.includes('agreements') ? [{ id: 'acuerdos', label: 'Acuerdos' }] : []),
    ...(tables.includes('evidences') && can(user, 'libro.view_fichas') ? [{ id: 'documentos', label: 'Documentos' }] : []),
    // El traspaso es de quienes trabajan con el curso.
    ...PESTANAS_CURSO.filter((p) => p.visible(user, info.activeYear, course) && !(lectura && p.id === 'traspaso')).map(({ id: t, label }) => ({ id: t, label })),
  ];
  const Extra = PESTANAS_CURSO.find((p) => p.id === tab && p.visible(user, info.activeYear, course))?.Component;

  const empezar = (m: 'A' | 'T') => {
    setTab('resumen');
    setModo(m);
    setMarcados([]);
  };
  const guardar = async () => {
    const dest = students.filter((s) => marcados.includes(s.id)).map((s) => ({ id: s.id, courseId: id }));
    const ops = opsAsistencia(attendance, fecha, dest, modo as 'A' | 'T');
    const n = dest.length;
    const ok = !ops.length || (await run(() => sync.mutate(ops), `${n} ${modo === 'T' ? (n === 1 ? 'atraso registrado' : 'atrasos registrados') : n === 1 ? 'inasistencia registrada' : 'inasistencias registradas'}.`));
    if (ok) {
      setModo('');
      setMarcados([]);
    }
  };

  return (
    <Page
      title={str(course?.name) || 'Curso'}
      subtitle={`${students.length} estudiantes · ${lectura ? 'solo lectura' : `su rol: ${rol}`}`}
      actions={
        <>
          {editaAsistencia && !modo ? (
            <>
              <button className="lib-btn" onClick={() => empezar('A')}>
                Pasar inasistencias
              </button>
              <button className="lib-btn" onClick={() => empezar('T')}>
                Registrar atrasos
              </button>
            </>
          ) : null}
          <NuevoBtn opts={{ courseId: id }} />
        </>
      }
    >
      <Status loading={tab === 'paneo' ? courseEventsT.loading : libro.loading} error={(tab === 'paneo' ? courseEventsT.error : null) ?? libro.error} onRetry={() => void (tab === 'paneo' ? courseEventsT.refresh() : libro.refresh())} />
      {tabs.length > 1 ? (
        <SegMas
          label="Secciones del curso"
          tabs={tabs}
          frecuentes={['resumen', 'asistencia', 'acuerdos']}
          grupos={[
            ['Seguimiento', ['paneo', 'entrevistas', 'planes', 'riesgos']],
            ['Trabajo de sala', ['notas', 'plano', 'traspaso']],
            ['Documentos', ['informe-hogar', 'documentos', 'resultados']],
          ]}
          value={tab}
          onChange={setTab}
        />
      ) : null}
      {modo && tab === 'resumen' ? (
        <div className="lib-masivo">
          <strong>{modo === 'T' ? 'Atrasos' : 'Inasistencias'}: marque a los estudiantes</strong>
          <input type="date" value={fecha} max={todayIso()} aria-label="Fecha" onChange={(e) => e.target.value && (setFecha(e.target.value), setMarcados([]))} />
          <span className="grow" />
          <button className="lib-btn" onClick={() => (setModo(''), setMarcados([]))}>
            Cancelar
          </button>
          <button className="lib-primary" disabled={!marcados.length} onClick={() => void guardar()}>
            Guardar ({marcados.length})
          </button>
        </div>
      ) : null}
      {tab === 'resumen' ? (
        <div className="lib-curso-grid">
          <section className="lib-card nopad">
            <table className="lib-t">
              <thead>
                <tr>
                  {modo ? <th aria-label="Marcar" className="chk" /> : null}
                  <th>Estudiante</th>
                  <th title="Anotaciones positivas">A+</th>
                  <th title="Anotaciones negativas">A−</th>
                  <th title="Atrasos">Atr.</th>
                  <th title="Inasistencias">Ina.</th>
                  <th title="Entrevistas">Ent.</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const c = conteos.get(s.id);
                  const n = (v: number | undefined) => (v ? v : '');
                  const marcado = marcados.includes(s.id) || ya(s.id);
                  const toggle = () => !ya(s.id) && setMarcados((l) => (l.includes(s.id) ? l.filter((x) => x !== s.id) : [...l, s.id]));
                  return (
                    <tr key={s.id} className={marcado && modo ? 'marcado' : ''} onClick={modo ? toggle : undefined}>
                      {modo ? (
                        <td className="chk">
                          <input type="checkbox" checked={marcado} disabled={ya(s.id)} onChange={toggle} onClick={(e) => e.stopPropagation()} aria-label={nombreLista(s)} />
                        </td>
                      ) : null}
                      <td className="nom">{modo ? nombreLista(s) : <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>{nombreLista(s)}</a>}</td>
                      <td>{n(c?.pos)}</td>
                      <td>{n(c?.neg)}</td>
                      <td>{n(c?.atr)}</td>
                      <td>{n(c?.ina)}</td>
                      <td>{n(c?.ent)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {students.length === 0 && !libro.loading ? <p className="lib-vacio">Sin estudiantes visibles en este curso.</p> : null}
          </section>
          <section className="lib-card">
            <h2 className="lib-h2">Últimos registros del curso</h2>
            {recientes.length === 0 ? (
              <p className="muted">Sin registros.</p>
            ) : (
              <>
                <div className="reg-lineas dos">
                  {recientes.slice(0, cuantos).map((e) => (
                    <RegistroLinea key={e.id} e={e} ctx={ctx} anio={String(info.activeYear)} conEstudiante />
                  ))}
                </div>
                {recientes.length > cuantos ? (
                  <button className="lib-btn sm" onClick={() => setCuantos(cuantos + 40)}>
                    Mostrar más ({recientes.length - cuantos})
                  </button>
                ) : null}
              </>
            )}
          </section>
        </div>
      ) : null}
      {tab === 'asistencia' ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          <AsistenciaCurso courseId={id} />
        </Suspense>
      ) : null}
      {Extra && course ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          <Extra course={course} students={students} />
        </Suspense>
      ) : null}
      {tab === 'paneo' ? (
        <>
          {can(user, 'libro.course_events') ? (
            adding ? (
              <Card title="Nuevo registro de curso" actions={<button className="ghost" onClick={() => setAdding(false)}>Cerrar</button>}>
                <EventForm scope="course" courseId={id} students={students} staff={core.data.users ?? []} sin={CON_PANTALLA} onSaved={() => setAdding(false)} />
              </Card>
            ) : (
              <div className="row wrap">
                <button onClick={() => setAdding(true)}>Nuevo registro de curso</button>
                {areaParaCrear(user, 'reunion_lineal') ? (
                  <a className="lib-btn" href={`#/libro/reuniones?curso=${encodeURIComponent(id)}`}>
                    Programar reunión
                  </a>
                ) : null}
                {fichas && areaParaCrear(user, 'consejo_evaluacion') && aplicaDecreto(course) ? (
                  <a className="lib-btn" href={`#/libro/consejo?curso=${encodeURIComponent(id)}`}>
                    Iniciar consejo
                  </a>
                ) : null}
                <a className="lib-btn" href={`#/libro/traspaso/curso/${encodeURIComponent(id)}/${info.activeYear}`}>
                  Ir al traspaso
                </a>
              </div>
            )
          ) : null}
          <Timeline scope="course" events={courseEvents} users={users} />
        </>
      ) : null}
      {tab === 'acuerdos' ? <AgreementsList agreements={courseAgreements} label={(a) => (a.scope_type === 'student' ? nombreLista(ctx.students.get(str(a.scope_id))) || 'De un estudiante' : 'Del curso')} /> : null}
      {tab === 'documentos' ? <Evidencias scope="course" scopeId={id} courseId={id} evidences={(libro.data.evidences ?? []).filter((e) => e.scope_type === 'course' && e.scope_id === id)} /> : null}
    </Page>
  );
}

/** El consejo y el cierre del traspaso se escriben en su propia pantalla. */
const CON_PANTALLA = ['consejo_evaluacion', 'cierre_traspaso'];

const PAGINA = 120;

function Estudiantes() {
  const { user, info } = useApp();
  const studentsT = useTables(['students']);
  const core = useTables(['courses']);
  const [q, setQ] = useRecordado('libro/Libro.q', '');
  const deferredQ = useDeferredValue(q);
  const [curso, setCurso] = useRecordado('libro/Libro.curso', '');
  const [n, setN] = useRecordado('libro/Libro.n', PAGINA);
  const courses = useMemo(() => (core.data.courses ?? []).filter((c) => inScope(user.courses, c.id) && c.status !== 'inactivo').sort(ordenCurso), [core.data.courses, user.courses]);
  const names = useMemo(() => new Map(courses.map((c) => [c.id, str(c.name)])), [courses]);
  // Quien no está en la nómina diaria no tiene curso vigente: solo lo consulta quien tiene acceso a todo el colegio.
  const [fuera, setFuera] = useRecordado('libro/Libro.fuera', false);
  const todos = user.courses.includes('*');
  const all = useMemo(() => (studentsT.data.students ?? []).filter((s) => s.status !== 'prematricula' && enNomina(s, info.activeYear) !== fuera && inScope(user.courses, str(s.course_id))), [studentsT.data.students, fuera, user.courses, info.activeYear]);
  // Sin buscar ni elegir curso no se lista a nadie, salvo el curso de la jefatura de quien mira.
  const jefatura = useMemo(() => jefaturasDe(courses, user), [courses, user]);
  const busca = !!deferredQ.trim() || !!curso || fuera;
  const list = useMemo(() => {
    const propios = new Set(jefatura.map((c) => c.id));
    return all.filter((s) => (busca ? (!curso || s.course_id === curso) && coincideEstudiante(s, deferredQ) : propios.has(str(s.course_id)))).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
  }, [all, curso, deferredQ, busca, jefatura]);
  return (
    <Page title="Estudiantes" subtitle={fuera ? `${all.length} fuera de las listas de curso` : `${all.length} en la matrícula`}>
      <Status loading={studentsT.loading} error={studentsT.error} onRetry={() => void studentsT.refresh()} />
      <section className="lib-card">
        <div className="lib-filtros">
          <div className="lib-buscar">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder={can(user, 'libro.edit_fichas') ? 'Nombre o RUN' : 'Nombre'} aria-label="Buscar estudiante" value={q} onChange={(e) => (setQ(e.target.value), setN(PAGINA))} />
          </div>
          <select aria-label="Curso" value={curso} onChange={(e) => (setCurso(e.target.value), setN(PAGINA))}>
            <option value="">Todos los cursos</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {str(c.name)}
              </option>
            ))}
          </select>
          {todos ? (
            <label className="lib-check">
              <input type="checkbox" checked={fuera} onChange={(e) => (setFuera(e.target.checked), setCurso(''), setN(PAGINA))} /> Egresados y retirados
            </label>
          ) : null}
          {busca ? <span className="muted small">{list.length} {list.length === 1 ? 'resultado' : 'resultados'}</span> : null}
        </div>
        {!busca && jefatura.length ? <h2 className="lib-h2">Mi jefatura · {jefatura.map((c) => str(c.name)).join(' y ')}</h2> : null}
        <ul className="lib-est-lista">
          {list.slice(0, n).map((s) => (
            <li key={s.id}>
              <a href={`#/estudiantes/${encodeURIComponent(s.id)}`}>
                <UserIcon size={16} aria-hidden="true" className="muted" />
                <span className="nom">{nombreLista(s)}</span>
                <span className="lib-pill">{fuera ? fueraDeNomina(s, info.activeYear) : (names.get(str(s.course_id)) ?? '')}</span>
                <ChevronRight size={16} aria-hidden="true" className="muted" />
              </a>
            </li>
          ))}
        </ul>
        {list.length === 0 && !studentsT.loading ? <p className="lib-vacio">{busca ? 'Sin resultados.' : jefatura.length ? 'Su curso todavía no tiene estudiantes.' : 'Escriba un nombre o elija un curso.'}</p> : null}
        {list.length > n ? (
          <button className="lib-btn" onClick={() => setN(n + PAGINA)}>
            Mostrar más
          </button>
        ) : null}
      </section>
    </Page>
  );
}

const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Pestañas que se unieron a otra: los enlaces guardados siguen abriendo. */
const ANTIGUAS: Record<string, string> = { entrevistas: 'registros', tramites: 'documentos' };

function Estudiante({ id }: { id: string }) {
  const { user, info, queue, lectura } = useApp();
  const tables = visibleTables(user);
  const [ver, setTab] = useParametro('ver', 'resumen');
  const tab = ['resumen', 'registros', 'apoyos', 'documentos', 'asistencia', 'notas', 'ficha', 'historial', ...PESTANAS_ESTUDIANTE.map((p) => p.id)].includes(ver) ? ver : (ANTIGUAS[ver] ?? 'resumen');
  const baseTables = useMemo(() => tables.filter((t) => BASE_LIBRO_SET.has(t)), [tables.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const core = useTables(['courses', 'users']);
  const studentsT = useTables(['students']);
  const libro = useTables(baseTables, { enabled: baseTables.length > 0 });
  const gradesT = useTables(['grades'], { enabled: tab === 'notas' && tables.includes('grades') });
  const plansT = useTables(['plans'], { enabled: tab === 'apoyos' && tables.includes('plans') });
  const [filtro, setFiltro] = useState<'todos' | TipoId>(ver === 'entrevistas' ? 'entrevista' : 'todos');
  const [verAnulados, setVerAnulados] = useState(false);
  const [agendar, setAgendar] = useState(false);
  const s = useMemo(() => byId(studentsT.data.students ?? []).get(id), [studentsT.data.students, id]);
  const users = useMemo(() => byId(core.data.users ?? []), [core.data.users]);
  const coursesMap = useMemo(() => byId(core.data.courses ?? []), [core.data.courses]);
  const course = coursesMap.get(str(s?.course_id));
  const quick = !tables.includes('agreements');
  const fichas = can(user, 'libro.view_fichas');
  const studentAgreements = useMemo(() => (libro.data.agreements ?? []).filter((r) => r.student_id === id || (r.scope_type === 'student' && r.scope_id === id)), [libro.data.agreements, id]);
  const studentGrades = useMemo(() => (gradesT.data.grades ?? []).filter((r) => r.student_id === id || (r.scope_type === 'student' && r.scope_id === id)), [gradesT.data.grades, id]);
  const studentPlans = useMemo(() => (plansT.data.plans ?? []).filter((r) => r.student_id === id || (r.scope_type === 'student' && r.scope_id === id)), [plansT.data.plans, id]);
  const ctx = useCardCtx(studentAgreements, libro.data.evidences);
  const eventos = useMemo(
    () =>
      (libro.data.student_events ?? [])
        .filter((r) => (r.student_id === id || (r.scope_type === 'student' && r.scope_id === id)) && !esTramite(r))
        .sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev),
    [libro.data.student_events, id],
  );
  const vigentes = useMemo(() => eventos.filter((e) => !anulado(e)), [eventos]);
  // «Entrevistas» va siempre: ahí también se registran y se imprimen.
  const tiposPresentes = useMemo(() => [...new Set([...(fichas ? (['entrevista'] as TipoId[]) : []), ...vigentes.map((e) => tipoDeEvento(e)).filter((t): t is TipoId => !!t)])], [vigentes, fichas]);
  const listaRegistros = useMemo(() => (verAnulados ? eventos : vigentes).filter((e) => filtro === 'todos' || tipoDeEvento(e) === filtro), [verAnulados, eventos, vigentes, filtro]);
  // Una sola pasada para conteo y tono (evita O(K×N) al renderizar resumen).
  const conteo = useMemo(() => {
    const m = new Map<string, { k: number; tono: string }>();
    for (const e of vigentes) {
      const et = etiquetaEvento(e);
      const cur = m.get(et.label);
      if (cur) cur.k++;
      else m.set(et.label, { k: 1, tono: et.tono });
    }
    return [...m.entries()].sort((a, b) => b[1].k - a[1].k);
  }, [vigentes]);
  const abiertos = useMemo(
    () => studentAgreements.filter((a) => isOpen(a) && a.kind !== 'entrevista').sort((a, b) => (str(a.due_date) || '9999').localeCompare(str(b.due_date) || '9999')),
    [studentAgreements],
  );
  const eventoDe = useMemo(() => byId(eventos), [eventos]);
  const pieEvents = useMemo(() => vigentes.filter((e) => e.area === 'pie'), [vigentes]);

  const tabs = [
    { id: 'resumen', label: 'Resumen' },
    { id: 'registros', label: `Registros (${vigentes.length})` },
    ...(!quick ? [{ id: 'apoyos', label: 'Apoyos' }] : []),
    { id: 'documentos', label: fichas ? 'Documentos y trámites' : 'Documentos' },
    ...(!quick
      ? [
          { id: 'asistencia', label: 'Asistencia' },
          { id: 'notas', label: esPrebasica(course) ? 'Informe al hogar' : 'Notas' },
          { id: 'ficha', label: 'Ficha' },
        ]
      : []),
    ...(!quick && (info.archivedYears ?? []).length ? [{ id: 'historial', label: 'Años anteriores' }] : []),
    ...PESTANAS_ESTUDIANTE.filter((p) => p.visible(user, info.activeYear)).map(({ id: t, label }) => ({ id: t, label })),
  ];
  const Extra = PESTANAS_ESTUDIANTE.find((p) => p.id === tab && p.visible(user, info.activeYear))?.Component;

  if (!s && !studentsT.loading) return <Page title="Estudiante">{<Empty>No se encontró el estudiante o no está en sus cursos.</Empty>}</Page>;
  const flags = obj(s?.flags);
  const titular = obj(obj(s?.contacto).titular);
  const correo = str(titular.email) || str(titular.correo);
  const telefono = str(titular.telefono);
  const ultimo = vigentes[0];

  const acuerdosAbiertos = (
    <>
      <h2 className="lib-h2">Acuerdos abiertos ({abiertos.length})</h2>
      {abiertos.length === 0 ? <p className="muted">Sin acuerdos abiertos.</p> : null}
      <ul className="lib-acuerdos">
        {abiertos.map((a) => {
          const ev = eventoDe.get(str(a.event_id));
          return (
            <li key={a.id}>
              <button
                type="button"
                className="reg-check-btn"
                disabled={!can(user, 'libro.create_events')}
                aria-label="Marcar como cumplido"
                title="Marcar como cumplido"
                onClick={() => void queue([opAcuerdo(a, 'cumplido', user.id, Date.now())], { okText: 'Acuerdo cumplido.' })}
              >
                <Circle size={18} aria-hidden="true" />
              </button>
              <span>
                {str(a.text)}
                <small className="muted">{[ev ? `${etiquetaEvento(ev).label} del ${fechaCorta(ev.date)}` : '', a.due_date ? `plazo ${fechaCorta(a.due_date)}` : ''].filter(Boolean).join(' · ')}</small>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );

  return (
    <Page
      title={nombreLista(s)}
      subtitle={[str(course?.name) || (s ? fueraDeNomina(s, info.activeYear) : ''), s?.rut ? `RUN ${str(s.rut)}` : '', lectura ? 'solo lectura' : ''].filter(Boolean).join(' · ')}
      actions={
        <>
          {!quick && can(user, 'libro.create_events') ? (
            <button className="lib-btn" onClick={() => setAgendar(true)}>
              Agendar entrevista
            </button>
          ) : null}
          {can(user, 'libro.reports') ? (
            <a className="lib-btn" href={`#/libro/informes/ficha/estudiante/${id}`}>
              Imprimir ficha
            </a>
          ) : null}
          <NuevoBtn opts={{ studentIds: [id] }} />
        </>
      }
    >
      <Status
        loading={tab === 'notas' ? gradesT.loading : tab === 'apoyos' ? plansT.loading : libro.loading}
        error={(tab === 'notas' ? gradesT.error : tab === 'apoyos' ? plansT.error : null) ?? libro.error}
        onRetry={() => void (tab === 'notas' ? gradesT.refresh() : tab === 'apoyos' ? plansT.refresh() : libro.refresh())}
      />
      {agendar ? (
        <Suspense fallback={null}>
          <AgendarEntrevista studentId={id} onClose={() => setAgendar(false)} />
        </Suspense>
      ) : null}
      {can(user, 'libro.view_fichas') ? (
        <Suspense fallback={null}>
          <AvisoSalud studentId={id} />
        </Suspense>
      ) : null}
      <SegMas
        label="Secciones de la ficha"
        tabs={tabs}
        frecuentes={['resumen', 'registros', 'asistencia', 'notas']}
        grupos={[
          ['Seguimiento', ['apoyos', 'reuniones', 'resultados']],
          ['Datos y documentos', ['ficha', 'documentos', 'historial']],
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'resumen' ? (
        <div className="lib-grid2">
          <section className="lib-card">
            {!quick ? (
              <>
                <h2 className="lib-h2">Contacto del apoderado</h2>
                <dl className="lib-dl">
                  {str(titular.nombre) ? (
                    <>
                      <dt>Nombre</dt>
                      <dd>{str(titular.nombre)}</dd>
                    </>
                  ) : null}
                  <dt>Correo</dt>
                  <dd>{correo ? <a href={`mailto:${correo}`}>{correo}</a> : '—'}</dd>
                  <dt>Teléfono</dt>
                  <dd>{telefono ? <a href={`tel:${telefono.replace(/\s+/g, '')}`}>{telefono}</a> : '—'}</dd>
                </dl>
              </>
            ) : null}
            <h2 className="lib-h2">Registros del año</h2>
            {conteo.length === 0 ? (
              <p className="muted">Sin registros este año.</p>
            ) : (
              <div className="lib-conteo">
                {conteo.map(([label, { k, tono }]) => (
                  <span key={label}>
                    <span className={`reg-tag ${tono}`}>{label}</span> <strong>{k}</strong>
                  </span>
                ))}
              </div>
            )}
          </section>
          <section className="lib-card">
            {!quick ? (
              <>
                {acuerdosAbiertos}
              </>
            ) : null}
            <h2 className="lib-h2">Último registro</h2>
            {ultimo ? <RegistroCard e={ultimo} ctx={ctx} /> : <p className="muted">Sin registros.</p>}
          </section>
        </div>
      ) : null}

      {tab === 'registros' ? (
        <section className="lib-historial">
          <div>
          <div className="lib-filtros">
            <Pildoras
              label="Filtrar registros"
              opciones={[{ id: 'todos', label: 'Todos' }, ...tiposPresentes.map((t) => ({ id: t, label: TIPO[t].grupo === 'Entrevistas' ? 'Entrevistas' : TIPO[t].label }))]}
              value={filtro}
              onChange={(v) => setFiltro(v as 'todos' | TipoId)}
            />
            <label className="lib-check">
              <input type="checkbox" checked={verAnulados} onChange={(e) => setVerAnulados(e.target.checked)} /> Ver anulados
            </label>
          </div>
          {filtro === 'entrevista' && fichas ? (
            <div className="lib-filtros">
              {can(user, 'libro.create_events') ? (
                <a className="lib-btn" href={`#/libro/entrevistas/registrar/${encodeURIComponent(id)}`}>
                  Registrar entrevista
                </a>
              ) : null}
              <a className="lib-btn" href={`#/libro/entrevistas/historial/${encodeURIComponent(id)}`}>
                Imprimir historial
              </a>
              <a className="lib-btn" href={`#/libro/entrevistas/ficha-en-blanco/${encodeURIComponent(id)}`}>
                Ficha en blanco
              </a>
            </div>
          ) : null}
          {listaRegistros.length === 0 ? <p className="lib-vacio">Sin registros.</p> : null}
          <div className="reg-lineas">
            {listaRegistros.map((e) => (
              <RegistroLinea key={e.id} e={e} ctx={ctx} anio={String(info.activeYear)} />
            ))}
          </div>
          </div>
          {quick ? null : <aside>{acuerdosAbiertos}</aside>}
        </section>
      ) : null}

      {tab === 'apoyos' ? (
        <>
          <div className="lib-grid2">
            <section className="lib-card">
              <h2 className="lib-h2">Programa de Integración (PIE)</h2>
              <p className="muted">{flags.pie ? 'Estudiante del Programa de Integración Escolar.' : 'Sin información PIE en la ficha.'}</p>
              <h2 className="lib-h2">Salud</h2>
              <p className="muted">{str(obj(s?.salud).resumen) || 'Sin información de salud en la ficha.'}</p>
              {flags.riesgo_repitencia ? (
                <>
                  <h2 className="lib-h2">Riesgo de repitencia</h2>
                  <p className="muted">Marcado en la ficha.</p>
                </>
              ) : null}
            </section>
            <section className="lib-card">
              <h2 className="lib-h2">Intervenciones PIE ({pieEvents.length})</h2>
              {pieEvents.length === 0 ? (
                <p className="muted">Sin intervenciones registradas.</p>
              ) : (
                <div className="reg-lista">
                  {pieEvents.map((e) => (
                    <RegistroCard key={e.id} e={e} ctx={ctx} />
                  ))}
                </div>
              )}
            </section>
          </div>
          <section className="lib-card">
            <h2 className="lib-h2">Planes de apoyo</h2>
            <Suspense fallback={<p className="muted">Cargando…</p>}>
              <Planes studentId={id} courseId={str(s?.course_id)} plans={studentPlans} />
            </Suspense>
          </section>
        </>
      ) : null}

      {tab === 'documentos' ? (
        <>
        <section className="lib-card">
          <div className="lib-docs-head">
            <FileText size={22} aria-hidden="true" className="muted" />
            <span className="muted small">Respaldos, certificados y documentos del estudiante.</span>
          </div>
          <Suspense fallback={<p className="muted">Cargando…</p>}>
            <Documentos studentId={id} courseId={str(s?.course_id)} evidences={libro.data.evidences ?? []} />
          </Suspense>
        </section>
        {fichas && s ? (
          <Suspense fallback={null}>
            <Tramites student={s} />
          </Suspense>
        ) : null}
        </>
      ) : null}
      {tab === 'asistencia' && s ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          <AsistenciaEstudiante student={s} />
        </Suspense>
      ) : null}
      {tab === 'notas' && s && esPrebasica(course) ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          <InformeEstudiante student={s} />
        </Suspense>
      ) : tab === 'notas' ? (
        <Notas grades={studentGrades} />
      ) : null}
      {tab === 'historial' && s ? <Historial s={s} users={users} courses={coursesMap} /> : null}
      {tab === 'ficha' && s ? (
        <>
          <FichaMatricula s={s} courses={coursesMap} />
          {fichas ? (
            <section className="lib-card">
              <h2 className="lib-h2">Autorizados a retirar</h2>
              <Suspense fallback={<p className="muted">Cargando…</p>}>
                <Autorizados student={s} />
              </Suspense>
            </section>
          ) : null}
        </>
      ) : null}
      {Extra && s ? (
        <Suspense fallback={<p className="muted">Cargando…</p>}>
          <Extra student={s} />
        </Suspense>
      ) : null}
    </Page>
  );
}

/** Lo registra UTP a pedido de la familia o del estudiante. Los documentos oficiales siguen con el nombre legal. */
function NombreSocial({ s, onClose }: { s: Rec; onClose: () => void }) {
  const { commit } = useApp();
  const [v, setV] = useState(str(s.nombre_social));
  return (
    <Modal title="Nombre social" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          commit([{ table: 'students', op: 'upsert', id: s.id, expectedRev: s.rev, data: { ...ownFields(s), nombre_social: v.trim() } }], 'Nombre social guardado.');
          onClose();
        }}
      >
        <TextInput label="Nombre con que se le llama (sin apellidos)" value={v} onChange={(x) => setV(x.slice(0, 80))} />
        <p className="muted small">Se verá en las listas, el libro y los registros. Certificados, actas y nóminas oficiales siguen con el nombre legal. Déjelo vacío para volver al nombre legal.</p>
        <div className="row end">
          <button type="submit">Guardar</button>
        </div>
      </form>
    </Modal>
  );
}

function FichaMatricula({ s, courses }: { s: Rec; courses: Map<string, Rec> }) {
  const { user } = useApp();
  const [social, setSocial] = useState(false);
  const titular = obj(obj(s.contacto).titular);
  const row = (label: string, value: ReactNode) => (
    <div>
      <dt>{label}</dt>
      <dd>{value || '—'}</dd>
    </div>
  );
  return (
    <dl className="details card">
      {row('Nombre', nombreLegal(s))}
      {str(s.nombre_social).trim() || can(user, 'libro.edit_fichas')
        ? row(
            'Nombre social',
            <>
              {str(s.nombre_social).trim() || '—'}{' '}
              {can(user, 'libro.edit_fichas') ? (
                <button type="button" className="link" onClick={() => setSocial(true)}>
                  {str(s.nombre_social).trim() ? 'Cambiar' : 'Registrar'}
                </button>
              ) : null}
              {social ? <NombreSocial s={s} onClose={() => setSocial(false)} /> : null}
            </>,
          )
        : null}
      {row('Fecha de nacimiento', formatDate(s.fecha_nacimiento))}
      {s.rut ? row('RUN', str(s.rut)) : null}
      {row('Apoderado(a)', str(titular.nombre))}
      {s.direccion ? row('Dirección', `${str(s.direccion)} ${str(s.comuna)}`.trim()) : null}
      {row('Historial de cursos', historialDe(s, courses).map((h) => `${h.anio} ${h.curso} (${h.situacion})`).join(' · '))}
    </dl>
  );
}
