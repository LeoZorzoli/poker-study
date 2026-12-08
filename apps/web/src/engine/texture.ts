/**
 * Textura del board: qué tan "mojado" está, es decir, cuántas manos fuertes y proyectos
 * permite. Cambia cómo se apuesta: en un board seco se puede apostar chico y seguido; en uno
 * mojado, las manos hechas tienen que cobrar y protegerse.
 */
import { type Card, rankOf, suitOf } from './cards';

export interface Texture {
  /** Alguna carta repetida en el board. */
  paired: boolean;
  /** Tres o más del mismo palo: el color ya es posible. */
  flush: boolean;
  /** Dos del mismo palo con cartas por salir: hay proyecto de color. */
  flushDraw: boolean;
  /** Tres cartas dentro de cinco rangos seguidos: la escalera ya es posible. */
  straight: boolean;
  /**
   * Dos cartas a dos rangos o menos (9-7, Q-J) con cartas por salir: hay proyectos de
   * escalera. El As bajo no cuenta: A-2 en el board da proyectos de rueda muy débiles.
   */
  straightDraw: boolean;
  /** Seco: sin color ni escalera posibles ni proyectos fuertes. */
  dry: boolean;
  /** "seco", o las características separadas por coma ("pareado, color posible"). */
  label: string;
}

/** Rangos con el As también abajo (para A-2-3-4-5). */
function ranksWithWheel(board: readonly Card[]): Set<number> {
  const set = new Set(board.map(rankOf));
  if (set.has(12)) set.add(-1);
  return set;
}

/** Máximo de rangos distintos del board dentro de una ventana de `width` rangos seguidos. */
function maxInWindow(ranks: Set<number>, width: number): number {
  let best = 0;
  for (let lo = -1; lo + width - 1 <= 12; lo++) {
    let n = 0;
    for (let r = lo; r < lo + width; r++) if (ranks.has(r)) n++;
    best = Math.max(best, n);
  }
  return best;
}

export function boardTexture(board: readonly Card[]): Texture {
  const more = board.length < 5;
  const ranks = board.map(rankOf);
  const paired = new Set(ranks).size < ranks.length;
  const suitCount = [0, 0, 0, 0];
  for (const c of board) suitCount[suitOf(c)]!++;
  const maxSuit = Math.max(...suitCount);
  const flush = maxSuit >= 3;
  const flushDraw = !flush && more && maxSuit === 2;
  const wheel = ranksWithWheel(board);
  const straight = maxInWindow(wheel, 5) >= 3;
  const straightDraw = !straight && more && maxInWindow(new Set(ranks), 3) >= 2;
  const dry = !flush && !flushDraw && !straight && !straightDraw;

  const parts: string[] = [];
  if (paired) parts.push('pareado');
  if (flush) parts.push('color posible');
  else if (flushDraw) parts.push('proyecto de color');
  if (straight) parts.push('escalera posible');
  else if (straightDraw) parts.push('proyectos de escalera');
  const label = dry ? (paired ? 'seco, pareado' : 'seco') : parts.join(', ');
  return { paired, flush, flushDraw, straight, straightDraw, dry, label };
}
