/** Muro de noticias del colegio: tarjeta en los inicios y página para publicar (UTP y administración). */
import { Megaphone, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { addDays, formatDate, todayIso } from '../../lib/dates';
import { can, canAny } from '../../lib/nav';
import { faltaNoticia, leerNoticia, noticiasEn, opNoticia, opQuitarNoticia, PREFIJO, todasLasNoticias, type Noticia } from '../../lib/noticias';
import { newId, type Rec } from '../../lib/sync';
import { byId, personName, str, useApp, useOnce, useTables } from '../../ui/context';
import { Badge, Check, Empty, Modal, Page, Status, TextArea, TextInput } from '../../ui/kit';
import './noticias.css';

const LEE = ['libro.view_fichas', 'libro.course_events', 'libro.create_events', 'libro.attendance_edit'];

/** Quien publica la ve siempre; para el resto no ocupa espacio si no hay noticias vigentes. */
export function MuroNoticias() {
  const { user } = useApp();
  const lee = canAny(user, LEE);
  const t = useTables(['libro_config'], { enabled: lee });
  const lista = noticiasEn(t.data.libro_config ?? [], todayIso());
  const publica = can(user, 'libro.edit_fichas');
  const [nueva, setNueva] = useState(false);
  if (!lista.length && !publica) return null;
  return (
    <section className="card not-muro" aria-label="Noticias">
      <h3>
        <Megaphone size={15} aria-hidden="true" /> Noticias
      </h3>
      {lista.slice(0, 4).map((r) => (
        <article key={r.id} className={r.destacada === true ? 'destacada' : ''}>
          <strong>{str(r.titulo)}</strong>
          {r.cuerpo ? <p>{str(r.cuerpo)}</p> : null}
        </article>
      ))}
      {lista.length ? null : <p className="muted small">No hay noticias vigentes.</p>}
      <div className="row wrap">
        {publica ? (
          <button type="button" className="ghost small" onClick={() => setNueva(true)}>
            <Plus size={14} aria-hidden="true" /> Publicar noticia
          </button>
        ) : null}
        <a href="#/noticias">{lista.length > 4 ? `Ver las ${lista.length} noticias` : publica ? 'Administrar noticias' : 'Ver noticias'}</a>
      </div>
      {nueva ? <Editor rec={undefined} hoy={todayIso()} onClose={() => setNueva(false)} onQuitar={() => setNueva(false)} /> : null}
    </section>
  );
}

export function Noticias() {
  const { user, commit } = useApp();
  const publica = can(user, 'libro.edit_fichas');
  const t = useTables(['libro_config'], { enabled: canAny(user, LEE) });
  const core = useTables(['users']);
  const users = byId(core.data.users ?? []);
  const [abierta, setAbierta] = useState<Rec | 'nueva' | null>(null);
  const hoy = todayIso();
  const config = t.data.libro_config ?? [];
  const vigentes = noticiasEn(config, hoy);
  const otras = publica ? todasLasNoticias(config).filter((r) => !vigentes.includes(r)) : [];
  const fila = (r: Rec) => (
    <article key={r.id} className={`card not-una ${r.destacada === true ? 'destacada' : ''}`}>
      <div className="row between">
        <h2>{str(r.titulo)}</h2>
        {publica ? (
          <button className="ghost small" onClick={() => setAbierta(r)} aria-label={`Editar ${str(r.titulo)}`}>
            <Pencil size={14} aria-hidden="true" /> Editar
          </button>
        ) : null}
      </div>
      {r.cuerpo ? <p>{str(r.cuerpo)}</p> : null}
      <p className="muted small">
        {personName(users.get(str(r.publicada_por)))} · hasta el {formatDate(r.hasta)} {str(r.hasta) < hoy ? <Badge>Terminada</Badge> : str(r.desde) > hoy ? <Badge tone="info">Desde el {formatDate(r.desde)}</Badge> : null}
      </p>
    </article>
  );
  return (
    <Page
      title="Noticias"
      subtitle="Avisos internos para el personal del colegio"
      actions={
        publica ? (
          <button onClick={() => setAbierta('nueva')}>
            <Plus size={15} aria-hidden="true" /> Publicar noticia
          </button>
        ) : null
      }
    >
      <Status loading={t.loading} error={t.error} onRetry={() => void t.refresh()} />
      {vigentes.length === 0 && !t.loading ? <Empty>No hay noticias vigentes.</Empty> : vigentes.map(fila)}
      {otras.length ? (
        <details>
          <summary>Programadas y terminadas ({otras.length})</summary>
          {otras.map(fila)}
        </details>
      ) : null}
      {abierta ? <Editor key={abierta === 'nueva' ? 'n' : abierta.id} rec={abierta === 'nueva' ? undefined : abierta} hoy={hoy} onClose={() => setAbierta(null)} onQuitar={(r) => (commit([opQuitarNoticia(r)], 'Noticia eliminada.'), setAbierta(null))} /> : null}
    </Page>
  );
}

function Editor({ rec, hoy, onClose, onQuitar }: { rec: Rec | undefined; hoy: string; onClose: () => void; onQuitar: (r: Rec) => void }) {
  const { sync, run } = useApp();
  const [n, setN] = useState<Noticia>(() => (rec ? leerNoticia(rec) : { titulo: '', cuerpo: '', desde: hoy, hasta: addDays(hoy, 7), destacada: false }));
  const [intento, setIntento] = useState(false);
  const [busy, once] = useOnce();
  const set = (p: Partial<Noticia>) => setN((x) => ({ ...x, ...p }));
  const falta = faltaNoticia(n);
  return (
    <Modal title={rec ? 'Editar noticia' : 'Publicar noticia'} onClose={onClose} wide>
      <div className="form">
        <TextInput label="Título" value={n.titulo} onChange={(titulo) => set({ titulo: titulo.slice(0, 120) })} />
        <TextArea label="Texto" rows={5} value={n.cuerpo} onChange={(cuerpo) => set({ cuerpo: cuerpo.slice(0, 2000) })} />
        <div className="row wrap">
          <TextInput label="Mostrar desde" type="date" value={n.desde} onChange={(desde) => set({ desde })} />
          <TextInput label="Hasta" type="date" value={n.hasta} onChange={(hasta) => set({ hasta })} />
        </div>
        <Check label="Destacar arriba" checked={n.destacada} onChange={(destacada) => set({ destacada })} />
        <p className="muted small">La ve todo el personal: no nombre a estudiantes ni a sus familias.</p>
        {intento && falta.length ? (
          <div className="alert warn" role="alert">
            {falta.join(' ')}
          </div>
        ) : null}
        <div className="row end">
          {rec ? (
            <button className="ghost danger" onClick={() => window.confirm('¿Eliminar esta noticia?') && onQuitar(rec)}>
              Eliminar
            </button>
          ) : null}
          <button
            disabled={busy}
            onClick={() => {
              setIntento(true);
              if (!falta.length)
                void once(async () => {
                  if (await run(() => sync.mutate([opNoticia(rec?.id ?? newId(PREFIJO), n, rec)]), 'Noticia publicada.')) onClose();
                });
            }}
          >
            {rec ? 'Guardar' : 'Publicar'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
