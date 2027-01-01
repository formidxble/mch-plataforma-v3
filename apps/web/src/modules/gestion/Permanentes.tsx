/**
 * Actividades permanentes (matriz semanal fija: talleres ACLE, reforzamientos, reuniones fijas y usos fijos de
 * espacios), como en la plataforma publicada: vista Lista por día y vista Semanal por hora. UTP crea, edita y
 * elimina (soft-delete) sobre `weekly_matrix` con `expectedRev`.
 */
import { FileText, LayoutGrid, Plus, Table2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isClosedYear } from '../../lib/anios';
import { toMin } from '../../lib/cobertura';
import { todayIso } from '../../lib/dates';
import { dayNum, DIAS, lanes, MATRIX_CATS, matrixClass, matrixEnded, vigencia } from '../../lib/horarios';
import { can } from '../../lib/nav';
import type { Rec } from '../../lib/sync';
import { useBooks, YearNotice } from '../../ui/books';
import { byId, str, useApp, useTables } from '../../ui/context';
import { Status } from '../../ui/kit';
import { usePedido, useRecordado } from '../../ui/recordar';
import { DataTable } from './DataTable';
import { MatrixEditor } from './MatrixEditor';
import { PHead, Pill } from './PHead';
import { Pestanas } from '../../ui/elegir';
import './horarios.css';
import { EnTitulo, PeriodoAnio } from '../../ui/Fecha';

const ppm = 1.25;
const hh = (n: number) => String(n).padStart(2, '0');

export function Permanentes() {
  const { user, info } = useApp();
  const core = useTables(['spaces', 'users']);
  const [year, setYear] = useState(info.activeYear);
  const g = useBooks(['weekly_matrix'], [`${year}-06-15`]);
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
  const [cat, setCat] = useRecordado('gestion/Permanentes.cat', '');
  const [onlyActive, setOnlyActive] = useRecordado('gestion/Permanentes.onlyActive', false);
  const [editing, setEditing] = useState<Rec | { day: number; category: string } | null>(null);
  // Desde la ficha de un taller («Cambiar horario o sala») se abre esa actividad.
  const [pedida, setPedida] = useState(pedido.get('abrir') ?? '');
  const today = todayIso();
  const spaces = byId(core.data.spaces ?? []);
  const all = (g.data.weekly_matrix ?? []).filter((m) => !m.deleted_at);
  const ended = all.filter((m) => matrixEnded(m, today)).length;
  const base = all.filter((m) => !onlyActive || !matrixEnded(m, today));
  const ms = base.filter((m) => !cat || m.category === cat);
  const canEdit = can(user, 'core.gestion_edit');
  const editable = canEdit && !closed;
  useEffect(() => {
    const m = pedida && editable ? all.find((x) => x.id === pedida) : undefined;
    if (!m) return;
    setEditing(m);
    setPedida('');
  });
  const place = (m: Rec) => [str(spaces.get(str(m.space_id))?.name), str(m.group)].filter(Boolean).join(' · ');
  const setView = (v: 'lista' | 'grid' | 'tabla') => {
    setVista(v);
    try {
      sessionStorage.setItem('mch:mat-vista', v);
    } catch {
      /* sin sessionStorage */
    }
  };
  const open = (m: Rec) => (editable ? () => setEditing(m) : undefined);

  return (
    <section className="page org">
      <PHead
        title="Actividades permanentes"
        sub="Matriz semanal fija: se repite cada semana de clases (no en feriados ni recesos)."
        actions={
          editable ? (
            <button className="btn dark sm" onClick={() => setEditing({ day: 1, category: cat || 'TALLER_ACLE' })}>
              <Plus size={15} aria-hidden="true" /> Actividad
            </button>
          ) : null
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
      <Pestanas
        label="Vista"
        value={vista === 'grid' || vista === 'tabla' ? vista : 'lista'}
        onChange={setView}
        opciones={[
          { id: 'lista', label: 'Lista', icon: <FileText size={15} aria-hidden="true" /> },
          { id: 'grid', label: 'Semanal', icon: <LayoutGrid size={15} aria-hidden="true" /> },
          { id: 'tabla', label: 'Tabla', icon: <Table2 size={15} aria-hidden="true" /> },
        ]}
      />
      <div className="pills scroll" role="group" aria-label="Categoría">
        <Pill on={!cat} onClick={() => setCat('')} count={base.length}>
          Todas
        </Pill>
        {MATRIX_CATS.map(([k, n]) => (
          <Pill key={k} on={cat === k} onClick={() => setCat(k)} count={base.filter((m) => m.category === k).length} dot={matrixClass({ category: k, id: '', rev: 0 })}>
            {n}
          </Pill>
        ))}
        {ended ? (
          <label className="check">
            <input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} /> Solo vigentes
          </label>
        ) : null}
      </div>
      {vista === 'tabla' ? <Tabla ms={ms} place={place} onOpen={editable ? setEditing : undefined} /> : vista === 'grid' ? <WeekGrid ms={ms} today={today} place={place} open={open} /> : <DayColumns ms={ms} today={today} place={place} open={open} editable={editable} onAdd={(day) => setEditing({ day, category: cat || 'TALLER_ACLE' })} />}
      {editable ? <p className="muted sm">Toca una actividad para editarla o eliminarla.</p> : null}
      {editing ? <MatrixEditor record={'id' in editing ? editing : null} defaults={'id' in editing ? undefined : editing} spaces={core.data.spaces ?? []} users={core.data.users ?? []} onClose={() => setEditing(null)} /> : null}
    </section>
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
        { label: 'Categoría', value: (m) => CATEGORIA.get(str(m.category)) ?? str(m.category) },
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
    <Comp className={`mat-it ${matrixClass(m)} ${fin ? 'fin' : ''}`} onClick={onClick}>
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
function WeekGrid({ ms, today, place, open }: ViewProps) {
  const ok = ms.filter((m) => !Number.isNaN(toMin(m.start)));
  const ini = ok.length ? Math.min(...ok.map((m) => toMin(m.start))) : 480;
  const fin = ok.length ? Math.max(...ok.map((m) => Math.max(toMin(m.end) || 0, toMin(m.start) + 30))) : 1080;
  const A = Math.floor(Math.min(ini, 480) / 60) * 60;
  const B = Math.ceil(Math.max(fin, 1020) / 60) * 60;
  const height = (B - A) * ppm;
  const perDay = [1, 2, 3, 4, 5].map((d) => lanes(ok.filter((m) => dayNum(m.day) === d)));
  const widths = perDay.map((l) => Math.max(2, ...l.map((x) => x.n)));
  return (
    <div className="mgrid-w">
      <div className="mgrid" style={{ gridTemplateColumns: `48px ${widths.map((n) => `minmax(${n * 76}px, ${n}fr)`).join(' ')}` }}>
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
            <div className="mgd-h">{DIAS[i + 1]}</div>
            <div className="mgd-b" style={{ height, ['--hora' as string]: `${60 * ppm}px` }}>
              {l.map(({ m, a, b, k, n }) => {
                const onClick = open(m);
                const fin2 = matrixEnded(m, today);
                const title = `${str(m.start)}–${str(m.end)} ${str(m.title)}${place(m) ? ` · ${place(m)}` : ''}${fin2 ? ` · ${vigencia(m, today)}` : ''}`;
                const style = { top: (a - A) * ppm, height: (b - a) * ppm - 2, left: `calc(${(k / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)` };
                const cls = `mgb ${matrixClass(m)} ${fin2 ? 'fin' : ''} ${(b - a) * ppm < 34 ? 'corto' : ''}`;
                const body = (
                  <>
                    <small>
                      {str(m.start)}–{str(m.end)}
                    </small>
                    <b>{str(m.title)}</b>
                    {place(m) ? <small>{place(m)}</small> : null}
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
