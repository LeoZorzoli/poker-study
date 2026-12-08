/** Utilidades mínimas de DOM, sin framework. */
import { SUIT_SYM, type Suit } from '../engine';

export function byId<T extends HTMLElement = HTMLElement>(
  id: string,
  root: ParentNode = document,
): T {
  const el = root.querySelector<T>(`#${CSS.escape(id)}`);
  if (!el) throw new Error(`Falta el elemento #${id}`);
  return el;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  html?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

const ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
/** Escapa texto para insertarlo en HTML. */
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);

const isRed = (suit: string) => suit === 'h' || suit === 'd';
const rankLabel = (r: string) => (r === 'T' ? '10' : r);

/** Carta boca arriba a partir de "Ah". */
export function cardEl(str: string, small = false, extra = ''): HTMLDivElement {
  const [r = '', s = ''] = str;
  const cls = ['card', small ? 'small' : '', isRed(s) ? 'red' : '', extra]
    .filter(Boolean)
    .join(' ');
  return el(
    'div',
    cls,
    `<span class="r">${rankLabel(r)}</span><span class="s">${SUIT_SYM[s as Suit]}</span>`,
  );
}

export const backEl = (small = false) => el('div', `card back${small ? ' small' : ''}`);

/** Cartas en línea para textos: "A♥ K♠", con color por palo. */
export function cardsInline(cards: readonly string[]): string {
  return cards
    .map(
      ([r = '', s = '']) =>
        `<span class="${isRed(s) ? 'suit-red' : 'suit-black'}">${rankLabel(r)}${SUIT_SYM[s as Suit]}</span>`,
    )
    .join(' ');
}
