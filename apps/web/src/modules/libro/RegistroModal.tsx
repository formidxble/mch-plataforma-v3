/**
 * Modal «Nuevo registro» del Libro de Clases, como en la plataforma anterior: tipo, fecha, estudiantes (hasta 8,
 * o 60 en asistencia con «Curso completo»), campos del tipo, acuerdos con responsable, archivo adjunto (a Drive),
 * «Marcar para seguimiento» y «Registro sensible».
 * Lo abren el botón amarillo del menú lateral, «Nuevo registro» de cada página y el «Registro rápido».
 */
import { Flag, Lock, Paperclip, Plus, Trash2, Users, X } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addDays, todayIso } from '../../lib/dates';
import { areaLabel } from '../../lib/eventForm';
import {
  adjuntosDe,
  admiteMarca,
  areasDe,
  coincideEstudiante,
  confidencialidad,
  EXTERNOS,
  faltantes,
  nombreLista,
  notaAsistencia,
  opsAsistencia,
  opsEditarEvento,
  opsNuevoEvento,
  RAPIDOS,
  seguimientoEv,
  TIPO,
  tipoDeEvento,
  tiposDisponibles,
  valoresDe,
  type AcuerdoBorrador,
  type TipoDef,
  type TipoId,
} from '../../lib/libroRegistro';
import { faltasDe, textoFalta } from '../../lib/libroConfig';
import { can } from '../../lib/nav';
import { estaActivo } from '../../lib/pasoCurso';
import { onPrimaryAction } from '../../lib/primaryAction';
import { displayName } from '../../lib/session';
import { newId, type Rec } from '../../lib/sync';
import { onLogout } from '../../lib/vista';
import { byId, personName, str, useApp, useTables } from '../../ui/context';
import { fileToBase64, MAX_UPLOAD_BYTES, Modal } from '../../ui/kit';

export interface NuevoOpts {
  tipo?: TipoId;
  studentIds?: string[];
  courseId?: string;
}

interface LibroCtx {
  nuevo: (o?: NuevoOpts) => void;
  editar: (e: Rec) => void;
  /** ¿Hay algún tipo de registro que el usuario pueda crear? */
  puede: boolean;
}

const Ctx = createContext<LibroCtx>({ nuevo: () => {}, editar: () => {}, puede: false });

export const useLibro = () => useContext(Ctx);

export function LibroProvider({ children }: { children: ReactNode }) {
  const { user, toast } = useApp();
  const [open, setOpen] = useState<(NuevoOpts & { registro?: Rec }) | null>(null);
  const puede = tiposDisponibles(user).length > 0;
  const value = useMemo<LibroCtx>(
    () => ({
      puede,
      nuevo: (o = {}) => (puede ? setOpen(o) : toast('Su perfil no tiene tipos de registro habilitados.', 'info')),
      editar: (registro) => setOpen({ registro }),
    }),
    [puede, toast],
  );
  useEffect(() => onPrimaryAction('libro', () => value.nuevo()), [value]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {open ? <RegistroModal {...open} onClose={() => setOpen(null)} /> : null}
    </Ctx.Provider>
  );
}

/** Lo escrito y no guardado, por persona y contexto. Solo en memoria: se pierde al cerrar sesión o recargar. */
interface Borrador {
  tipoId: TipoId;
  date: string;
  ids: string[];
  values: Record<string, string>;
  acuerdos: AcuerdoBorrador[];
  sensible: boolean | null;
  nivel: 'area' | 'restricted';
  shared: string[];
  seguimiento: boolean;
}
const BORRADORES = new Map<string, Borrador>();
onLogout(() => BORRADORES.clear());

const GRUPOS = ['Entrevistas', 'Anotaciones', 'Asistencia', 'Salud', 'Convivencia', 'Seguimiento'] as const;

function RegistroModal({ tipo: tipoInicial, studentIds, courseId, registro, onClose }: NuevoOpts & { registro?: Rec; onClose: () => void }) {
  const { user, sync, run, call, toast } = useApp();
  const editando = !!registro;
  const disponibles = useMemo(() => tiposDisponibles(user), [user]);
  // Cada estudiante o curso tiene su borrador: lo escrito sobre uno nunca aparece al abrir otro.
  const claveBorrador = registro ? `editar:${registro.id}` : `nuevo:${(studentIds ?? []).join('+') || courseId || 'general'}`;
  const [previo, setPrevio] = useState(() => {
    const b = BORRADORES.get(claveBorrador);
    return b && (!tipoInicial || b.tipoId === tipoInicial) ? b : undefined;
  });
  const inicial = previo?.tipoId ?? (registro ? tipoDeEvento(registro) : null) ?? (tipoInicial && disponibles.some((t) => t.id === tipoInicial) ? tipoInicial : disponibles[0]?.id) ?? 'observacion';
  const [tipoId, setTipoId] = useState<TipoId>(inicial);
  const [date, setDate] = useState(previo?.date ?? (str(registro?.date) || todayIso()));
  const [ids, setIds] = useState<string[]>(previo?.ids ?? (registro ? [str(registro.student_id)] : (studentIds ?? [])));
  const [values, setValues] = useState<Record<string, string>>(() => previo?.values ?? (registro ? { ...valoresDe(registro, TIPO[inicial]), falta: str((registro.details as Record<string, unknown> | undefined)?.falta) } : {}));
  const conf0 = useTables(['libro_config']);
  // La falta se elige del reglamento (Configuración → Faltas y plazos). Sin listado, el campo no aparece.
  const t: TipoDef = useMemo(() => {
    const base = TIPO[tipoId];
    if (tipoId !== 'anotacion_neg' && tipoId !== 'suspension') return base;
    const textos = faltasDe(conf0.data.libro_config).map(textoFalta);
    if (values.falta && !textos.includes(values.falta)) textos.unshift(values.falta);
    return textos.length ? { ...base, campos: [{ key: 'falta', label: 'Falta del reglamento', type: 'select', target: 'details', options: textos.map((x) => ({ value: x, label: x })) }, ...base.campos] } : base;
  }, [tipoId, conf0.data.libro_config, values.falta]);
  const [acuerdos, setAcuerdos] = useState<AcuerdoBorrador[]>(previo?.acuerdos ?? []);
  const [sensible, setSensible] = useState<boolean | null>(previo ? previo.sensible : registro ? str(registro.confidentiality) !== 'normal' && str(registro.confidentiality) !== '' : null);
  const [nivel, setNivel] = useState<'area' | 'restricted'>(previo ? previo.nivel : registro && registro.confidentiality === 'restricted' ? 'restricted' : 'area');
  const [shared, setShared] = useState<string[]>(previo ? previo.shared : Array.isArray(registro?.shared_with) ? (registro.shared_with as string[]) : []);
  const [areaSel, setArea] = useState(str(registro?.area));
  const [busca, setBusca] = useState('');
  const [cursoMasivo, setCursoMasivo] = useState(courseId ?? '');
  const [seguimiento, setSeguimiento] = useState(previo ? previo.seguimiento : registro ? seguimientoEv(registro) : false);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errores, setErrores] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [abierto, setAbierto] = useState(sensible === true || shared.length > 0);

  const studentsT = useTables(['students']);
  const core = useTables(['courses', 'users']);
  const att = useTables(['attendance'], { enabled: can(user, 'libro.attendance_edit') });
  const evid = useTables(['evidences'], { enabled: editando });
  const adjuntosPrevios = useMemo(() => (registro ? (evid.data.evidences ?? []).filter((x) => x.event_id === registro.id) : []), [evid.data.evidences, registro]);
  const students = useMemo(() => (studentsT.data.students ?? []).filter((x) => estaActivo(x) && (user.courses.includes('*') || user.courses.includes(str(x.course_id)))), [studentsT.data.students, user.courses]);
  const porId = useMemo(() => byId(studentsT.data.students ?? []), [studentsT.data.students]);
  const courses = useMemo(
    () => (core.data.courses ?? []).filter((c) => c.status !== 'inactivo' && (user.courses.includes('*') || user.courses.includes(c.id))).sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0) || str(a.name).localeCompare(str(b.name))),
    [core.data.courses, user.courses],
  );
  const courseName = useMemo(() => new Map(courses.map((c) => [c.id, str(c.name)])), [courses]);
  const staff = useMemo(() => (core.data.users ?? []).filter((u) => u.status === 'active').sort((a, b) => personName(a).localeCompare(personName(b))), [core.data.users]);
  const responsables = useMemo(() => new Map(staff.map((u) => [u.id, personName(u)])), [staff]);

  const areas = editando ? [str(registro?.area)] : areasDe(user, t);
  const area = areas.includes(areaSel) ? areaSel : (areas[0] ?? '');
  const conf = t.kind ? confidencialidad(t.kind, sensible, nivel) : { value: 'normal' as const, locked: false };
  const max = t.max;
  const elegidos = ids.map((id) => porId.get(id)).filter((x): x is Rec => !!x);
  const resultados = useMemo(() => (busca.trim().length < 2 ? [] : students.filter((x) => !ids.includes(x.id) && coincideEstudiante(x, busca)).slice(0, 8)), [busca, students, ids]);

  const conAdjunto = admiteMarca(t, 'adjuntar_archivo');
  const conSeguimiento = admiteMarca(t, 'requiere_seguimiento');
  const archivoGrande = !!archivo && archivo.size > MAX_UPLOAD_BYTES;

  const [borradores, setBorradores] = useState<Partial<Record<TipoId, typeof values>>>({});
  const cambiarTipo = (id: TipoId) => {
    if (id === tipoId) return;
    if (ids.length > TIPO[id].max) {
      window.alert(`Hay ${ids.length} estudiantes seleccionados. Para cambiar a este tipo, elige como máximo ${TIPO[id].max}. Se conservará tu selección.`);
      return;
    }
    if (archivo && !admiteMarca(TIPO[id], 'adjuntar_archivo') && !window.confirm('Este tipo no admite el archivo adjunto. ¿Cambiar y quitar el archivo?')) return;
    setBorradores((prev) => ({ ...prev, [tipoId]: values }));
    setTipoId(id);
    setValues(borradores[id] ?? {});
    setSensible(null);
    if (!admiteMarca(TIPO[id], 'adjuntar_archivo')) setArchivo(null);
    setErrores([]);

  };
  const agregarCurso = () => {
    const del = students.filter((x) => x.course_id === cursoMasivo && !ids.includes(x.id)).sort((a, b) => nombreLista(a).localeCompare(nombreLista(b)));
    if (ids.length + del.length > max) return window.alert(`El curso supera el máximo de ${max}. Selecciona a los estudiantes individualmente.`);
    setIds((l) => [...l, ...del.map((x) => x.id)]);
  };
  // Al cerrar sin guardar queda el borrador; se recupera al volver a abrir la ventana para la misma persona.
  const tocado = useRef(!!previo);
  const cerrado = useRef(false);
  const descartar = () => {
    cerrado.current = true;
    BORRADORES.delete(claveBorrador);
  };
  const primera = useRef(true);
  useEffect(() => {
    if (primera.current) {
      primera.current = false;
      return;
    }
    tocado.current = true;
  }, [values, acuerdos, sensible, nivel, shared, seguimiento, date]);
  const hayTexto = Object.values(values).some((v) => v.trim()) || acuerdos.some((a) => a.texto.trim());
  useEffect(() => {
    if (cerrado.current || !tocado.current) return;
    if (hayTexto) BORRADORES.set(claveBorrador, { tipoId, date, ids, values, acuerdos, sensible, nivel, shared, seguimiento });
    else BORRADORES.delete(claveBorrador);
  });
  const vaciar = () => {
    BORRADORES.delete(claveBorrador);
    setPrevio(undefined);
    setValues(registro ? valoresDe(registro, TIPO[inicial]) : {});
    setAcuerdos([]);
    setIds(registro ? [str(registro.student_id)] : (studentIds ?? []));
    setDate(str(registro?.date) || todayIso());
    setSensible(null);
    setShared([]);
    setErrores([]);
  };
  const quitar = (x: Rec) => {
    if (ids.length === 1 && hayTexto && window.confirm(`¿Borrar también lo escrito sobre ${nombreLista(x)}? Si va a elegir a otra persona, lo recomendable es partir con el texto vacío.`)) {
      setValues({});
      setAcuerdos([]);
    }
    setIds((l) => l.filter((y) => y !== x.id));
  };
  const setVal = (k: string, v: string) => setValues((x) => ({ ...x, [k]: v }));

  const guardar = async () => {
    const faltan = faltantes(t, values);
    if (archivoGrande) faltan.push('archivo');
    setErrores(faltan);
    if (t.acuerdos) acuerdos.forEach((a, i) => !a.texto.trim() && (a.plazo || EXTERNOS[a.responsableId] || (a.responsableId && a.responsableId !== user.id)) && faltan.push(`acuerdo${i}`));
    setErrores([...faltan]);
    if (faltan.length || !ids.length || ids.length > max) return;
    const adjunto = !!archivo && conAdjunto;
    const dest = elegidos.map((x) => ({ id: x.id, courseId: str(x.course_id) }));
    setSaving(true);
    try {
      let ops;
      if (t.destino === 'asistencia') {
        ops = opsAsistencia(att.data.attendance ?? [], date, dest, t.st!, notaAsistencia(t, values));
        if (!ops.length) {
          descartar();
          onClose();
          return;
        }
      } else if (registro) {
        ops = opsEditarEvento(registro, { tipo: t, date, values, nivel: conf.value, sharedWith: shared, acuerdos, responsables, userId: user.id, userName: displayName(user), seguimiento: conSeguimiento ? seguimiento : undefined, adjunto, adjuntos: adjuntosPrevios }, newId);
      } else {
        ops = opsNuevoEvento({ tipo: t, area, date, values, students: dest, nivel: conf.value, sharedWith: shared, acuerdos, responsables, userId: user.id, userName: displayName(user), seguimiento: conSeguimiento ? seguimiento : undefined, adjunto }, newId);
      }
      const ok = await run(() => sync.mutate(ops), editando ? 'Registro actualizado.' : dest.length > 1 ? `${dest.length} registros guardados.` : 'Registro guardado.');
      if (!ok) return;
      descartar();
      if (adjunto && archivo) {
        // Un adjunto por registro (cada estudiante puede estar en otro curso): el archivo va a Drive y la
        // planilla solo guarda su id.
        const dataBase64 = await fileToBase64(archivo);
        let fallidos = 0;
        for (const p of adjuntosDe(ops, archivo, newId)) {
          try {
            const up = await call<{ record: Rec }>('API_LIBRO', 'files.upload', { ...p, dataBase64 });
            if (up?.record) sync.absorb('evidences', [up.record]);
            else fallidos++;
          } catch {
            fallidos++;
          }
        }
        if (fallidos) toast(fallidos > 1 ? `El registro se guardó, pero ${fallidos} adjuntos no se pudieron subir.` : 'El registro se guardó, pero el archivo no se pudo subir.', 'error');
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const frecuentes = RAPIDOS.map((id) => disponibles.find((x) => x.id === id)).filter((x): x is TipoDef => !!x);
  const plegado = [adjuntosPrevios.length || archivo ? 'con archivo' : '', seguimiento && conSeguimiento ? 'para seguimiento' : ''].filter(Boolean);
  const audiencia =
    t.destino !== 'evento'
      ? 'Lo ve el equipo del curso.'
      : conf.value === 'restricted'
        ? `Solo lo verán usted${shared.length ? `, ${shared.map((id) => responsables.get(id) ?? 'una persona elegida').join(', ')}` : ''} y el equipo de protocolos.`
        : conf.value === 'area'
          ? `Solo lo verán usted, el área ${areaLabel(area)} y el equipo de protocolos.`
          : 'Lo verán las personas con acceso a la ficha del estudiante.';
  const err = (k: string) => (errores.includes(k) ? <small className="error-text">{k === 'fecha_termino' ? 'Debe ser posterior al inicio' : k === 'archivo' ? 'El archivo supera los 10 MB' : 'Obligatorio'}</small> : null);

  return (
    <Modal title={editando ? `Editar: ${t.label}` : 'Nuevo registro'} onClose={onClose}>
      <div className="reg-form">
        {previo ? (
          <p className="reg-borrador" role="status">
            Se recuperó lo que había escrito y no guardó.
            <button type="button" className="lnk" onClick={vaciar}>
              Empezar de nuevo
            </button>
          </p>
        ) : null}
        {!editando && frecuentes.length > 1 ? (
          <div className="reg-tipos" role="group" aria-label="Tipos frecuentes">
            {frecuentes.map((x) => (
              <button key={x.id} type="button" aria-pressed={x.id === tipoId} onClick={() => cambiarTipo(x.id)}>
                {x.label}
              </button>
            ))}
          </div>
        ) : null}
        <label className="reg-fld half">
          <span>Tipo</span>
          <select aria-label="Tipo" value={tipoId} disabled={editando} onChange={(e) => cambiarTipo(e.target.value as TipoId)}>
            {GRUPOS.map((g) => {
              const list = disponibles.filter((x) => x.grupo === g);
              return list.length ? (
                <optgroup key={g} label={g}>
                  {list.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
            {editando && !disponibles.some((x) => x.id === tipoId) ? <option value={tipoId}>{t.label}</option> : null}
          </select>
        </label>
        <label className="reg-fld half">
          <span>Fecha</span>
          <input type="date" aria-label="Fecha" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>

        <div className="reg-fld">
          <span>{editando ? 'Estudiante' : `Estudiantes (hasta ${max})`}</span>
          <div className="reg-chips">
            {elegidos.map((x) => (
              <span key={x.id} className="reg-chip">
                {nombreLista(x)} <small>{courseName.get(str(x.course_id))}</small>
                {!editando ? (
                  <button type="button" onClick={() => quitar(x)} aria-label={`Quitar a ${nombreLista(x)}`}>
                    <X size={13} aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ))}
            {!elegidos.length ? <span className="muted small">Busque por nombre o RUN.</span> : null}
          </div>
          {!editando && ids.length < max ? (
            <div className="reg-busca">
              <input placeholder="Buscar estudiante…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar estudiante" />
              {resultados.length ? (
                <ul className="reg-sug">
                  {resultados.map((x) => (
                    <li key={x.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setIds((l) => [...l, x.id]);
                          setBusca('');
                        }}
                      >
                        {nombreLista(x)} <small>{courseName.get(str(x.course_id))}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {!editando && max > 8 ? (
            <div className="reg-masivo">
              <select value={cursoMasivo} onChange={(e) => setCursoMasivo(e.target.value)} aria-label="Curso completo">
                <option value="">Curso completo…</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {str(c.name)}
                  </option>
                ))}
              </select>
              <button type="button" className="ghost small" disabled={!cursoMasivo} onClick={agregarCurso}>
                <Users size={14} aria-hidden="true" /> Agregar curso
              </button>
            </div>
          ) : null}
        </div>

        {t.campos.map((c) => (
          <label key={c.key} className={`reg-fld ${c.half ? 'half' : ''}`}>
            <span>{c.label}</span>
            {c.type === 'textarea' ? (
              <textarea rows={5} aria-label={c.label} value={values[c.key] ?? ''} onChange={(e) => setVal(c.key, e.target.value)} />
            ) : c.type === 'select' ? (
              <select aria-label={c.label} value={values[c.key] ?? ''} onChange={(e) => setVal(c.key, e.target.value)}>
                <option value="">—</option>
                {(c.options ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input type={c.type} aria-label={c.label} value={values[c.key] ?? ''} onChange={(e) => setVal(c.key, e.target.value)} />
            )}
            {err(c.key)}
          </label>
        ))}

        {t.acuerdos ? (
          <div className="reg-fld">
            <span>
              Acuerdos <small className="muted">(con responsable, aparecen en su bandeja de Pendientes)</small>
            </span>
            {acuerdos.map((a, i) => (
              <div key={i} className="reg-acuerdo">
                <input placeholder="Acuerdo" aria-label="Acuerdo" value={a.texto} onChange={(e) => setAcuerdos((l) => l.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x)))} />
                <select aria-label="Responsable" value={a.responsableId} onChange={(e) => setAcuerdos((l) => l.map((x, j) => (j === i ? { ...x, responsableId: e.target.value } : x)))}>
                  {staff.map((u) => (
                    <option key={u.id} value={u.id}>
                      {personName(u)}
                    </option>
                  ))}
                  <optgroup label="Participantes externos">
                    {Object.entries(EXTERNOS).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </optgroup>
                  {!responsables.has(a.responsableId) && !EXTERNOS[a.responsableId] ? <option value={a.responsableId}>{displayName(user)}</option> : null}
                </select>
                <input type="date" aria-label="Plazo" value={a.plazo} onChange={(e) => setAcuerdos((l) => l.map((x, j) => (j === i ? { ...x, plazo: e.target.value } : x)))} />
                <button type="button" className="icon" aria-label="Quitar acuerdo" onClick={() => setAcuerdos((l) => l.filter((_, j) => j !== i))}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
                {errores.includes(`acuerdo${i}`) ? <small className="error-text" style={{ gridColumn: '1 / -1' }}>Escriba el acuerdo o quite la fila.</small> : null}
                <div className="row wrap" style={{ gridColumn: '1 / -1' }}>
                  {[7, 14, 30].map((dias) => <button type="button" key={dias} disabled={!date} className="ghost small" onClick={() => setAcuerdos((prev) => prev.map((x, j) => j === i ? { ...x, plazo: addDays(date, dias) } : x))}>+{dias} días</button>)}
                </div>
              </div>
            ))}
            <button type="button" className="ghost small reg-self" onClick={() => setAcuerdos((l) => [...l, { texto: '', responsableId: user.id, plazo: '' }])}>
              <Plus size={14} aria-hidden="true" /> Agregar acuerdo
            </button>
          </div>
        ) : null}

        {t.destino === 'evento' ? (
          <details className="reg-opciones" open={abierto || errores.includes('archivo')} onToggle={(e) => setAbierto(e.currentTarget.open)}>
            <summary>
              Archivo, seguimiento y privacidad
              <small className="muted">{[...plegado, conf.value === 'normal' ? '' : 'sensible'].filter(Boolean).join(' · ') || 'sin cambios'}</small>
            </summary>
        {conAdjunto || conSeguimiento ? (
          <div className="reg-fld reg-marcas">
            {conAdjunto ? (
              <div className="reg-adjuntar">
                {adjuntosPrevios.map((a) => (
                  <span key={a.id} className="reg-chip">
                    <Paperclip size={13} aria-hidden="true" /> {a.restricted === true ? 'Archivo reservado' : str(a.title) || str(a.file_name)}
                  </span>
                ))}
                {archivo ? (
                  <span className="reg-chip">
                    <Paperclip size={13} aria-hidden="true" /> {archivo.name}
                    <button type="button" onClick={() => setArchivo(null)} aria-label="Quitar archivo">
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                ) : (
                  <label className="reg-file">
                    <Paperclip size={14} aria-hidden="true" /> Adjuntar archivo
                    <input type="file" aria-label="Adjuntar archivo" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx" onChange={(e) => (setArchivo(e.target.files?.[0] ?? null), (e.target.value = ''))} />
                  </label>
                )}
                <small className="muted">PDF, imagen u Office, hasta 10 MB. Se guarda en Drive{ids.length > 1 ? ', en el registro de cada estudiante' : ''}.</small>
                {err('archivo')}
              </div>
            ) : null}
            {conSeguimiento ? (
              <>
                <label className="reg-check">
                  <input type="checkbox" checked={seguimiento} onChange={(e) => setSeguimiento(e.target.checked)} />
                  <Flag size={14} aria-hidden="true" /> Marcar para seguimiento
                </label>
                <small className="muted">Queda destacado en «Alertas de mis cursos» para el seguimiento del equipo de convivencia escolar.</small>
              </>
            ) : null}
          </div>
        ) : null}

          <div className="reg-fld">
            <label className="reg-check">
              <input type="checkbox" checked={conf.value !== 'normal'} disabled={conf.locked} onChange={(e) => setSensible(e.target.checked)} />
              <Lock size={14} aria-hidden="true" /> Registro sensible
            </label>
            <small className="muted">
              {conf.locked
                ? 'Este tipo siempre es sensible: solo lo ven quien lo registra, las personas con quienes se comparta y el equipo de protocolos.'
                : 'El detalle solo lo ven usted, su área (o las personas que elija) y el equipo de protocolos. El resto ve que se realizó.'}
            </small>
            {conf.value !== 'normal' && !conf.locked ? (
              <div className="reg-nivel" role="radiogroup" aria-label="Quién ve el detalle">
                <label>
                  <input type="radio" name="nivel" checked={nivel === 'area'} onChange={() => setNivel('area')} /> Solo mi área
                  {areas.length > 1 ? (
                    <select aria-label="Área" value={area} onChange={(e) => (setArea(e.target.value), setNivel('area'))}>
                      {areas.map((a) => (
                        <option key={a} value={a}>
                          {areaLabel(a)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    ` (${areaLabel(area)})`
                  )}
                </label>
                <label>
                  <input type="radio" name="nivel" checked={nivel === 'restricted'} onChange={() => setNivel('restricted')} /> Reservado: solo yo y las personas que elija
                </label>
              </div>
            ) : null}
            {conf.value === 'restricted' ? (
              <div className="reg-masivo">
                <select value="" onChange={(e) => e.target.value && setShared((l) => [...l, e.target.value])} aria-label="Compartir con">
                  <option value="">Compartir con…</option>
                  {staff
                    .filter((u) => u.id !== user.id && !shared.includes(u.id))
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {personName(u)}
                      </option>
                    ))}
                </select>
                {shared.map((id) => (
                  <span key={id} className="reg-chip">
                    {responsables.get(id) ?? 'Funcionario'}
                    <button type="button" onClick={() => setShared((l) => l.filter((x) => x !== id))} aria-label="Dejar de compartir">
                      <X size={13} aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
          </details>
        ) : (
          <p className="muted small reg-full">Se guarda en la asistencia del día de cada estudiante.</p>
        )}

        <p className="reg-audiencia">
          <Lock size={13} aria-hidden="true" /> {audiencia}
        </p>

        <div className="reg-foot">
          <button type="button" className="ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" disabled={saving || !ids.length || archivoGrande} onClick={() => void guardar()}>
            {saving ? 'Guardando…' : editando ? 'Guardar cambios' : ids.length > 1 ? `Guardar ${ids.length} registros` : 'Guardar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
