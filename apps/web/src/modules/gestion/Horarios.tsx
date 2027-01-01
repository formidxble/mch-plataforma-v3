/**
 * Horarios (Actividades → Organización académica): vistas Por curso, Por docente, PIE, Asistentes y Sábana, con la
 * semana elegida y los bloques sin docente achurados. Se consulta; «Editar» activa los cambios al horario base.
 */
import { Pencil, Printer } from 'lucide-react';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { yearOf } from '../../lib/anios';
import { eventCourses } from '../../lib/choques';
import { BLOQUES, type CoverageData, coverLabel, suspensionFor } from '../../lib/cobertura';
import { addDays, isoWeekday, mondayOf, todayIso } from '../../lib/dates';
import {
  type Absent,
  absentBlocks,
  blockKind,
  cellsOf,
  cicloOf,
  ciclosOf,
  claseBloque,
  contractHours,
  courseJornada,
  courseSuspensions,
  DIAS,
  dayNum,
  filasDePersona,
  firmaBloque,
  hoursOf,
  isElectiveMark,
  LEYENDA_HORARIO,
  ownFields,
  personalDe,
  rowsFor,
  slotsOf,
  sortCourses,
  swapPlan,
  tramosDelDia,
  unido,
  weekLabel,
  weekOf,
  weekRange,
  type Tramo,
  type VistaPersonal,
} from '../../lib/horarios';
import { can } from '../../lib/nav';
import { claseCursos } from '../../lib/secciones';
import { shortName } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { useSelectedDay } from '../../lib/vista';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Pestanas } from '../../ui/elegir';
import { NavFecha } from '../../ui/Fecha';
import { usePrintSheets } from '../../ui/hojas';
import { Status } from '../../ui/kit';
import { PrintDoc } from '../../ui/PrintDoc';
import { BlockEditor, BlockInfo, type BlockDefaults } from './BlockEditor';
import { GrillaHorario } from './GrillaHorario';
import { PHead, Pill } from './PHead';
import './horarios.css';

type Tab = 'curso' | VistaPersonal | 'sabana';
const TABS: { id: Tab; label: string }[] = [
  { id: 'curso', label: 'Por curso' },
  { id: 'docente', label: 'Por docente' },
  { id: 'pie', label: 'PIE' },
  { id: 'asistente', label: 'Asistentes' },
  { id: 'sabana', label: 'Sábana' },
];
type Jornada = 'M' | 'T';
/** Una hoja carta: el horario base de un curso o de una persona, o la sábana de un día y jornada. */
type Hoja = { curso: Rec } | { persona: Rec } | { dia: number; jor: Jornada };

function readView<T extends string>(key: string, fallback: T): T {
  try {
    return (sessionStorage.getItem(key) as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
function useView<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => readView(key, fallback));
  return [
    v,
    (x: T) => {
      setV(x);
      try {
        sessionStorage.setItem(key, x);
      } catch {
        /* sin sessionStorage */
      }
    },
  ];
}

const TABLES = ['schedule_blocks', 'absences', 'class_suspensions', 'school_weeks', 'calendar_events', 'weekly_matrix', 'space_bookings'];
const esDelCurso = (b: Rec) => b.type === 'clase' || b.type === 'codocencia';

export function Horarios() {
  const { user, sync, queue, toast } = useApp();
  const core = useTables(['users', 'courses', 'spaces']);
  const [date, setDate] = useSelectedDay();
  const days = weekOf(date);
  const g = useBooks(TABLES, days);
  const [tab, setTab] = useView<Tab>('mch:hor-tab', 'curso');
  const [courseId, setCourseId] = useView<string>('mch:hor-curso', '');
  const [docente, setDocente] = useView<string>('mch:hor-func', '');
  const [pie, setPie] = useView<string>('mch:hor-pie', '');
  const [asistente, setAsistente] = useView<string>('mch:hor-asis', '');
  const [dayIdx, setDayIdx] = useState(() => Math.min(isoWeekday(date), 5));
  const [jor, setJor] = useView<Jornada>('mch:hor-sab-j', 'M');
  const [editar, setEditar] = useState(false);
  const data: CoverageData = useMemo(
    () => ({
      users: core.data.users ?? [],
      blocks: g.data.schedule_blocks ?? [],
      courses: core.data.courses ?? [],
      absences: g.data.absences ?? [],
      suspensions: g.data.class_suspensions ?? [],
      matrix: g.data.weekly_matrix ?? [],
      bookings: g.data.space_bookings ?? [],
    }),
    [core.data, g.data],
  );
  const weekKey = days.join();
  const absent = useMemo(() => weekKey.split(',').map((d) => absentBlocks(data, d)), [data, weekKey]);
  const users = useMemo(() => byId(data.users), [data.users]);
  const nameOf = useCallback((id: string) => shortName(users.get(id)), [users]);
  const canEdit = can(user, 'core.gestion_edit');
  // El horario se repite todas las semanas del año: se edita en el libro activo y solo desde una semana completa suya.
  const gestion = canEdit && days.every((d) => yearOf(d) === g.active);
  const mixed = yearOf(days[0]!) !== yearOf(days[4]!);
  const anio = days[0]!.slice(0, 4);
  const base = mixed ? g.book('schedule_blocks', yearOf(days[0]!)) : data.blocks;
  const [editor, setEditor] = useState<{ record: Rec | null; defaults?: BlockDefaults } | null>(null);
  const editing: Editing = {
    editable: gestion && editar,
    open: (b) => setEditor({ record: b }),
    add: (defaults) => setEditor({ record: null, defaults }),
    move: (from0, from, to) => {
      const plan = swapPlan(from0, from, to);
      if (plan.error) return toast(plan.error, 'error');
      if (!plan.moves.length) return;
      const ops = plan.moves.map((m) => {
        const latest = sync.get('schedule_blocks', m.block.id) ?? m.block;
        return {
          table: 'schedule_blocks',
          op: 'upsert' as const,
          id: m.block.id,
          expectedRev: latest.rev,
          data: { ...ownFields(latest), day: m.day, start: m.start, end: m.end },
        };
      });
      void queue(ops, { okText: plan.swapped ? 'Bloques intercambiados.' : 'Bloque movido.' });
    },
  };
  const courses = sortCourses(data.courses);
  const course = courses.find((c) => c.id === courseId) ?? courses[0];
  const personal = tab === 'docente' || tab === 'pie' || tab === 'asistente' ? tab : null;
  const grupos = useMemo(() => (personal ? personalDe(data.users, personal) : []), [data.users, personal]);
  const conHorario = useMemo(() => new Set(base.map((b) => str(b.user_id))), [base]);
  const personas = grupos.flatMap((x) => x.users);
  const uid = personal === 'pie' ? pie : personal === 'asistente' ? asistente : docente;
  const setUid = personal === 'pie' ? setPie : personal === 'asistente' ? setAsistente : setDocente;
  const persona = personas.find((u) => u.id === uid) ?? personas.find((u) => conHorario.has(u.id)) ?? personas[0];
  /** Entre qué bloques se intercambia: los de la persona en su vista; los del curso en las demás. */
  const baseDe = (b: Rec) => (personal || !str(b.course_id) ? data.blocks.filter((x) => str(x.user_id) === str(b.user_id)) : data.blocks.filter((x) => x.course_id === b.course_id && esDelCurso(x)));
  const sub = weekLabel(g.data.school_weeks ?? [], days[0]!);
  const spaces = byId(core.data.spaces ?? []);

  // ---------- hojas ----------
  const hoja = (h: Hoja) => {
    if ('dia' in h)
      return (
        <PrintDoc title={`Sábana · ${DIAS[h.dia]} ${dayMonth(days[h.dia - 1]!)}`} subtitle={h.jor === 'M' ? 'Jornada mañana' : 'Jornada tarde'}>
          <TablaSabana data={data} day={days[h.dia - 1]!} dayIdx={h.dia} jor={h.jor} abs={absent[h.dia - 1]} nameOf={nameOf} soloConClases />
        </PrintDoc>
      );
    const c = 'curso' in h ? h.curso : null;
    const u = 'persona' in h ? h.persona : null;
    return (
      <PrintDoc title={`Horario · ${c ? str(c.name) || c.id : shortName(u!)}`} subtitle={`Horario base ${anio}${c ? '' : ` · ${detalleDe(u!, data.courses)}`}`} right={c ? `Prof. jefe: ${nameOf(str(c.profesor_jefe_id)) || '—'}` : ''} landscape>
        {c ? <GrillaCurso course={c} blocks={base} courses={data.courses} nameOf={nameOf} /> : <GrillaPersona blocks={base.filter((b) => b.user_id === u!.id)} courses={data.courses} nameOf={nameOf} />}
        {c ? null : <Leyenda />}
      </PrintDoc>
    );
  };
  const [hojas, imprimir] = usePrintSheets<Hoja>(hoja);
  const todas = (): Hoja[] => {
    if (tab === 'sabana') {
      const jornadas = (['M', 'T'] as const).filter((j) => data.blocks.some((b) => b.type === 'clase' && b.course_id && slotsOf(b.start, b.end).some((x) => x.startsWith(j))));
      return [1, 2, 3, 4, 5].flatMap((dia) => jornadas.map((j) => ({ dia, jor: j })));
    }
    if (tab === 'curso') return courses.filter((c) => base.some((b) => b.course_id === c.id && esDelCurso(b))).map((c) => ({ curso: c }));
    return personas.filter((u) => conHorario.has(u.id)).map((u) => ({ persona: u }));
  };
  const actual: Hoja | null = tab === 'sabana' ? { dia: dayIdx, jor } : tab === 'curso' ? (course ? { curso: course } : null) : persona ? { persona } : null;
  const queSon = { curso: 'los cursos', docente: 'los docentes', pie: 'el equipo PIE', asistente: 'los asistentes', sabana: 'los días y jornadas de la semana' }[tab];

  return (
    <section className="page org hor">
      <PHead
        title="Horarios"
        sub={[`Horario base del año ${anio}`, sub].filter(Boolean).join(' · ')}
        tiempo={<NavFecha date={date} onChange={setDate} prev={{ label: 'Semana anterior', date: addDays(date, -7) }} next={{ label: 'Semana siguiente', date: addDays(date, 7) }} hoy={todayIso()} esHoy={mondayOf(date) === mondayOf(todayIso())}>{weekRange(days)}</NavFecha>}
        actions={
          <>
            {canEdit ? (
              <button type="button" className="btn" aria-pressed={editing.editable} disabled={!gestion || !g.ready} title={gestion ? 'Mover, crear y cambiar bloques' : `El horario base se edita desde una semana completa de ${g.active}`} onClick={() => setEditar((x) => !x)}>
                <Pencil size={15} aria-hidden="true" /> Editar
              </button>
            ) : null}
            <button type="button" className="btn" disabled={!g.ready || !actual} onClick={() => actual && imprimir([actual])}>
              <Printer size={15} aria-hidden="true" /> Imprimir
            </button>
            <button
              type="button"
              className="btn"
              disabled={!g.ready}
              title={`Una hoja por cada uno: ${queSon}`}
              onClick={() => {
                const l = todas();
                if (l.length) imprimir(l);
                else toast('No hay horarios cargados para imprimir.', 'error');
              }}
            >
              <Printer size={15} aria-hidden="true" /> Imprimir todos
            </button>
          </>
        }
      />
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      {canEdit && mixed && !gestion ? (
        <p className="muted sm">
          Esta semana cruza de año: cada día muestra el horario de su año. Para editar el de {g.active}, elige una semana completa de {g.active}.
        </p>
      ) : null}
      <Pestanas label="Vista" value={tab} onChange={setTab} opciones={TABS} />
      {editing.editable && tab !== 'sabana' ? <p className="muted sm hor-ayuda">Arrastra una asignatura sobre otra para intercambiar los bloques, o tócala y usa «Mover a». Los cambios rigen todo el año.</p> : null}
      {tab === 'curso' && g.ready ? <PorCurso data={data} days={days} absent={absent} nameOf={nameOf} spaces={spaces} events={g.data.calendar_events ?? []} editing={editing} course={course} setCourseId={setCourseId} /> : null}
      {personal && g.ready ? (
        <PorPersona persona={persona} grupos={grupos} conHorario={conHorario} setUid={setUid} vista={personal} hoursFrom={base} data={data} days={days} absent={absent} nameOf={nameOf} editing={editing} />
      ) : null}
      {tab === 'sabana' && g.ready ? (
        <Sabana
          data={data}
          days={days}
          dayIdx={dayIdx}
          setDayIdx={setDayIdx}
          jor={jor}
          setJor={setJor}
          absent={absent}
          nameOf={nameOf}
          events={g.data.calendar_events ?? []}
          unir={!editing.editable}
          onCourse={(id) => {
            setCourseId(id);
            setTab('curso');
          }}
          onOpenBlock={editing.open}
        />
      ) : null}
      {editor && editing.editable ? (
        <BlockEditor
          record={editor.record}
          defaults={editor.defaults}
          users={data.users}
          courses={data.courses}
          spaces={core.data.spaces ?? []}
          blocks={data.blocks}
          matrix={data.matrix}
          absences={data.absences}
          days={days}
          year={g.active}
          moveBase={editor.record ? baseDe(editor.record) : undefined}
          onMove={editing.move}
          onClose={() => setEditor(null)}
        />
      ) : null}
      {editor?.record && !editing.editable ? <BlockInfo record={editor.record} users={data.users} courses={data.courses} spaces={core.data.spaces ?? []} onClose={() => setEditor(null)} /> : null}
      {hojas}
    </section>
  );
}

interface GridProps {
  days: string[];
  absent: Map<string, Absent>[];
  nameOf: (id: string) => string;
}

/** Con reemplazo va en verde y sin reemplazo en rojo, igual que en la Sábana. */
const absentCls = (x: Absent, nameOf: (id: string) => string) => (coverLabel(x.cover, nameOf) ? 'aus cub' : 'aus');
/** Una clase cubierta no se une con la que queda sin cubrir. */
const firmaCon = (b: Rec, x: Absent | undefined, nameOf: (id: string) => string) => `${firmaBloque(b)}|${x ? `aus:${coverLabel(x.cover, nameOf)}` : ''}`;

/** Marca de ausencia: «Ausente · sin cubrir» o «↪ quien cubre». */
function AbsentMark({ x, nameOf }: { x: Absent; nameOf: (id: string) => string }) {
  const who = coverLabel(x.cover, nameOf);
  return <em>{who ? `↪ ${who}` : 'Ausente · sin cubrir'}</em>;
}

/** Bloque de la grilla: botón que abre su ficha y, si se puede editar, se arrastra desde su celda. */
function BlockBtn({ b, cell, cls, title, editable, onOpen, children }: { b: Rec; cell: string; cls: string; title: string; editable: boolean; onOpen: ((b: Rec) => void) | undefined; children: ReactNode }) {
  return (
    <button
      type="button"
      className={cls}
      title={title}
      draggable={editable}
      onDragStart={
        editable
          ? (e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', cell);
            }
          : undefined
      }
      onClick={() => onOpen?.(b)}
    >
      {children}
    </button>
  );
}

/** Edición compartida por las vistas del curso y de la persona. */
interface Editing {
  editable: boolean;
  open: (b: Rec) => void;
  add: (defaults: BlockDefaults) => void;
  move: (base: Rec[], from: string, to: string) => void;
}

/** Lo que solo tiene la pantalla: fechas, ausencias y edición. Sin esto es el horario base, como se imprime. */
interface EnPantalla {
  days?: string[];
  absent?: Map<string, Absent>[];
  editing?: Editing;
}

const cabeceraDe = (days: string[] | undefined) =>
  days
    ? (dia: number) => (
        <>
          <b>{DIAS[dia]}</b>
          <span>{dayMonth(days[dia - 1]!)}</span>
        </>
      )
    : undefined;
const hoyEn = (days: string[] | undefined) => {
  const i = days?.indexOf(todayIso()) ?? -1;
  return i >= 0 ? i + 1 : undefined;
};
const horas = (b: Rec) => `${str(b.start)}–${str(b.end)}`;

/** «PIE · Pamela», con las horas cuando acompaña solo una parte de la clase. */
function parteDe(b: Rec, t: Tramo, cells: Map<string, Rec[]>, rows: { code: string }[], dia: number): string {
  const codes = rows.slice(t.fila, t.fila + t.alto).map((r) => r.code);
  const suyas = codes.filter((c) => cells.get(`${c}|${dia}`)?.some((x) => x.user_id === b.user_id && x.type === b.type));
  return suyas.length < codes.length ? ` (${suyas.join(', ')})` : '';
}

function GrillaCurso({ course, blocks: todos, courses, nameOf, days, absent, editing }: EnPantalla & { course: Rec; blocks: Rec[]; courses: Rec[]; nameOf: (id: string) => string }) {
  const blocks = todos.filter((b) => b.course_id === course.id && esDelCurso(b));
  const rows = rowsFor(
    blocks.filter((b) => b.type === 'clase').flatMap((b) => slotsOf(b.start, b.end)),
    courseJornada(course),
  );
  const cells = cellsOf(blocks);
  const cursos = byId(courses);
  const editable = !!editing?.editable;
  const ausencia = (b: Rec, dia: number) => absent?.[dia - 1]?.get(b.id);
  return (
    <GrillaHorario
      rows={rows}
      cells={cells}
      cabecera={cabeceraDe(days)}
      hoy={hoyEn(days)}
      firma={(b, dia) => firmaCon(b, ausencia(b, dia), nameOf)}
      esExtra={(b) => b.type !== 'clase'}
      edit={
        editable
          ? {
              onMove: (from, to) => editing!.move(blocks, from, to),
              onAdd: (code, day) => {
                const slot = BLOQUES.find((x) => x.code === code)!;
                editing!.add({ day, start: slot.start, end: slot.end, course_id: course.id, space_id: str(course.sala_id) });
              },
            }
          : undefined
      }
      render={(grupo, dia, cell, varias) => {
        const b = unido(grupo);
        const x = ausencia(b, dia);
        return (
          <BlockBtn key={b.id} b={b} cell={cell} cls={`hb ${claseBloque(b, cursos)}${x ? ` ${absentCls(x, nameOf)}` : ''}${varias ? ' una' : ''}`} title={`${blockKind(b.type).label} · ${horas(b)}`} editable={editable} onOpen={editing?.open}>
            <b>{str(b.subject)}</b>
            <small>{isElectiveMark(b) ? 'ver electivos' : nameOf(str(b.user_id))}</small>
            {x ? <AbsentMark x={x} nameOf={nameOf} /> : null}
          </BlockBtn>
        );
      }}
      renderExtra={(b, t, dia, cell) => {
        // La misma persona en las dos horas de la clase va una sola vez.
        const suyos = t.extras.filter((y) => y.user_id === b.user_id && y.type === b.type);
        if (suyos[0] !== b) return null;
        const u = unido(suyos);
        return (
          <BlockBtn key={b.id} b={u} cell={cell} cls="hb mini k-pie" title={`${blockKind(b.type).label} · ${horas(u)}`} editable={editable} onOpen={editing?.open}>
            PIE · {nameOf(str(b.user_id))}
            {parteDe(b, t, cells, rows, dia)}
          </BlockBtn>
        );
      }}
    />
  );
}

function GrillaPersona({ blocks, courses, nameOf, days, absent, editing, uid = '' }: EnPantalla & { blocks: Rec[]; courses: Rec[]; nameOf: (id: string) => string; uid?: string }) {
  const cursos = byId(courses);
  const editable = !!editing?.editable;
  const ausencia = (b: Rec, dia: number) => (b.type === 'clase' ? absent?.[dia - 1]?.get(b.id) : undefined);
  const rows = editable
    ? rowsFor(
        blocks.flatMap((b) => slotsOf(b.start, b.end)),
        'ambas',
      )
    : filasDePersona(blocks);
  return (
    <GrillaHorario
      rows={rows}
      cells={cellsOf(blocks)}
      cabecera={cabeceraDe(days)}
      hoy={hoyEn(days)}
      firma={(b, dia) => firmaCon(b, ausencia(b, dia), nameOf)}
      edit={
        editable
          ? {
              onMove: (from, to) => editing!.move(blocks, from, to),
              onAdd: (code, day) => {
                const slot = BLOQUES.find((x) => x.code === code)!;
                editing!.add({ day, start: slot.start, end: slot.end, user_id: uid });
              },
            }
          : undefined
      }
      render={(grupo, dia, cell, varias) => {
        const b = unido(grupo);
        const k = blockKind(b.type);
        const x = ausencia(b, dia);
        const course = cursos.get(str(b.course_id));
        const texto = str(b.subject) || str(b.detail);
        // «Reunión de departamento» no se repite bajo su propio nombre.
        const detalle = k.label.toLowerCase().includes(texto.toLowerCase()) ? '' : texto;
        return (
          <BlockBtn key={b.id} b={b} cell={cell} cls={`hb ${claseBloque(b, cursos)}${x ? ` ${absentCls(x, nameOf)}` : ''}${varias ? ' una' : ''}`} title={`${k.label} · ${horas(b)}${detalle ? ` · ${detalle}` : ''}`} editable={editable} onOpen={editing?.open}>
            <b>{course ? str(course.name) : b.type === 'clase' && detalle ? detalle : k.label}</b>
            <small>{course ? detalle || k.label : b.type === 'clase' ? '' : detalle}</small>
            {x ? <AbsentMark x={x} nameOf={nameOf} /> : null}
          </BlockBtn>
        );
      }}
    />
  );
}

function PorCurso({ data, days, absent, nameOf, spaces, events, editing, course, setCourseId }: GridProps & { data: CoverageData; spaces: Map<string, Rec>; events: Rec[]; editing: Editing; course: Rec | undefined; setCourseId: (id: string) => void }) {
  const courses = sortCourses(data.courses);
  const ciclo = cicloOf(course);
  if (!course) return <p className="muted">No hay cursos cargados.</p>;
  const team = [...new Set([...(Array.isArray(course.equipo_pie_ids) ? (course.equipo_pie_ids as string[]) : [])])].filter((id) => id && id !== course.profesor_pie_id);
  const susp = courseSuspensions(data, course.id, days);
  const evs = days.flatMap((d) => events.filter((e) => e.date === d && Array.isArray(e.courses) && (e.courses as string[]).includes(course.id)));
  const sala = str(spaces.get(str(course.sala_id))?.name);

  return (
    <>
      <div className="pills scroll" role="group" aria-label="Ciclo">
        {ciclosOf(courses).map((c) => (
          <Pill key={c} on={c === ciclo} onClick={() => setCourseId(courses.find((x) => cicloOf(x) === c)?.id ?? '')}>
            {c}
          </Pill>
        ))}
      </div>
      <div className="pills scroll" role="group" aria-label="Curso">
        {courses
          .filter((x) => cicloOf(x) === ciclo)
          .map((x) => (
            <Pill key={x.id} on={x.id === course.id} onClick={() => setCourseId(x.id)}>
              {str(x.name) || x.id}
            </Pill>
          ))}
      </div>
      {susp.length || evs.length ? (
        <div className="alerts">
          {susp.map(({ date, s }) => (
            <div key={`${s.id}${date}`} className="alert warn">
              <b>
                {DIAS[isoWeekday(date)]} {dayMonth(date)}
              </b>{' '}
              Sin clases{str(s.jornada) && str(s.jornada) !== 'ambas' ? ` (${str(s.jornada) === 'tarde' ? 'tarde' : 'mañana'})` : ''}: {str(s.reason)}
            </div>
          ))}
          {evs.map((e) => (
            <div key={e.id} className="alert info">
              <b>
                {DIAS[isoWeekday(str(e.date))]} {dayMonth(str(e.date))}
                {e.time ? ` · ${str(e.time)}` : ''}
              </b>{' '}
              {str(e.title)}
            </div>
          ))}
        </div>
      ) : null}
      <div className="hor-ficha">
        <strong>{str(course.name) || course.id}</strong>
        <span>
          {sala || 'Sala por definir'} · Jornada {courseJornada(course) === 'tarde' ? 'tarde' : 'mañana'}
        </span>
        <Dato label="Jefatura">{nameOf(str(course.profesor_jefe_id)) || '—'}</Dato>
        <Dato label="Profesor/a PIE">{nameOf(str(course.profesor_pie_id)) || '—'}</Dato>
        {team.length ? <Dato label="Equipo PIE">{team.map(nameOf).filter(Boolean).join(', ')}</Dato> : null}
      </div>
      <div className="card nopad scrollx">
        <GrillaCurso course={course} blocks={data.blocks} courses={data.courses} nameOf={nameOf} days={days} absent={absent} editing={editing} />
      </div>
    </>
  );
}

/** Dato de la línea de resumen: nombre en gris y valor al lado. */
function Dato({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="hor-dato">
      {label} <b>{children}</b>
    </span>
  );
}

/** «Cargo · Departamento · Jefatura 1° Básico A · Prof. PIE 2° Básico A». */
function detalleDe(u: Rec, courses: Rec[]): string {
  const jef = courses.filter((c) => c.profesor_jefe_id === u.id).map((c) => str(c.name));
  const pie = courses.filter((c) => c.profesor_pie_id === u.id).map((c) => str(c.name));
  return [str(u.cargo) || str(u.estamento), str(u.departamento), jef.length ? `Jefatura ${jef.join(', ')}` : '', pie.length ? `Prof. PIE ${pie.join(', ')}` : ''].filter(Boolean).join(' · ');
}

function Leyenda() {
  return (
    <div className="legend">
      {LEYENDA_HORARIO.map(([cls, label]) => (
        <span key={cls}>
          <i className={`hb ${cls}`} aria-hidden="true" />
          {label}
        </span>
      ))}
    </div>
  );
}

function PorPersona({
  persona: u,
  grupos,
  conHorario,
  setUid,
  vista,
  hoursFrom,
  data,
  days,
  absent,
  nameOf,
  editing,
}: GridProps & { persona: Rec | undefined; grupos: { label: string; users: Rec[] }[]; conHorario: Set<string>; setUid: (id: string) => void; vista: VistaPersonal; hoursFrom: Rec[]; data: CoverageData; editing: Editing }) {
  if (!u) return <p className="muted">No hay funcionarios cargados.</p>;
  const blocks = data.blocks.filter((b) => b.user_id === u.id);
  const own = hoursFrom.filter((b) => b.user_id === u.id);
  const opciones = (l: Rec[]) =>
    l.map((x) => (
      <option key={x.id} value={x.id}>
        {shortName(x)}
        {conHorario.has(x.id) ? '' : ' · sin horario'}
      </option>
    ));
  return (
    <>
      <div className="hor-ficha">
        <select aria-label="Funcionario/a" value={u.id} onChange={(e) => setUid(e.target.value)}>
          {grupos.length === 1
            ? opciones(grupos[0]!.users)
            : grupos.map((gr) => (
                <optgroup key={gr.label} label={gr.label}>
                  {opciones(gr.users)}
                </optgroup>
              ))}
        </select>
        {vista === 'pie' ? (
          <>
            <Dato label="Co-docencia">{hoursOf(own, ['codocencia'])} h</Dato>
            <Dato label="Aula de recursos">{hoursOf(own, ['recurso'])} h</Dato>
            <Dato label="Colaborativo">{hoursOf(own, ['colaborativo'])} h</Dato>
          </>
        ) : (
          <>
            <Dato label="Lectivas">{hoursOf(own, ['clase'])} h</Dato>
            <Dato label="No lectivas">{hoursOf(own, ['no_lectivo'])} h</Dato>
          </>
        )}
        <Dato label="Contrato">{contractHours(u)}</Dato>
        <span className="hor-det">{detalleDe(u, data.courses)}</span>
      </div>
      {blocks.length || editing.editable ? (
        <>
          <div className="card nopad scrollx">
            <GrillaPersona blocks={blocks} courses={data.courses} nameOf={nameOf} days={days} absent={absent} editing={editing} uid={u.id} />
          </div>
          <Leyenda />
        </>
      ) : (
        <p className="muted">{shortName(u)} no tiene horario cargado.</p>
      )}
    </>
  );
}

function Sabana({
  data,
  days,
  dayIdx,
  setDayIdx,
  jor,
  setJor,
  absent,
  nameOf,
  events,
  unir,
  onCourse,
  onOpenBlock,
}: GridProps & {
  data: CoverageData;
  dayIdx: number;
  setDayIdx: (d: number) => void;
  jor: Jornada;
  setJor: (j: Jornada) => void;
  events: Rec[];
  unir: boolean;
  onCourse: (courseId: string) => void;
  onOpenBlock: (b: Rec) => void;
}) {
  return (
    <>
      <div className="hor-sab">
        <div className="pills scroll" role="group" aria-label="Día">
          {days.map((d, i) => (
            <Pill key={d} on={i + 1 === dayIdx} onClick={() => setDayIdx(i + 1)}>
              {DIAS[i + 1]} {Number(d.slice(8, 10))}
            </Pill>
          ))}
        </div>
        <div className="pills" role="group" aria-label="Jornada">
          <Pill on={jor === 'M'} onClick={() => setJor('M')}>
            Mañana
          </Pill>
          <Pill on={jor === 'T'} onClick={() => setJor('T')}>
            Tarde
          </Pill>
        </div>
      </div>
      <div className="card nopad scrollx">
        <TablaSabana data={data} day={days[dayIdx - 1]!} dayIdx={dayIdx} jor={jor} abs={absent[dayIdx - 1]} nameOf={nameOf} events={events} unir={unir} onCourse={onCourse} onOpenBlock={onOpenBlock} />
      </div>
    </>
  );
}

function TablaSabana({
  data,
  day,
  dayIdx,
  jor,
  abs,
  nameOf,
  events = [],
  unir = true,
  soloConClases,
  onCourse,
  onOpenBlock,
}: {
  data: CoverageData;
  day: string;
  dayIdx: number;
  jor: Jornada;
  abs: Map<string, Absent> | undefined;
  nameOf: (id: string) => string;
  events?: Rec[];
  unir?: boolean;
  /** Al imprimir se omiten los cursos de la otra jornada. */
  soloConClases?: boolean;
  onCourse?: (courseId: string) => void;
  onOpenBlock?: (b: Rec) => void;
}) {
  const rows = BLOQUES.filter((r) => r.code.startsWith(jor));
  const cursos = useMemo(() => byId(data.courses), [data.courses]);
  const delDia = useMemo(() => {
    const m = new Map<string, Rec[]>();
    for (const b of data.blocks) {
      if (dayNum(b.day) !== dayIdx || b.type !== 'clase' || !b.course_id) continue;
      const k = str(b.course_id);
      let l = m.get(k);
      if (!l) m.set(k, (l = []));
      l.push(b);
    }
    return m;
  }, [data.blocks, dayIdx]);
  const eventCountByCourse = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of events) {
      if (e.deleted_at || str(e.date) !== day) continue;
      for (const cid of eventCourses(e, data.courses, true)) counts.set(cid, (counts.get(cid) ?? 0) + 1);
    }
    return counts;
  }, [events, day, data.courses]);
  const filas = sortCourses(data.courses)
    .map((c) => ({ c, tramos: tramosDelDia(rows, cellsOf(delDia.get(c.id) ?? []), dayIdx, (b) => firmaCon(b, abs?.get(b.id), nameOf), { unir }) }))
    .filter((f) => !soloConClases || f.tramos.some((t) => t.grupos.length));
  let ciclo = '';
  return (
    <table className="sab" aria-label={`Sábana del ${DIAS[dayIdx]?.toLowerCase()} ${dayMonth(day)}`}>
      <thead>
        <tr>
          <th>Curso</th>
          {rows.map((r) => (
            <th key={r.code}>
              {r.code} <small>{r.start}</small>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.flatMap(({ c, tramos }) => {
          const out: ReactNode[] = [];
          if (cicloOf(c) !== ciclo) {
            ciclo = cicloOf(c);
            out.push(
              <tr key={`g-${ciclo}`} className={`grp ${claseCursos([c])}`}>
                <td colSpan={rows.length + 1}>{ciclo}</td>
              </tr>,
            );
          }
          const evCount = eventCountByCourse.get(c.id) ?? 0;
          const susp = suspensionFor(data, c.id, day, '08:00', '19:45');
          out.push(
            <tr key={c.id}>
              <th scope="row">
                <button type="button" className="sab-course" onClick={() => onCourse?.(c.id)} title={`Ver horario de ${str(c.name) || c.id}`}>
                  <span>{str(c.name) || c.id}</span>
                  {evCount > 0 ? (
                    <span className="sab-act-badge" title={`${evCount} actividad${evCount > 1 ? 'es' : ''} este día`}>
                      {evCount} act.
                    </span>
                  ) : null}
                  {susp ? (
                    <span className="sab-susp-badge" title={str(susp.reason) || 'Sin clases'}>
                      Sin clases
                    </span>
                  ) : null}
                </button>
              </th>
              {tramos.map((t) => {
                if (!t.grupos.length)
                  return (
                    <td key={t.fila} className="vac">
                      ·
                    </td>
                  );
                const b = unido(t.grupos[0]!);
                const x = abs?.get(b.id);
                const who = x ? coverLabel(x.cover, nameOf) : '';
                const mas = t.grupos.length - 1;
                return (
                  <td key={t.fila} colSpan={t.alto}>
                    <button type="button" className={`hb ${claseBloque(b, cursos)}${x ? ` ${absentCls(x, nameOf)}` : ''}`} title={`${horas(b)} · ${t.grupos.map((g) => `${str(g[0]!.subject)} (${nameOf(str(g[0]!.user_id)) || 'por asignar'})`).join(' · ')}`} onClick={() => onOpenBlock?.(b)}>
                      <b>{str(b.subject)}</b>
                      <small>
                        {x ? (who ? `↪ ${who}` : 'SIN DOCENTE') : isElectiveMark(b) ? 'ver electivos' : nameOf(str(b.user_id))}
                        {mas ? ` · y ${mas} más` : ''}
                      </small>
                    </button>
                  </td>
                );
              })}
            </tr>,
          );
          return out;
        })}
      </tbody>
    </table>
  );
}
