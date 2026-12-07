import { describe, expect, it } from 'vitest';
import { type Card, parseCards } from './cards';
import { type WeightedCombo, equityVsRange, potOdds } from './equity';
import { evaluate } from './evaluator';
import { parseRange, rangeCombos } from './ranges';
import { mulberry32 } from './rng';

const hole = (s: string) => parseCards(s) as [Card, Card];
const single = (s: string): WeightedCombo[] => [{ cards: hole(s), weight: 1 }];
const uniform = (notation: string, dead: Card[]): WeightedCombo[] =>
  rangeCombos(parseRange(notation), dead).map((cards) => ({ cards, weight: 1 }));

/** Equidad exacta mano contra mano en el flop: recorre los 990 turn+river posibles. */
function exactFlop(h: [Card, Card], v: [Card, Card], board: Card[]): number {
  const dead = new Set([...h, ...v, ...board]);
  const rest = Array.from({ length: 52 }, (_, i) => i).filter((c) => !dead.has(c));
  let win = 0;
  let n = 0;
  for (let i = 0; i < rest.length; i++) {
    for (let j = i + 1; j < rest.length; j++) {
      const b = [...board, rest[i]!, rest[j]!];
      const hs = evaluate([...h, ...b]);
      const vs = evaluate([...v, ...b]);
      win += hs > vs ? 1 : hs === vs ? 0.5 : 0;
      n++;
    }
  }
  return win / n;
}

describe('equityVsRange', () => {
  it('preflop: AA contra KK ronda el 82%', () => {
    const eq = equityVsRange(hole('Ah As'), [], single('Kd Kc'), { iterations: 20_000 });
    expect(eq).toBeGreaterThan(0.8);
    expect(eq).toBeLessThan(0.84);
  });

  it('preflop: AKs contra QQ es casi una moneda (~46%)', () => {
    const eq = equityVsRange(hole('Ah Kh'), [], single('Qd Qc'), { iterations: 20_000 });
    expect(eq).toBeGreaterThan(0.44);
    expect(eq).toBeLessThan(0.48);
  });

  it('flop: el Monte Carlo se acerca al cálculo exacto', () => {
    const h = hole('Ah Kh');
    const v = hole('Qs Qd');
    const board = parseCards('Th 7h 2c');
    const exact = exactFlop(h, v, board);
    const mc = equityVsRange(h, board, single('Qs Qd'), { iterations: 20_000 });
    expect(Math.abs(mc - exact)).toBeLessThan(0.015);
  });

  it('river: cálculo exacto (gana, pierde, empata)', () => {
    const board = parseCards('Kh 9c 5d 3s 2h');
    expect(equityVsRange(hole('As Ks'), board, single('Qd Qc'))).toBe(1);
    expect(equityVsRange(hole('Qd Qc'), board, single('As Ks'))).toBe(0);
    expect(equityVsRange(hole('Ad 7c'), parseCards('Ts Js Qs Ks As'), single('2h 3h'))).toBe(0.5);
  });

  it('river contra un rango: promedia según los pesos', () => {
    const board = parseCards('Kh 9c 5d 3s 2h');
    const range: WeightedCombo[] = [
      { cards: hole('Qd Qc'), weight: 3 }, // Hero gana
      { cards: hole('9d 9s'), weight: 1 }, // Hero pierde (set)
    ];
    expect(equityVsRange(hole('As Kd'), board, range)).toBeCloseTo(0.75);
  });

  it('descarta los combos que chocan con cartas visibles', () => {
    const range = uniform('AA', parseCards('Ah Kh'));
    expect(range).toHaveLength(3);
    const eq = equityVsRange(hole('Ah Kh'), [], [...range, { cards: hole('Ah Ad'), weight: 100 }], {
      iterations: 4000,
    });
    expect(eq).toBeLessThan(0.15);
  });

  it('sin combos posibles devuelve 0.5', () => {
    expect(equityVsRange(hole('Ah Kh'), [], single('Ah Ad'))).toBe(0.5);
  });

  it('es reproducible con la misma semilla', () => {
    const run = () =>
      equityVsRange(hole('9s 8s'), parseCards('Ts Jc 2d'), uniform('QQ+, AK', []), {
        iterations: 3000,
        rng: mulberry32(42),
      });
    expect(run()).toBe(run());
  });

  it('rechaza cartas repetidas', () => {
    expect(() => equityVsRange(hole('Ah Kh'), parseCards('Ah 2c 3d'), single('Qs Qd'))).toThrow();
  });
});

describe('potOdds', () => {
  it('pozo de 15 (con la apuesta del rival) y pago 5 → 25%', () => {
    expect(potOdds(5, 15)).toBe(0.25);
  });

  it('apuesta de medio pozo → 25%; de pozo → 33%', () => {
    expect(potOdds(50, 150)).toBe(0.25);
    expect(potOdds(100, 200)).toBeCloseTo(1 / 3);
  });

  it('pasar es gratis', () => {
    expect(potOdds(0, 10)).toBe(0);
  });
});
