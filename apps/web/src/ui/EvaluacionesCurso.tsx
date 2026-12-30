/**
 * Calendario de evaluaciones de un curso para las familias (`#/evaluaciones-curso/<curso>`), sin cuenta ni sesión. El
 * servidor entrega solo fecha, asignatura y tipo; aquí no se carga nada más de la plataforma.
 */
import { useEffect, useState } from 'react';
import { nombreAsignatura } from '../lib/apuntes';
import nombres from '../lib/asignaturasNombres.json';
import { longDate, todayIso } from '../lib/dates';
import { typeLabel } from '../lib/evaluaciones';
import { evaluacionesPorDia, leerPublico, type EvaluacionPublica } from '../lib/publico';
import { Brand } from './kit';
import './evaluaciones-curso.css';

type Cargado<T> = { estado: 'cargando' } | { estado: 'error' } | { estado: 'listo'; data: T };

function usePublico<T>(url: string, params: Record<string, string>, activo = true): [Cargado<T>, () => void] {
  const [r, setR] = useState<Cargado<T>>({ estado: 'cargando' });
  const [intento, setIntento] = useState(0);
  const key = JSON.stringify(params);
  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    setR({ estado: 'cargando' });
    leerPublico<T>(url, JSON.parse(key) as Record<string, string>).then(
      (data) => vigente && setR({ estado: 'listo', data }),
      () => vigente && setR({ estado: 'error' }),
    );
    return () => {
      vigente = false;
    };
  }, [url, key, activo, intento]);
  return [r, () => setIntento((n) => n + 1)];
}

const cursoDe = (hash: string) => /^#\/evaluaciones-curso\/(crs_[a-z0-9_-]+)$/i.exec(hash)?.[1] ?? '';

export function EvaluacionesCurso({ core, libro }: { core: string; libro: string }) {
  const [curso, setCurso] = useState(() => cursoDe(window.location.hash));
  const [antes, setAntes] = useState(false);
  useEffect(() => {
    document.title = 'Calendario de evaluaciones';
    const alCambiar = () => (window.location.hash.startsWith('#/evaluaciones-curso') ? setCurso(cursoDe(window.location.hash)) : window.location.reload());
    window.addEventListener('hashchange', alCambiar);
    return () => window.removeEventListener('hashchange', alCambiar);
  }, []);
  const [cursos, otraVezCursos] = usePublico<{ cursos: { id: string; nombre: string }[] }>(core, { action: 'public.cursos' });
  const [evs, otraVezEvs] = usePublico<{ evaluaciones: EvaluacionPublica[] }>(libro, { action: 'public.evaluaciones', curso }, !!curso);
  const hoy = todayIso();
  const lista = cursos.estado === 'listo' ? cursos.data.cursos : [];
  const todas = evs.estado === 'listo' ? evs.data.evaluaciones : [];
  const proximas = evaluacionesPorDia(todas.filter((e) => e.fecha >= hoy));
  const pasadas = evaluacionesPorDia(todas.filter((e) => e.fecha < hoy)).reverse();
  const dias = (l: ReturnType<typeof evaluacionesPorDia>) =>
    l.map(({ fecha, items }) => (
      <li key={fecha}>
        <h2>{longDate(fecha)}</h2>
        <ul>
          {items.map((e, i) => (
            <li key={i}>
              <strong>{(nombres as Record<string, string>)[e.asignatura] ?? nombreAsignatura(e.asignatura, [])}</strong>
              <span>{typeLabel(e.tipo)}</span>
            </li>
          ))}
        </ul>
      </li>
    ));
  return (
    <main className="evp">
      <header>
        <Brand />
        <div>
          <p>Colegio Marina de Chile</p>
          <h1>Calendario de evaluaciones</h1>
        </div>
      </header>
      <label className="evp-curso">
        Curso
        <select value={curso} disabled={cursos.estado !== 'listo'} onChange={(e) => (window.location.hash = `#/evaluaciones-curso/${e.target.value}`)}>
          <option value="">{cursos.estado === 'cargando' ? 'Cargando cursos…' : 'Elija el curso'}</option>
          {lista.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </label>
      {cursos.estado === 'error' ? <Error onRetry={otraVezCursos} /> : null}
      {!curso ? null : evs.estado === 'cargando' ? (
        <p role="status">Cargando evaluaciones…</p>
      ) : evs.estado === 'error' ? (
        <Error onRetry={otraVezEvs} />
      ) : (
        <>
          {proximas.length ? <ul className="evp-dias">{dias(proximas)}</ul> : <p>No hay evaluaciones agendadas de aquí en adelante.</p>}
          {pasadas.length ? (
            <button type="button" className="link" aria-expanded={antes} onClick={() => setAntes(!antes)}>
              {antes ? 'Ocultar las anteriores' : 'Ver las anteriores'}
            </button>
          ) : null}
          {antes ? <ul className="evp-dias antes">{dias(pasadas)}</ul> : null}
        </>
      )}
      <footer>Las fechas pueden cambiar. Ante una duda, vale lo que informe el docente de la asignatura.</footer>
    </main>
  );
}

function Error({ onRetry }: { onRetry: () => void }) {
  return (
    <p role="alert">
      No se pudo cargar.{' '}
      <button type="button" className="link" onClick={onRetry}>
        Reintentar
      </button>
    </p>
  );
}
