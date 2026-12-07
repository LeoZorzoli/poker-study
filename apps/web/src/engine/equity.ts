/**
 * Equidad y pot odds: los números que el coach usa para justificar pagar, foldear o apostar.
 */
import { type Card } from './cards';
import { evaluate } from './evaluator';
import { type Rng, mulberry32, randInt } from './rng';

/** Una combinación del rango del rival con su peso (probabilidad relativa de que la tenga). */
export interface WeightedCombo {
  cards: readonly [Card, Card];
  weight: number;
}

export interface EquityOptions {
  /** Simulaciones Monte Carlo cuando faltan cartas por salir. Default: 2000. */
  iterations?: number;
  /** Generador aleatorio. Default: semilla fija, para que el resultado sea reproducible. */
  rng?: Rng;
}

/**
 * Equidad de Hero contra un rango ponderado, de 0 a 1 (los empates valen la mitad).
 * - River (5 cartas en el board): cálculo exacto contra cada combo.
 * - Antes del river: Monte Carlo, que sortea el combo del rival según su peso y completa el board.
 * Si ningún combo es posible (todos chocan con cartas visibles), devuelve 0.5.
 */
export function equityVsRange(
  hero: readonly [Card, Card],
  board: readonly Card[],
  range: readonly WeightedCombo[],
  opts: EquityOptions = {},
): number {
  if (board.length > 5)
    throw new Error(`El board tiene como mucho 5 cartas (llegaron ${board.length})`);
  const dead = new Set<Card>([...hero, ...board]);
  if (dead.size !== hero.length + board.length)
    throw new Error('Hay cartas repetidas entre Hero y el board');

  const valid = range.filter((r) => r.weight > 0 && !dead.has(r.cards[0]) && !dead.has(r.cards[1]));
  if (valid.length === 0) return 0.5;

  if (board.length === 5) {
    const hs = evaluate([...hero, ...board]);
    let acc = 0;
    let total = 0;
    for (const r of valid) {
      const vs = evaluate([...r.cards, ...board]);
      acc += r.weight * (hs > vs ? 1 : hs === vs ? 0.5 : 0);
      total += r.weight;
    }
    return acc / total;
  }

  const iterations = opts.iterations ?? 2000;
  const rng = opts.rng ?? mulberry32(1);
  const cum: number[] = [];
  let sum = 0;
  for (const r of valid) cum.push((sum += r.weight));

  let win = 0;
  for (let i = 0; i < iterations; i++) {
    // Búsqueda binaria en los pesos acumulados: sortea un combo con probabilidad proporcional a su peso.
    const x = rng() * sum;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid]! < x) lo = mid + 1;
      else hi = mid;
    }
    const villain = valid[lo]!.cards;
    const used = new Set(dead);
    used.add(villain[0]);
    used.add(villain[1]);
    const b = [...board];
    while (b.length < 5) {
      const c = randInt(rng, 52);
      if (!used.has(c)) {
        used.add(c);
        b.push(c);
      }
    }
    const hs = evaluate([...hero, ...b]);
    const vs = evaluate([...villain, ...b]);
    win += hs > vs ? 1 : hs === vs ? 0.5 : 0;
  }
  return win / iterations;
}

/**
 * Equidad mínima para que pagar sea rentable: lo que pago / el pozo final si pago.
 * `potBeforeCall` incluye la apuesta del rival.
 * Ejemplo: pozo de 10, el rival apuesta 5 (pozo 15) → pago 5 para ganar 20 → necesito 25%.
 */
export function potOdds(toCall: number, potBeforeCall: number): number {
  if (toCall < 0 || potBeforeCall < 0) throw new Error('Montos negativos');
  if (toCall === 0) return 0;
  return toCall / (potBeforeCall + toCall);
}
