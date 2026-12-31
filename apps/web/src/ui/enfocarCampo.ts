/** Lleva el foco al campo con ese rótulo dentro de la ventana abierta (para corregir justo lo que falta). */
export function enfocarCampo(rotulo: string): void {
  const dlg = [...document.querySelectorAll<HTMLElement>('dialog[open]')].pop();
  if (!rotulo || !dlg) return;
  const texto = (e: Element) => (e.textContent ?? '').trim();
  const lab = [...dlg.querySelectorAll('label')].find((l) => texto(l).startsWith(rotulo));
  const campo =
    dlg.querySelector<HTMLElement>(`[aria-label="${CSS.escape(rotulo)}"]`) ??
    (lab?.htmlFor ? document.getElementById(lab.htmlFor) : null) ??
    lab?.querySelector<HTMLElement>('input, select, textarea') ??
    null;
  if (!campo) return;
  campo.focus();
  campo.scrollIntoView({ block: 'center' });
  const marco = campo.closest('.field, .fld, .tf-fld') ?? campo;
  marco.classList.add('por-corregir');
}
