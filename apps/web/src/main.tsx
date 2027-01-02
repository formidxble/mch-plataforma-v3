import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { fetchTransport } from './lib/api';
import { browserStore } from './lib/store';
import { App } from './ui/App';
import { currentPath } from './ui/router';
import './styles.css';

const transport = fetchTransport({
  API_CORE: import.meta.env.VITE_API_CORE_URL,
  API_LIBRO: import.meta.env.VITE_API_LIBRO_URL,
  API_MATERIAL: import.meta.env.VITE_API_MATERIAL_URL,
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}

/**
 * Formulario de las familias (docs/15g): página aparte, de carga diferida. No monta la plataforma: sin sesión del personal,
 * sin IndexedDB y sin menú. Pasar de una a otra recarga, para que nada de una quede en la memoria de la otra.
 */
const Prematricula = lazy(() => import('./modules/prematricula/Prematricula'));
const esFamilia = () => currentPath() === '/prematricula';
const familia = esFamilia();
window.addEventListener('hashchange', () => {
  if (esFamilia() !== familia) window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {familia ? (
      <Suspense fallback={<p role="status">Cargando…</p>}>
        <Prematricula transport={transport} />
      </Suspense>
    ) : (
      <App transport={transport} store={browserStore()} />
    )}
  </StrictMode>,
);
