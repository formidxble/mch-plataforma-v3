/** Al imprimir se abre lo plegado que forma parte del documento (`<details data-imprime>`) y después vuelve a como estaba. */
let abiertos: HTMLDetailsElement[] = [];

export function instalarImpresion(): () => void {
  const antes = () => {
    document.documentElement.dataset.imprimiendo = '1';
    abiertos = [...document.querySelectorAll<HTMLDetailsElement>('details[data-imprime]:not([open])')];
    for (const d of abiertos) d.open = true;
  };
  const despues = () => {
    for (const d of abiertos) d.open = false;
    abiertos = [];
    // Los avisos de apertura llegan un instante después.
    setTimeout(() => delete document.documentElement.dataset.imprimiendo, 100);
  };
  window.addEventListener('beforeprint', antes);
  window.addEventListener('afterprint', despues);
  return () => {
    window.removeEventListener('beforeprint', antes);
    window.removeEventListener('afterprint', despues);
  };
}
