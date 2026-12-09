import { describe, expect, it } from 'vitest';
import { analyzeHand } from './analysis';
import { newRegistry } from './anonymize';
import { parseHistory } from './parse';
import { buildReplay } from './replay';

const GG = import.meta.glob<string>('./fixtures/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const read = async (text: string) => (await parseHistory(text, { registry: newRegistry() })).hands;

describe('replayer', () => {
  it('mano 1 de GG, cuadro por cuadro', async () => {
    const hand = (await read(GG['./fixtures/ggpoker.txt']!))[0]!;
    const r = buildReplay(hand);
    expect(r.frames.map((f) => f.line)).toEqual([
      'Ciegas y antes',
      'Villano-UTG #4 se retira',
      'Villano-HJ #5 se retira',
      'Hero sube a 3 bb',
      'Villano-BTN #1 se retira',
      'Villano-SB #2 se retira',
      'Villano-BB #3 paga 2 bb',
      'Flop: Ah 7c 2d',
      'Villano-BB #3 pasa',
      'Hero apuesta 2.4 bb',
      'Villano-BB #3 se retira',
      'A Hero le devuelven 2.4 bb que nadie pagó · Hero cobra 6.1 bb',
    ]);
    const hero = r.frames[0]!.seats[r.heroIndex]!;
    expect(hero).toMatchObject({ name: 'Hero', position: 'CO', cards: ['Ad', 'Qc'], stack: 100 });

    // Antes del flop las apuestas están delante de cada uno; en el flop pasan al bote.
    const call = r.frames[6]!;
    expect(call.pot).toBe(0);
    expect(call.seats.find((s) => s.name === 'Villano-BB #3')).toMatchObject({
      bet: 3,
      act: 'Call',
    });
    const flop = r.frames[7]!;
    expect(flop).toMatchObject({ street: 1, board: ['Ah', '7c', '2d'], lastDeal: 0, pot: 6.4 });

    // Las decisiones de Hero, en el mismo orden que el análisis.
    const decisions = r.frames.filter((f) => f.decision !== null);
    expect(decisions.map((f) => [f.decision, f.line])).toEqual([
      [0, 'Hero sube a 3 bb'],
      [1, 'Hero apuesta 2.4 bb'],
    ]);
    expect(analyzeHand(hand)!.decisions).toHaveLength(decisions.length);

    // Al final cobra el bote (menos el rake) y le vuelve la apuesta que nadie pagó.
    const last = r.frames.at(-1)!;
    expect(last.final).toBe(true);
    expect(last.seats[r.heroIndex]!.stack).toBeCloseTo(100 - 3 + 6.08, 5);
  });

  it('en todos los fixtures: cartas del rival solo al final y decisiones alineadas', async () => {
    for (const text of Object.values(GG)) {
      for (const hand of await read(text)) {
        const r = buildReplay(hand);
        const a = analyzeHand(hand)!;
        expect(r.frames.filter((f) => f.decision !== null)).toHaveLength(a.decisions.length);
        for (const f of r.frames.slice(0, -1))
          for (const s of f.seats) if (!s.hero) expect(s.cards).toBeNull();
        // El board final es el de la primera corrida, completo.
        expect(r.frames.at(-1)!.board).toHaveLength(hand.boards[0]?.length ?? 0);
      }
    }
  });
});
