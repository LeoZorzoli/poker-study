/**
 * La mesa de poker: asientos alrededor del paño, fichas apostadas, botón de dealer y board.
 * La usan el entrenador (Práctica) y el replayer (Coach): cada uno arma la vista con sus datos
 * y esto solo dibuja. Estilos en `styles/table.css`.
 */
import { backEl, cardEl, el, esc } from './dom';
import { seatXY } from './geometry';

export interface SeatView {
  /** "VOS · CO", "BTN", "Villano-BB #3"… */
  label: string;
  /** Debajo del nombre: el stack. */
  sub: string;
  hero: boolean;
  folded: boolean;
  dealer: boolean;
  /** Etiqueta de la última acción ("Call", "Bet 3"…). */
  act?: string;
  /** Lo apostado en la calle, ya formateado ("2.5"). */
  bet?: string;
  /** Cartas boca arriba, `back` para dos cartas tapadas, o null sin cartas. */
  cards: readonly string[] | 'back' | null;
  /** Clase extra del asiento (por ejemplo, el veredicto de la decisión). */
  extra?: string;
}

/**
 * Dibuja los asientos en `wrap`. `heroIndex` queda abajo al centro y el resto sigue en el orden
 * de la lista, en sentido horario.
 */
export function drawSeats(wrap: HTMLElement, seats: readonly SeatView[], heroIndex: number): void {
  const n = seats.length;
  wrap.innerHTML = '';
  seats.forEach((s, idx) => {
    const k = (idx - heroIndex + n) % n;
    const xy = seatXY(k, n, 45, 45);
    const seat = el(
      'div',
      `seat${s.hero ? ' hero' : ''}${s.folded ? ' folded' : ''}${s.extra ? ` ${s.extra}` : ''}`,
    );
    seat.style.left = `${xy.x}%`;
    seat.style.top = `${xy.y}%`;
    const hole = el('div', 'hole');
    if (s.cards === 'back') hole.append(backEl(true), backEl(true));
    else if (s.cards) for (const c of s.cards) hole.append(cardEl(c, true));
    seat.append(hole);
    seat.append(
      el(
        'div',
        'plate',
        `<div class="pos">${esc(s.label)}</div><div class="stack">${esc(s.sub)}</div>`,
      ),
    );
    if (s.act) seat.append(el('div', `act${s.act === 'Fold' ? ' f' : ''}`, esc(s.act)));
    wrap.append(seat);
    if (s.bet) {
      const bxy = seatXY(k, n, 31, 27);
      const b = el('div', 'chip-bet', esc(s.bet));
      b.style.left = `${bxy.x}%`;
      b.style.top = `${bxy.y}%`;
      wrap.append(b);
    }
    if (s.dealer) {
      const dxy = seatXY(k + 0.32, n, 37, 34);
      const d = el('div', 'dealer', 'D');
      d.style.left = `${dxy.x}%`;
      d.style.top = `${dxy.y}%`;
      wrap.append(d);
    }
  });
}

/**
 * Dibuja el board: las cartas visibles (las que llegaron desde `lastDeal` con animación) y,
 * opcional, las que venían en gris.
 */
export function drawBoard(
  wrap: HTMLElement,
  shown: readonly string[],
  opts: { lastDeal?: number; ghost?: readonly string[] } = {},
): void {
  wrap.innerHTML = '';
  shown.forEach((c, i) =>
    wrap.append(cardEl(c, false, opts.lastDeal && i >= opts.lastDeal ? 'deal-in' : '')),
  );
  for (const c of opts.ghost ?? []) wrap.append(cardEl(c, false, 'ghost'));
}
