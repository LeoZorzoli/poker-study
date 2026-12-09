/**
 * Burbuja de ayuda para los elementos con `data-tip`: aparece al pasar el mouse o al enfocarlos
 * (con el teclado o tocándolos). Es una sola, con posición fija, para que no la corte el scroll
 * horizontal de las tablas. Con un modal abierto va dentro del modal, que se dibuja encima de todo.
 */
export function mountTips(root: HTMLElement): void {
  const tip = document.createElement('div');
  tip.className = 'hs-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  root.append(tip);
  const show = (el: HTMLElement) => {
    const host = el.closest('dialog') ?? root;
    if (tip.parentElement !== host) host.append(tip);
    tip.textContent = el.dataset['tip'] ?? '';
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const above = r.top - h - 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${above >= 8 ? above : r.bottom + 8}px`;
  };
  const hide = () => {
    tip.hidden = true;
  };
  const target = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
  root.addEventListener('mouseover', (e) => {
    const el = target(e);
    if (el) show(el);
  });
  root.addEventListener('mouseout', (e) => {
    if (target(e)) hide();
  });
  root.addEventListener('focusin', (e) => {
    const el = target(e);
    if (el) show(el);
  });
  root.addEventListener('focusout', hide);
  // También el scroll de un modal o de una tabla, no solo el de la página.
  document.addEventListener('scroll', hide, { capture: true, passive: true });
}
