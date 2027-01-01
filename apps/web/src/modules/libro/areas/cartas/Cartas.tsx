/** Cartas a las familias: listado con estados y pendientes de firma, y generación desde plantillas. */
import { Ban, Eye, FileCheck2, Pencil, Printer, Search } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { actasPorCarta, estadoCarta, ESTADOS_CARTA, formatoCarta, opCarta, tituloCarta, type EstadoCarta, type FirmaCarta } from '../../../../lib/libroCartas';
import { esActa, vigentes } from '../../../../lib/libroDocumentos';
import { areasDe, coincideEstudiante, fechaCorta, nombreLista, opAnular, puedeEditarEvento, TIPO } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import type { SessionUser } from '../../../../lib/session';
import type { Rec } from '../../../../lib/sync';
import { str, useApp, useTables } from '../../../../ui/context';
import { Badge, Modal, Status, TextArea, TextInput } from '../../../../ui/kit';
import { useRecordado } from '../../../../ui/recordar';
import { VistaDocumento } from '../pie/VistaDocumento';
import { SelectCurso, useBase, useImprimir, type Base } from './comun';
import { Firmas, Generar } from './Generar';
import { HojaCarta } from './HojaCarta';

const SIN: Rec[] = [];
export const emiteCartas = (u: SessionUser) => areasDe(u, TIPO.carta).length > 0;
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const cuerpoDe = (e: Rec) => str(obj(e.carta).cuerpo) || str(e.summary);
const firmasDe = (e: Rec) => (Array.isArray(obj(e.carta).firmas) ? (obj(e.carta).firmas as FirmaCarta[]) : []);
const hoja = (e: Rec) => <HojaCarta key={e.id} titulo={tituloCarta(e)} cuerpo={cuerpoDe(e)} firmas={firmasDe(e)} />;

/** Sección «Cartas» de Entrevistas: la lista y, con `generar`, el asistente que las crea. */
export function Cartas({ generar }: { generar: boolean }) {
  const { user } = useApp();
  const base = useBase();
  const libro = useTables(['student_events', 'evidences', 'grades', 'attendance'], { enabled: can(user, 'libro.view_fichas') });
  const [nodo, imprimir] = useImprimir();
  const { student_events: eventos = SIN, evidences = SIN, grades = SIN, attendance = SIN } = libro.data;
  const cartas = eventos.filter((e) => e.kind === 'carta').sort((a, b) => str(b.date).localeCompare(str(a.date)) || b.rev - a.rev);
  return (
    <>
      <Status loading={libro.loading || base.loading} error={libro.error ?? base.error} onRetry={() => (void libro.refresh(), base.refresh())} />
      {generar && emiteCartas(user) ? <Generar base={base} cartas={cartas} grades={grades} attendance={attendance} imprimir={imprimir} /> : <ListaCartas base={base} cartas={cartas} actas={vigentes(evidences).filter(esActa)} imprimir={imprimir} />}
      {nodo}
    </>
  );
}

function ListaCartas({ base, cartas, actas, imprimir }: { base: Base; cartas: Rec[]; actas: Rec[]; imprimir: (h: ReactNode[]) => void }) {
  const { user, sync, run } = useApp();
  const [estado, setEstado] = useRecordado<EstadoCarta | ''>('cartas.estado', '');
  const [curso, setCurso] = useRecordado('cartas.curso', '');
  const [formato, setFormato] = useRecordado('cartas.formato', '');
  const [q, setQ] = useRecordado('cartas.q', '');
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [abierta, setAbierta] = useState('');
  const [anular, setAnular] = useState<Rec | null>(null);
  const [ver, setVer] = useState<Rec | null>(null);
  const porCarta = actasPorCarta(actas);
  const estadoDe = (e: Rec) => estadoCarta(e, porCarta.get(e.id));
  const previas = cartas.filter((e) => {
    const s = base.studentById.get(str(e.student_id));
    return (!curso || e.course_id === curso) && (!formato || (e.restricted !== true && formatoCarta(e) === formato)) && (!q.trim() || (!!s && coincideEstudiante(s, q)));
  });
  const lista = previas.filter((e) => (estado ? estadoDe(e) === estado : estadoDe(e) !== 'anulada'));
  const n = (x: EstadoCarta) => previas.filter((e) => estadoDe(e) === x).length;
  const formatos = [...new Set(cartas.filter((e) => e.restricted !== true).map(formatoCarta))].sort((a, b) => a.localeCompare(b));
  const sel = lista.filter((e) => marcadas.includes(e.id) && e.restricted !== true);

  const imprimirCartas = async (list: Rec[]) => {
    const ops = list.filter((e) => e.status === 'borrador' && puedeEditarEvento(user, e)).map((e) => opCarta(e, { status: 'impresa' }));
    if (ops.length && !(await run(() => sync.mutate(ops)))) return;
    imprimir(list.map(hoja));
    setMarcadas([]);
  };
  const enPapel = (e: Rec) => void run(() => sync.mutate([opCarta(e, { status: 'firmada' }, { firma_papel: { at: Date.now(), by: user.id } })]), 'Marcada como firmada en papel.');
  const deshacer = (e: Rec) => void run(() => sync.mutate([opCarta(e, { status: 'impresa' }, { firma_papel: null })]), 'Vuelve a estar por firmar.');
  const cartaAbierta = cartas.find((e) => e.id === abierta);

  return (
    <>
      <div className="ca-kpis" role="group" aria-label="Filtrar por estado">
        {(Object.keys(ESTADOS_CARTA) as EstadoCarta[]).map((k) => (
          <button key={k} type="button" aria-pressed={estado === k} onClick={() => (setEstado(estado === k ? '' : k), setMarcadas([]))}>
            <strong>{n(k)}</strong>
            {k === 'borrador' ? 'Borradores' : k === 'impresa' ? 'Pendientes de firma' : k === 'firmada' ? 'Firmadas' : 'Anuladas'}
          </button>
        ))}
      </div>
      <section className="lib-card">
        <div className="lib-filtros">
          <div className="lib-buscar">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="Nombre o RUN" aria-label="Buscar estudiante" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <SelectCurso courses={base.courses} value={curso} onChange={setCurso} />
          <select aria-label="Tipo de carta" value={formato} onChange={(e) => setFormato(e.target.value)}>
            <option value="">Todas las cartas</option>
            {formatos.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <span className="muted small">
            {lista.length} {lista.length === 1 ? 'carta' : 'cartas'}
          </span>
        </div>
        {sel.length ? (
          <div className="ca-barra" style={{ margin: '10px 0' }}>
            <strong className="small">{sel.length === 1 ? '1 marcada' : `${sel.length} marcadas`}</strong>
            <button type="button" className="lib-btn sm" onClick={() => void imprimirCartas(sel)}>
              <Printer size={14} aria-hidden="true" /> Imprimir
            </button>
            <button type="button" className="ghost small" onClick={() => setMarcadas([])}>
              Quitar marcas
            </button>
          </div>
        ) : null}
        <ul className="ca-lista">
          {lista.slice(0, 200).map((e) => {
            const s = base.studentById.get(str(e.student_id));
            const est = estadoDe(e);
            const nombre = nombreLista(s) || 'Estudiante fuera de la matrícula';
            const curso = str(base.courseById.get(str(e.course_id))?.name);
            const reservada = e.restricted === true;
            const edita = puedeEditarEvento(user, e);
            const acta = porCarta.get(e.id)?.[0];
            return (
              <li key={e.id}>
                <input type="checkbox" aria-label={`Marcar carta de ${nombre}`} disabled={reservada} checked={marcadas.includes(e.id)} onChange={(x) => setMarcadas((v) => (x.target.checked ? [...v, e.id] : v.filter((y) => y !== e.id)))} />
                <div className="dato">
                  <a href={`#/estudiantes/${encodeURIComponent(str(e.student_id))}`}>{nombre}</a>
                  <span className="linea1">
                    <Badge tone={ESTADOS_CARTA[est].tono}>{ESTADOS_CARTA[est].label}</Badge>
                    {reservada ? 'Carta reservada' : tituloCarta(e)} · {curso} · {fechaCorta(e.date)}
                  </span>
                </div>
                {reservada ? null : (
                  <div className="ca-acc">
                    <button type="button" className="ghost small" onClick={() => setAbierta(e.id)}>
                      {edita && est !== 'firmada' ? <Pencil size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {edita && est !== 'firmada' ? 'Ver o editar' : 'Ver'}
                    </button>
                    {est !== 'anulada' ? (
                      <button type="button" className="ghost small" onClick={() => void imprimirCartas([e])}>
                        <Printer size={14} aria-hidden="true" /> Imprimir
                      </button>
                    ) : null}
                    {acta && acta.restricted !== true ? (
                      <button type="button" className="ghost small" onClick={() => setVer(acta)}>
                        <FileCheck2 size={14} aria-hidden="true" /> Ver acta
                      </button>
                    ) : null}
                    {edita && est === 'impresa' ? (
                      <button type="button" className="ghost small" onClick={() => enPapel(e)}>
                        Firmada en papel
                      </button>
                    ) : null}
                    {edita && est === 'firmada' && !acta ? (
                      <button type="button" className="ghost small" onClick={() => deshacer(e)}>
                        No está firmada
                      </button>
                    ) : null}
                    {edita && est !== 'anulada' ? (
                      <button type="button" className="ghost danger small" onClick={() => setAnular(e)}>
                        <Ban size={14} aria-hidden="true" /> Anular
                      </button>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {lista.length === 0 ? <p className="lib-vacio">No hay cartas con estos filtros.</p> : null}
        {lista.length > 200 ? <p className="muted small">Se muestran las 200 más recientes: use los filtros para ver otras.</p> : null}
      </section>
      {cartaAbierta ? <CartaModal key={cartaAbierta.id} e={cartaAbierta} titulo={nombreLista(base.studentById.get(str(cartaAbierta.student_id)))} editable={puedeEditarEvento(user, cartaAbierta) && !['firmada', 'anulada'].includes(estadoDe(cartaAbierta))} onClose={() => setAbierta('')} /> : null}
      {anular ? <AnularModal e={anular} onClose={() => setAnular(null)} /> : null}
      {ver ? <VistaDocumento doc={ver} onClose={() => setVer(null)} /> : null}
    </>
  );
}

function CartaModal({ e: actual, titulo, editable, onClose }: { e: Rec; titulo: string; editable: boolean; onClose: () => void }) {
  const { sync, run } = useApp();
  // Se edita sobre la revisión que se abrió: si otra persona la cambia mientras tanto, el servidor avisa.
  const [e] = useState(actual);
  const [f, setF] = useState({ titulo: tituloCarta(e), cuerpo: cuerpoDe(e), firmas: firmasDe(e) });
  const anulacion = obj(e.anulacion);
  const guardar = async () => {
    if (await run(() => sync.mutate([opCarta(e, obj(e.carta).cuerpo ? {} : { summary: f.cuerpo.trim() }, { titulo: f.titulo.trim(), cuerpo: f.cuerpo.trim(), firmas: f.firmas })]), 'Carta actualizada.')) onClose();
  };
  return (
    <Modal title={`Carta · ${titulo}`} onClose={onClose} wide>
      <div className="ca-amplio">
        {str(anulacion.motivo) ? <p className="ca-aviso err">Anulada: {str(anulacion.motivo)}</p> : null}
        <div className={editable ? 'ca-dos' : ''}>
          {editable ? (
            <div>
              <TextInput label="Título" value={f.titulo} onChange={(v) => setF({ ...f, titulo: v })} />
              <TextArea label="Texto de la carta" rows={16} value={f.cuerpo} onChange={(v) => setF({ ...f, cuerpo: v })} />
              <Firmas firmas={f.firmas} onChange={(firmas) => setF({ ...f, firmas })} />
            </div>
          ) : null}
          <div className="ca-previa" aria-label="Vista previa">
            <HojaCarta titulo={f.titulo} cuerpo={f.cuerpo} firmas={f.firmas} />
          </div>
        </div>
        {editable ? (
          <div className="ca-barra fin">
            <button type="button" className="ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" disabled={!f.titulo.trim() || !f.cuerpo.trim()} onClick={() => void guardar()}>
              Guardar cambios
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function AnularModal({ e, onClose }: { e: Rec; onClose: () => void }) {
  const { user, sync, run } = useApp();
  const [motivo, setMotivo] = useState('');
  const guardar = async () => {
    if (await run(() => sync.mutate([opAnular(e, motivo, user.id, Date.now())]), 'Carta anulada.')) onClose();
  };
  return (
    <Modal title="Anular carta" onClose={onClose}>
      <p className="muted small">La carta queda en el historial como anulada, con el motivo.</p>
      <TextArea label="Motivo" rows={3} value={motivo} onChange={setMotivo} />
      <div className="ca-barra fin">
        <button type="button" className="ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="danger" disabled={motivo.trim().length < 5} onClick={() => void guardar()}>
          Anular carta
        </button>
      </div>
    </Modal>
  );
}
