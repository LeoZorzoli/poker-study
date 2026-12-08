/**
 * Lectura de la mano respecto del board: cuánto vale lo que tengo y qué proyectos tengo.
 * El generador de manos y el detector de leaks lo usan para decidir y para explicar.
 */
import { type Card, rankOf, suitOf } from './cards';
import { HandCategory, category, evaluate, straightHigh } from './evaluator';

/** Fuerza relativa al board, de 0 a 4. */
export enum Strength {
  /** Aire, o una mano que está toda en el board. */
  Air = 0,
  /** Pareja que no es la más alta posible: segunda pareja, pareja baja, underpair. */
  WeakPair = 1,
  /** Top pair u overpair. */
  TopPair = 2,
  /** Doble pareja o trío/set con cartas propias. */
  TwoPairPlus = 3,
  /** Escalera o mejor, que mejora lo que muestra el board. */
  Monster = 4,
}

export function strengthClass(hole: readonly [Card, Card], board: readonly Card[]): Strength {
  const full = evaluate([...hole, ...board]);
  const boardScore = evaluate(board);
  const cat = category(full);
  const bcat = category(boardScore);
  const h0 = rankOf(hole[0]);
  const h1 = rankOf(hole[1]);
  const bRanks = board.map(rankOf);
  const maxB = Math.max(...bRanks);

  if (cat >= HandCategory.Straight) return full > boardScore ? Strength.Monster : Strength.Air;

  if (cat === HandCategory.Trips) {
    return bcat === HandCategory.Trips ? Strength.Air : Strength.TwoPairPlus;
  }

  if (cat === HandCategory.TwoPair) {
    // Doble pareja en el board: solo cuenta una pocket pair más alta que el board.
    if (bcat === HandCategory.TwoPair) {
      return h0 === h1 && h0 > maxB ? Strength.TopPair : Strength.Air;
    }
    // Board pareado: el jugador tiene una sola pareja propia.
    if (bcat === HandCategory.Pair) {
      const count = new Map<number, number>();
      let boardPair = -1;
      for (const r of bRanks) {
        const n = (count.get(r) ?? 0) + 1;
        count.set(r, n);
        if (n === 2) boardPair = r;
      }
      if (h0 === h1) return h0 > maxB ? Strength.TopPair : Strength.WeakPair;
      const mine = bRanks.includes(h0) && h0 !== boardPair ? h0 : h1;
      return mine === maxB ? Strength.TopPair : Strength.WeakPair;
    }
    return Strength.TwoPairPlus;
  }

  if (cat === HandCategory.Pair) {
    if (bcat === HandCategory.Pair) return Strength.Air;
    if (h0 === h1) return h0 > maxB ? Strength.TopPair : Strength.WeakPair;
    const paired = bRanks.includes(h0) ? h0 : h1;
    return paired === maxB ? Strength.TopPair : Strength.WeakPair;
  }

  return Strength.Air;
}

export interface Draws {
  /** Proyecto de color con al menos una carta propia. */
  flush: boolean;
  /** Proyecto de escalera abierto (o doble gutshot): dos rangos completan. */
  oesd: boolean;
  /** Gutshot: un solo rango completa. */
  gut: boolean;
  /** Outs aproximados, descontando los que se solapan entre color y escalera. */
  outs: number;
}

/** Proyectos en flop o turn. En el river no hay proyectos. */
export function draws(hole: readonly [Card, Card], board: readonly Card[]): Draws {
  const res: Draws = { flush: false, oesd: false, gut: false, outs: 0 };
  if (board.length >= 5) return res;

  const all = [...hole, ...board];
  const sc = [0, 0, 0, 0];
  for (const c of all) sc[suitOf(c)]!++;
  for (let s = 0; s < 4; s++) {
    if (sc[s] === 4 && (suitOf(hole[0]) === s || suitOf(hole[1]) === s)) res.flush = true;
  }

  let mask = 0;
  let bmask = 0;
  for (const c of all) mask |= 1 << rankOf(c);
  for (const c of board) bmask |= 1 << rankOf(c);
  if (straightHigh(mask) < 0) {
    // Rangos que completan una escalera que use cartas propias (no solo el board).
    let outRanks = 0;
    for (let r = 0; r < 13; r++) {
      if (mask & (1 << r)) continue;
      if (straightHigh(mask | (1 << r)) >= 0 && straightHigh(bmask | (1 << r)) < 0) outRanks++;
    }
    if (outRanks >= 2) res.oesd = true;
    else if (outRanks === 1) res.gut = true;
  }

  res.outs = (res.flush ? 9 : 0) + (res.oesd ? 8 : res.gut ? 4 : 0);
  if (res.flush && (res.oesd || res.gut)) res.outs -= 2;
  return res;
}
