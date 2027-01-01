/**
 * Actividades permanentes (matriz semanal fija): Todas, Reuniones, Talleres, Reforzamiento y Uso gimnasios, que suma las
 * clases de Ed. Física del horario. Se ven en lista por día, por hora o en tabla. UTP crea, edita y elimina (borrado
 * lógico) sobre `weekly_matrix` con `expectedRev`.
 */
import { FileText, LayoutGrid, Plus, Printer, Table2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isClosedYear } from '../../lib/anios';
import { toMin } from '../../lib/cobertura';
import { todayIso } from '../../lib/dates';
import { dayNum, DIAS, GIMNASIOS, gimnasiosDe, lanes, MATRIX_CATS, matrixClass, matrixEnded, usoGimnasios, vigencia, type Lane, type NumGim } from '../../lib/horarios';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { usePedido, useRecordado } from '../../ui/recordar';
import { DataTable } from './DataTable';
import { MatrixEditor } from './MatrixEditor';
import { PHead } from './PHead';
import { Pestanas } from '../../ui/elegir';
import { EnTitulo, PeriodoAnio } from '../../ui/Fecha';
import { usePrintSheets } from '../../ui/hojas';
import { Mostrar } from '../../ui/Mostrar';
import { PrintDoc } from '../../ui/PrintDoc';
import './horarios.css';

const GIM = 'GIMNASIOS';
/** Lo que se mira, en el orden que usa UTP. Los demás usos fijos de espacios (aulas de recursos…) se ven en «Todas». */
const VISTAS = [
  { id: '', label: 'Todas' },
  { id: 'REUNION_FIJA', label: 'Reuniones' },
  { id: 'TALLER_ACLE', label: 'Talleres' },
  { id: 'REFORZAMIENTO', label: 'Reforzamiento' },
  { id: GIM, label: 'Uso gimnasios' },
] as const;
type Ver = (typeof VISTAS)[number]['id'];
type Forma = 'lista' | 'grid' | 'tabla';

/** Color de la tarjeta: el del gimnasio, si lo ocupa; si no, el de su categoría. */
const claseDe = (m: Rec) => GIMNASIOS.find((g) => g.n === m.gim)?.cls ?? matrixClass(m);

const hh = (n: number) => String(n).padStart(2, '0');

export function Permanentes() {
  const { user, info } = useApp();
  const core = useTables(['spaces', 'users', 'courses']);
  const [year, setYear] = useState(info.activeYear);
  const g = useBooks(['weekly_matrix', 'schedule_blocks'], [`${year}-06-15`]);
  const closed = isClosedYear(year, g.active);
  const pedido = usePedido(() => undefined);
  const [vista, setVista] = useState<string>(() => {
    if (pedido.get('vista') === 'tabla') return 'tabla';
    try {
      return sessionStorage.getItem('mch:mat-vista') ?? 'lista';
    } catch {
      return 'lista';
    }
  });
  // Los gimnasios parten por hora, con una columna para cada uno.
  const [formaGim, setFormaGim] = useRecordado<Forma>('gestion/Permanentes.formaGim', 'grid');
  const [cat, setCat] = useRecordado<Ver>('gestion/Permanentes.ver', '');
  const [onlyActive, setOnlyActive] = useRecordado('gestion/Permanentes.onlyActive', false);
  const [editing, setEditing] = useState<Rec | { day: number; category: string } | null>(null);
  // Desde la ficha de un taller («Cambiar horario o sala») se abre esa actividad.
  const [pedida, setPedida] = useState(pedido.get('abrir') ?? '');
  const today = todayIso();
  const spaces = byId(core.data.spaces ?? []);
  const all = (g.data.weekly_matrix ?? []).filter((m) => !m.deleted_at);
  const base = all.filter((m) => !onlyActive || !matrixEnded(m, today));
  const gims = gimnasiosDe(core.data.spaces ?? []);
  const uso = usoGimnasios({ matrix: base, blocks: g.data.schedule_blocks ?? [], courses: core.data.courses ?? [], spaces: core.data.spaces ?? [], users: core.data.users ?? [] });
  const de = (v: Ver) => (v === GIM ? uso : v ? base.filter((m) => m.category === v) : base);
  const enGim = cat === GIM;
  const ms = de(cat);
  const forma: Forma = enGim ? formaGim : vista === 'grid' || vista === 'tabla' ? vista : 'lista';
  const nueva = { category: enGim ? 'USO_ESPACIO' : cat || 'TALLER_ACLE' };
  const canEdit = can(user, 'core.gestion_edit');
  const editable = canEdit && !closed;
  useEffect(() => {
    const m = pedida && editable ? all.find((x) => x.id === pedida) : undefined;
    if (!m) return;
    setEditing(m);
    setPedida('');
  });
  const place = (m: Rec) => [GIMNASIOS.find((x) => x.n === m.gim)?.label ?? str(spaces.get(str(m.space_id))?.name), str(m.group)].filter(Boolean).join(' · ');
  const setView = (v: Forma) => {
    if (enGim) return setFormaGim(v);
    setVista(v);
    try {
      sessionStorage.setItem('mch:mat-vista', v);
    } catch {
      /* sin sessionStorage */
    }
  };
  // Las clases de Ed. Física se cambian en Horarios.
  const open = (m: Rec) => (editable && !m.clase ? () => setEditing(all.find((x) => x.id === m.id) ?? m) : undefined);
  const nombre = VISTAS.find((v) => v.id === cat)!.label;
  const [hojas, imprimir] = usePrintSheets<'hoja'>(() => (
    <PrintDoc title={cat ? `Actividades permanentes · ${nombre}` : 'Actividades permanentes'} subtitle={`${year}${onlyActive ? ' · Solo vigentes' : ''}`} landscape>
      {enGim ? <LeyendaGim gims={gims} spaces={core.data.spaces ?? []} /> : null}
      {forma === 'grid' ? <WeekGrid ms={ms} today={today} place={place} open={() => undefined} gim={enGim} alto={enGim ? 525 : 560} /> : <DayColumns ms={ms} today={today} place={place} open={() => undefined} editable={false} onAdd={() => undefined} />}
    </PrintDoc>
  ));

  return (
    <section className="page org perm">
      <PHead
        title="Actividades permanentes"
        sub="Matriz semanal fija: se repite cada semana de clases (no en feriados ni recesos)."
        actions={
          <>
            {editable ? (
              <button type="button" className="btn" onClick={() => setEditing({ day: 1, ...nueva })}>
                <Plus size={15} aria-hidden="true" /> Actividad
              </button>
            ) : null}
            <Mostrar opciones={[{ id: 'vigentes', label: 'Solo vigentes', on: onlyActive, onChange: setOnlyActive }]} />
            <button type="button" className="btn" disabled={!g.ready} onClick={() => imprimir(['hoja'])}>
              <Printer size={15} aria-hidden="true" /> Imprimir PDF
            </button>
          </>
        }
      />
      <Status loading={g.loading || core.loading} error={g.error ?? core.error} onRetry={() => void g.refresh()} />
      <YearNotice g={g} />
      <EnTitulo>
        <PeriodoAnio year={year} years={[...(info.archivedYears ?? []), info.activeYear]} onChange={setYear} />
      </EnTitulo>
      {canEdit && !closed && g.ready && !all.length && (info.archivedYears ?? []).length ? (
        <div className="alert info">
          <span>
            {year} todavía no tiene actividades permanentes. Se pueden copiar de un año anterior en <a href="#/datos?ver=anio">Datos y nóminas → Año escolar</a>.
          </span>
        </div>
      ) : null}
      <Pestanas label="Actividades" value={cat} onChange={setCat} opciones={VISTAS.map((v) => ({ ...v, n: g.ready ? de(v.id).length : undefined }))} />
      <Pestanas
        menor
        label="Forma"
        value={forma}
        onChange={setView}
        opciones={[
          { id: 'lista', label: 'Lista', icon: <FileText size={15} aria-hidden="true" /> },
          { id: 'grid', label: 'Semanal', icon: <LayoutGrid size={15} aria-hidden="true" /> },
          { id: 'tabla', label: 'Tabla', icon: <Table2 size={15} aria-hidden="true" /> },
        ]}
      />
      {enGim ? <LeyendaGim gims={gims} spaces={core.data.spaces ?? []} /> : null}
      {forma === 'tabla' ? (
        <Tabla ms={ms} place={place} onOpen={editable ? (m) => open(m)?.() : undefined} />
      ) : forma === 'grid' ? (
        <WeekGrid ms={ms} today={today} place={place} open={open} gim={enGim} />
      ) : (
        <DayColumns ms={ms} today={today} place={place} open={open} editable={editable} onAdd={(day) => setEditing({ day, ...nueva })} />
      )}
      {editable ? <p className="muted sm">Toca una actividad para editarla o eliminarla.{enGim ? ' Las clases de Ed. Física se cambian en Horarios; si el horario no indica gimnasio, se muestran en el de su ciclo.' : ''}</p> : null}
      {editing ? <MatrixEditor record={'id' in editing ? editing : null} defaults={'id' in editing ? undefined : editing} spaces={core.data.spaces ?? []} users={core.data.users ?? []} onClose={() => setEditing(null)} /> : null}
      {hojas}
    </section>
  );
}

/** Qué espacio es cada gimnasio y su color. */
function LeyendaGim({ gims, spaces }: { gims: Map<string, NumGim>; spaces: Rec[] }) {
  return (
    <div className="legend">
      {GIMNASIOS.map((g) => {
        const nombres = spaces.filter((x) => gims.get(x.id) === g.n).map((x) => str(x.name));
        return (
          <span key={g.n}>
            <i className={`hb ${g.cls}`} aria-hidden="true" />
            {g.label}
            {nombres.length ? ` · ${nombres.join(', ')}` : ''}
          </span>
        );
      })}
    </div>
  );
}

const CATEGORIA = new Map<string, string>(MATRIX_CATS.map(([k, n]) => [k, n]));

function Tabla({ ms, place, onOpen }: { ms: Rec[]; place: (m: Rec) => string; onOpen?: (m: Rec) => void }) {
  return (
    <DataTable
      label="Actividades permanentes"
      rows={ms.slice().sort((a, b) => dayNum(a.day) - dayNum(b.day) || str(a.start).localeCompare(str(b.start)))}
      onOpen={onOpen}
      cols={[
        { label: 'Actividad', value: (m) => str(m.title) },
        { label: 'Categoría', value: (m) => (m.clase ? 'Clase' : (CATEGORIA.get(str(m.category)) ?? str(m.category))) },
        { label: 'Día', value: (m) => DIAS[dayNum(m.day)] ?? str(m.day), sort: (m) => dayNum(m.day) },
        { label: 'Inicio', value: (m) => str(m.start) },
        { label: 'Fin', value: (m) => str(m.end) },
        { label: 'Lugar y grupo', value: place },
      ]}
    />
  );
}

interface ViewProps {
  ms: Rec[];
  today: string;
  place: (m: Rec) => string;
  open: (m: Rec) => (() => void) | undefined;
}

function Item({ m, today, place, open, tag: Tag = 'div' }: Omit<ViewProps, 'ms'> & { m: Rec; tag?: 'div' | 'button' }) {
  const onClick = open(m);
  const vig = vigencia(m, today);
  const fin = matrixEnded(m, today);
  const Comp = onClick ? 'button' : Tag;
  return (
    <Comp className={`mat-it ${claseDe(m)} ${fin ? 'fin' : ''}`} onClick={onClick}>
      <small>
        {str(m.start)}–{str(m.end)}
      </small>
      <b>{str(m.title)}</b>
      {place(m) ? <small>{place(m)}</small> : null}
      {vig ? <small className="mat-vig">{vig}</small> : null}
    </Comp>
  );
}

function DayColumns({ ms, today, place, open, editable, onAdd }: ViewProps & { editable: boolean; onAdd: (day: number) => void }) {
  return (
    <div className="matg">
      {[1, 2, 3, 4, 5].map((d) => {
        const l = ms.filter((m) => dayNum(m.day) === d).sort((a, b) => Number(matrixEnded(a, today)) - Number(matrixEnded(b, today)) || toMin(a.start) - toMin(b.start));
        return (
          <div key={d} className="mat-col" aria-label={DIAS[d]}>
            <div className="mat-h">
              <b>{DIAS[d]}</b>
              {editable ? (
                <button className="ibtn-sm" aria-label={`Agregar actividad el ${DIAS[d]}`} onClick={() => onAdd(d)}>
                  <Plus size={15} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {l.length ? l.map((m) => <Item key={m.id} m={m} today={today} place={place} open={open} />) : <p className="muted sm">—</p>}
          </div>
        );
      })}
    </div>
  );
}

/** Horario semanal: cada actividad en su franja; las que se cruzan se reparten el ancho de la columna. */
function WeekGrid({ ms, today, place, open, gim, alto }: ViewProps & { /** Una columna por gimnasio en cada día. */ gim?: boolean; /** Alto máximo en píxeles, para que quepa en una hoja. */ alto?: number }) {
  const ok = ms.filter((m) => !Number.isNaN(toMin(m.start)));
  const ini = ok.length ? Math.min(...ok.map((m) => toMin(m.start))) : 480;
  const fin = ok.length ? Math.max(...ok.map((m) => Math.max(toMin(m.end) || 0, toMin(m.start) + 30))) : 1080;
  const A = Math.floor(Math.min(ini, 480) / 60) * 60;
  const B = Math.ceil(Math.max(fin, 1020) / 60) * 60;
  const ppm = alto ? Math.min(0.95, alto / (B - A)) : 1.25; // píxeles por minuto
  const height = (B - A) * ppm;
  const perDay = [1, 2, 3, 4, 5].map((d): (Lane & { izq: number; ancho: number })[] => {
    const l = ok.filter((m) => dayNum(m.day) === d);
    if (!gim) return lanes(l).map((x) => ({ ...x, izq: x.k / x.n, ancho: 1 / x.n }));
    return GIMNASIOS.flatMap((g, i) => lanes(l.filter((m) => m.gim === g.n)).map((x) => ({ ...x, izq: (i + x.k / x.n) / GIMNASIOS.length, ancho: 1 / x.n / GIMNASIOS.length })));
  });
  const widths = perDay.map((l) => (gim ? GIMNASIOS.length : Math.max(2, ...l.map((x) => x.n))));
  return (
    <div className="mgrid-w">
      <div className={gim ? 'mgrid gim' : 'mgrid'} style={{ gridTemplateColumns: `48px ${widths.map((n) => `minmax(${n * (gim ? 62 : 76)}px, ${n}fr)`).join(' ')}` }}>
        <div className="mgt">
          <div className="mgd-h" />
          <div className="mgt-b" style={{ height }}>
            {Array.from({ length: (B - A) / 60 + 1 }, (_, i) => (
              <span key={i} style={{ top: i * 60 * ppm }}>
                {hh(A / 60 + i)}:00
              </span>
            ))}
          </div>
        </div>
        {perDay.map((l, i) => (
          <div key={i} className="mgd">
            <div className="mgd-h">
              {DIAS[i + 1]}
              {gim ? (
                <span className="mgd-g">
                  {GIMNASIOS.map((g) => (
                    <i key={g.n} className={g.cls}>
                      {g.label}
                    </i>
                  ))}
                </span>
              ) : null}
            </div>
            <div className="mgd-b" style={{ height, ['--hora' as string]: `${60 * ppm}px` }}>
              {l.map(({ m, a, b, izq, ancho }) => {
                const onClick = open(m);
                const fin2 = matrixEnded(m, today);
                const title = `${str(m.start)}–${str(m.end)} ${str(m.title)}${place(m) ? ` · ${place(m)}` : ''}${fin2 ? ` · ${vigencia(m, today)}` : ''}`;
                const style = { top: (a - A) * ppm, height: (b - a) * ppm - 2, left: `calc(${izq * 100}% + 1px)`, width: `calc(${ancho * 100}% - 2px)` };
                const cls = `mgb ${claseDe(m)} ${fin2 ? 'fin' : ''} ${(b - a) * ppm < 34 ? 'corto' : ''}`;
                const body = (
                  <>
                    <small>
                      {str(m.start)}–{str(m.end)}
                    </small>
                    <b>{str(m.title)}</b>
                    {gim ? (m.group ? <small>{str(m.group)}</small> : null) : place(m) ? <small>{place(m)}</small> : null}
                  </>
                );
                return onClick ? (
                  <button key={m.id} className={cls} style={style} title={title} onClick={onClick}>
                    {body}
                  </button>
                ) : (
                  <div key={m.id} className={cls} style={style} title={title}>
                    {body}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
