/**
 * Piezas HTML del diagnóstico ("Dónde mejorar"): el resumen en una tarjeta y el detalle en un
 * modal. Las usan Coach (tus partidas reales) y Práctica (el entrenador), cada uno con su
 * propio modelo. Estilos en `styles/diagnosis.css`.
 */
import { esc } from './dom';
import { gloss } from './glossary';

/** strong = importante · mild = a mejorar · good = lo que hacés bien. */
export type DxLevel = 'strong' | 'mild' | 'good';

const LEVEL_LABEL: Readonly<Record<DxLevel, string>> = {
  strong: 'Importante',
  mild: 'A mejorar',
  good: 'Bien',
};

/** El `<dialog>` del detalle, vacío. El cuerpo se llena con `#${id}-detail`. */
export const dxDialog = (id: string, title: string): string =>
  `<dialog class="dx-dialog" id="${id}-dialog" aria-labelledby="${id}-title">
    <div class="dx-dialog-head"><h2 id="${id}-title">${esc(title)}</h2>
      <button type="button" class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="dx-dialog-body" id="${id}-detail"></div>
  </dialog>`;

/** Una línea del resumen: nivel, título y su número. */
export const dxLine = (level: DxLevel, title: string, value: string): string =>
  `<li class="dx-line ${level}"><span class="dx-sev">${LEVEL_LABEL[level]}</span>
    <span class="dx-name">${esc(title)}</span><span class="muted small">${esc(value)}</span></li>`;

export const dxList = (lines: readonly string[]): string =>
  `<ul class="dx-list">${lines.join('')}</ul>`;

export interface DxArticle {
  level: DxLevel;
  title: string;
  /** Al lado del título, en HTML ("12 de 30 · …"). */
  meta: string;
  /** Qué pasó, en texto. */
  what: string;
  /** La enseñanza: "Cómo mejorar" en un error, "Por qué suma" en lo que hacés bien. */
  how: string;
  /** Manos de ejemplo (`K9o ×3`). */
  examples?: readonly string[];
  /** Botones, en HTML. */
  actions?: string;
}

/** Un error o algo que hacés bien, con todo su detalle. */
export function dxArticle(a: DxArticle): string {
  const howLabel = a.level === 'good' ? 'Por qué suma' : 'Cómo mejorar';
  return `<article class="dx-item ${a.level}">
    <div class="dx-head"><span class="dx-sev">${LEVEL_LABEL[a.level]}</span><h4>${esc(a.title)}</h4>
      <span class="muted small">${a.meta}</span></div>
    <p>${gloss(esc(a.what))}</p>
    <p class="dx-how"><b>${howLabel}:</b> ${gloss(esc(a.how))}</p>
    ${a.examples?.length ? `<p class="small muted">Manos: ${a.examples.map((e) => `<code>${esc(e)}</code>`).join(' ')}</p>` : ''}
    ${a.actions ? `<div class="dx-actions">${a.actions}</div>` : ''}
  </article>`;
}

export const dxGoodTitle = '<h3 class="dx-good-title">Lo que hacés bien</h3>';

/**
 * Abre el modal y conecta el cierre (✕, Esc nativo o tocando afuera). `onAction` recibe el
 * botón con `data-dx` que se tocó; el modal ya está cerrado cuando se llama.
 */
export function bindDxDialog(
  dialog: HTMLDialogElement,
  onAction: (btn: HTMLElement) => void,
): void {
  dialog.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === dialog || t.closest('[data-close]')) {
      dialog.close();
      return;
    }
    const btn = t.closest<HTMLElement>('[data-dx]');
    if (!btn) return;
    dialog.close();
    onAction(btn);
  });
}

/** Llena el cuerpo y abre el modal arriba de todo. */
export function openDxDialog(dialog: HTMLDialogElement, body: HTMLElement, html: string): void {
  body.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  body.scrollTop = 0;
}
