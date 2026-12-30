import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { fetchTransport } from './lib/api';
import { esPublica } from './lib/publico';
import { browserStore } from './lib/store';
import { App } from './ui/App';
import './styles.css';

/** Página de las familias: no pide cuenta ni carga el resto de la plataforma. */
const EvaluacionesCurso = lazy(() => import('./ui/EvaluacionesCurso').then((m) => ({ default: m.EvaluacionesCurso })));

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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {esPublica(window.location.hash) ? (
      <Suspense fallback={null}>
        <EvaluacionesCurso core={import.meta.env.VITE_API_CORE_URL ?? ''} libro={import.meta.env.VITE_API_LIBRO_URL ?? ''} />
      </Suspense>
    ) : (
      <App transport={transport} store={browserStore()} />
    )}
  </StrictMode>,
);
