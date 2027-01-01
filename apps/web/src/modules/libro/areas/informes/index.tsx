/**
 * Imprimir y reportes: `/libro/informes[/<informe>[/<estudiante|curso>/<id>]]` y `/libro/informes/presentaciones`.
 * Se elige el informe, de quién y con qué opciones; se ve tal como saldrá y se imprime, se guarda en PDF o va a Excel.
 */
import { FileSpreadsheet, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { downloadBytes, XLSX_MIME } from '../../../../lib/descarga';
import { PERIODOS, rangoPeriodo } from '../../../../lib/libroEntrevistas';
import { armarInforme, FIRMAS_INFORME, enLista, hojasInforme, informesDe, nombreArchivo, PARTES_FICHA, veFuncionarios, type Alcance, type DefInforme, type Opciones } from '../../../../lib/libroInformes';
import type { FuentesPresentacion } from '../../../../lib/libroPresentaciones';
import { esPrebasica } from '../../../../lib/libroPlanillas';
import { coincideEstudiante, nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { displayName, type SessionUser } from '../../../../lib/session';
import { buildXlsx } from '../../../../lib/xlsx';
import { personName, str, useApp, useTables } from '../../../../ui/context';
import { navigate } from '../../../../ui/router';
import { Check, Empty, Page, Select, Status, TextInput } from '../../ui';
import { Certificados } from '../cartas/Certificados';
import { useBase, useImprimir } from '../cartas/comun';
import { Anios } from '../reuniones';
import { cursosDe, ElegirCursos, puedeAbrir } from './alcance';
import { useFuentes } from './datos';
import { Hoja } from './Hoja';
import { Presentaciones } from './Presentaciones';
import { Pestanas } from '../../../../ui/elegir';
import './informes.css';
import { EnTitulo } from '../../../../ui/Fecha';

const BASE = '/libro/informes';
const ALCANCE: Record<Alcance, string> = { todos: 'Todos los cursos', ciclo: 'Un ciclo', curso: 'Un curso', estudiante: 'Un estudiante' };

const certifica = (u: SessionUser) => can(u, 'libro.edit_fichas');

function Secciones({ actual }: { actual: 'informes' | 'presentaciones' | 'certificados' }) {
  const { user } = useApp();
  const opciones = [{ id: 'informes', label: 'Informes' }, { id: 'presentaciones', label: 'Presentaciones' }, ...(certifica(user) ? [{ id: 'certificados', label: 'Certificados' }] : [])];
  return (
    <div className="inf-np">
      <Pestanas label="Secciones de informes" opciones={opciones} value={actual} onChange={(t) => navigate(t === 'informes' ? BASE : `${BASE}/${t}`)} />
    </div>
  );
}

export default function Area({ path }: { path: string }) {
  const { user } = useApp();
  return path.split('/')[3] === 'certificados' && certifica(user) ? <PaginaCertificados /> : <Informes path={path} />;
}

/** Certificados con folio: se emiten en el año activo y no dependen de los datos de los informes. */
function PaginaCertificados() {
  const base = useBase();
  const libro = useTables(['student_events']);
  const [nodo, imprimir] = useImprimir();
  return (
    <Page title="Imprimir y reportes">
      <Status loading={libro.loading || base.loading} error={libro.error ?? base.error} onRetry={() => (void libro.refresh(), base.refresh())} />
      <Secciones actual="certificados" />
      <Certificados base={base} eventos={libro.data.student_events ?? []} imprimir={imprimir} />
      {nodo}
    </Page>
  );
}

function Informes({ path }: { path: string }) {
  const { user, info } = useApp();
  const [, , , pedido = '', quien = '', id = ''] = path.split('/').map(decodeURIComponent);
  const [year, setYear] = useState(info.activeYear);
  const { f, loading, error, refresh } = useFuentes(year);
  const lista = informesDe(user);
  const def = lista.find((x) => x.id === pedido) ?? lista.find((x) => x.id === 'curso')!;
  const pres = pedido === 'presentaciones';
  if (!can(user, 'libro.reports')) return <Page title="Imprimir y reportes"><Empty>Su perfil no tiene acceso a los informes del Libro. Lo que usted registró está en <a href="#/libro/mis-acciones">Lo que registré</a>.</Empty></Page>;
  return (
    <Page title="Imprimir y reportes" subtitle="Elija un informe, revise cómo saldrá y luego imprímalo, guárdelo en PDF o llévelo a Excel">
      <Status loading={loading} error={error} onRetry={refresh} />
      <EnTitulo>
        <Anios year={year} onChange={setYear} />
      </EnTitulo>
      <Secciones actual={pres ? 'presentaciones' : 'informes'} />
      {pres ? (
        <Presentaciones f={f} cargando={loading && !f.students.length} emisor={displayName(user)} />
      ) : (
        <div className="inf-grid">
          <nav className="inf-lista inf-np" aria-label="Informes">
            {(['Estudiante', 'Curso', 'Seguimiento', 'Funcionarios'] as const).map((g) => [
              <h2 key={g}>{g}</h2>,
              ...enLista(lista).filter((x) => x.grupo === g).map((x) => (
                <a key={x.id} href={`#${BASE}/${x.id}`} aria-current={x.id === (def.vista?.de ?? def.id) ? 'page' : undefined}>
                  {x.label}
                </a>
              )),
            ])}
          </nav>
          <Uno key={`${def.id}/${quien}/${id}`} def={def} lista={lista} f={f} quien={quien} id={id} cargando={loading && !f.students.length} />
        </div>
      )}
    </Page>
  );
}

function BuscarEstudiante({ f, onChange }: { f: FuentesPresentacion; onChange: (id: string) => void }) {
  const [q, setQ] = useState('');
  const l = q.trim().length < 2 ? [] : f.students.filter((x) => coincideEstudiante(x, q)).slice(0, 8);
  return (
    <div className="field inf-buscar">
      <label htmlFor="inf-est">Estudiante</label>
      <input id="inf-est" type="search" placeholder="Nombre o RUN" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      {l.length ? (
        <ul className="reg-sug">
          {l.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => onChange(x.id)}>
                {nombreLista(x)} <small>{str(f.courses.find((c) => c.id === x.course_id)?.name)}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Uno({ def, lista, f, quien, id, cargando }: { def: DefInforme; lista: DefInforme[]; f: FuentesPresentacion; quien: string; id: string; cargando: boolean }) {
  const { user } = useApp();
  const [alcance, setAlcance] = useState<Alcance>(def.alcances.includes(quien as Alcance) ? (quien as Alcance) : def.alcances[0]!);
  const [ciclo, setCiclo] = useState('');
  const [curso, setCurso] = useState(quien === 'curso' ? id : '');
  const [estudiante, setEstudiante] = useState(quien === 'estudiante' ? id : '');
  const verTodos = veFuncionarios(user);
  const [persona, setPersona] = useState(user.id);
  const [periodo, setPeriodo] = useState('anio');
  const [fechas, setFechas] = useState<[string, string]>([`${f.year}-03-01`, f.hoy]);
  const [destino, setDestino] = useState<Opciones['destino']>('familia');
  const [sensibles, setSensibles] = useState(false);
  const [nombrar, setNombrar] = useState(false);
  const [completo, setCompleto] = useState(true);
  const [filtro, setFiltro] = useState(def.filtro?.opciones[0]?.id ?? '');
  const [partes, setPartes] = useState<string[]>(PARTES_FICHA.map((p) => p.id));
  const [firmas, setFirmas] = useState<string[]>(def.firmas);
  const k = cursosDe(f.courses, alcance, ciclo, curso);
  const parvularia = esPrebasica(f.courses.find((c) => c.id === k.curso));
  const st = f.students.find((x) => x.id === estudiante);
  const uno = alcance === 'estudiante';
  const paraFamilia = def.familia === true && (uno || def.id === 'ficha');
  const [desde, hasta] = periodo === 'fechas' ? fechas : rangoPeriodo(f.year, periodo);
  const nombreEmisor = displayName(user);
  const opciones: Opciones = {
    tipo: def.id,
    cursos: uno ? (st ? [str(st.course_id)] : []) : k.ids,
    estudianteId: uno ? estudiante || '-' : '',
    alcance: uno ? '' : k.texto,
    personaId: verTodos ? persona : user.id,
    desde,
    hasta,
    periodo: periodo === 'fechas' ? `${desde.split('-').reverse().join('-')} al ${hasta.split('-').reverse().join('-')}` : periodo === 'anio' ? `Año ${f.year}` : `${PERIODOS.find((p) => p.value === periodo)?.label} ${f.year}`,
    destino: paraFamilia ? destino : 'interno',
    sensibles: def.sensibles === true && sensibles,
    nombrar: def.nombrar === true && nombrar,
    filtro,
    detalle: completo ? 'completo' : 'resumen',
    partes,
    firmas,
    emisor: { id: user.id, nombre: nombreEmisor, cargo: str(f.users.get(user.id)?.cargo) },
  };
  const clave = JSON.stringify(opciones);
  const hojas = useMemo(() => (uno && !st ? [] : armarInforme(f, opciones)), [f, clave]);
  const avisos = [...new Set(hojas.flatMap((x) => x.avisos))];
  const alterna = (l: string[], v: string, on: boolean) => (on ? [...l, v] : l.filter((x) => x !== v));
  const conTexto = ['ficha', 'vida', 'funcionario'].includes(def.id);
  const listo = hojas.length > 0 && !cargando;
  return (
    <div>
      <section className="lib-card inf-opciones inf-np">
        <div className="inf-movil">
          <Select label="Informe" value={def.vista?.de ?? def.id} onChange={(v) => navigate(`${BASE}/${v}`)} options={[...enLista(lista), ...(def.enPantalla ? [def] : [])].map((x) => ({ value: x.id, label: x.label }))} />
        </div>
        <p className="muted">{def.ayuda}</p>
        <div className="inf-destino">
          {paraFamilia ? (
            <Select
              label="Para quién"
              value={destino}
              onChange={(v) => {
                setDestino(v as Opciones['destino']);
                // Cambiar el destino vuelve a dejar fuera lo sensible: se elige de nuevo a conciencia.
                setSensibles(false);
                setNombrar(false);
              }}
              options={[
                { value: 'familia', label: 'La familia u otra institución' },
                { value: 'interno', label: 'Uso interno del colegio' },
              ]}
            />
          ) : (
            <p>
              <strong>Para uso interno del colegio.</strong>
            </p>
          )}
          <p className="muted small" data-testid="inf-excluye">
            {opciones.destino === 'familia' ? 'Queda fuera: lo reservado y los registros sensibles. Se revisa otra vez al cambiar el destinatario.' : opciones.sensibles || opciones.nombrar ? 'Incluye información que no se entrega a familias ni a terceros.' : 'Queda fuera: lo reservado, los registros sensibles y los nombres en convivencia, salud y PIE.'}
          </p>
        </div>
        <div className="inf-campos">
          {def.vista ? <Select label="Cómo verla" value={def.id} onChange={(v) => navigate(alcance === 'curso' && k.curso ? `${BASE}/${v}/curso/${encodeURIComponent(k.curso)}` : `${BASE}/${v}`)} options={lista.filter((x) => x.vista?.de === def.vista!.de).map((x) => ({ value: x.id, label: x.vista!.label }))} /> : null}
          {def.alcances.length > 1 ? <Select label="De quién" value={alcance} onChange={(v) => setAlcance(v as Alcance)} options={def.alcances.map((a) => ({ value: a, label: ALCANCE[a] }))} /> : null}
          {uno ? (
            st ? (
              <div className="field">
                <span className="reg-chip">
                  {nombreLista(st)} <button type="button" aria-label="Cambiar de estudiante" onClick={() => setEstudiante('')}>×</button>
                </span>
              </div>
            ) : (
              <BuscarEstudiante f={f} onChange={setEstudiante} />
            )
          ) : (
            <ElegirCursos courses={f.courses} alcance={alcance} ciclo={k.ciclo} curso={k.curso} onCiclo={setCiclo} onCurso={setCurso} />
          )}
          {def.id === 'funcionario' && verTodos ? (
            <Select
              label="Funcionario"
              value={persona}
              onChange={setPersona}
              options={[{ value: 'todos', label: 'Todos (uno por página)' }, ...[...f.users.values()].filter((u) => u.status === 'active' || u.id === persona).sort((a, b) => personName(a).localeCompare(personName(b), 'es')).map((u) => ({ value: u.id, label: personName(u) }))]}
            />
          ) : null}
          {def.periodo ? <Select label="Período" value={periodo} onChange={setPeriodo} options={[...PERIODOS, { value: 'fechas', label: 'Entre dos fechas' }]} /> : null}
          {def.periodo && periodo === 'fechas' ? (
            <>
              <TextInput label="Desde" type="date" value={fechas[0]} onChange={(v) => v && setFechas([v, fechas[1]])} />
              <TextInput label="Hasta" type="date" value={fechas[1]} onChange={(v) => v && setFechas([fechas[0], v])} />
            </>
          ) : null}
          {def.filtro ? <Select label={def.filtro.label} value={filtro} onChange={setFiltro} options={def.filtro.opciones.map((x) => ({ value: x.id, label: x.label }))} /> : null}
        </div>
        <div className="inf-checks">
          {def.sensibles ? <Check label="Incluir registros sensibles que puedo ver" checked={sensibles} onChange={setSensibles} /> : null}
          {def.nombrar && !uno ? <Check label="Nombrar estudiantes en convivencia, salud y PIE" checked={nombrar} onChange={setNombrar} /> : null}
          {conTexto ? <Check label="Texto completo de cada registro" checked={completo} onChange={setCompleto} /> : null}
        </div>
        {def.id === 'ficha' ? (
          <details>
            <summary>Qué incluye la ficha</summary>
            <div className="inf-checks">
              {PARTES_FICHA.map((p) => (
                <Check key={p.id} label={p.label} checked={partes.includes(p.id)} onChange={(on) => setPartes(alterna(partes, p.id, on))} />
              ))}
            </div>
          </details>
        ) : null}
        <details>
          <summary>Firmas{firmas.length ? ` (${firmas.length})` : ''}</summary>
          <div className="inf-checks">
            {FIRMAS_INFORME.filter((x) => (x.id !== 'funcionario' || def.id === 'funcionario') && (x.id !== 'apoderado' || uno || def.id === 'ficha')).map((x) => (
              <Check key={x.id} label={x.label} checked={firmas.includes(x.id)} onChange={(on) => setFirmas(alterna(firmas, x.id, on))} />
            ))}
          </div>
        </details>
        {opciones.sensibles || opciones.nombrar ? (
          <ul className="inf-avisos fuerte" role="alert">
            {opciones.sensibles ? <li>{opciones.destino === 'familia' ? 'Va a entregar un documento con registros sensibles. Léalo completo antes y confirme que corresponde que los conozca quien lo recibe.' : 'Incluye registros sensibles: compártalo solo con quienes participan del caso.'}</li> : null}
            {opciones.nombrar ? <li>Nombra estudiantes en convivencia, salud o PIE: no lo use en reuniones abiertas ni con apoderados.</li> : null}
          </ul>
        ) : null}
        {avisos.length ? (
          <ul className="inf-avisos" data-testid="inf-avisos">
            {avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        ) : null}
        <div className="inf-acciones">
          <button className="lib-primary" disabled={!listo} onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Imprimir o guardar PDF
          </button>
          <button className="lib-btn" disabled={!listo} onClick={() => downloadBytes(hojas.length > 1 ? `${def.id}-${f.year}.xlsx` : nombreArchivo(hojas[0]!, 'xlsx'), buildXlsx(hojasInforme(hojas)), XLSX_MIME)}>
            <FileSpreadsheet size={16} aria-hidden="true" /> Excel
          </button>
          {hojas.length > 1 ? <span className="muted small">{hojas.length} documentos, uno por página</span> : null}
        </div>
      </section>
      {def.id === 'rendimiento' && alcance === 'curso' && parvularia ? (
        <p className="lib-card inf-np">
          En Prekínder y Kínder no se informan notas: se entrega el <a href={`#/cursos/${encodeURIComponent(k.curso)}?ver=informe-hogar`}>informe al hogar</a>.
        </p>
      ) : listo ? hojas.map((x, i) => <Hoja key={i} x={x} emisor={nombreEmisor} />) : <Empty>{cargando ? 'Cargando los datos del Libro…' : uno ? 'Busque a un estudiante para ver su informe.' : 'No hay datos con este criterio.'}</Empty>}
      <Otros />
    </div>
  );
}

/** Lo que cada área ya imprime por su cuenta. */
const OTROS: [string, string][] = [
  ['/libro/reuniones', 'Actas de reuniones'],
  ['/libro/consejo', 'Resumen de curso y acta del consejo'],
  ['/libro/informe-hogar', 'Informe al hogar (Prekínder y Kínder, en vez de notas)'],
  ['/libro/asistencia/planilla', 'Planilla de asistencia'],
  ['/libro/entrevistas/cartas', 'Cartas de compromiso'],
  ['/libro/traspaso', 'Fichas de traspaso'],
  ['/libro/riesgos', 'Riesgos del curso'],
  ['/libro/resultados', 'Resultados DIA y otros'],
  ['/libro/planes/revision', 'Planes individuales y de curso'],
  ['/libro/entrevistas/ficha-en-blanco', 'Ficha de entrevista en blanco'],
  ['/libro/enfermeria', 'Declaración de accidente escolar'],
  ['/libro/sin-reportes', 'Registros por curso y estudiantes sin registros'],
];
function Otros() {
  const { user } = useApp();
  return (
    <section className="lib-card inf-np" style={{ marginTop: 16 }}>
      <h2 className="lib-h2">Otros documentos que se imprimen en su propia área</h2>
      <div className="inf-otros">
        {OTROS.filter(([p]) => puedeAbrir(user, p)).map(([p, t]) => (
          <a key={p} href={`#${p}`}>
            {t}
          </a>
        ))}
      </div>
    </section>
  );
}
