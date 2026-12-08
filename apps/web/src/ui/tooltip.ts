/** Tooltip flotante que sigue al mouse. Uno solo para toda la página. */
let tip: HTMLDivElement | null = null;

function element(): HTMLDivElement {
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'tooltip hidden';
    tip.setAttribute('role', 'tooltip');
    document.body.append(tip);
  }
  return tip;
}

export function showTip(html: string, x: number, y: number): void {
  const t = element();
  t.innerHTML = html;
  t.classList.remove('hidden');
  const w = t.offsetWidth;
  t.style.left = `${Math.min(x + 14, window.innerWidth - w - 8)}px`;
  t.style.top = `${y + 14}px`;
}

export function hideTip(): void {
  tip?.classList.add('hidden');
}
