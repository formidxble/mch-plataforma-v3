/** Selector de las vistas que comparten una entrada del menú (`GRUPOS`): va bajo el título de la página. */
import { createContext, useContext, type ReactNode } from 'react';
import { can, type Grupo } from '../lib/nav';
import { useApp } from './context';

const Actual = createContext<{ grupo: Grupo; path: string } | null>(null);

export const VistasProvider = ({ grupo, path, children }: { grupo: Grupo | null; path: string; children: ReactNode }) => <Actual.Provider value={grupo ? { grupo, path } : null}>{children}</Actual.Provider>;

/** Título de la entrada del menú, igual en todas sus vistas; si no hay grupo, el de la página. */
export function useTitulo(titulo: ReactNode): ReactNode {
  const v = useContext(Actual);
  return v && !v.grupo.tituloPropio ? v.grupo.titulo : titulo;
}

/** Enlaces a las otras vistas. `path` puede no estar en la lista (así se usa entre dos aplicaciones). */
export function Vistas({ titulo, vistas, path }: { titulo: string; vistas: { path: string; label: string }[]; path: string }) {
  return (
    <nav className="vistas no-print" aria-label={`Vistas de ${titulo}`}>
      {vistas.map((v) => (
        <a key={v.path} href={`#${v.path}`} className={v.path === path ? 'active' : ''} aria-current={v.path === path ? 'page' : undefined}>
          {v.label}
        </a>
      ))}
    </nav>
  );
}

export function VistasGrupo() {
  const v = useContext(Actual);
  return v ? <Vistas titulo={v.grupo.titulo} vistas={v.grupo.vistas} path={v.path} /> : null;
}

/** Los resultados están en dos lugares a propósito: con nombres en el Libro y por objetivo, sin nombres, en Material. */
export function VistasResultados({ actual }: { actual: 'cursos' | 'colegio' }) {
  const { user } = useApp();
  if (!can(user, 'libro.view_fichas') || !can(user, 'material.view')) return null;
  return (
    <nav className="vistas no-print" aria-label="Resultados">
      <a href="#/libro/resultados" className={actual === 'cursos' ? 'active' : ''} aria-current={actual === 'cursos' ? 'page' : undefined}>
        De mis cursos, por estudiante
      </a>
      <a href="#/resultados-dia" className={actual === 'colegio' ? 'active' : ''} aria-current={actual === 'colegio' ? 'page' : undefined}>
        Del colegio, por objetivo y SIMCE
      </a>
    </nav>
  );
}
