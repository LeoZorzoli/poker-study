import { describe, expect, it } from 'vitest';
import { newRegistry } from './anonymize';
import { parseHistory } from './parse';
import { handStats, sumStats, type HandStats } from './stats';
import gg from './fixtures/ggpoker.txt?raw';

const read = async (text: string) => (await parseHistory(text, { registry: newRegistry() })).hands;
const pick = (s: HandStats) =>
  Object.fromEntries(
    (['vpip', 'pfr', 'threeBet', 'foldTo3Bet', 'cbet', 'wtsd', 'wsd', 'wwsf'] as const).map((k) => [
      k,
      s[k].opp ? (s[k].hit ? 1 : 0) : '-',
    ]),
  );

/** Mano mínima de 3 jugadores (BTN, SB y BB) con el formato de Stars. */
const stars = (id: number, heroSeat: 1 | 3, lines: string, summary: string) => {
  const name = (seat: number, pos: string) =>
    seat === heroSeat ? 'Hero' : `Villano-${pos} #${seat}`;
  const [btn, sb, bb] = [name(1, 'BTN'), name(2, 'SB'), name(3, 'BB')];
  return `PokerStars Hand #${id}:  Hold'em No Limit ($0.05/$0.10 USD) - 2026/12/01 10:00:00 ET
Table 'Prueba' 6-max Seat #1 is the button
Seat 1: ${btn} ($10 in chips)
Seat 2: ${sb} ($10 in chips)
Seat 3: ${bb} ($10 in chips)
${sb}: posts small blind $0.05
${bb}: posts big blind $0.10
*** HOLE CARDS ***
Dealt to Hero [Ah Kd]
${lines.replace(/BTN/g, btn).replace(/SB:/g, `${sb}:`).replace(/BB/g, bb)}
*** SUMMARY ***
${summary}`;
};

describe('estadísticas por mano', () => {
  it('las 7 manos del fixture de GG, contadas a mano', async () => {
    const hands = await read(gg);
    expect(hands.map((h) => pick(handStats(h)))).toEqual([
      // 1. Abre en CO, c-bet, le pagan en BB y se retira en el flop.
      { vpip: 1, pfr: 1, threeBet: '-', foldTo3Bet: '-', cbet: 1, wtsd: 0, wsd: '-', wwsf: 1 },
      // 2. Abre, le resuben all-in y paga: run it twice, gana una corrida.
      { vpip: 1, pfr: 1, threeBet: '-', foldTo3Bet: 0, cbet: '-', wtsd: 1, wsd: 1, wwsf: 1 },
      // 3. Abre en el BTN, c-bet, le suben all-in, paga y pierde.
      { vpip: 1, pfr: 1, threeBet: '-', foldTo3Bet: '-', cbet: 1, wtsd: 1, wsd: 0, wwsf: 0 },
      // 4. Paga una apertura desde la SB, sube el flop y gana con póker.
      { vpip: 1, pfr: 0, threeBet: 0, foldTo3Bet: '-', cbet: '-', wtsd: 1, wsd: 1, wwsf: 1 },
      // 5. 3-bet desde la BB y el que abrió se retira.
      { vpip: 1, pfr: 1, threeBet: 1, foldTo3Bet: '-', cbet: '-', wtsd: '-', wsd: '-', wwsf: '-' },
      // 6. Heads-up: paga en la BB y gana en el showdown.
      { vpip: 1, pfr: 0, threeBet: 0, foldTo3Bet: '-', cbet: '-', wtsd: 1, wsd: 1, wwsf: 1 },
      // 7. Abre, c-bet all-in, le pagan: run it twice, gana una corrida.
      { vpip: 1, pfr: 1, threeBet: '-', foldTo3Bet: '-', cbet: 1, wtsd: 1, wsd: 1, wwsf: 1 },
    ]);
  });

  it('sumadas: aciertos sobre oportunidades, y el factor de agresión', async () => {
    const s = sumStats((await read(gg)).map(handStats));
    const r = (k: keyof typeof s) => {
      const x = s[k];
      return typeof x === 'object' && x ? [x.hit, x.opp] : x;
    };
    expect([r('vpip'), r('pfr'), r('threeBet'), r('foldTo3Bet'), r('cbet')]).toEqual([
      [7, 7],
      [5, 7],
      [1, 3],
      [0, 1],
      [3, 3],
    ]);
    expect([r('wtsd'), r('wsd'), r('wwsf')]).toEqual([
      [5, 6],
      [4, 5],
      [5, 6],
    ]);
    // Postflop: 5 apuestas o subidas y 3 pagadas.
    expect(s.af).toBeCloseTo(5 / 3);
    expect(s.vpip.value).toBe(1);
    expect(sumStats([]).vpip.value).toBeNull();
    expect(sumStats([]).af).toBeNull();
  });

  it('un walk en la BB no cuenta para el VPIP', async () => {
    const [h] = await read(
      stars(
        1,
        3,
        'BTN: folds\nSB: folds\nUncalled bet ($0.05) returned to BB\nBB collected $0.10 from pot',
        'Total pot $0.10 | Rake $0',
      ),
    );
    expect(pick(handStats(h!))).toMatchObject({ vpip: '-', pfr: '-', threeBet: '-', wtsd: '-' });
  });

  it('si el rival apuesta antes en el flop, no hay oportunidad de c-bet', async () => {
    const [h] = await read(
      stars(
        2,
        1,
        `Hero: raises $0.20 to $0.30
SB: folds
BB: calls $0.20
*** FLOP *** [2c 7h 9d]
BB: bets $0.40
Hero: folds
Uncalled bet ($0.40) returned to BB
BB collected $0.65 from pot`,
        'Total pot $0.65 | Rake $0',
      ),
    );
    expect(pick(handStats(h!))).toMatchObject({ vpip: 1, pfr: 1, cbet: '-', wtsd: 0, wwsf: 0 });
  });

  it('abrir y tirar ante un 3-bet', async () => {
    const [h] = await read(
      stars(
        3,
        1,
        `Hero: raises $0.20 to $0.30
SB: raises $0.70 to $1
BB: folds
Hero: folds
Uncalled bet ($0.70) returned to Villano-SB #2
Villano-SB #2 collected $0.70 from pot`,
        'Total pot $0.70 | Rake $0',
      ),
    );
    expect(pick(handStats(h!))).toMatchObject({ vpip: 1, pfr: 1, threeBet: '-', foldTo3Bet: 1 });
  });
});
