/**
 * Bloque de horario (`schedule_blocks`): editor para `core.gestion_edit` (crear, editar y eliminar con
 * `expectedRev`; eliminar es borrado lógico en el motor) y ficha de solo lectura para el resto.
 */
import { AlertTriangle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { shortList } from '../../lib/choques';
import { BLOQUES, toMin } from '../../lib/cobertura';
import { BLOCK_KINDS, blockConflicts, blockKind, bySpaceOrder, cellsOf, dayNum, DIAS, ownFields, sortCourses, swapPlan } from '../../lib/horarios';
import { shortName } from '../../lib/semana';
import { newId, type Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Modal, Select, TextInput } from '../../ui/kit';

export interface BlockDefaults {
  day: number;
  start: string;
  end: string;
  user_id?: string;
  course_id?: string;
  space_id?: string;
}

interface Lists {
  users: Rec[];
  courses: Rec[];
  spaces: Rec[];
}

export function BlockEditor({
  record,
  defaults,
  users,
  courses,
  spaces,
  blocks,
  matrix,
  absences,
  days,
  year,
  moveBase,
  onMove,
  onClose,
}: Lists & {
  record: Rec | null;
  defaults?: BlockDefaults;
  blocks?: Rec[];
  matrix?: Rec[];
  absences?: Rec[];
  days?: string[];
  /** Año del horario base: el cambio rige todas sus semanas. */
  year?: number;
  /** Bloques de la vista (el curso o la persona): entre ellos se intercambia al mover. */
  moveBase?: Rec[];
  onMove?: (base: Rec[], from: string, to: string) => void;
  onClose: () => void;
}) {
  const { commit } = useApp();
  const [f, setF] = useState({
    user_id: str(record?.user_id) || defaults?.user_id || '',
    type: str(record?.type) || 'clase',
    day: String(dayNum(record?.day) || defaults?.day || 1),
    start: str(record?.start) || defaults?.start || '08:00',
    end: str(record?.end) || defaults?.end || '08:45',
    course_id: str(record?.course_id) || defaults?.course_id || '',
    space_id: str(record?.space_id) || defaults?.space_id || '',
    subject: str(record?.subject),
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const badTime = !(toMin(f.start) < toMin(f.end));
  const people = users.filter((u) => u.status !== 'inactive' && !u.deleted_at).sort((a, b) => shortName(a).localeCompare(shortName(b), 'es'));
  const dayNumber = Number(f.day);
  const conflicts = useMemo(
    () =>
      blockConflicts(
        {
          ...(record?.id ? { id: record.id } : {}),
          user_id: f.user_id,
          type: f.type,
          day: dayNumber,
          start: f.start,
          end: f.end,
          course_id: f.course_id,
          space_id: f.space_id,
        },
        {
          blocks: blocks ?? [],
          matrix: matrix ?? [],
          users,
          courses,
          spaces,
          ...(absences ? { absences } : {}),
          ...(days?.[dayNumber - 1] ? { date: days[dayNumber - 1]! } : {}),
        },
      ),
    [record?.id, f.user_id, f.type, dayNumber, f.start, f.end, f.course_id, f.space_id, blocks, matrix, users, courses, spaces, absences, days],
  );

  const save = async () => {
    if (badTime) return;
    const data = { ...(record ? ownFields(record) : {}), user_id: f.user_id, type: f.type, day: Number(f.day), start: f.start, end: f.end, course_id: f.course_id, space_id: f.space_id, subject: f.subject.trim() };
    commit([{ table: 'schedule_blocks', op: 'upsert', id: record?.id ?? newId('blk_'), expectedRev: record?.rev ?? 0, data }], record ? 'Bloque actualizado.' : 'Bloque creado.');
    onClose();
  };
  const remove = async () => {
    if (!record || !window.confirm('¿Eliminar este bloque del horario?')) return;
    commit([{ table: 'schedule_blocks', op: 'delete', id: record.id, expectedRev: record.rev }], 'Bloque eliminado.');
    onClose();
  };

  return (
    <Modal title={record ? 'Editar bloque' : 'Nuevo bloque'} onClose={onClose} wide>
      <div className="form">
        <p className="alcance">
          <b>Horario base{year ? ` ${year}` : ''}</b> · El cambio rige todas las semanas del año. Para un solo día use «Sin clases» o registre la ausencia.
        </p>
        {record && moveBase && onMove ? (
          <MoverBloque
            record={record}
            base={moveBase}
            lists={{ users, courses, spaces }}
            blocks={blocks ?? []}
            matrix={matrix ?? []}
            onMove={(from, to) => {
              onMove(moveBase, from, to);
              onClose();
            }}
          />
        ) : null}
        <div className="row wrap">
          <Select label="Funcionario/a" value={f.user_id} onChange={set('user_id')} placeholder="— Por asignar —" options={people.map((u) => ({ value: u.id, label: shortName(u) }))} />
          <Select label="Tipo de actividad" value={f.type} onChange={set('type')} options={Object.entries(BLOCK_KINDS).map(([value, k]) => ({ value, label: k.label }))} />
        </div>
        <div className="row wrap">
          <Select label="Día" value={f.day} onChange={set('day')} options={[1, 2, 3, 4, 5].map((d) => ({ value: String(d), label: DIAS[d]! }))} />
          <TextInput label="Inicio" type="time" value={f.start} onChange={set('start')} />
          <TextInput label="Fin" type="time" value={f.end} onChange={set('end')} error={badTime ? 'Debe ser posterior al inicio' : undefined} />
        </div>
        <div className="row wrap">
          <Select label="Curso" value={f.course_id} onChange={set('course_id')} placeholder="— Sin curso —" options={sortCourses(courses).map((c) => ({ value: c.id, label: str(c.name) || c.id }))} />
          <Select label="Sala" value={f.space_id} onChange={set('space_id')} placeholder="— Sin sala —" options={spaces.filter((x) => !x.deleted_at).sort(bySpaceOrder).map((x) => ({ value: x.id, label: str(x.name) }))} />
        </div>
        <TextInput label="Asignatura / detalle" value={f.subject} onChange={set('subject')} />
        {conflicts.length ? (
          <div className="alert warn" role="status">
            <AlertTriangle size={16} aria-hidden="true" />{' '}
            <span>
              <b>Conflictos horarios detectados:</b> {shortList(conflicts).join(' · ')}
            </span>
          </div>
        ) : null}
        <div className="row between">
          {record ? (
            <button className="ghost danger" onClick={remove}>
              Eliminar
            </button>
          ) : (
            <span />
          )}
          <div className="row">
            <button className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button onClick={save} disabled={badTime}>
              Guardar
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Mover (o intercambiar) un bloque sin arrastrar: destino, alcance y cruces antes de confirmar. */
function MoverBloque({ record, base, lists, blocks, matrix, onMove }: { record: Rec; base: Rec[]; lists: Lists; blocks: Rec[]; matrix: Rec[]; onMove: (from: string, to: string) => void }) {
  const from = useMemo(() => [...cellsOf(base)].find(([, list]) => list.some((b) => b.id === record.id))?.[0] ?? '', [base, record.id]);
  const [code0 = '', day0 = ''] = from.split('|');
  const [day, setDay] = useState(day0);
  const [code, setCode] = useState(code0);
  const to = `${code}|${day}`;
  const plan = useMemo(() => (from && to !== from ? swapPlan(base, from, to) : null), [base, from, to]);
  const cruces = useMemo(() => {
    if (!plan?.moves.length) return [];
    const nuevos = new Map(plan.moves.map((m) => [m.block.id, { ...m.block, day: m.day, start: m.start, end: m.end } as Rec]));
    const todos = blocks.map((b) => nuevos.get(b.id) ?? b);
    return [
      ...new Set(
        [...nuevos.values()].flatMap((b) =>
          blockConflicts(
            { id: b.id, user_id: str(b.user_id), type: str(b.type), day: Number(b.day), start: str(b.start), end: str(b.end), course_id: str(b.course_id), space_id: str(b.space_id) },
            { blocks: todos, matrix, ...lists },
          ),
        ),
      ),
    ];
  }, [plan, blocks, matrix, lists.users, lists.courses, lists.spaces]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!from) return null;
  const otros = plan?.swapped ? plan.moves.filter((m) => m.day === Number(day0) && !(cellsOf(base).get(from) ?? []).some((b) => b.id === m.block.id)) : [];
  return (
    <fieldset className="mover-blq">
      <legend>Mover a</legend>
      <Select label="Día de destino" value={day} onChange={setDay} options={[1, 2, 3, 4, 5].map((d) => ({ value: String(d), label: DIAS[d]! }))} />
      <Select label="Bloque de destino" value={code} onChange={setCode} options={BLOQUES.map((b) => ({ value: b.code, label: `${b.code} · ${b.start}` }))} />
      <button type="button" className="ghost" disabled={!plan?.moves.length || !!plan.error} onClick={() => onMove(from, to)}>
        {plan?.swapped ? 'Intercambiar' : 'Mover'}
      </button>
      {plan ? (
        <p role="status" className={plan.error || cruces.length ? 'con-cruce' : undefined}>
          {plan.error ?? (
            <>
              {DIAS[Number(day0)]} {code0} → {DIAS[Number(day)]} {code}, todo el año.{' '}
              {plan.swapped ? `Se intercambia con ${[...new Set(otros.map((m) => str(m.block.subject) || blockKind(m.block.type).label))].join(', ')}. ` : ''}
              {cruces.length ? `Cruces: ${shortList(cruces).join(' · ')}` : 'Sin cruces.'}
            </>
          )}
        </p>
      ) : null}
    </fieldset>
  );
}

/** Ficha de solo lectura de un bloque (sin permiso de edición). */
export function BlockInfo({ record, users, courses, spaces, onClose }: Lists & { record: Rec; onClose: () => void }) {
  const k = blockKind(record.type);
  const course = courses.find((c) => c.id === record.course_id);
  const sala = spaces.find((x) => x.id === (str(record.space_id) || str(course?.sala_id)));
  return (
    <Modal title="Bloque" onClose={onClose}>
      <div className="org">
        <div className="sel flat">
          <div className="stat grow2">
            <b>{course ? str(course.name) : k.label}</b>
            <small>{str(record.subject)}</small>
          </div>
          <div className="stat">
            <b>{DIAS[dayNum(record.day)] ?? ''}</b>
            <small>
              {str(record.start)}–{str(record.end)}
            </small>
          </div>
        </div>
        <p>
          <b>{shortName(users.find((u) => u.id === record.user_id)) || 'Por asignar'}</b>
          <br />
          <span className="muted">
            {k.label}
            {sala ? ` · ${str(sala.name)}` : ''}
          </span>
        </p>
      </div>
    </Modal>
  );
}
