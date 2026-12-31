/**
 * «Por cubrir» de Hoy: las clases que dejan las ausencias, agrupadas por docente ausente. Cada clase ocupa una fila
 * con el mejor reemplazo ya elegido; las resueltas quedan plegadas.
 */
import { AlertTriangle, Pencil, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  absenceKind,
  assignCover,
  blockCode,
  candidates,
  cicloKey,
  cicloSharedBlocks,
  type Candidate,
  type Cover,
  type CoverageData,
  coverLabel,
  type DaySummary,
  GROUPS,
  type Group,
  jornadaText,
  modeOf,
  noClassesReason,
  personConflicts,
  setNote,
  sugerir,
  toMin,
  type Tramo,
  tramosOf,
  unitOf,
} from '../../lib/cobertura';
import { shortList } from '../../lib/choques';
import { dayName, sameWeekday } from '../../lib/dates';
import { shortName } from '../../lib/semana';
import { dayMonth } from '../../lib/semanas';
import type { Rec } from '../../lib/sync';
import { str, useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';

interface Comun {
  date: string;
  data: CoverageData;
  users: Map<string, Rec>;
  courses: Map<string, Rec>;
  spaces: Map<string, Rec>;
  /** Día de un año cerrado: se ve quién cubrió, sin asignar ni editar. */
  readOnly: boolean;
}

export function PorCubrir({ summary, onAbsence, ...c }: Comun & { summary: DaySummary; onAbsence: (a: Rec) => void }) {
  const { date, data, users, readOnly } = c;
  const nombre = (a: Rec) => shortName(users.get(str(a.user_id))) || str(a.name);
  const grupos = useMemo(
    () =>
      summary.needing
        .map((a) => ({ a, nombre: shortName(users.get(str(a.user_id))) || str(a.name), tramos: tramosOf(data, a, date) }))
        .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')),
    // `users` se rehace en cada dibujo; los datos de los que sale están en `data`.
    [summary.needing, data, date], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Las listas de candidatos se calculan una vez para todo el día: así no se sugiere a la misma persona dos veces a la misma hora.
  const { lista, sugeridos } = useMemo(() => {
    const lista = new Map<string, Candidate[]>();
    if (readOnly) return { lista, sugeridos: new Map<string, string>() };
    const pend = grupos.flatMap(({ a, tramos }) => tramos.filter((t) => !t.cover).map((t) => ({ key: `${a.id}|${t.block.id}`, a, t })));
    for (const { key, a, t } of pend) lista.set(key, candidates(data, date, t.start, t.end, unitOf(t.block), a.id));
    return { lista, sugeridos: sugerir(pend.map(({ key, t }) => ({ key, start: t.start, end: t.end, candidatos: lista.get(key)! }))) };
  }, [grupos, data, date, readOnly]);

  const pendientes = grupos.map((x) => ({ ...x, tramos: x.tramos.filter((t) => !t.cover) })).filter((x) => x.tramos.length);
  const fueraDeTramo = grupos.filter((x) => !x.tramos.length);
  const cubiertos = grupos.map((x) => ({ ...x, tramos: x.tramos.filter((t) => t.cover) })).filter((x) => x.tramos.length);
  const faltan = summary.affected - summary.covered;
  const persona = (a: Rec) => (
    <button className="lnk" disabled={readOnly} onClick={() => onAbsence(a)}>
      {nombre(a)}
    </button>
  );
  const fila = (a: Rec, t: Tramo) => <Fila key={`${a.id}${t.block.id}`} {...c} a={a} t={t} lista={lista.get(`${a.id}|${t.block.id}`) ?? []} sugerido={sugeridos.get(`${a.id}|${t.block.id}`) ?? ''} />;

  return (
    <section className="seccion">
      <header className="seccion-h">
        <h2>
          Por cubrir{' '}
          {summary.affected ? (
            <span className="ch-meta">
              {summary.covered}/{summary.affected} cubiertos
            </span>
          ) : null}
        </h2>
        {faltan > 0 ? <span className="tag pink">{faltan} sin cubrir</span> : summary.affected ? <span className="tag green">Todo cubierto</span> : null}
      </header>
      {pendientes.length ? (
        <table className="tabla-lista cob">
          <thead>
            <tr>
              <th>Hora</th>
              <th>Curso</th>
              <th>Reemplazo</th>
              <th />
            </tr>
          </thead>
          {pendientes.map(({ a, tramos }) => (
            <tbody key={a.id} className="aus">
              <Cabecera a={a} date={date} n={tramos.length} readOnly={readOnly} nombre={nombre(a)} onEdit={() => onAbsence(a)} />
              {tramos.map((t) => fila(a, t))}
            </tbody>
          ))}
        </table>
      ) : (
        <p className="muted">{summary.affected ? 'No quedan clases por cubrir.' : summary.noAction.length || summary.withoutClasses.length ? 'Sin ausencias que requieran reemplazo hoy.' : 'Sin ausencias registradas para este día.'}</p>
      )}
      {cubiertos.length ? (
        <details className="plegado cubiertos" open={readOnly}>
          <summary>
            {summary.covered} {summary.covered === 1 ? 'clase resuelta' : 'clases resueltas'}
          </summary>
          <table className="tabla-lista cob">
            {cubiertos.map(({ a, tramos }) => (
              <tbody key={a.id} className="aus">
                <Cabecera a={a} date={date} n={0} readOnly={readOnly} nombre={nombre(a)} onEdit={() => onAbsence(a)} />
                {tramos.map((t) => fila(a, t))}
              </tbody>
            ))}
          </table>
        </details>
      ) : null}
      {summary.withoutClasses.length ? (
        <p className="muted sm">
          Ausentes sin clases que cubrir:{' '}
          {summary.withoutClasses.map((a, i) => (
            <span key={a.id}>
              {i ? ', ' : ''}
              {persona(a)} ({absenceKind(a.kind).toLowerCase()})
            </span>
          ))}
        </p>
      ) : null}
      {fueraDeTramo.length ? (
        <details className="plegado">
          <summary>
            {fueraDeTramo.length} {fueraDeTramo.length === 1 ? 'ausente' : 'ausentes'} sin clases en las horas registradas
          </summary>
          {fueraDeTramo.map(({ a }) => (
            <p key={a.id} className="muted sm">
              {persona(a)}: {noClassesReason(data, a, date)}
            </p>
          ))}
        </details>
      ) : null}
      {summary.noAction.length ? (
        <p className="muted sm sin-accion">
          También ausentes, sin acción:{' '}
          {summary.noAction.map((a, i) => (
            <span key={a.id}>
              {i ? ', ' : ''}
              {persona(a)} ({modeOf(a) === 'full_period' ? `reemplazo contratado: ${shortName(users.get(str(a.replacement_user_id))) || str(a.replacement_name)}` : 'no requiere reemplazo'})
            </span>
          ))}
        </p>
      ) : null}
    </section>
  );
}

function Cabecera({ a, date, n, nombre, readOnly, onEdit }: { a: Rec; date: string; n: number; nombre: string; readOnly: boolean; onEdit: () => void }) {
  const jor = jornadaText(a.jornada);
  const hasta = str(a.date_to) && str(a.date_to) !== str(a.date_from) && str(a.date_to) !== date ? `hasta ${dayMonth(str(a.date_to))}` : '';
  return (
    <tr className="aus-h">
      <th colSpan={4} scope="rowgroup">
        <button className="lnk" disabled={readOnly} title="Editar la ausencia" onClick={onEdit}>
          {nombre}
        </button>
        <small>
          {[absenceKind(a.kind), jor, hasta].filter(Boolean).join(' · ')}
          {n ? ` · ${n} por cubrir` : ''}
        </small>
      </th>
    </tr>
  );
}

/** Por qué se propone a la persona, en pocas palabras (se lee en la lista cerrada). */
const MOTIVO: Record<Group, string> = { PIE_CURSO: 'PIE en el curso', PIE_AR: 'aula de recursos', CONV: 'convivencia', DOC: '', OTRO: 'aula de recursos' };
const motivo = (c: Candidate) => [c.profPie ? 'PIE titular' : c.freed ? 'su curso no tiene clases' : c.pieOfCourse ? `PIE del curso, ${c.where}` : MOTIVO[c.group], c.teaches ? 'le hace clases' : ''].filter(Boolean).join(', ');

function Fila({ a, t, date, data, users, courses, spaces, readOnly, lista, sugerido }: Comun & { a: Rec; t: Tramo; lista: Candidate[]; sugerido: string }) {
  const { sync, queue } = useApp();
  const [elegido, setElegido] = useState<string | null>(null);
  const [other, setOther] = useState(false);
  const [note, setNoteOpen] = useState(false);
  const [ciclo, setCiclo] = useState(false);
  const course = courses.get(str(t.block.course_id));
  const unit = unitOf(t.block);
  const room = str(spaces.get(str(t.block.space_id) || str(course?.sala_id))?.name);
  const curso = str(course?.name) || unit || str(t.block.subject);
  // Si la persona elegida ya no está disponible (se la asignó a otra clase), se vuelve a la sugerencia vigente.
  const valor = elegido && (elegido.startsWith('@') || lista.some((c) => c.id === elegido)) ? elegido : sugerido;
  const actual = lista.find((c) => c.id === valor);

  const save = (build: (latest: Rec) => unknown, okText: string) => {
    const latest = sync.get('absences', a.id) ?? a;
    const block_coverages = build(latest);
    void queue([{ table: 'absences', op: 'upsert', id: a.id, expectedRev: latest.rev, data: { ...latest, replacement_mode: modeOf(latest), block_coverages } }], { okText });
  };
  const cover = (c: Cover | null) => save((latest) => assignCover(latest, date, t.blocks, c), c ? 'Reemplazo asignado.' : 'Reemplazo quitado.');
  const asignar = () => (valor.startsWith('@') ? cover({ special: valor === '@inspectoria' ? 'inspectoria' : 'no_requiere' }) : cover({ user_id: valor }));

  return (
    <tr className={t.cover ? 'afe ok' : 'afe'}>
      <td className="num">
        {t.start}–{t.end}
        <small>{t.code || blockCode(t.start, t.end)}</small>
      </td>
      <td>
        <b>{curso}</b>
        <small>
          {course ? `${str(t.block.subject)} · ` : ''}
          {room || 'Sala por definir'} ·{' '}
          <button type="button" className="lnk" title="Ver qué tiene cada curso del ciclo a esa hora" onClick={() => setCiclo(true)}>
            ciclo
          </button>
          {t.partial && !readOnly ? <span className="error-text" title="Una de las dos horas ya tiene reemplazo"> · en parte</span> : null}
        </small>
        {t.note ? (
          <span className="tag amber nota-t">
            <Pencil size={12} aria-hidden="true" /> {t.note}
          </span>
        ) : null}
      </td>
      <td className="cob-quien">
        {t.cover ? (
          <span className="cubre">{t.cover.special === 'no_requiere' ? 'No requiere reemplazo' : coverLabel(t.cover, (id) => shortName(users.get(id)))}</span>
        ) : readOnly ? (
          <span className="error-text">{t.partial ? 'Cubierto en parte' : 'Sin reemplazo registrado'}</span>
        ) : (
          <>
            <i className={actual ? GROUPS[actual.group].cls : ''} title={actual ? GROUPS[actual.group].hint : undefined} />
            <select
              aria-label={`Reemplazo para ${curso}, ${t.start}`}
              value={valor}
              onChange={(e) => {
                if (e.target.value === '@otro') setOther(true);
                else setElegido(e.target.value);
              }}
            >
              {valor ? null : <option value="">{lista.length ? 'Elegir reemplazo' : 'Nadie disponible: elegir otra salida'}</option>}
              {(Object.keys(GROUPS) as Group[]).map((k) => {
                const items = lista.filter((c) => c.group === k);
                return items.length ? (
                  <optgroup key={k} label={GROUPS[k].label}>
                    {items.map((c) => (
                      <option key={c.id} value={c.id}>
                        {[shortName(users.get(c.id)) + (c.replaces ? ` (por ${shortName(users.get(c.replaces))})` : ''), motivo(c), c.count ? `${c.count} este mes` : ''].filter(Boolean).join(' · ')}
                      </option>
                    ))}
                  </optgroup>
                ) : null;
              })}
              <optgroup label="Otra salida">
                <option value="@inspectoria">Inspectoría + Guía</option>
                <option value="@no_requiere">No requiere</option>
                <option value="@otro">Otro nombre…</option>
              </optgroup>
            </select>
          </>
        )}
      </td>
      <td className="fin">
        {readOnly ? null : (
          <>
            <button type="button" className="ibtn sm" aria-label={t.note ? 'Editar nota' : 'Agregar nota'} title={t.note ? 'Editar nota' : 'Agregar nota'} onClick={() => setNoteOpen(true)}>
              <Pencil size={13} aria-hidden="true" />
            </button>
            {t.cover ? (
              <button className="ibtn sm" aria-label="Quitar reemplazo" title="Quitar reemplazo" onClick={() => cover(null)}>
                <X size={14} aria-hidden="true" />
              </button>
            ) : (
              <button className="btn sm dark" disabled={!valor} onClick={asignar}>
                Asignar
              </button>
            )}
          </>
        )}
        {other ? <OtherName users={data.users} date={date} start={t.start} end={t.end} data={data} exceptAbsenceId={a.id} onClose={() => setOther(false)} onPick={(c) => (setOther(false), cover(c))} /> : null}
        {note ? (
          <NoteEditor
            value={t.note}
            onClose={() => setNoteOpen(false)}
            onSave={(v) => {
              setNoteOpen(false);
              save((latest) => setNote(latest, date, t.block, v), 'Nota guardada.');
            }}
          />
        ) : null}
        {ciclo ? <CicloModal block={t.block} date={date} start={t.start} end={t.end} data={data} users={users} courses={courses} spaces={spaces} onClose={() => setCiclo(false)} /> : null}
      </td>
    </tr>
  );
}

function OtherName({
  users,
  date,
  start,
  end,
  data,
  exceptAbsenceId,
  onClose,
  onPick,
}: {
  users: Rec[];
  date: string;
  start: string;
  end: string;
  data: CoverageData;
  exceptAbsenceId: string;
  onClose: () => void;
  onPick: (c: Cover) => void;
}) {
  const [v, setV] = useState('');
  const active = users.filter((u) => u.status !== 'inactive');
  const match = active.find((u) => shortName(u).toLowerCase() === v.trim().toLowerCase() || `${str(u.nombres)} ${str(u.apellidos)}`.toLowerCase() === v.trim().toLowerCase());
  const conflicts = useMemo(() => (match ? personConflicts(data, match.id, date, start, end, { exceptAbsenceId }) : []), [match, data, date, start, end, exceptAbsenceId]);
  return (
    <Modal title="Asignar reemplazo" onClose={onClose}>
      <div className="form">
        <label className="field-lbl">
          <span>Nombre de quien cubre</span>
          <input autoFocus list="dl-func" value={v} onChange={(e) => setV(e.target.value)} placeholder="Cualquier funcionario o reemplazante externo" />
        </label>
        <datalist id="dl-func">
          {active.map((u) => (
            <option key={u.id} value={shortName(u)} />
          ))}
        </datalist>
        {v.trim() ? <p className="muted sm">{match ? 'Funcionario de la nómina.' : 'No está en la nómina: queda como texto libre.'}</p> : null}
        {conflicts.length ? (
          <div className="alert warn" role="status">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              <b>Conflicto horario en {start}–{end}:</b> {shortList(conflicts).join(' · ')}
            </span>
          </div>
        ) : null}
        <div className="modal-foot">
          <button className="btn dark" disabled={!v.trim()} onClick={() => onPick(match ? { user_id: match.id } : { name: v.trim() })}>
            Asignar
          </button>
        </div>
      </div>
    </Modal>
  );
}

function NoteEditor({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <Modal title="Nota del reemplazo" onClose={onClose}>
      <div className="form">
        <p className="modal-intro">Una línea que verán quienes revisen este reemplazo (y quien reemplaza, en su vista). Ej.: «deja guía en UTP», «llevar notebook».</p>
        <label className="field-lbl">
          <span>Nota</span>
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => (e.key === 'Enter' ? onSave(v) : undefined)} />
        </label>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn dark" onClick={() => onSave(v)}>
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Qué tiene cada curso del ciclo en ese tramo (para decidir quién cubre). */
function CicloModal({
  block,
  date,
  start,
  end,
  data,
  users,
  courses,
  spaces,
  onClose,
}: {
  block: Rec;
  date: string;
  start: string;
  end: string;
  data: CoverageData;
  users: Map<string, Rec>;
  courses: Map<string, Rec>;
  spaces: Map<string, Rec>;
  onClose: () => void;
}) {
  const ciclo = cicloKey(courses.get(str(block.course_id))?.ciclo) || (unitOf(block).startsWith('E') ? 'media' : '');
  const A = toMin(start);
  const B = toMin(end);
  const list = data.courses.filter((c) => cicloKey(c.ciclo) === ciclo).sort((x, y) => Number(x.orden ?? 0) - Number(y.orden ?? 0));
  const at = (c: Rec) => data.blocks.filter((b) => b.course_id === c.id && sameWeekday(b.day, date) && toMin(b.start) < B && toMin(b.end) > A);
  const shared = useMemo(() => cicloSharedBlocks(data, date, start, end, ciclo, spaces), [data, date, start, end, ciclo, spaces]);
  const day = dayName(date);
  return (
    <Modal title={`${str(courses.get(str(block.course_id))?.ciclo) || 'Ciclo'} · ${day.charAt(0).toUpperCase()}${day.slice(1)} ${start}–${end}`} onClose={onClose} wide>
      <p className="modal-intro">Qué clases tiene cada curso del ciclo en este bloque y con quién están.</p>
      <div className="ciclo-lista">
        {list.map((c) => {
          const bs = at(c);
          const classes = [...new Map(bs.filter((b) => b.type === 'clase').map((b) => [`${str(b.subject)}|${str(b.user_id)}`, b])).values()];
          const pie = [...new Set(bs.filter((b) => b.type === 'codocencia').map((b) => shortName(users.get(str(b.user_id)))))].filter(Boolean);
          return (
            <div key={c.id} className={c.id === block.course_id ? 'ciclo-fila sel' : 'ciclo-fila'}>
              <b>{str(c.name)}</b>
              <div>
                {classes.length ? (
                  classes.map((b) => (
                    <div key={b.id}>
                      <b>{str(b.subject) || 'Clase'}</b> · {shortName(users.get(str(b.user_id))) || <small>sin docente</small>}
                    </div>
                  ))
                ) : (
                  <span className="muted">Sin clases en este bloque</span>
                )}
                {pie.length ? <small>PIE: {pie.join(', ')}</small> : null}
              </div>
            </div>
          );
        })}
      </div>
      {shared.length ? (
        <div className="ciclo-shared">
          <h4>Electivos y bloques compartidos</h4>
          <table className="ciclo-tbl">
            <thead>
              <tr>
                <th>Grupo</th>
                <th>Docentes</th>
                <th>PIE</th>
                <th>Sala</th>
              </tr>
            </thead>
            <tbody>
              {shared.map((row) => {
                const isSel = row.label === unitOf(block) || row.detail === str(block.subject);
                return (
                  <tr key={row.key} className={isSel ? 'sel' : ''}>
                    <td>
                      <b>{row.label}</b>
                      {row.detail && row.detail !== row.label ? <small className="muted"> · {row.detail}</small> : null}
                    </td>
                    <td>{row.teacherIds.map((id) => shortName(users.get(id))).filter(Boolean).join(', ') || '—'}</td>
                    <td>{row.pieIds.map((id) => shortName(users.get(id))).filter(Boolean).join(', ') || '—'}</td>
                    <td>{row.room || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </Modal>
  );
}
