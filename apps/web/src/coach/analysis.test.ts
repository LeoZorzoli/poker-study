import { describe, expect, it } from 'vitest';
import { analyzeHand } from './analysis';
import { newRegistry } from './anonymize';
import { BIG_POT_BB, groupHands } from './important';
import { parseHistory } from './parse';
import type { ParsedHand } from './types';

const GG = import.meta.glob<string>('./fixtures/ggpoker.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const fixture = Object.values(GG)[0]!;

const read = async (text: string): Promise<ParsedHand[]> =>
  (await parseHistory(text, { registry: newRegistry() })).hands;

/**
 * Mano inventada: Hero abre desde el CO con K-J, la BB paga, pasan el flop, la BB apuesta el
 * turn y el river (bote entero) y Hero paga las dos veces con K alto. Pierde contra la doble
 * pareja, en un bote de 64 bb.
 */
const CALL_DOWN = `Poker Hand #HD900001: Hold'em No Limit ($0.1/$0.25) - 2026/12/02 21:00:00
Table 'NLHTest1' 6-max Seat #1 is the button
Seat 1: Villano-BTN #1 ($25 in chips)
Seat 2: Villano-SB #2 ($25 in chips)
Seat 3: Villano-BB #3 ($25 in chips)
Seat 4: Villano-UTG #4 ($25 in chips)
Seat 5: Villano-HJ #5 ($25 in chips)
Seat 6: Hero ($25 in chips)
Villano-SB #2: posts small blind $0.1
Villano-BB #3: posts big blind $0.25
*** HOLE CARDS ***
Dealt to Villano-BTN #1
Dealt to Villano-SB #2
Dealt to Villano-BB #3
Dealt to Villano-UTG #4
Dealt to Villano-HJ #5
Dealt to Hero [Kd Jc]
Villano-UTG #4: folds
Villano-HJ #5: folds
Hero: raises $0.5 to $0.75
Villano-BTN #1: folds
Villano-SB #2: folds
Villano-BB #3: calls $0.5
*** FLOP *** [Ah 7c 2d]
Villano-BB #3: checks
Hero: checks
*** TURN *** [Ah 7c 2d] [9s]
Villano-BB #3: bets $1.2
Hero: calls $1.2
*** RIVER *** [Ah 7c 2d 9s] [3h]
Villano-BB #3: bets $6
Hero: calls $6
*** SHOWDOWN ***
Villano-BB #3: shows [As 9h] (two pair, Aces and Nines)
Hero: shows [Kd Jc] (King high)
Villano-BB #3 collected $15.2 from pot
*** SUMMARY ***
Total pot $16 | Rake $0.8 | Jackpot $0 | Bingo $0 | Fortune $0 | Tax $0
Board [Ah 7c 2d 9s 3h]
Seat 1: Villano-BTN #1 (button) folded before Flop (didn't bet)
Seat 2: Villano-SB #2 (small blind) folded before Flop
Seat 3: Villano-BB #3 (big blind) showed [As 9h] and won ($15.2) with two pair, Aces and Nines
Seat 4: Villano-UTG #4 folded before Flop (didn't bet)
Seat 5: Villano-HJ #5 folded before Flop (didn't bet)
Seat 6: Hero showed [Kd Jc] and lost with King high
`;

describe('análisis de una mano', () => {
  it('apertura y apuesta por valor (fixture de GG, mano 1)', async () => {
    const hand = (await read(fixture))[0]!;
    const a = analyzeHand(hand)!;
    expect(a).toMatchObject({ position: 'CO', code: 'AQo', voluntary: true });
    expect(a.potBb).toBeCloseTo(6.4, 5); // $1.6 de bote: la apuesta del flop vuelve a Hero

    const [pre, flop] = a.decisions;
    expect(pre).toMatchObject({
      street: 0,
      action: 'raise',
      expected: 'raise',
      verdict: 'good',
      pattern: null,
    });
    expect(flop).toMatchObject({
      street: 1,
      action: 'bet',
      board: ['Ah', '7c', '2d'],
      texture: 'seco',
      inPosition: true,
      opponents: 1,
      verdict: 'good',
      pattern: 'value-bet',
    });
    expect(flop!.potBb).toBeCloseTo(6.4, 5);
    expect(flop!.betPct).toBeCloseTo(0.375, 5);
    expect(flop!.toCallBb).toBe(0);
    expect(flop!.potOdds).toBeNull();
    expect(flop!.made).toBe('Pareja de ases');
    expect(flop!.villain).toMatchObject({ name: 'Villano-BB #3', position: 'BB' });
    expect(flop!.villain!.line).toMatch(/^pagó la apertura de CO desde BB/);
    expect(flop!.equity).toBeGreaterThan(0.6);
  });

  it('pagar el river con K alto contra una apuesta grande es un error', async () => {
    const a = analyzeHand((await read(CALL_DOWN))[0]!)!;
    expect(a.resultBb).toBeCloseTo(-31.8, 5);
    expect(a.potBb).toBeCloseTo(64, 5);
    const river = a.decisions.find((d) => d.street === 3)!;
    expect(river).toMatchObject({ action: 'call', verdict: 'mistake', pattern: 'call-no-odds' });
    expect(river.toCallBb).toBeCloseTo(24, 5);
    expect(river.potBb).toBeCloseTo(40, 5);
    expect(river.potOdds).toBeCloseTo(0.375, 5);
    expect(river.equity!).toBeLessThan(0.2);
    // Fuera de posición no: Hero (CO) habla después de la BB.
    expect(river.inPosition).toBe(true);
    // El flop pasado sin apuesta: no hay nada que juzgar ahí con K alto.
    const flop = a.decisions.find((d) => d.street === 1)!;
    expect(flop).toMatchObject({ action: 'check', pattern: null });
  });

  it('sin las cartas de Hero no hay análisis', async () => {
    const hand = (await read(fixture))[0]!;
    const blind = {
      ...hand,
      players: hand.players.map((p) => (p.hero ? { ...p, cards: undefined } : p)),
    } as ParsedHand;
    expect(analyzeHand(blind)).toBeNull();
  });

  it('todas las manos de los fixtures se analizan sin romperse', async () => {
    for (const hand of await read(fixture)) {
      const a = analyzeHand(hand);
      expect(a).not.toBeNull();
      for (const d of a!.decisions) {
        expect(d.potBb).toBeGreaterThanOrEqual(0);
        if (d.equity !== null) expect(d.equity).toBeGreaterThanOrEqual(0);
        if (d.potOdds !== null) expect(d.potOdds).toBeLessThan(1);
      }
    }
  });
});

describe('manos importantes', () => {
  it('agrupa por patrón y por botes grandes, errores primero', async () => {
    const analyses = [...(await read(fixture)), ...(await read(CALL_DOWN))].map((h) =>
      analyzeHand(h)!,
    );
    const groups = groupHands(analyses);
    const byId = new Map(groups.map((g) => [g.id, g]));
    expect(byId.get('call-no-odds')?.keys).toContain('ggpoker:HD900001');
    expect(byId.get('value-bet')?.keys).toContain('ggpoker:HD000001');
    expect(byId.get('big-lost')?.keys).toContain('ggpoker:HD900001');
    expect(groups[0]!.kind).toBe('mistake');
    // Ordenados por tipo: errores, dudosas, aciertos, botes grandes.
    const order = ['mistake', 'doubtful', 'good', 'big'];
    const kinds = groups.map((g) => order.indexOf(g.kind));
    expect(kinds).toEqual([...kinds].sort((x, y) => x - y));
    // Los botes grandes son de BIG_POT_BB o más, con plata puesta a propósito.
    for (const key of byId.get('big-lost')?.keys ?? []) {
      const a = analyses.find((x) => x.key === key)!;
      expect(a.potBb).toBeGreaterThanOrEqual(BIG_POT_BB);
      expect(a.voluntary).toBe(true);
    }
  });
});
