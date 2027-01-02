/**
 * Conciliación de la matrícula anual (V3.1 D): compara la exportación del proceso con la plataforma y aplica, por lotes, solo lo
 * que una persona aprobó en cada fila. Leer un archivo no escribe nada.
 */
import { ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EnrollmentBatchResult, EnrollmentDetailResult, EnrollmentListResult } from '../../../../../../../backends/shared/enrollment';
import { friendlyError } from '../../../../lib/api';
import { todayIso } from '../../../../lib/dates';
import { downloadBytes } from '../../../../lib/descarga';
import { nombreDe, type HojaLeida } from '../../../../lib/libroPlanillas';
import { claveFila, MENSAJES, previsualizarMatricula, type FilaAnual } from '../../../../lib/matriculaAnual';
import { can } from '../../../../lib/nav';
import type { Rec } from '../../../../lib/sync';
import { str, useApp, useOnce } from '../../../../ui/context';
import { Badge, TextInput } from '../../../../ui/kit';
import { ESTADOS } from '../../../secretaria/matricula';
import { Entrada, Pagina, useNucleo } from './comun';
import {
  aplicadasEn,
  aplicar,
  aprobableEnGrupo,
  aprobar,
  claveGuardada,
  ESTADO_FILA,
  esperaNumero,
  estadoDe,
  etiqueta,
  faltaFecha,
  fichasParaComparar,
  ingresoDudoso,
  matriculasDe,
  identificador,
  impedimento,
  loteDe,
  nombreArchivo,
  pendientes,
  ponerAlDia,
  prevista,
  problemas,
  propias,
  propuestos,
  reporte,
  soloOmitir,
  usadasPor,
  type Decision,
  type Decisiones,
  type Eleccion,
  type Entorno,
  type EstadoFila,
  type Usadas,
} from './conciliacion';
import { guardado } from './conciliacionGuardada';

const TONO: Record<EstadoFila, 'neutral' | 'ok' | 'warn' | 'danger' | 'info'> = { revisar: 'warn', bloqueada: 'danger', por_aprobar: 'neutral', cambio: 'warn', rechazada: 'danger', lista: 'info', aplicada: 'ok', omitida: 'neutral', al_dia: 'neutral', no_aplica: 'neutral' };
const ORDEN = Object.keys(ESTADO_FILA) as EstadoFila[];
const POR_PAGINA = 40;

interface Datos {
  anio: number;
  actual: EnrollmentListResult;
  previas: EnrollmentListResult['enrollments'];
}

export function MatriculaAnual() {
  const { user, info, api, toast } = useApp();
  const n = useNucleo();
  // En el último trimestre se prepara el año siguiente.
  const [anio, setAnio] = useState(() => info.activeYear + (todayIso() >= `${info.activeYear}-10-01` ? 1 : 0));
  const [hojas, setHojas] = useState<HojaLeida[] | null>(null);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [decisiones, setDecisiones] = useState<Decisiones>({});
  const [elecciones, setElecciones] = useState<Record<string, Eleccion>>({});
  const [filtro, setFiltro] = useState<EstadoFila | ''>('');
  const [cuantas, setCuantas] = useState(POR_PAGINA);
  const [abierta, setAbierta] = useState('');
  const [aviso, setAviso] = useState<{ tono: 'ok' | 'error' | 'warn'; texto: string } | null>(null);
  const [avance, setAvance] = useState(0);
  const [guardadas, setGuardadas] = useState(0);
  const [ocupado, once] = useOnce();
  const sesion = useRef(guardado.sesion());
  const puedeTodo = user.courses.includes('*');

  const lote = useMemo(() => (hojas ? loteDe(hojas, anio) : ''), [hojas, anio]);

  useEffect(() => {
    void guardado.lotes(user.id).then((l) => setGuardadas(Object.values(l).filter((x) => x.anio === anio).length));
  }, [user.id, anio, hojas]);

  /** Lee las matrículas del servidor y retoma lo decidido para este mismo archivo. */
  const cargar = async (h: HojaLeida[], a: number) => {
    const pedir = async (x: number) => (await api.call<EnrollmentListResult>('API_CORE', 'enrollment.list', { anio: x })).data;
    const [actual, previas] = await Promise.all([pedir(a), pedir(a - 1), n.refresh()]);
    const suyas = (await guardado.lotes(user.id))[loteDe(h, a)]?.decisiones ?? {};
    setDatos({ anio: a, actual, previas: previas.enrollments });
    return { actual, suyas };
  };
  const abrir = (h: HojaLeida[], a: number) =>
    once(async () => {
      setAviso(null);
      setDatos(null);
      try {
        const { suyas } = await cargar(h, a);
        setDecisiones(suyas);
        setElecciones({});
        setAbierta('');
        setFiltro('');
        setCuantas(POR_PAGINA);
      } catch (err) {
        setAviso({ tono: 'error', texto: `No se pudo leer la matrícula guardada. ${friendlyError(err)}` });
      }
    });

  const estudiantes = useMemo(() => (datos ? fichasParaComparar(datos.actual.students, n.students) : []), [datos, n.students]);
  const entorno = useMemo<Entorno | null>(
    () =>
      datos && datos.anio === anio
        ? { anio, lote, puede: (p) => can(user, p), estudiantes: new Map(estudiantes.map((s) => [s.id, s])), ...matriculasDe(datos.actual.enrollments) }
        : null,
    [datos, anio, lote, estudiantes, user],
  );

  const hechas = useMemo(() => aplicadasEn(datos?.actual.enrollments ?? [], lote), [datos, lote]);
  const vinculadas = Object.entries({ ...decisiones, ...elecciones })
    .flatMap(([k, d]) => (d.tipo === 'omitir' ? [] : [[k, ('pasos' in d ? d.pasos.find((p) => p.ok)?.ok?.student_id : undefined) ?? d.student_id] as const]))
    .filter(([, s]) => s)
    .map((x) => x.join('\n'))
    .sort()
    .join('\t');
  const vista = useMemo(() => {
    if (!hojas || !datos || !entorno) return null;
    const matriculas = [...datos.actual.enrollments, ...datos.previas];
    const elegidas = new Map(vinculadas ? vinculadas.split('\t').map((x) => x.split('\n') as [string, string]) : []);
    const ver = (v: Map<string, string>) => previsualizarMatricula(hojas, anio, estudiantes, matriculas, n.todosLosCursos, v);
    const primera = ver(new Map());
    const vinculos = new Map<string, string>();
    for (const f of primera.filas) {
      const s = elegidas.get(claveGuardada(f)) ?? propias(f, hechas)?.student_id;
      if (s) vinculos.set(claveFila(f), s);
    }
    return vinculos.size ? ver(vinculos) : primera;
  }, [hojas, datos, entorno, estudiantes, anio, n.todosLosCursos, vinculadas, hechas]);

  const filas = useMemo(
    () =>
      !vista || !entorno
        ? []
        : vista.filas.map((f) => {
            const k = claveGuardada(f);
            const hechos = propias(f, hechas)?.movimientos ?? [];
            const d = decisiones[k] && ponerAlDia(decisiones[k], hechos);
            return { k, f, d, hechos, estado: estadoDe(f, d, hechos.length > 0, entorno) };
          }),
    [vista, entorno, hechas, decisiones],
  );

  const volver = () => {
    setHojas(null);
    setDatos(null);
    setDecisiones({});
    setElecciones({});
    setAviso(null);
  };
  const leer = (h: HojaLeida[]) => {
    const v = previsualizarMatricula(h, anio, []);
    if (!v.filas.length) return 'No se encontraron estudiantes. La planilla debe tener una fila de títulos con el RUN o el nombre, el nivel y el estado.';
    setHojas(h);
    void abrir(h, anio);
  };
  const guardar = (nuevas: Decisiones) => {
    setDecisiones(nuevas);
    void guardado.guardar(user.id, lote, anio, nuevas, sesion.current).catch(() => toast('No se pudo guardar el avance en este equipo. Lo ya aplicado no se pierde.', 'error'));
  };
  const sin = <T,>(r: Record<string, T>, k: string) => Object.fromEntries(Object.entries(r).filter(([x]) => x !== k));

  const cuenta = (e: EstadoFila) => filas.filter((x) => x.estado === e).length;
  const listas = filas.filter((x) => x.estado === 'lista');
  const conNumeroSinDecidir = filas.some((x) => x.f.numero && x.f.status === 'matriculada' && ['revisar', 'bloqueada', 'por_aprobar', 'cambio', 'rechazada'].includes(x.estado));
  const esperan = conNumeroSinDecidir ? listas.filter((x) => esperaNumero(x.f, x.d!)) : [];
  const aplicables = listas.filter((x) => !esperan.includes(x));

  const enGrupo = () => {
    if (!entorno || !vista) return;
    const nuevas = { ...decisiones };
    let ingresos = 0;
    const aprobadas = filas.filter(({ k, f, estado }) => {
      if (estado !== 'por_aprobar') return false;
      const x = aprobableEnGrupo(f, entorno, usadasPor(vista.filas, nuevas, f));
      if (x) nuevas[k] = aprobar(f, x, entorno);
      if (x && ingresoDudoso(f, entorno)) ingresos++;
      return !!x;
    }).length;
    guardar(nuevas);
    setAviso({ tono: aprobadas ? 'ok' : 'warn', texto: aprobadas ? `${aprobadas} ${aprobadas === 1 ? 'fila aprobada' : 'filas aprobadas'}, aún sin aplicar. Los datos que reemplazarían algo ya guardado quedaron sin marcar.${ingresos ? ` ${ingresos} ${ingresos === 1 ? 'estudiante ya tenía' : 'estudiantes ya tenían'} curso y el archivo dice que ${ingresos === 1 ? 'ingresó' : 'ingresaron'} en ${anio}: esa fecha de ingreso no se guardará, salvo que la marque en cada fila.` : ''}` : 'Ninguna fila se puede aprobar en grupo: ábralas y decida una por una.' });
  };

  const ejecutar = () =>
    once(async () => {
      if (!entorno || !hojas) return;
      setAviso(null);
      setAvance(0);
      let actuales = decisiones;
      let corte: unknown;
      let listasYa = 0;
      try {
        await aplicar(
          aplicables.map(({ f, d }) => ({ f, d: d! })),
          entorno,
          {
            lote: async (b) => (await api.call<EnrollmentBatchResult>('API_CORE', 'enrollment.applyBatch', { ...b })).data,
            detalle: async (id) => (await api.call<EnrollmentDetailResult>('API_CORE', 'enrollment.get', { id })).data,
          },
          async (grupo) => {
            actuales = { ...actuales, ...Object.fromEntries(grupo.map(({ f, d }) => [claveGuardada(f), d])) };
            listasYa += grupo.filter(({ d }) => d.pasos.every((p) => p.ok)).length;
            setAvance(listasYa);
            await guardado.guardar(user.id, lote, anio, actuales, sesion.current).catch(() => {});
          },
          () => sesion.current === guardado.sesion(),
        );
      } catch (err) {
        corte = err;
      }
      if (sesion.current !== guardado.sesion()) return;
      setDecisiones(actuales);
      const fallidas = aplicables.filter(({ k }) => actuales[k]?.error).length;
      if (corte) setAviso({ tono: 'error', texto: `Se interrumpió: ${listasYa} de ${aplicables.length} confirmadas. ${friendlyError(corte)} Presione «Aplicar» otra vez para continuar; lo que ya llegó no se repite.` });
      else setAviso({ tono: fallidas ? 'warn' : 'ok', texto: `${listasYa} ${listasYa === 1 ? 'fila aplicada' : 'filas aplicadas'}.${fallidas ? ` ${fallidas} sin aplicar: alguien cambió la ficha o el servidor la rechazó. Revíselas abajo.` : ''}` });
      try {
        await cargar(hojas, anio);
      } catch {
        // Sin conexión: se queda con lo que ya se sabía y el reintento usa las mismas solicitudes.
      }
    });

  const bajarReporte = () => downloadBytes(`conciliacion-matricula-${anio}-${todayIso()}.csv`, reporte(filas, lote), 'text/csv;charset=utf-8');

  if (!puedeTodo)
    return (
      <Pagina titulo="Conciliar matrícula anual" sub="Cargas masivas">
        <p className="alert info">La matrícula se compara con todo el colegio, así que solo la concilia quien tiene acceso a todos los cursos.</p>
      </Pagina>
    );

  const visibles = filas.filter((x) => !filtro || x.estado === filtro);
  const conSalud = filas.filter((x) => Object.keys(x.f.salud).length).length;
  const nombreCurso = (id: string) => str(n.todosLosCursos.find((c) => c.id === id)?.name) || 'sin letra asignada';

  return (
    <Pagina titulo="Conciliar matrícula anual" sub="Compara la exportación del proceso con la plataforma. Nada se guarda hasta que usted apruebe cada fila y aplique." nucleo={n}>
      <label className="reg-fld con-anio">
        <span>Año de la matrícula</span>
        <select
          value={anio}
          disabled={ocupado}
          onChange={(e) => {
            const a = Number(e.target.value);
            setAnio(a);
            if (hojas) void abrir(hojas, a);
          }}
        >
          <option value={info.activeYear}>{info.activeYear} (año en curso)</option>
          <option value={info.activeYear + 1}>{info.activeYear + 1} (año siguiente)</option>
        </select>
      </label>
      {aviso ? (
        <p className={`alert ${aviso.tono}`} role={aviso.tono === 'error' ? 'alert' : 'status'}>
          {aviso.texto}
        </p>
      ) : null}
      {!hojas ? (
        <>
          {guardadas ? <p className="alert info">Hay una conciliación de {anio} empezada en esta sesión. Elija el mismo archivo para continuar donde quedó.</p> : null}
          <Entrada ayuda="Suba el Excel exportado del proceso de matrícula. Una celda vacía nunca borra un dato guardado, y las filas dudosas quedan detenidas hasta que usted decida." onLeer={leer} listo={!n.loading || n.students.length > 0} />
        </>
      ) : !vista || !entorno ? (
        ocupado ? (
          <p className="muted">Comparando con la plataforma…</p>
        ) : (
          <div className="row wrap">
            <button className="lib-btn" onClick={() => void abrir(hojas, anio)}>
              Reintentar
            </button>
            <button className="lib-btn" onClick={volver}>
              Elegir otro archivo
            </button>
          </div>
        )
      ) : (
        <>
          <section className="lib-card con-resumen" aria-label="Resumen">
            <div className="car-resumen">
              <span>
                <b>{filas.length}</b> {filas.length === 1 ? 'fila' : 'filas'} en el archivo
              </span>
              <span className="row wrap">
                <button className="lib-btn sm" onClick={bajarReporte}>
                  Descargar reporte CSV
                </button>
                <button className="lib-btn sm" disabled={ocupado} onClick={volver}>
                  Elegir otro archivo
                </button>
              </span>
            </div>
            <label className="reg-fld">
              <span>Mostrar</span>
              <select value={filtro} onChange={(e) => (setFiltro(e.target.value as EstadoFila | ''), setCuantas(POR_PAGINA))}>
                <option value="">Todas ({filas.length})</option>
                {ORDEN.filter((e) => cuenta(e)).map((e) => (
                  <option key={e} value={e}>
                    {ESTADO_FILA[e]} ({cuenta(e)})
                  </option>
                ))}
              </select>
            </label>
            {conSalud ? (
              <p className="alert info">
                {conSalud} {conSalud === 1 ? 'fila trae' : 'filas traen'} datos de salud u observaciones. No se muestran ni se guardan aquí: el reporte indica las filas para que Enfermería las revise en el archivo original.
              </p>
            ) : null}
            {vista.hojasSinLeer.length ? <p className="alert warn">Hojas sin títulos reconocibles, que no se leyeron: {vista.hojasSinLeer.join(', ')}.</p> : null}
            {vista.columnasIgnoradas.length ? (
              <details>
                <summary>Columnas que no se usan ({vista.columnasIgnoradas.length})</summary>
                <p className="muted small">{vista.columnasIgnoradas.map((c) => `${c.encabezado} (${c.hoja})`).join(' · ')}</p>
              </details>
            ) : null}
            <details>
              <summary>Filas por nivel</summary>
              <p className="muted small">
                {Object.entries(vista.resumen.porNivel)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(' · ')}
              </p>
            </details>
            {vista.continuidadPendiente.length ? (
              <details>
                <summary>Estudiantes que no figuran en el archivo ({vista.continuidadPendiente.length})</summary>
                <p className="muted small">No se retiran ni se promueven por faltar aquí. Inspectoría debe confirmar su continuidad.</p>
                <p className="small">{vista.continuidadPendiente.map((id) => (entorno.estudiantes.has(id) ? nombreDe(entorno.estudiantes.get(id)!) : id)).join(' · ')}</p>
              </details>
            ) : null}
          </section>

          <ul className="con-filas" aria-label="Filas del archivo">
            {visibles.slice(0, cuantas).map(({ k, f, d, hechos, estado }) => (
              <li key={k} className="lib-card con-fila">
                <button type="button" className="con-cab" aria-expanded={abierta === k} onClick={() => setAbierta(abierta === k ? '' : k)}>
                  <span>
                    <b>{nombreArchivo(f) || 'Sin nombre'}</b>
                    <small>
                      {f.hoja}, fila {f.fila} · {ESTADOS[f.status]} en el archivo{f.nivel ? ` · ${f.nivel}${f.letra ? ` ${f.letra}` : ''}` : ''}
                    </small>
                  </span>
                  <Badge tone={TONO[estado]}>{ESTADO_FILA[estado]}</Badge>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
                {d?.error && abierta !== k ? <p className="small con-error">{d.error.message}</p> : null}
                {abierta === k ? (
                  <Detalle
                    key={`${k}|${estado}`}
                    f={f}
                    e={entorno}
                    usadas={usadasPor(vista.filas, decisiones, f)}
                    estado={estado}
                    error={d?.error?.message ?? ''}
                    x={elecciones[k] ?? (d ? retomada(f, d, estado, entorno) : inicial(f, entorno))}
                    hecho={hechos.at(-1)?.resultado.numero ?? ''}
                    decidida={!!d}
                    ocupado={ocupado}
                    curso={nombreCurso}
                    onElegir={(x) => setElecciones({ ...elecciones, [k]: x })}
                    onAprobar={(x) => {
                      guardar({ ...decisiones, [k]: aprobar(f, x, entorno) });
                      setElecciones(sin(elecciones, k));
                      setAbierta('');
                    }}
                    onDeshacer={() => {
                      guardar(sin(decisiones, k));
                      setElecciones(sin(elecciones, k));
                    }}
                  />
                ) : null}
              </li>
            ))}
          </ul>
          {visibles.length > cuantas ? (
            <button className="lib-btn" onClick={() => setCuantas(cuantas + POR_PAGINA)}>
              Mostrar más ({visibles.length - cuantas})
            </button>
          ) : null}
          {esperan.length ? (
            <p className="alert warn">
              {esperan.length} {esperan.length === 1 ? 'fila aprobada no trae' : 'filas aprobadas no traen'} número de matrícula y recibirán uno nuevo. Se aplican cuando haya decidido u omitido todas las filas matriculadas con número, para no ocupar el de otra persona.
            </p>
          ) : null}
          <div className="con-pie res-pie row end wrap">
            <button className="lib-btn" disabled={ocupado || !cuenta('por_aprobar')} onClick={enGrupo}>
              Aprobar filas sin observaciones
            </button>
            <button className="lib-primary" disabled={ocupado || !aplicables.length} onClick={() => void ejecutar()}>
              {ocupado ? `Aplicando… ${avance}` : `Aplicar ${aplicables.length} ${aplicables.length === 1 ? 'fila' : 'filas'}`}
            </button>
          </div>
        </>
      )}
    </Pagina>
  );
}

/** Punto de partida de una fila: una coincidencia dudosa parte sin nada elegido. */
function inicial(f: FilaAnual, e: Entorno): Eleccion | null {
  if (f.conflictos.length || f.duplicadaDe) return null;
  return f.student_id ? { tipo: 'vincular', student_id: f.student_id, campos: propuestos(f, e), fecha: '' } : { tipo: 'alta', student_id: '', campos: [], fecha: '' };
}

/** Si la ficha cambió después de aprobar, lo que pisaría un dato guardado vuelve a quedar sin marcar. */
function retomada(f: FilaAnual, d: Decision, estado: EstadoFila, e: Entorno): Eleccion {
  const seguros = estado === 'cambio' ? propuestos(f, e) : d.campos;
  const ficha = d.tipo === 'alta' ? f.student_id : d.student_id;
  return { tipo: d.tipo === 'alta' && ficha ? 'vincular' : d.tipo, student_id: ficha, campos: d.campos.filter((c) => seguros.includes(c)), fecha: d.fecha };
}

interface PropsDetalle {
  f: FilaAnual;
  e: Entorno;
  usadas: Usadas;
  estado: EstadoFila;
  error: string;
  x: Eleccion | null;
  hecho: string;
  decidida: boolean;
  ocupado: boolean;
  curso: (id: string) => string;
  onElegir: (x: Eleccion) => void;
  onAprobar: (x: Eleccion) => void;
  onDeshacer: () => void;
}

function Detalle({ f, e, usadas, estado, error, x, hecho, decidida, ocupado, curso, onElegir, onAprobar, onDeshacer }: PropsDetalle) {
  const [reviso, setReviso] = useState(false);
  const [busca, setBusca] = useState('');
  const m = f.id ? e.matriculas.get(f.id) : undefined;
  const cerrada = soloOmitir(f).length > 0;
  const anulada = estado === 'revisar' && e.anuladas.has(f.student_id);
  const marcaIngreso = !!x && ingresoDudoso(f, e) && x.campos.some((c) => c === 'fecha_ingreso' || c === 'matricula.fecha_ingreso');
  const dudosa = f.conflictos.length > 0 || estado === 'cambio' || anulada || marcaIngreso;
  const ver = (campo: string, v: string) => (!v ? 'vacío' : campo === 'course_id' ? curso(v) : campo === 'status' ? (ESTADOS[v as keyof typeof ESTADOS] ?? v) : v);
  const trabas = x ? problemas(f, x, e, usadas) : ['Elija qué hacer con esta fila.'];
  const falta = x && x.tipo !== 'omitir' ? faltaFecha(f, x, e) : undefined;
  const nombre = (s: Rec) => `${nombreDe(s)}${s.course_id ? ` · ${curso(str(s.course_id))}` : ''}${str(s.rut) ? ` · ${str(s.rut)}` : ''}`;
  const buscadas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q.length < 3 ? [] : [...e.estudiantes.values()].filter((s) => `${nombreDe(s)} ${str(s.nombres)} ${str(s.rut)}`.toLowerCase().includes(q)).sort((a, b) => nombreDe(a).localeCompare(nombreDe(b), 'es')).slice(0, 8);
  }, [busca, e.estudiantes]);
  const elegida = x?.tipo === 'vincular' && x.student_id ? e.estudiantes.get(x.student_id) : undefined;
  const opciones = [...new Map([...(elegida ? [elegida] : []), ...f.candidatos.flatMap((id) => e.estudiantes.get(id) ?? []), ...(f.student_id ? [e.estudiantes.get(f.student_id)!] : []), ...buscadas].filter(Boolean).map((s) => [s.id, s])).values()];
  const alternar = (c: string) => x && onElegir({ ...x, campos: x.campos.includes(c) ? x.campos.filter((y) => y !== c) : [...x.campos, c] });
  const grupo = `con-${claveGuardada(f)}`;
  const elegir = (y: Eleccion) => {
    setReviso(false);
    onElegir(y);
  };
  const avisos = pendientes(f, undefined);

  return (
    <div className="con-det">
      {error ? (
        <p className="alert error" role="alert">
          {error} {estado === 'cambio' ? 'Nada se sobrescribió. Compare con los datos actuales y apruebe otra vez.' : ''}
        </p>
      ) : estado === 'cambio' ? (
        <p className="alert warn">La ficha o la matrícula cambió después de que usted aprobó esta fila. Compare con los datos actuales y apruebe otra vez.</p>
      ) : null}
      {estado === 'aplicada' ? <p className="alert ok">Aplicada{hecho ? ` con el N° ${hecho}` : ''}. Para corregir algo más use Inspectoría, o apruebe abajo las diferencias que queden.</p> : null}
      {anulada ? <p className="alert warn">Esta fila se aplicó, pero después se anuló la matrícula. Apruébela solo si corresponde matricular otra vez a este estudiante; si no, omítala.</p> : null}
      {f.duplicadaDe ? <p className="muted small">Repite la hoja {f.duplicadaDe.hoja}, fila {f.duplicadaDe.fila}: se usa esa.</p> : null}
      {f.conflictos.length + f.advertencias.length ? (
        <ul className="con-obs" aria-label="Observaciones">
          {f.conflictos.map((c) => (
            <li key={c} className="mal">
              {MENSAJES[c] ?? c}
            </li>
          ))}
          {f.advertencias.map((c) => (
            <li key={c}>{MENSAJES[c] ?? c}</li>
          ))}
        </ul>
      ) : null}
      {avisos.length ? <p className="muted small">Pendiente para otro equipo. {avisos.join('. ')}.</p> : null}
      {f.duplicadaDe ? null : (
        <>
          <fieldset className="con-opciones" disabled={ocupado}>
            <legend>Qué hacer con esta fila</legend>
            {cerrada ? <p className="small">Corrija estos datos en el archivo y vuelva a cargarlo, u omita la fila.</p> : null}
            {cerrada
              ? null
              : opciones.map((s) => (
                  <label key={s.id} className="lib-check">
                    <input type="radio" name={grupo} checked={x?.tipo === 'vincular' && x.student_id === s.id} onChange={() => elegir({ tipo: 'vincular', student_id: s.id, campos: [], fecha: x?.fecha ?? '' })} />
                    <span>Es {nombre(s)}</span>
                  </label>
                ))}
            {cerrada || (f.student_id && !f.conflictos.length && !f.advertencias.includes('run_distinto')) ? null : (
              <>
                {identificador(f) ? (
                  <label className="lib-check">
                    <input type="radio" name={grupo} checked={x?.tipo === 'alta'} onChange={() => elegir({ tipo: 'alta', student_id: '', campos: [], fecha: x?.fecha ?? '' })} />
                    <span>Es un estudiante nuevo: crear su ficha con {identificador(f)}</span>
                  </label>
                ) : null}
                <details>
                  <summary>Buscar otra ficha</summary>
                  <TextInput label="Nombre o RUN" value={busca} onChange={setBusca} />
                </details>
              </>
            )}
            <label className="lib-check">
              <input type="radio" name={grupo} checked={x?.tipo === 'omitir'} onChange={() => elegir({ tipo: 'omitir', student_id: '', campos: [], fecha: '' })} />
              <span>Omitir esta fila</span>
            </label>
          </fieldset>
          {x?.tipo === 'vincular' && f.student_id === x.student_id && f.diferencias.length ? (
            <fieldset className="con-difs" disabled={ocupado}>
              <legend>Diferencias</legend>
              <p className="muted small">Marque lo que debe quedar como dice el archivo. Lo demás se conserva.</p>
              <ul>
                {f.diferencias.map((dif) => {
                  const no = impedimento(dif, f, m);
                  return (
                    <li key={dif.campo}>
                      <label className="lib-check">
                        <input type="checkbox" disabled={!!no} checked={!no && x.campos.includes(dif.campo)} onChange={() => alternar(dif.campo)} />
                        <span>
                          {etiqueta(dif.campo)}: {ver(dif.campo, dif.actual)} → <b>{ver(dif.campo, dif.entrante)}</b>
                          {no ? <small>{no}</small> : null}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {ingresoDudoso(f, e) ? (
                <p className="alert warn">
                  Ya tiene o tuvo curso en la plataforma y el archivo dice que ingresó en {e.anio}. Marque la fecha de ingreso solo si es una matrícula nueva: si continúa en el colegio, dejaría de figurar en su curso de {e.anio - 1}.
                </p>
              ) : null}
              {['madre', 'padre', 'titular', 'suplente'].some((q) => x.campos.includes(`contacto.${q}.nombre`) && f.diferencias.some((y) => y.campo === `contacto.${q}.nombre` && y.actual)) ? <p className="alert warn">Cambia el nombre de un contacto. Si es otra persona, revise también su RUN, teléfonos y correo.</p> : null}
            </fieldset>
          ) : null}
          {falta ? <TextInput label="Fecha que falta en el archivo" type="date" value={x!.fecha} onChange={(v) => onElegir({ ...x!, fecha: v })} /> : null}
          {x && x.tipo !== 'omitir' && !trabas.length ? (
            <p className="small">
              Resultado: <b>{prevista(f, x, e)}</b>
              {!m && f.status === 'matriculada' ? `, ${f.nivel}, ${f.course_id ? curso(f.course_id) : 'sin letra asignada'}, ${f.numero ? `N° ${f.numero}` : 'con el siguiente número disponible'}` : ''}.
            </p>
          ) : null}
          {trabas.length ? (
            <ul className="con-obs" aria-label="Falta para aprobar">
              {trabas.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          ) : null}
          {dudosa && x && x.tipo !== 'omitir' && !trabas.length ? (
            <label className="lib-check">
              <input type="checkbox" checked={reviso} onChange={(ev) => setReviso(ev.target.checked)} /> <span>Revisé las observaciones y confirmo esta decisión</span>
            </label>
          ) : null}
          <div className="row end wrap">
            {decidida && estado !== 'aplicada' ? (
              <button className="lib-btn" disabled={ocupado} onClick={onDeshacer}>
                Quitar mi decisión
              </button>
            ) : null}
            <button className="lib-btn" disabled={ocupado || !x || trabas.length > 0 || (dudosa && x.tipo !== 'omitir' && !reviso)} onClick={() => onAprobar(x!)}>
              {x?.tipo === 'omitir' ? 'Omitir fila' : 'Aprobar fila'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
