/**
 * «Ausencias»: días administrativos, licencias médicas y otros permisos en una sola página. Calendario del mes
 * de lunes a viernes, vigentes y próximos, conteo anual por funcionario y la tabla de licencias del mes con sus
 * reemplazos. Gestión registra y edita las ausencias; el resto del personal pide los suyos en «Mi perfil».
 */
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  ADMIN_KINDS,
  adminDatesText,
  adminDaysByUser,
  calendarDays,
  ciclosPorPersona,
  currentAndUpcoming,
  dayMonth2,
  fmtDays,
  from,
  LICENSE_KIND,
  licenseDaysByUser,
  monthTitle,
  monthWeeks,
  ofMonth,
  onDay,
  PHASE_LABEL,
  periodsText,
  periodText,
  phaseOf,
  replacementText,
  surnameKey,
  to,
  TOPE_DIAS,
} from '../../lib/ausencias';
import { absenceKind } from '../../lib/cobertura';
import { todayIso } from '../../lib/dates';
import { estamentosOf, shortName } from '../../lib/revisionDatos';
import { CICLOS } from '../../lib/secciones';
import type { Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { useParametro, useRecordado } from '../../ui/recordar';
import { AbsenceEditor, ReplacementModal } from './Ausencia';
import { PendingRequests } from './Permisos';
import { Pestanas } from '../../ui/elegir';
import { Filtros } from '../../ui/Filtros';
import './tramites.css';
import { Encabezado } from '../../ui/Encabezado';
import { NavMes } from '../../ui/Fecha';

const people = (n: number) => `${n} persona${n === 1 ? '' : 's'}`;
const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'];
/** Motivos que no son licencia ni día administrativo («Incluir otras ausencias»). */
const isOther = (a: Rec) => str(a.kind) !== LICENSE_KIND && !ADMIN_KINDS.includes(str(a.kind));

function useTramites() {
  const { info, sync } = useApp();
  const core = useTables(['users', 'courses']);
  const horario = useTables(['schedule_blocks']);
  const today = todayIso();
  const activeYear = info.activeYear;
  // Parte en el mes de hoy: su año puede ser el activo o uno recién cerrado (28 al 31 de diciembre).
  const [ym, setYm] = useState(today.slice(0, 7));
  const users = useMemo(() => new Map((core.data.users ?? []).map((u) => [u.id, u])), [core.data.users]);
  const courses = useMemo(() => new Map((core.data.courses ?? []).map((c) => [c.id, c])), [core.data.courses]);
  const nameOfId = (id: string) => shortName(users.get(id));
  const nameOf = (a: Rec) => (a.user_id ? nameOfId(str(a.user_id)) : '') || str(a.name) || 'Sin nombre';
  /** Clave de orden: primero el tipo (administrativo, licencia, otra) y después el apellido. */
  const order = (a: Rec) => `${ADMIN_KINDS.includes(str(a.kind)) ? 0 : str(a.kind) === LICENSE_KIND ? 1 : 2} ${surnameKey(users.get(str(a.user_id)), str(a.name))}`;
  const courseName = (id: string) => str(courses.get(id)?.name);
  /**
   * Los conteos siguen al año del mes que se está mirando. Una ausencia queda en el libro que estaba activo al
   * registrarla, así que se suman el libro de ese año, el anterior y el activo.
   */
  const year = Number(ym.slice(0, 4));
  const g = useBooks(['absences'], [`${ym}-15`]);
  /** «Vigentes y próximos» se mide desde hoy, sin importar el mes que se mira. */
  const now = useBooks(['absences'], [today, `${activeYear}-06-15`]);
  const refreshAll = async () => {
    await Promise.all([core.refresh(), g.refresh(), now.refresh()]);
    if (g.status(year) === 'error') throw new Error('sin respuesta');
  };

  const todas = g.data.absences ?? [];
  /** Un 0 solo se muestra si la nómina y los libros que hacen falta llegaron del servidor. */
  const consulted = sync.isSynced('users') && g.status(year) === 'ok' && !g.missing.length;
  const counts: 'ok' | 'loading' | 'none' = consulted ? 'ok' : ['none', 'error'].includes(g.status(year)) || g.error || core.error ? 'none' : 'loading';

  // Filtros por persona: valen para el calendario, las listas y los conteos.
  const [por, setPor] = useRecordado('gestion/Tramites.por', SIN_FILTRO);
  const ciclos = useMemo(() => ciclosPorPersona(core.data.users ?? [], horario.data.schedule_blocks ?? [], core.data.courses ?? []), [core.data.users, core.data.courses, horario.data.schedule_blocks]);
  // Sin los datos del año no se sabe cuántos días ha ocupado cada quien: ese filtro espera.
  const sobre = por.dias && counts === 'ok' ? new Set(adminDaysByUser(todas, year, nameOf).rows.filter((r) => r.total > TOPE_DIAS).map((r) => r.userId || r.name)) : null;
  const filtrado = !!(por.ciclo || por.estamento || sobre);
  const pasa = (id: string, name: string) => {
    const u = users.get(id);
    return (!por.ciclo || (ciclos.get(id) ?? []).some((c) => c === por.ciclo)) && (!por.estamento || (!!u && estamentosOf(u).includes(por.estamento))) && (!sobre || sobre.has(id || name));
  };
  const deEllos = (l: Rec[]) => (filtrado ? l.filter((a) => pasa(str(a.user_id), str(a.name))) : l);
  const absences = deEllos(todas);
  const staff = { users: (core.data.users ?? []).filter((u) => !filtrado || pasa(u.id, '')), nameOf: nameOfId };
  return { core, g, today, year, activeYear, ym, setYm, staff, order, nameOf, nameOfId, courseName, absences, current: deEllos(now.data.absences ?? []), counts, refreshAll, por, setPor, filtrado };
}

/** Filtros por persona. `dias`: solo quienes ocuparon más de `TOPE_DIAS` días administrativos en el año. */
const SIN_FILTRO = { ciclo: '', estamento: '', dias: '' };

type Ctx = ReturnType<typeof useTramites>;
type Open = { kind: 'new'; date: string; defaultKind: string; titulo?: string } | { kind: 'ficha'; absence: Rec } | null;

/** Calendario del mes con un chip por ausencia; clic en el chip abre su ficha y en el día vacío registra. */
function MonthCalendar({ c, list, chipClass, label, onDayClick, onChip }: { c: Ctx; list: Rec[]; chipClass: (a: Rec) => string; label: (a: Rec) => string; onDayClick?: (date: string) => void; onChip: (a: Rec) => void }) {
  const weeks = monthWeeks(c.ym);
  return (
    <div className="cal5" role="table" aria-label={`Calendario de ${monthTitle(c.ym)}`}>
      <div className="cal5-h" role="row">
        {DOW.map((d) => (
          <div key={d} role="columnheader">
            {d}
          </div>
        ))}
      </div>
      {weeks.map((w) => (
        <div key={w[0]!.date} className="cal5-w" role="row">
          {w.map(({ date, inMonth }) => {
            const items = onDay(list, date, null).sort((a, b) => c.order(a).localeCompare(c.order(b), 'es'));
            return (
              <div
                key={date}
                role="cell"
                className={`cal5-d${inMonth ? '' : ' out'}${onDayClick ? ' can' : ''}`}
                onClick={onDayClick ? (e) => e.target === e.currentTarget && onDayClick(date) : undefined}
              >
                <div className="cal5-n">
                  <span className={date === c.today ? 'hoy' : undefined}>{Number(date.slice(8, 10))}</span>
                  {items.length ? <span className="cal5-c">{items.length}</span> : null}
                </div>
                {items.map((a) => (
                  <button key={a.id} className={`lic-chip ${chipClass(a)}`} title={`${c.nameOf(a)} · ${absenceKind(a.kind)} · ${rangeText(a)}`} onClick={() => onChip(a)}>
                    {label(a)}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** «04 Mar» o «04 Mar al 09 Mar». */
const rangeText = (a: Rec) => (from(a) === to(a) ? dayMonth2(from(a)) : `${dayMonth2(from(a))} al ${dayMonth2(to(a))}`);

/** Fila de «vigentes y próximos»: días hábiles para los administrativos y corridos para el resto. */
function UpcomingRow({ c, a, onOpen }: { c: Ctx; a: Rec; onOpen: () => void }) {
  const rep = replacementText(a, c.nameOfId, c.courseName);
  const n = calendarDays(a);
  return (
    <button className={`lic-row ${str(a.kind) === LICENSE_KIND ? 'lic' : isOther(a) ? 'otra' : 'adm'}`} onClick={onOpen}>
      <span className="dot sq" aria-hidden="true" />
      <span className="lr-n">{c.nameOf(a)}</span>
      <span>{absenceKind(a.kind)}</span>
      <span>
        {ADMIN_KINDS.includes(str(a.kind)) ? periodText(a) : `${rangeText(a)} · ${n} día${n === 1 ? '' : 's'}`}
        {from(a) <= c.today ? (
          <>
            {' · '}
            <b>en curso</b>
          </>
        ) : null}
      </span>
      <span className={rep ? undefined : 'sin-r'}>{rep || 'Sin reemplazo'}</span>
    </button>
  );
}

function Modals({ open, setOpen, c }: { open: Open; setOpen: (o: Open) => void; c: Ctx }) {
  const users = c.core.data.users ?? [];
  if (!open) return null;
  if (open.kind === 'new') return <AbsenceEditor record={null} users={users} defaultDate={open.date} defaultKind={open.defaultKind} titulo={open.titulo} onClose={() => setOpen(null)} />;
  return <ReplacementModal absence={open.absence} users={users} onClose={() => setOpen(null)} />;
}

function RefreshButton({ c }: { c: Ctx }) {
  const { toast } = useApp();
  return (
    <button
      className="btn sm"
      onClick={() =>
        void c
          .refreshAll()
          .then(() => toast('Datos actualizados.', 'ok'))
          .catch(() => toast('No se pudo actualizar.', 'error'))
      }
    >
      Actualizar desde la Hoja
    </button>
  );
}

const ficha = (a: Rec): Open => ({ kind: 'ficha', absence: a });

/** Reemplaza los conteos cuando los datos del año no se han consultado: nunca se muestran ceros sin respaldo. */
function YearGap({ c, kinds = [] }: { c: Ctx; kinds?: string[] }) {
  if (c.counts === 'loading') return <p className="muted sm">Cargando datos de {c.year}…</p>;
  if (c.g.status(c.year) !== 'none')
    return (
      <p className="muted sm">
        No se pudieron consultar todos los datos de {c.year}: sin ellos no se muestra el conteo. Pulsa «Actualizar desde la Hoja».
      </p>
    );
  const crossing = c.absences.some((a) => kinds.includes(str(a.kind)) && from(a) <= `${c.year}-12-31` && to(a) >= `${c.year}-01-01`);
  return (
    <p className="muted sm">
      No hay datos de {c.year}.{crossing ? ` Las ausencias de ${c.year} que se ven en el calendario están registradas en el año escolar ${c.activeYear}.` : ''}
    </p>
  );
}

const TIPOS = {
  todas: { label: 'Todas', kind: LICENSE_KIND, es: () => true },
  administrativos: { label: 'Días administrativos', kind: 'administrativo', es: (a: Rec) => ADMIN_KINDS.includes(str(a.kind)) },
  licencias: { label: 'Licencias médicas', kind: LICENSE_KIND, es: (a: Rec) => str(a.kind) === LICENSE_KIND },
  otras: { label: 'Otras', kind: 'permiso', es: isOther },
} as const;
type Tipo = keyof typeof TIPOS;

const ESTAMENTOS = [
  { value: 'Docente', label: 'Docentes' },
  { value: 'Asistente', label: 'Asistentes' },
];

/** Todas las ausencias del personal: solicitudes por resolver, calendario del mes y días por funcionario. */
export function Ausencias() {
  const c = useTramites();
  const [open, setOpen] = useState<Open>(null);
  const [vista, setVista] = useParametro('vista', 'calendario');
  const [tipoQ, setTipo] = useParametro('tipo', 'todas');
  const tipo: Tipo = tipoQ in TIPOS ? (tipoQ as Tipo) : 'todas';
  const { es, kind } = TIPOS[tipo];
  const shown = c.absences.filter(es);
  const month = ofMonth(c.absences, c.ym, [LICENSE_KIND]).sort((a, b) => from(a).localeCompare(from(b)) || c.order(a).localeCompare(c.order(b), 'es'));
  const upcoming = currentAndUpcoming(c.current.filter(es), c.today, null);
  const add = (date: string) => setOpen({ kind: 'new', date, defaultKind: kind });
  const defaultDate = c.ym === c.today.slice(0, 7) ? c.today : `${c.ym}-01`;
  return (
    <section className="page act tram-page">
      <Encabezado
        titulo="Ausencias"
        tiempo={<NavMes ym={c.ym} onChange={c.setYm} />}
        linea="Permisos administrativos, licencias médicas y reemplazos"
        acciones={
          <>
            <button className="btn" onClick={() => setOpen({ kind: 'new', date: defaultDate, defaultKind: LICENSE_KIND, titulo: 'Registrar licencia' })}>
              <Plus size={14} aria-hidden="true" /> Registrar licencia
            </button>
            <button className="btn" onClick={() => setOpen({ kind: 'new', date: defaultDate, defaultKind: 'administrativo', titulo: 'Registrar permiso administrativo' })}>
              <Plus size={14} aria-hidden="true" /> Registrar perm. administrativo
            </button>
          </>
        }
      />
      <Status loading={c.g.loading} error={c.g.error} onRetry={() => void c.g.refresh()} />
      {c.year < c.activeYear && c.counts === 'ok' ? (
        <YearNotice g={c.g}>
          Lo que sigue vigente o llega a {c.activeYear} sí se puede cambiar, y lo nuevo queda guardado en {c.activeYear}.
        </YearNotice>
      ) : null}
      <Pestanas label="Vista" value={vista === 'dias' ? 'dias' : 'calendario'} onChange={setVista} opciones={[{ id: 'calendario', label: 'Calendario' }, { id: 'dias', label: 'Días por funcionario' }]} />
      <PendingRequests nameOf={c.nameOfId} />
      <Filtros
        filtros={[
          ...(vista === 'dias' ? [] : [{ id: 'tipo' as const, label: 'Tipo de ausencia', todos: 'Todas', value: tipo === 'todas' ? '' : tipo, options: (Object.keys(TIPOS) as Tipo[]).filter((t) => t !== 'todas').map((t) => ({ value: t, label: TIPOS[t].label })) }]),
          { id: 'ciclo' as const, label: 'Ciclo', todos: 'Todos', value: c.por.ciclo, options: CICLOS.map((x) => ({ value: x.id, label: x.label })) },
          { id: 'estamento' as const, label: 'Estamento', todos: 'Todos', value: c.por.estamento, options: ESTAMENTOS },
          { id: 'dias' as const, label: `Días administrativos ${c.year}`, todos: 'Todos', value: c.por.dias, options: [{ value: 'mas', label: `Más de ${TOPE_DIAS} días` }] },
        ]}
        onChange={(id, v) => (id === 'tipo' ? setTipo(v || 'todas') : c.setPor((x) => ({ ...x, [id]: v })))}
        onLimpiar={() => (setTipo('todas'), c.setPor(SIN_FILTRO))}
      />
      {vista === 'dias' ? (
        <>
          <DiasAdministrativos c={c} />
          <DiasLicencia c={c} />
        </>
      ) : (
        <>
      {c.counts === 'ok' ? null : <YearGap c={c} kinds={[...ADMIN_KINDS, LICENSE_KIND]} />}
      <MonthCalendar
        c={c}
        list={shown}
        chipClass={(a) => (str(a.kind) === LICENSE_KIND ? 'lic' : isOther(a) ? 'otra' : 'adm')}
        label={(a) => `${c.nameOf(a)}${str(a.kind) === 'admin_medio' ? ' ½' : ''}`}
        onDayClick={add}
        onChip={(a) => setOpen(ficha(a))}
      />
      {tipo === 'todas' || tipo === 'licencias' ? (
      <div className="card g-card">
        <div className="g-ch">
          <h3>Licencias médicas de {monthTitle(c.ym).toLowerCase()}</h3>
        </div>
        {month.length === 0 ? (
          c.counts === 'ok' ? <p className="muted sm">No hay licencias médicas en este mes.</p> : null
        ) : (
          <div className="tbl-wrap">
            <table className="adm-tbl lic-tbl">
              <thead>
                <tr>
                  <th>Funcionario/a</th>
                  <th>Inicio</th>
                  <th>Término</th>
                  <th>Días</th>
                  <th>Reemplazos</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {month.map((a) => {
                  const phase = phaseOf(a, c.today);
                  const rep = replacementText(a, c.nameOfId, c.courseName);
                  return (
                    <tr key={a.id} className="can" onClick={() => setOpen(ficha(a))}>
                      <th scope="row">
                        <button className="lnk">
                          {c.nameOf(a)}
                        </button>
                      </th>
                      <td>{dayMonth2(from(a))}</td>
                      <td>{dayMonth2(to(a))}</td>
                      <td>{calendarDays(a)}</td>
                      <td className={rep ? undefined : 'sin-r'}>{rep || 'Sin reemplazo · asignar'}</td>
                      <td>
                        <span className={`tag ${phase === 'terminada' ? 'gray' : phase === 'vigente' ? 'red' : 'blue'}`}>{PHASE_LABEL[phase]}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      ) : null}
      <div className="card g-card">
        <div className="g-ch"><h3>Vigentes y próximas</h3></div>
        {upcoming.length === 0 ? <p className="muted sm">No hay ausencias vigentes ni próximas de este tipo.</p> : null}
        {upcoming.map((a) => (
          <UpcomingRow key={a.id} c={c} a={a} onOpen={() => setOpen(ficha(a))} />
        ))}
      </div>
        </>
      )}
      <Modals open={open} setOpen={setOpen} c={c} />
    </section>
  );
}

function DiasAdministrativos({ c }: { c: Ctx }) {
  const summary = adminDaysByUser(c.absences, c.year, c.nameOf, c.staff);
  const [todos, setTodos] = useRecordado('gestion/Tramites.todos', false);
  const [busqueda, setBusqueda] = useRecordado('gestion/Tramites.busqueda', '');
  const filas = summary.rows.filter((r) => busqueda.trim()
    ? r.name.toLocaleLowerCase('es').includes(busqueda.trim().toLocaleLowerCase('es'))
    : todos || summary.rows.length <= 40 || r.total > 0);
  return (
      <div className="card g-card">
        <div className="g-ch">
          <h3>Días administrativos {c.year} por funcionario</h3>
          <RefreshButton c={c} />
        </div>
        {c.counts !== 'ok' ? (
          <YearGap c={c} kinds={ADMIN_KINDS} />
        ) : summary.rows.length === 0 ? (
          <p className="muted sm">{c.filtrado ? 'Nadie cumple estos filtros.' : `Aún no hay días administrativos registrados en ${c.year}.`}</p>
        ) : (
          <div className="tbl-wrap">
            {summary.rows.length > 40 ? (
              <div className="row wrap">
                <input type="search" aria-label="Buscar funcionario en toda la nómina" placeholder="Buscar en toda la nómina" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                <label><input type="checkbox" checked={todos} disabled={!!busqueda.trim()} onChange={(e) => setTodos(e.target.checked)} /> Incluir personas sin registros</label>
                <span role="status">{filas.length} de {summary.rows.length}</span>
              </div>
            ) : null}
            <table className="adm-tbl">
              <thead>
                <tr>
                  <th>Funcionario/a</th>
                  <th className="num">Días completos</th>
                  <th className="num">Medios días</th>
                  <th className="num">Total</th>
                  <th>Fechas</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((r) => (
                  <tr key={r.userId || r.name} className={r.total ? undefined : 'cero'}>
                    <th scope="row">{r.name}</th>
                    <td className="num">{r.full}</td>
                    <td className="num">{r.half}</td>
                    <td className="num b">{fmtDays(r.total)}</td>
                    <td className="muted sm">{adminDatesText(r)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{c.filtrado ? 'Total filtrado' : 'Total colegio'}</th>
                  <td className="num">{summary.full}</td>
                  <td className="num">{summary.half}</td>
                  <td className="num b">{fmtDays(summary.total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {c.counts === 'ok' ? (
          <p className="muted sm tbl-note">
            {people(summary.rows.length)}: {summary.rows.filter((r) => !r.total).length} sin días administrativos en {c.year}. Solo cuentan los días de lunes a viernes, y cada medio día vale 0,5.
          </p>
        ) : null}
      </div>
  );
}

function DiasLicencia({ c }: { c: Ctx }) {
  const summary = licenseDaysByUser(c.absences, c.year, c.nameOf, c.staff);
  const [todos, setTodos] = useRecordado('gestion/Tramites.todos335', false);
  const [busqueda, setBusqueda] = useRecordado('gestion/Tramites.busqueda336', '');
  const filas = summary.rows.filter((r) => busqueda.trim()
    ? r.name.toLocaleLowerCase('es').includes(busqueda.trim().toLocaleLowerCase('es'))
    : todos || summary.rows.length <= 40 || r.count > 0);
  return (
      <div className="card g-card">
        <div className="g-ch">
          <h3>Días de licencia médica {c.year} por funcionario</h3>
        </div>
        {c.counts !== 'ok' ? (
          <YearGap c={c} kinds={[LICENSE_KIND]} />
        ) : summary.rows.length === 0 ? (
          <p className="muted sm">{c.filtrado ? 'Nadie cumple estos filtros.' : `Aún no hay licencias médicas registradas en ${c.year}.`}</p>
        ) : (
          <div className="tbl-wrap">
            {summary.rows.length > 40 ? (
              <div className="row wrap">
                <input type="search" aria-label="Buscar funcionario en toda la nómina" placeholder="Buscar en toda la nómina" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
                <label><input type="checkbox" checked={todos} disabled={!!busqueda.trim()} onChange={(e) => setTodos(e.target.checked)} /> Incluir personas sin registros</label>
                <span role="status">{filas.length} de {summary.rows.length}</span>
              </div>
            ) : null}
            <table className="adm-tbl">
              <thead>
                <tr>
                  <th>Funcionario/a</th>
                  <th className="num">Licencias</th>
                  <th className="num">Días corridos</th>
                  <th className="num">Días hábiles</th>
                  <th>Períodos</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((r) => (
                  <tr key={r.userId || r.name} className={r.count ? undefined : 'cero'}>
                    <th scope="row">{r.name}</th>
                    <td className="num">{r.count}</td>
                    <td className="num b">{r.calendarDays}</td>
                    <td className="num">{r.workDays}</td>
                    <td className="muted sm">{periodsText(r)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">{c.filtrado ? 'Total filtrado' : 'Total colegio'}</th>
                  <td className="num">{summary.count}</td>
                  <td className="num b">{summary.calendarDays}</td>
                  <td className="num">{summary.workDays}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {c.counts === 'ok' ? (
          <p className="muted sm tbl-note">
            {people(summary.rows.length)}: {summary.rows.filter((r) => r.count).length} con licencia médica en {c.year}. Los días corridos se cuentan dentro del año; los hábiles, de lunes a viernes.
          </p>
        ) : null}
      </div>
  );
}
