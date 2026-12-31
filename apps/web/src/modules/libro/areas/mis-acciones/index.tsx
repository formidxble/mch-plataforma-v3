/** Lo que registré (`/libro/mis-acciones`): la historia propia por curso y tipo, para abrir, editar o imprimir. Lo pendiente está en el inicio. */
import { Lock, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDate } from '../../../../lib/dates';
import { rangoPeriodo, PERIODOS } from '../../../../lib/libroEntrevistas';
import { armarInforme, informeRegistro, type Informe } from '../../../../lib/libroInformes';
import { accionesDe, GRUPOS_ACCION, porCurso, type Accion, type GrupoAccion } from '../../../../lib/libroMisAcciones';
import { nombreLista, puedeEditarEvento } from '../../../../lib/libroRegistro';
import { can } from '../../../../lib/nav';
import { displayName } from '../../../../lib/session';
import type { Rec } from '../../../../lib/sync';
import { byId, str, useApp } from '../../../../ui/context';
import { useRecordado } from '../../../../ui/recordar';
import { agruparAcuerdos, RegistroCard, type CardCtx } from '../../RegistroCard';
import { useLibro } from '../../RegistroModal';
import { Badge, Check, Empty, Page, Select, Status, TextInput } from '../../ui';
import { puedeAbrir } from '../informes/alcance';
import { useFuentes } from '../informes/datos';
import { Hoja } from '../informes/Hoja';
import { Anios } from '../reuniones';
import Pendientes from './Pendientes';

const POR_CURSO = 30;

export default function Area({ path: _path }: { path: string }) {
  const { user, info } = useApp();
  const [year, setYear] = useState(info.activeYear);
  const { f, cursos, loading, error, refresh } = useFuentes(year);
  const [vista, setVista] = useRecordado<'mias' | 'nombre'>('mis-acciones.vista', 'mias');
  const [grupo, setGrupo] = useRecordado<GrupoAccion | ''>('mis-acciones.grupo', '');
  const [periodo, setPeriodo] = useRecordado('mis-acciones.periodo', 'anio');
  const [q, setQ] = useRecordado('mis-acciones.q', '');
  const [conSensibles, setConSensibles] = useState(false);
  const [hoja, setHoja] = useState<{ de: 'historial' } | { de: 'registro'; ev: Rec } | null>(null);
  const [desde, hasta] = rangoPeriodo(year, periodo);

  const todas = useMemo(() => accionesDe(user.id, f), [user.id, f]);
  const registre = useMemo(() => todas.filter((a) => a.mia), [todas]);
  const aMiNombre = useMemo(() => todas.filter((a) => !a.mia), [todas]);
  const propias = vista === 'mias' || !aMiNombre.length;
  const acciones = propias ? registre : aMiNombre;
  const nombre = (id: string) => (id ? nombreLista(f.todos.get(id)) : '');
  const quien = (id: string) => { const u = f.users.get(id); return u ? displayName(u as unknown as Parameters<typeof displayName>[0]) : 'otra persona'; };
  const grupos = porCurso(acciones, { grupo, desde, hasta, q }, cursos, nombre);
  const total = grupos.reduce((n, g) => n + g.items.length, 0);
  const cuenta = (g: GrupoAccion) => acciones.filter((a) => a.grupo === g).length;
  const ctx = useMemo(
    (): CardCtx => ({
      students: f.todos,
      courses: byId(cursos),
      users: f.users,
      acuerdos: agruparAcuerdos(f.agreements),
      adjuntos: f.evidences.reduce((m, e) => (str(e.event_id) ? m.set(str(e.event_id), [...(m.get(str(e.event_id)) ?? []), e]) : m), new Map<string, Rec[]>()),
    }),
    [f, cursos],
  );

  if (hoja) {
    const emisor = { id: user.id, nombre: displayName(user), cargo: str(f.users.get(user.id)?.cargo) };
    const informe: Informe[] =
      hoja.de === 'registro'
        ? [informeRegistro(f, hoja.ev, emisor)]
        : armarInforme(f, {
            tipo: 'funcionario',
            cursos: f.courses.map((c) => c.id),
            estudianteId: '',
            alcance: 'Todos los cursos',
            personaId: user.id,
            desde,
            hasta,
            periodo: periodo === 'anio' ? `Año ${year}` : `${PERIODOS.find((p) => p.value === periodo)?.label} ${year}`,
            destino: 'interno',
            sensibles: conSensibles,
            nombrar: true,
            filtro: '',
            detalle: 'completo',
            partes: [],
            firmas: ['funcionario'],
            emisor,
          });
    const avisos = [...new Set(informe.flatMap((x) => x.avisos))];
    return (
      <Page title="Lo que registré">
        <section className="lib-card inf-opciones inf-np">
          {hoja.de === 'historial' ? (
            <div className="inf-campos">
              <Select label="Período" value={periodo} onChange={setPeriodo} options={PERIODOS} />
              <Check label="Incluir mis registros sensibles" checked={conSensibles} onChange={setConSensibles} />
            </div>
          ) : null}
          {avisos.length ? (
            <ul className="inf-avisos">
              {avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : null}
          <div className="inf-acciones">
            <button className="lib-primary" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Imprimir o guardar PDF
            </button>
            <button className="lib-btn" onClick={() => setHoja(null)}>
              Volver
            </button>
          </div>
        </section>
        {informe.map((x, i) => (
          <Hoja key={i} x={x} emisor={emisor.nombre} />
        ))}
      </Page>
    );
  }

  const cargando = loading && !cursos.length;
  return (
    <Page
      title="Lo que registré"
      subtitle="Todo lo que ha registrado en el año, para abrirlo, editarlo o imprimirlo"
      actions={
        <button className="lib-btn" disabled={cargando || !todas.length} onClick={() => setHoja({ de: 'historial' })}>
          <Printer size={16} aria-hidden="true" /> Imprimir mi historial
        </button>
      }
    >
      <Status loading={loading} error={error} onRetry={refresh} />
      {/* Sin acceso al inicio del Libro (Enfermería), lo pendiente se ve aquí. */}
      {can(user, 'libro.view_fichas') || year !== f.activeYear ? null : <Pendientes />}
      <section className="lib-card inf-opciones" aria-label="Qué mostrar">
        {aMiNombre.length ? (
          <div className="lib-seg" role="group" aria-label="Autoría">
            <button className={vista === 'mias' ? 'on' : ''} aria-pressed={vista === 'mias'} onClick={() => setVista('mias')}>
              Registré ({registre.length})
            </button>
            <button className={vista === 'nombre' ? 'on' : ''} aria-pressed={vista === 'nombre'} onClick={() => setVista('nombre')}>
              A mi nombre, por otra persona ({aMiNombre.length})
            </button>
          </div>
        ) : null}
        <div className="inf-campos">
          {acciones.length ? <Select label="Tipo" value={grupo} onChange={(v) => setGrupo(v as GrupoAccion | '')} options={[{ value: '', label: `Todos (${acciones.length})` }, ...GRUPOS_ACCION.filter((g) => cuenta(g.id)).map((g) => ({ value: g.id, label: `${g.label} (${cuenta(g.id)})` }))]} /> : null}
          <Select label="Período" value={periodo} onChange={setPeriodo} options={PERIODOS.map((p) => (year === f.activeYear && p.value === f.hoy.slice(5, 7) ? { ...p, label: `Este mes (${p.label.toLowerCase()})` } : p))} />
          <TextInput label="Buscar" type="search" placeholder="Estudiante o texto" value={q} onChange={setQ} />
          <Anios year={year} onChange={setYear} />
        </div>
        <p className="muted small" aria-live="polite">
          {total === acciones.length ? total : `${total} de ${acciones.length}`} {acciones.length === 1 ? 'registro' : 'registros'} {propias ? 'de usted' : 'a su nombre'}, del más reciente al más antiguo
        </p>
      </section>
      {grupos.length ? (
        grupos.map((g) => <Curso key={`${g.course?.id ?? '-'}/${year}`} titulo={g.course ? str(g.course.name) : 'Sin curso'} items={g.items} abierto={grupos.length <= 3 || q.trim() !== ''} nombre={nombre} quien={quien} ctx={ctx} onImprimir={(ev) => setHoja({ de: 'registro', ev })} />)
      ) : (
        <Empty>{cargando ? 'Cargando los datos del Libro…' : acciones.length ? 'Ningún registro coincide con los filtros.' : 'Aún no ha registrado nada en este año.'}</Empty>
      )}
    </Page>
  );
}

function Curso({ titulo, items, abierto, nombre, quien, ctx, onImprimir }: { titulo: string; items: Accion[]; abierto: boolean; nombre: (id: string) => string; quien: (id: string) => string; ctx: CardCtx; onImprimir: (ev: Rec) => void }) {
  const { user } = useApp();
  const { editar } = useLibro();
  const [ver, setVer] = useState('');
  const [n, setN] = useState(POR_CURSO);
  return (
    <details className="lib-card mis-curso" open={abierto} style={{ padding: 0 }}>
      <summary>
        <strong>{titulo}</strong> <Badge tone="neutral">{String(items.length)}</Badge>
      </summary>
      <div>
        <ul className="mis-lista">
          {items.slice(0, n).map((a) => (
            <li key={a.id}>
              <span className="fecha">{a.fecha ? formatDate(a.fecha) : 'Sin fecha'}</span>
              <span className="txt">
                <strong>{a.label}</strong>
                {a.studentId ? ` · ${nombre(a.studentId)}` : ''}
                {a.cargoDe ? <span className="muted"> · a cargo de {quien(a.cargoDe)}</span> : null}
                {a.sensible ? (
                  <span className="reg-sens" title="Registro sensible">
                    {' '}
                    <Lock size={13} aria-hidden="true" /> Sensible
                  </span>
                ) : null}
                {a.texto ? (
                  <>
                    <br />
                    <span className="muted">{a.texto}</span>
                  </>
                ) : null}
              </span>
              <span className="acc">
                {a.ev ? (
                  <button className="link" aria-expanded={ver === a.id} onClick={() => setVer(ver === a.id ? '' : a.id)}>
                    {ver === a.id ? 'Cerrar' : 'Abrir'}
                  </button>
                ) : a.ruta ? (
                  <a href={`#${a.ruta}`}>Abrir</a>
                ) : null}
                {a.ev && puedeEditarEvento(user, a.ev) ? (
                  <button className="link" onClick={() => editar(a.ev!)}>
                    Editar
                  </button>
                ) : null}
                {a.rutaImprimir && puedeAbrir(user, a.rutaImprimir) ? (
                  <a href={`#${a.rutaImprimir}`}>Imprimir</a>
                ) : a.ev ? (
                  <button className="link" onClick={() => onImprimir(a.ev!)}>
                    Imprimir
                  </button>
                ) : null}
              </span>
              {a.ev && ver === a.id ? (
                <div style={{ flexBasis: '100%' }}>
                  <RegistroCard e={a.ev} ctx={ctx} conEstudiante ancho />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        {items.length > n ? (
          <button className="lib-btn sm mis-mas" onClick={() => setN(n + 100)}>
            Mostrar más ({items.length - n})
          </button>
        ) : null}
      </div>
    </details>
  );
}
