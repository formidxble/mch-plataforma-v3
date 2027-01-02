/** Cargas masivas (`/libro/cargas[/<carga>]`): el catálogo de todas las cargas y las que se hacen aquí mismo. */
import { ChevronRight, Lock } from 'lucide-react';
import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { can } from '../../../../lib/nav';
import { useApp } from '../../../../ui/context';
import { Empty, Page } from '../../../../ui/kit';
import { useRecordado } from '../../../../ui/recordar';
import '../../libro.css';
import '../resultados/resultados.css';
import './cargas.css';
import { CARGAS, TENGO, type Carga } from './catalogo';

/** Cada importador se descarga solo cuando lo abre quien puede usarlo. */
const PANTALLAS: Record<string, ComponentType> = {
  nomina: lazy(() => import('./Nomina').then((m) => ({ default: m.Nomina }))),
  matricula: lazy(() => import('./Matricula').then((m) => ({ default: m.Matricula }))),
  'matricula-anual': lazy(() => import('./MatriculaAnual').then((m) => ({ default: m.MatriculaAnual }))),
  notas: lazy(() => import('./Notas').then((m) => ({ default: m.Notas }))),
  funcionarios: lazy(() => import('./Funcionarios').then((m) => ({ default: m.Funcionarios }))),
  'sin-curso': lazy(() => import('./SinCurso').then((m) => ({ default: m.SinCurso }))),
  exportar: lazy(() => import('./Exportar').then((m) => ({ default: m.Exportar }))),
};

export default function Area({ path }: { path: string }) {
  const { user } = useApp();
  const id = path.split('/')[3] ?? '';
  const carga = CARGAS.find((c) => c.id === id);
  const Pantalla = PANTALLAS[id];
  if (!carga || !Pantalla) return <Catalogo />;
  if (!carga.puede(user))
    return (
      <Page title={carga.titulo}>
        <Empty>Esta carga la hace: {carga.quien}.</Empty>
      </Page>
    );
  return (
    <Suspense fallback={<p className="muted">Cargando…</p>}>
      <Pantalla />
    </Suspense>
  );
}

function Catalogo() {
  const { user } = useApp();
  const { info } = useApp();
  const [tengo, setTengo] = useRecordado('cargas.tengo', '');
  // Una sola carga abierta a la vez; las que el perfil no hace van aparte y plegadas.
  const [abierta, setAbierta] = useRecordado('cargas.abierta', '');
  const mias = CARGAS.filter((c) => c.puede(user));
  const ajenas = CARGAS.filter((c) => !c.puede(user));
  const ajenaElegida = ajenas.some((c) => c.id === tengo);
  useEffect(() => {
    if (tengo) document.getElementById(`carga-${tengo}`)?.scrollIntoView({ block: 'center' });
  }, [tengo]);
  const grupos = [...new Set(mias.map((c) => c.grupo))];
  const fila = (c: Carga, puede: boolean) => <Tarjeta key={c.id} c={c} puede={puede} elegida={c.id === tengo} abierta={c.id === abierta || c.id === tengo} onAbrir={(on) => (setAbierta(on ? c.id : ''), tengo && setTengo(''))} />;
  return (
    <Page title="Cargas masivas" subtitle={`Libro ${info.activeYear}. Todas muestran lo que cambiaría y los errores antes de guardar.`}>
      <div className="lib-card car-tengo">
        <label className="reg-fld">
          <span>Tengo este archivo</span>
          <select value={tengo} onChange={(e) => setTengo(e.target.value)}>
            <option value="">Elija el archivo y le mostramos dónde va</option>
            {TENGO.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {grupos.map((g) => (
        <section key={g} className="car-seccion" aria-label={g}>
          <h2 className="lib-ch">{g}</h2>
          <div className="lib-card nopad car-filas">{mias.filter((c) => c.grupo === g).map((c) => fila(c, true))}</div>
        </section>
      ))}
      {ajenas.length ? (
        <details className="car-seccion" open={ajenaElegida || undefined}>
          <summary>Otras cargas que hacen otros perfiles ({ajenas.length})</summary>
          <div className="lib-card nopad car-filas">{ajenas.map((c) => fila(c, false))}</div>
        </details>
      ) : null}
      {can(user, 'core.imports') ? (
        <p className="muted small">
          ¿Su archivo ya viene con los campos de la plataforma, o es dotación, horarios, calendario o banco de material? Use <a href="#/admin/importar">Importar planillas</a>, en Mantenimiento.
        </p>
      ) : null}
    </Page>
  );
}

function Tarjeta({ c, puede, elegida, abierta, onAbrir }: { c: Carga; puede: boolean; elegida: boolean; abierta: boolean; onAbrir: (on: boolean) => void }) {
  return (
    <article id={`carga-${c.id}`} className={`car-tarjeta${elegida ? ' elegida' : ''}`} aria-label={c.titulo}>
      <h3>
        <button type="button" aria-expanded={abierta} onClick={() => onAbrir(!abierta)}>
          <ChevronRight size={15} aria-hidden="true" /> {c.titulo}
        </button>
      </h3>
      {puede ? (
        <a className="lib-btn" href={`#${c.ruta}`}>
          {c.boton}
        </a>
      ) : (
        <span className="muted small">
          <Lock size={14} aria-hidden="true" /> Su perfil no hace esta carga
        </span>
      )}
      {abierta ? (
        <div className="car-det">
          <p>{c.sirve}</p>
          <dl>
            <dt>Archivo</dt>
            <dd>{c.archivo}</dd>
            <dt>Queda en</dt>
            <dd>{c.queda}</dd>
            <dt>La hace</dt>
            <dd>{c.quien}</dd>
          </dl>
        </div>
      ) : null}
    </article>
  );
}
