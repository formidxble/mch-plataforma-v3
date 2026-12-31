/**
 * Importar planillas (Mantenimiento): DOTACIÓN y horarios por curso con las cargas masivas de la plataforma
 * (`admin.importBatch`, JSON, CSV o `.xlsx` limpio, idempotentes). No se leen colores ni negritas de Excel: AGENTS.md §2.3.
 */
import { ArrowLeftRight, CalendarDays, Database, FileDown, FileText, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { DOTACION_TABLES, exportTables, IMPORTS, readImport, type ImportPlan } from '../../lib/cargas';
import { chunks } from '../../lib/csv';
import { downloadBytes } from '../../lib/descarga';
import { useApp } from '../../ui/context';
import { Modal } from '../../ui/kit';
import { navigate } from '../../ui/router';
import { fileName } from './cargaParts';
import { leerPlanArchivo } from './importXlsx';
import { MantPage, Note, PanelTitle } from './parts';
import { useStaffing } from './useStaffing';
import './mantenimiento.css';

export { leerPlanArchivo };

/** Envía los lotes con la carga masiva existente y muestra el avance. `revive`: recupera lo borrado (restaurar un respaldo). */
export interface Restauracion {
  /** Nombre del archivo del que se restaura. */
  origen: string;
  /** Registros vigentes hoy en esa tabla, para los años del archivo. */
  vigentes: (table: string, anios: number[]) => number;
  /** Descarga lo que hay ahora, para poder volver atrás. */
  respaldar: () => Promise<boolean>;
}
type EstadoTabla = 'pendiente' | 'enviando' | 'listo';
const ESTADO_TABLA: Record<EstadoTabla, string> = { pendiente: 'Pendiente', enviando: 'A medias', listo: 'Restaurado' };

export function ImportDialog({ title, plan, year, revive, onClose }: { title: string; plan: ImportPlan; year?: number; revive?: Restauracion; onClose: () => void }) {
  const { call, sync } = useApp();
  const [busy, setBusy] = useState(false);
  const stop = useRef(false);
  const [stopping, setStopping] = useState(false);
  useEffect(() => () => { stop.current = true; }, []);
  const close = () => {
    if (!busy) return onClose();
    stop.current = true;
    setStopping(true);
  };
  const [log, setLog] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [estado, setEstado] = useState<Record<string, EstadoTabla>>({});
  const [respaldo, setRespaldo] = useState('');
  const [sinRespaldo, setSinRespaldo] = useState(false);
  const anios = (p: ImportPlan['parts'][number]) => [...new Set(p.records.map((r) => Number(r.anio)).filter(Number.isInteger))].sort();
  const faltan = plan.parts.filter((p) => p.records.length && estado[p.table] !== 'listo');
  const total = plan.parts.reduce((t, p) => t + p.records.length, 0);
  const label = (table: string) => IMPORTS.find((i) => i.table === table)?.label ?? table;
  const go = async () => {
    stop.current = false;
    setStopping(false);
    setLog([]);
    let procesados = 0;
    let lote = '';
    setBusy(true);
    try {
      for (const p of plan.parts) {
        const def = IMPORTS.find((i) => i.table === p.table);
        if (!def || !p.records.length) continue;
        let applied = 0;
        let unchanged = 0;
        setEstado((e) => ({ ...e, [p.table]: 'enviando' }));
        const lots = chunks(p.records, 500);
        for (let i = 0; i < lots.length; i++) {
          setLog((l) => [...l.filter((x) => !x.startsWith('Enviando')), `Enviando ${label(p.table)}: lote ${i + 1} de ${lots.length}…`]);
          lote = `${def.service} · ${label(p.table)} · lote ${i + 1} de ${lots.length}`;
          const res = await call<{ applied: number; unchanged: number }>(def.service, 'admin.importBatch', { table: p.table, records: lots[i], ...(def.year && year ? { year } : {}), ...(revive ? { revive: true } : {}) });
          procesados += lots[i]!.length;
          applied += res.applied;
          unchanged += res.unchanged;
          if (stop.current) {
            void sync.sync([p.table], def.year && year ? { year } : {}).catch(() => {});
            setLog((l) => [...l.filter((x) => !x.startsWith('Enviando')), `${label(p.table)} · lote ${i + 1} de ${lots.length}. ${applied} aplicados y ${unchanged} sin cambios. Se detuvo el envío. Registros pendientes: ${total - procesados}. Los lotes procesados quedaron guardados.`]);
            return;
          }
        }
        setEstado((e) => ({ ...e, [p.table]: 'listo' }));
        setLog((l) => [...l.filter((x) => !x.startsWith('Enviando')), `${label(p.table)}: ${applied} aplicados, ${unchanged} sin cambios.`]);
        void sync.sync([p.table], def.year && year ? { year } : {}).catch(() => {});
      }
      setDone(true);
    } catch (err) {
      setLog((l) => [...l.filter((x) => !x.startsWith('Enviando')), `Se detuvo en ${lote}. ${procesados} registros confirmados y ${total - procesados} sin confirmar. ${(err as Error).message}. Los lotes anteriores quedaron guardados; puede reintentar (cargar de nuevo no duplica registros).`]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={close} wide>
      <div className="form">
        {revive ? (
          <>
            <p>
              Origen: <strong>{revive.origen}</strong>. Se reemplazan los registros con el mismo id y se recuperan los eliminados; lo que no está en el archivo no cambia.
            </p>
            <div className="m-table-wrap">
              <table className="m-table m-table--dense">
                <thead>
                  <tr>
                    <th>Contenido</th>
                    <th>Año de destino</th>
                    <th>Servicio</th>
                    <th className="t-num">En el archivo</th>
                    <th className="t-num">Vigentes hoy</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.parts.map((p) => (
                    <tr key={p.table}>
                      <td>{label(p.table)}</td>
                      <td>{anios(p).join(', ') || 'sin especificar'}</td>
                      <td>{IMPORTS.find((i) => i.table === p.table)?.service}</td>
                      <td className="t-num">{p.records.length}</td>
                      <td className="t-num">{revive.vigentes(p.table, anios(p))}</td>
                      <td>{ESTADO_TABLA[estado[p.table] ?? 'pendiente']}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}
        {plan.parts.length && !revive ? (
          <ul className="m-list">
            {plan.parts.map((p) => (
              <li key={p.table}>
                <strong>{label(p.table)}</strong>: {p.records.length} registros leídos
              </li>
            ))}
          </ul>
        ) : null}
        {revive && plan.parts.length ? (
          <div className="m-subbox m-subbox--flat">
            {respaldo ? (
              <p className="m-p" role="status">
                Respaldo de lo vigente descargado a las {respaldo}.
              </p>
            ) : (
              <>
                <div className="m-actions m-actions--left">
                  <button
                    className="m-btn"
                    disabled={busy}
                    onClick={async () => {
                      if (await revive.respaldar()) setRespaldo(new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }));
                    }}
                  >
                    <FileDown size={16} aria-hidden="true" /> Descargar respaldo de lo vigente
                  </button>
                </div>
                <label className="m-check">
                  <input type="checkbox" checked={sinRespaldo} disabled={busy} onChange={(e) => setSinRespaldo(e.target.checked)} /> Continuar sin respaldo
                </label>
              </>
            )}
          </div>
        ) : null}
        {revive && !busy && !done && log.length && faltan.length ? (
          <p className="alert warn" role="alert">
            Restauración parcial. Falta: {faltan.map((p) => `${label(p.table)} (${IMPORTS.find((i) => i.table === p.table)?.service})`).join(', ')}. Al continuar se envía de nuevo sin duplicar registros.
          </p>
        ) : null}
        {plan.errors.length ? (
          <div className="alert error">
            <strong>{plan.errors.length} problemas</strong>
            <ul>
              {plan.errors.slice(0, 12).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {plan.parts.length ? (
          <details>
            <summary>Vista previa (primeros 3 de {label(plan.parts[0]!.table)})</summary>
            <pre className="preview">{JSON.stringify(plan.parts[0]!.records.slice(0, 3), null, 2)}</pre>
          </details>
        ) : null}
        {log.length ? (
          <ul className="plain">
            {log.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        ) : null}
        <div className="row end">
          <button className="ghost" onClick={close} disabled={busy && stopping}>
            {busy ? (stopping ? 'Esperando el lote actual…' : 'Detener después de este lote') : done ? 'Cerrar' : 'Cancelar'}
          </button>
          {!done ? (
            <button onClick={() => void go()} disabled={busy || plan.errors.length > 0 || total === 0 || (!!revive && !respaldo && !sinRespaldo)}>
              {revive ? (log.length ? 'Continuar la restauración' : `Restaurar ${total} registros`) : `Importar ${total} registros`}
            </button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

/** Botón que abre un archivo y lo deja listo para revisar antes de importar. */
export function FileButton({ label, accept, primary, onText, onFile }: { label: string; accept: string; primary?: boolean; onText?: (text: string, name: string) => void; onFile?: (file: File) => void | Promise<void> }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={`m-btn ${primary ? 'm-btn--primary' : ''}`} onClick={() => ref.current?.click()}>
        <Upload size={16} aria-hidden="true" /> {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        hidden
        aria-label={label}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (onFile) await onFile(f);
          else if (onText) onText(await f.text(), f.name);
        }}
      />
    </>
  );
}

const isSpreadsheet = (name: string) => /\.(xlsx?|ods)$/i.test(name);
const SPREADSHEET_ERR = 'Use el selector de archivo compatible con .xlsx limpio, CSV o JSON exportado por esta utilidad.';

/** Lee una carga de texto; los libros de Excel se leen mediante `leerPlanArchivo`. */
export const planDeArchivo = (text: string, name: string, allowed: readonly string[], fallback: string): ImportPlan => (isSpreadsheet(name) ? { parts: [], errors: [SPREADSHEET_ERR] } : readImport(text, allowed, fallback));

export function Importar() {
  const s = useStaffing();
  const { info } = useApp();
  const [dialog, setDialog] = useState<{ title: string; plan: ImportPlan; year?: number } | null>(null);
  const [dotTable, setDotTable] = useState<(typeof DOTACION_TABLES)[number]>('staffing_teachers');
  const [table, setTable] = useState(IMPORTS[0]!.table);
  const [year, setYear] = useState(String(info.activeYear));
  const def = IMPORTS.find((i) => i.table === table)!;

  const openFile = async (title: string, file: File, allowed: readonly string[], fallback: string, y?: number) => {
    const plan = await leerPlanArchivo(file, allowed, fallback);
    setDialog({ title, plan, ...(y ? { year: y } : {}) });
  };
  const exportDotacion = () => {
    const json = exportTables({ staffing_config: s.cfg ? [s.cfg] : [], staffing_teachers: s.teachers, staffing_assignments: s.assignments });
    downloadBytes(fileName(`DOTACION ${s.anio}.json`), json, 'application/json');
  };

  return (
    <MantPage title="Importar planillas" lede="Cargue las planillas que ya usa el colegio (JSON, CSV o .xlsx limpio con solo valores planos). Todo se revisa antes de guardar y puede volver a cargarse cuando cambien.">
      <div className="m-grid-2">
        <section className="m-panel">
          <PanelTitle icon={<FileText size={18} aria-hidden="true" />}>DOTACIÓN {s.anio}</PanelTitle>
          <p className="m-p">
            Lee la DOTACIÓN completa en tres tablas: <strong>docentes</strong> (nombre, departamento, ciclo, horas de contrato SR/SEP/PIE titular y contrata, horas SEP y otras funciones), <strong>asignaciones</strong> (curso × asignatura → docente y horas, talleres, plan diferenciado y electivos) y la <strong>configuración {s.anio}</strong> (cursos, PIE y tabla 6535).
          </p>
          <ul className="m-ul">
            <li>
              Acepta el <strong>JSON exportado</strong> por esta utilidad, un <strong>CSV por tabla</strong> o un <strong>.xlsx limpio</strong> (solo valores planos y encabezados; no se leen colores ni negritas).
            </li>
            <li>
              Cada fila lleva su id (<code>stt_…</code>, <code>sta_…</code>, <code>stc_{s.anio}</code>): volver a cargar el mismo archivo no duplica registros.
            </li>
            <li>Los docentes que aún no tienen cuenta quedan sin vincular; luego use «Vincular IDs con la plataforma».</li>
            <li>Los electivos se reparten en franjas en Asignación (SR) y los horarios ya armados se conservan.</li>
          </ul>
          <div className="m-actions m-actions--left">
            <FileButton label="Elegir DOTACIÓN (JSON, CSV o XLSX)" accept=".json,.csv,.txt,.xlsx,.xls" primary onFile={(file) => openFile(`Importar DOTACIÓN ${s.anio}`, file, DOTACION_TABLES, dotTable)} />
            <button className="m-btn" onClick={exportDotacion}>
              <FileDown size={16} aria-hidden="true" /> Exportar DOTACIÓN {s.anio}
            </button>
          </div>
          <label className="m-field m-field--inline m-small">
            <span className="m-field__label">Si es un CSV o .xlsx de una sola hoja, es la tabla de</span>
            <select className="m-input m-input--auto" value={dotTable} onChange={(e) => setDotTable(e.target.value as (typeof DOTACION_TABLES)[number])}>
              <option value="staffing_teachers">docentes</option>
              <option value="staffing_assignments">asignaciones</option>
              <option value="staffing_config">configuración del año</option>
            </select>
          </label>
        </section>
        <section className="m-panel">
          <PanelTitle icon={<CalendarDays size={18} aria-hidden="true" />}>Horarios por curso</PanelTitle>
          <p className="m-p">
            Lee los bloques de los horarios por curso del año planificado: una fila por bloque con la asignación (<code>A:sta_…</code>) o la franja (<code>F:Electivo 1</code>), el día (<code>dia</code>, 0 = lunes), el bloque de la jornada (<code>p</code>, desde 0) y cuántos bloques seguidos ocupa (<code>len</code>).
          </p>
          <ul className="m-ul">
            <li>Cada clase se vincula con la asignación del curso (misma asignatura) y así ocupa al docente.</li>
            <li>«Electivo 1, 2…» se vincula con la franja del mismo nombre.</li>
            <li>Acepta JSON, CSV y .xlsx limpio (solo valores planos de celdas y encabezados).</li>
          </ul>
          <div className="m-actions m-actions--left">
            <FileButton label="Elegir archivo de horarios" accept=".json,.csv,.txt,.xlsx,.xls" primary onFile={(file) => openFile('Importar horarios por curso', file, ['staffing_sessions'], 'staffing_sessions')} />
          </div>
        </section>
      </div>

      <section className="m-panel">
        <PanelTitle icon={<ArrowLeftRight size={18} aria-hidden="true" />}>Trabajar con otro programa de horarios</PanelTitle>
        <p className="m-p">Si distribuye los horarios en otro programa, use esta utilidad para preparar los datos y para revisar el resultado:</p>
        <ol className="m-ol">
          <li>
            <strong>FET</strong> (libre): en{' '}
            <button className="m-link" onClick={() => navigate('/mantenimiento/fet')}>
              <strong>Parámetros y FET</strong>
            </button>{' '}
            exporte el archivo <code>.fet</code>, ábralo y genere en FET, e importe ahí mismo el resultado (<code>.fet</code> o <code>_activities.xml</code>).
          </li>
          <li>
            Otro programa: exporte la lista de clases (curso, asignatura, docente, horas, sala y franja) desde{' '}
            <button className="m-link" onClick={() => navigate('/mantenimiento/entrega')}>
              <strong>Entrega de carga → Excel consolidado</strong>
            </button>{' '}
            (hoja "Detalle por asignación"), arme los horarios y cargue el resultado como horarios por curso.
          </li>
          <li>La utilidad genera los horarios de cada docente, revisa choques y calcula la ocupación de salas.</li>
        </ol>
      </section>

      <section className="m-panel">
        <PanelTitle icon={<Database size={18} aria-hidden="true" />}>Cargas masivas (JSON, CSV o XLSX)</PanelTitle>
        <p className="m-p">Otras tablas de la plataforma. El archivo se lee en este navegador (solo valores planos, sin colores ni negritas) y solo se envían los registros; primera fila con los nombres de campo e «id» con el prefijo de la tabla.</p>
        <div className="m-toolbar">
          <label className="m-field">
            <span className="m-field__label">Tabla</span>
            <select className="m-input m-input--auto" value={table} onChange={(e) => setTable(e.target.value)}>
              {IMPORTS.map((i) => (
                <option key={i.table} value={i.table}>
                  {i.label} ({i.table})
                </option>
              ))}
            </select>
          </label>
          {def.year ? (
            <label className="m-field">
              <span className="m-field__label">Año</span>
              <input className="m-input m-input--num" type="number" value={year} onChange={(e) => setYear(e.target.value)} />
            </label>
          ) : null}
          <FileButton label="Elegir archivo" accept=".csv,.json,.txt,.xlsx,.xls" onFile={(file) => openFile(`Cargar ${def.label}`, file, [table], table, def.year ? Number(year) : undefined)} />
        </div>
        <Note>
          Prefijo de id: <code>{def.prefix}</code>. Las listas u objetos se escriben como JSON en la celda. Reimportar el mismo archivo no duplica registros.
        </Note>
      </section>
      {dialog ? <ImportDialog title={dialog.title} plan={dialog.plan} {...(dialog.year ? { year: dialog.year } : {})} onClose={() => setDialog(null)} /> : null}
    </MantPage>
  );
}
