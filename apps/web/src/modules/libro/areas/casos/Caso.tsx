/** Un caso: plazos, datos, medidas, gestiones, registros enlazados, archivos, personas con acceso y resolución. */
import { Pencil, Plus, Printer, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { formatDate, todayIso } from '../../../../lib/dates';
import { abierto, anioDe, conEtapa, etiqueta, ETAPAS, numeroDe, ROLES, TIPOS_MEDIDA, type Caso, type Etapa } from '../../../../lib/libroCasos';
import { textoFalta } from '../../../../lib/libroConfig';
import { esDeCaso } from '../../../../lib/libroReserva';
import { anulado, etiquetaEvento, nombreLista } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { displayName } from '../../../../lib/session';
import { newId, type Rec } from '../../../../lib/sync';
import { byId, personName, str, useApp, useOnce, useTables } from '../../../../ui/context';
import { Badge, Card, downloadBase64, Empty, fileToBase64, MAX_UPLOAD_BYTES, Page, Select, Status, TextArea, TextInput } from '../../../../ui/kit';
import { useImprimir } from '../cartas/comun';
import { useCambiar, useCasos, type Cambiar, type DatosCasos } from './datos';
import { Expediente } from './Expediente';
import { FormCaso } from './FormCaso';
import { Plazos } from './Plazos';

const volver = (
  <a className="lib-btn" href="#/libro/casos">
    Todos los casos
  </a>
);

export function VerCaso({ id }: { id: string }) {
  const { user, info } = useApp();
  const d = useCasos();
  const year = anioDe(id);
  const activo = year === info.activeYear;
  const ver = can(user, 'libro.view_fichas');
  const libro = useTables(['student_events', 'evidences'], { enabled: ver && year <= info.activeYear, ...(activo ? {} : { year }) });
  const cambiar = useCambiar(id);
  const [edita, setEdita] = useState(false);
  const [hoja, imprimir] = useImprimir();
  const c = (activo ? d.casos : d.anteriores).find((x) => x.id === id);
  if (!c)
    return (
      <Page title="Caso de convivencia" actions={volver}>
        <Status loading={d.loading} error={d.error} onRetry={d.refresh} />
        {d.loading ? null : <Empty>Este caso no existe o usted no tiene acceso.</Empty>}
      </Page>
    );
  const puede = d.gestiona && activo;
  const eventos = libro.data.student_events ?? [];
  const archivos = (libro.data.evidences ?? []).filter((e) => esDeCaso(e) && e.scope_id === id);
  const siguiente = d.casos.find((x) => x.viene_de === id);
  return (
    <Page
      title={`Caso ${numeroDe(id)}`}
      subtitle={c.materia}
      actions={
        <>
          {volver}
          <button type="button" className="lib-btn" onClick={() => imprimir([<Expediente key={id} c={c} d={d} eventos={eventos} archivos={archivos} />])}>
            <Printer size={16} aria-hidden="true" /> Imprimir expediente
          </button>
        </>
      }
    >
      {hoja}
      <Status loading={false} error={libro.error} onRetry={() => void libro.refresh()} />
      {c.viene_de ? (
        <p className="ca-aviso">
          Continúa el caso <a href={`#/libro/casos/${c.viene_de}`}>{numeroDe(c.viene_de)}</a>, donde están sus registros y archivos anteriores.
        </p>
      ) : null}
      {!activo ? (
        <p className="ca-aviso">
          Es del año {year}: solo se consulta.{siguiente ? <> Continúa en el caso <a href={`#/libro/casos/${siguiente.id}`}>{numeroDe(siguiente.id)}</a>.</> : null}
        </p>
      ) : null}
      <Etapas c={c} puede={puede} cambiar={cambiar} />
      <Plazos c={c} reglas={d.reglas} puede={puede} cambiar={cambiar} />
      <Card
        title="Datos del caso"
        actions={
          puede ? (
            <button type="button" className="lib-btn sm" onClick={() => setEdita(true)}>
              <Pencil size={14} aria-hidden="true" /> Editar datos
            </button>
          ) : null
        }
      >
        <dl className="cs-datos">
          <Dato t="Recibido">{[formatDate(c.recibido_el), c.recibido_por, c.informa].filter(Boolean).join(' · ')}</Dato>
          <Dato t="Responsable">{personName(d.base.users.get(c.responsible_id)) || 'Sin asignar'}</Dato>
          <Dato t="Falta del reglamento">{c.falta || 'Sin definir'}</Dato>
          <Dato t="Estudiantes">
            {c.participantes.length
              ? c.participantes.map((p) => (
                  <span key={p.student_id} className="cs-persona">
                    <a href={`#/estudiantes/${encodeURIComponent(p.student_id)}`}>{nombreLista(d.base.studentById.get(p.student_id)) || 'Estudiante'}</a>{' '}
                    <span className="muted small">
                      {str(d.base.courseById.get(p.course_id)?.name)} · {etiqueta(ROLES, p.rol)}
                    </span>
                  </span>
                ))
              : 'Sin estudiantes'}
          </Dato>
          {c.otros ? <Dato t="Otras personas">{c.otros}</Dato> : null}
          <Dato t="Relato">{c.relato || 'Sin relato'}</Dato>
        </dl>
      </Card>
      <Medidas c={c} d={d} puede={puede} cambiar={cambiar} />
      <Gestiones c={c} puede={puede} cambiar={cambiar} />
      <Vinculos c={c} eventos={eventos} puede={puede} cambiar={cambiar} />
      <Archivos id={id} archivos={archivos} puede={puede} year={activo ? undefined : year} />
      <Resolucion key={c.resolucion} c={c} puede={puede} cambiar={cambiar} />
      <Acceso c={c} d={d} puede={puede} cambiar={cambiar} />
      {edita ? (
        <FormCaso
          d={d}
          inicial={c}
          onClose={() => setEdita(false)}
          // Solo lo que muestra el formulario: lo demás pudo cambiar mientras estaba abierto.
          onGuardar={(f) => cambiar((x) => ({ ...x, materia: f.materia, falta: f.falta, recibido_el: f.recibido_el, recibido_por: f.recibido_por, informa: f.informa, responsible_id: f.responsible_id, participantes: f.participantes, otros: f.otros, relato: f.relato }), 'Datos guardados.')}
        />
      ) : null}
    </Page>
  );
}

const Dato = ({ t, children }: { t: string; children: ReactNode }) => (
  <div>
    <dt>{t}</dt>
    <dd>{children}</dd>
  </div>
);

interface Parte {
  c: Caso;
  puede: boolean;
  cambiar: Cambiar;
}

function Etapas({ c, puede, cambiar }: Parte) {
  const ir = (etapa: Etapa) => {
    if (etapa === 'cerrado' && !c.resolucion.trim() && !window.confirm('El caso no tiene resolución escrita. ¿Cerrarlo de todos modos?')) return;
    if (etapa === 'anulado' && !window.confirm('¿Anular este caso? Conserva su número y se puede volver a abrir.')) return;
    void cambiar((x) => conEtapa(x, etapa, todayIso()), `Etapa: ${etiqueta(ETAPAS, etapa)}.`);
  };
  return (
    <Card>
      <div className="cs-etapas">
        <ol aria-label="Etapas del caso">
          {ETAPAS.filter((e) => e.value !== 'anulado' || c.status === 'anulado').map((e) => {
            const fecha = c.etapas.filter((x) => x.etapa === e.value).at(-1)?.fecha;
            return (
              <li key={e.value} className={e.value === c.status ? 'on' : fecha ? 'ya' : ''} aria-current={e.value === c.status ? 'step' : undefined}>
                {e.label}
                {fecha ? <small>{formatDate(fecha)}</small> : null}
              </li>
            );
          })}
        </ol>
        {puede ? <Select label="Cambiar etapa" value={c.status} onChange={(v) => ir(v as Etapa)} options={ETAPAS.map((e) => ({ value: e.value, label: e.label }))} /> : null}
      </div>
    </Card>
  );
}

function Medidas({ c, d, puede, cambiar }: Parte & { d: DatosCasos }) {
  const [f, setF] = useState<{ tipo: string; texto: string; desde: string; hasta: string } | null>(null);
  const sugeridas = d.faltas.find((x) => textoFalta(x) === c.falta)?.medidas ?? [];
  const mal = !!f && f.hasta !== '' && f.hasta < f.desde;
  return (
    <Card
      title="Medidas"
      actions={
        puede && !f ? (
          <button type="button" className="lib-btn sm" onClick={() => setF({ tipo: 'formativa', texto: '', desde: todayIso(), hasta: '' })}>
            <Plus size={14} aria-hidden="true" /> Agregar medida
          </button>
        ) : null
      }
    >
      {c.medidas.length ? (
        <ul className="ca-lista">
          {c.medidas.map((m) => (
            <li key={m.id} className="sin-marca">
              <div className="dato">
                <strong>{m.texto}</strong>
                <span className="muted small">
                  {etiqueta(TIPOS_MEDIDA, m.tipo)} · desde el {formatDate(m.desde)}
                  {m.hasta ? ` hasta el ${formatDate(m.hasta)}` : ''}
                </span>
              </div>
              <div className="ca-acc">
                {m.terminada ? <Badge>Terminada</Badge> : <Badge tone="info">Vigente</Badge>}
                {puede ? (
                  <button type="button" className="ghost small" aria-label={`${m.terminada ? 'Retomar' : 'Terminar'}: ${m.texto}`} onClick={() => void cambiar((x) => ({ ...x, medidas: x.medidas.map((y) => (y.id === m.id ? { ...y, terminada: !y.terminada } : y)) }), 'Medida actualizada.')}>
                    {m.terminada ? 'Retomar' : 'Terminar'}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : f ? null : (
        <Empty>Sin medidas.</Empty>
      )}
      {f ? (
        <div className="cs-agregar">
          <Select label="Tipo de medida" value={f.tipo} onChange={(tipo) => setF({ ...f, tipo })} options={TIPOS_MEDIDA} />
          {sugeridas.length ? <Select label="Según el reglamento" value={sugeridas.includes(f.texto) ? f.texto : ''} placeholder="Elegir o escribir…" onChange={(texto) => setF({ ...f, texto })} options={sugeridas.map((x) => ({ value: x, label: x }))} /> : null}
          <TextInput label="Medida" value={f.texto} onChange={(texto) => setF({ ...f, texto: texto.slice(0, 300) })} />
          <TextInput label="Desde" type="date" value={f.desde} onChange={(desde) => setF({ ...f, desde })} />
          <TextInput label="Hasta (opcional)" type="date" value={f.hasta} onChange={(hasta) => setF({ ...f, hasta })} error={mal ? 'Es anterior al inicio.' : undefined} />
          <button type="button" className="ghost" onClick={() => setF(null)}>
            Cancelar
          </button>
          <button type="button" className="lib-btn" disabled={!f.texto.trim() || !f.desde || mal} onClick={() => void cambiar((x) => ({ ...x, medidas: [...x.medidas, { id: newId('med_'), ...f, texto: f.texto.trim(), terminada: false }] }), 'Medida agregada.').then((ok) => ok && setF(null))}>
            Guardar medida
          </button>
        </div>
      ) : null}
    </Card>
  );
}

function Gestiones({ c, puede, cambiar }: Parte) {
  const { user } = useApp();
  const [texto, setTexto] = useState('');
  const [fecha, setFecha] = useState(todayIso());
  const agregar = () => void cambiar((x) => ({ ...x, gestiones: [...x.gestiones, { id: newId('ges_'), fecha, texto: texto.trim(), por: displayName(user) }] }), 'Gestión agregada.').then((ok) => ok && setTexto(''));
  const lista = [...c.gestiones].sort((a, b) => b.fecha.localeCompare(a.fecha));
  return (
    <Card title="Gestiones realizadas">
      {puede && abierto(c) ? (
        <div className="cs-agregar">
          <TextInput label="Fecha de la gestión" type="date" value={fecha} onChange={setFecha} />
          <TextArea label="Qué se hizo" rows={2} value={texto} onChange={setTexto} />
          <button type="button" className="lib-btn" disabled={!texto.trim() || !fecha} onClick={agregar}>
            <Plus size={15} aria-hidden="true" /> Agregar gestión
          </button>
        </div>
      ) : null}
      {lista.length ? (
        <ul className="ca-lista">
          {lista.map((g) => (
            <li key={g.id} className="sin-marca">
              <div className="dato">
                <span className="cs-texto">{g.texto}</span>
                <span className="muted small">
                  {formatDate(g.fecha)} · {g.por}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Sin gestiones.</Empty>
      )}
    </Card>
  );
}

function Vinculos({ c, eventos, puede, cambiar }: Parte & { eventos: Rec[] }) {
  const porId = byId(eventos);
  const suyos = new Set(c.participantes.map((p) => p.student_id));
  const candidatos = eventos.filter((e) => suyos.has(str(e.student_id)) && e.restricted !== true && !anulado(e) && !c.vinculos.includes(e.id)).sort((a, b) => str(b.date).localeCompare(str(a.date)));
  const nombre = (e: Rec) => `${formatDate(e.date)} · ${etiquetaEvento(e).label} · ${str(e.summary).slice(0, 60)}`;
  return (
    <Card title="Entrevistas, protocolos y otros registros">
      {c.vinculos.length ? (
        <ul className="ca-lista">
          {c.vinculos.map((id) => {
            const e = porId.get(id);
            const visible = e && e.restricted !== true;
            return (
              <li key={id} className="sin-marca">
                <div className="dato">{visible ? <a href={`#/estudiantes/${encodeURIComponent(str(e.student_id))}`}>{nombre(e)}</a> : <span className="muted">Registro que usted no puede ver</span>}</div>
                {puede ? (
                  <button type="button" className="icon" aria-label={`Quitar enlace${visible ? `: ${nombre(e)}` : ''}`} onClick={() => void cambiar((x) => ({ ...x, vinculos: x.vinculos.filter((y) => y !== id) }), 'Enlace quitado.')}>
                    <X size={15} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>Sin registros enlazados.</Empty>
      )}
      {puede && candidatos.length ? <Select label="Enlazar un registro de sus estudiantes" value="" placeholder="Elegir…" onChange={(id) => id && void cambiar((x) => ({ ...x, vinculos: [...x.vinculos, id] }), 'Registro enlazado.')} options={candidatos.slice(0, 100).map((e) => ({ value: e.id, label: nombre(e) }))} /> : null}
    </Card>
  );
}

function Archivos({ id, archivos, puede, year }: { id: string; archivos: Rec[]; puede: boolean; year: number | undefined }) {
  const { call, run, sync, toast } = useApp();
  const [busy, once] = useOnce();
  const vigentes = archivos.filter((e) => e.retirado !== true).sort((a, b) => b.rev - a.rev);
  const subir = (file: File) =>
    once(async () => {
      if (file.size > MAX_UPLOAD_BYTES) return toast('El archivo supera los 10 MB.', 'error');
      const res = await run(async () => call<{ record: Rec }>('API_LIBRO', 'files.upload', { id: newId('ev_'), scope_type: 'case', scope_id: id, title: file.name.slice(0, 200), name: file.name, mimeType: file.type || 'application/octet-stream', dataBase64: await fileToBase64(file) }), 'Archivo agregado.');
      if (res?.record) sync.absorb('evidences', [res.record]);
    });
  const bajar = async (e: Rec) => {
    const f = await run(() => call<{ name: string; mimeType: string; dataBase64: string }>('API_LIBRO', 'files.get', { id: e.id, ...(year ? { year } : {}) }));
    if (f) downloadBase64(f.name, f.mimeType, f.dataBase64);
  };
  const retirar = ({ id: ev, rev, ...data }: Rec) => {
    if (window.confirm(`¿Retirar «${str(data.title)}» del caso?`)) void run(() => sync.mutate([{ table: 'evidences', op: 'upsert', id: ev, expectedRev: rev, data: { ...data, retirado: true } }]), 'Archivo retirado.');
  };
  return (
    <Card title="Archivos">
      {vigentes.length ? (
        <ul className="ca-lista">
          {vigentes.map((e) => (
            <li key={e.id} className="sin-marca">
              <div className="dato">
                <strong>{str(e.title) || str(e.file_name)}</strong>
              </div>
              <div className="ca-acc">
                <button type="button" className="ghost small" aria-label={`Descargar ${str(e.title)}`} onClick={() => void bajar(e)}>
                  Descargar
                </button>
                {puede ? (
                  <button type="button" className="ghost danger small" aria-label={`Retirar ${str(e.title)}`} onClick={() => retirar(e)}>
                    Retirar
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty>Sin archivos.</Empty>
      )}
      {puede ? (
        <label className="reg-file cs-subir">
          <Plus size={14} aria-hidden="true" /> {busy ? 'Subiendo…' : 'Agregar archivo'}
          <input type="file" aria-label="Agregar archivo" disabled={busy} accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx,.pptx" onChange={(e) => (e.target.files?.[0] && void subir(e.target.files[0]), (e.target.value = ''))} />
        </label>
      ) : null}
      <p className="muted small">Los archivos los ven solo quienes ven este caso. Hasta 10 MB cada uno.</p>
    </Card>
  );
}

function Resolucion({ c, puede, cambiar }: Parte) {
  const [texto, setTexto] = useState(c.resolucion);
  if (!puede) return c.resolucion ? <Card title="Resolución">{<p className="cs-texto">{c.resolucion}</p>}</Card> : null;
  return (
    <Card title="Resolución">
      <TextArea label="Qué se resolvió y cómo se informó" rows={4} value={texto} onChange={setTexto} />
      <button type="button" className="lib-btn cs-subir" disabled={texto.trim() === c.resolucion} onClick={() => void cambiar((x) => ({ ...x, resolucion: texto.trim() }), 'Resolución guardada.')}>
        Guardar resolución
      </button>
    </Card>
  );
}

function Acceso({ c, d, puede, cambiar }: Parte & { d: DatosCasos }) {
  const nombre = (id: string) => personName(d.base.users.get(id)) || 'Funcionario';
  return (
    <Card title="Personas con acceso">
      <p className="muted small">Leen el caso completo y sus archivos, sin editarlos. El responsable tiene acceso siempre.</p>
      <div className="reg-chips">
        {c.shared_with.map((id) => (
          <span key={id} className="reg-chip">
            {nombre(id)}
            {id === c.responsible_id ? <small>Responsable</small> : puede ? (
              <button type="button" aria-label={`Quitar acceso a ${nombre(id)}`} onClick={() => void cambiar((x) => ({ ...x, shared_with: x.shared_with.filter((y) => y !== id) }), 'Acceso quitado.')}>
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </span>
        ))}
      </div>
      {puede ? <Select label="Dar acceso a" value="" placeholder="Elegir funcionario…" onChange={(id) => id && void cambiar((x) => ({ ...x, shared_with: [...x.shared_with, id] }), 'Acceso dado.')} options={d.base.staff.filter((u) => !c.shared_with.includes(u.id)).map((u) => ({ value: u.id, label: personName(u) }))} /> : null}
    </Card>
  );
}
