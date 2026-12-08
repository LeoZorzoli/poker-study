import { describe, expect, it } from 'vitest';
import { ANONYMOUS_NAME, newRegistry } from './anonymize';
import { parseHistory } from './parse';
import { heroNetBb, netResult } from './results';
import type { ParsedHand } from './types';
import { verifyHand } from './verify';

/** Fixtures del repo: manos inventadas con el formato de cada sala. */
const FIXTURES = import.meta.glob<string>('./fixtures/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Historiales crudos del usuario: solo existen en su compu (`.hist/` no se commitea). */
const LOCAL = import.meta.glob<string>('../../../../.hist/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
});

const read = (text: string) => parseHistory(text, { registry: newRegistry(), keepText: true });

describe('fixtures', () => {
  it('existen los dos', () => {
    expect(Object.keys(FIXTURES).sort()).toEqual([
      './fixtures/ggpoker.txt',
      './fixtures/pokerstars.txt',
    ]);
  });

  // ADR 0004, punto 6: CI falla si un fixture trae un nombre que no sea Hero o Villano-<pos>.
  it.each(Object.entries(FIXTURES))('%s está anonimizado', (_, text) => {
    const names = [...text.matchAll(/^Seat \d+: (.+?) \(\S+ in chips/gm)].map((m) => m[1]);
    const actors = [...text.matchAll(/^(.+?): (?:posts|folds|checks|calls|bets|raises|shows)/gm)];
    expect(names.length).toBeGreaterThan(0);
    for (const name of [...names, ...actors.map((m) => m[1])]) {
      expect(name).toMatch(ANONYMOUS_NAME);
    }
  });

  it.each(Object.entries(FIXTURES))('%s: todas las manos cierran', async (_, text) => {
    const r = await read(text);
    expect(r.errors).toEqual([]);
    r.hands.forEach((h, i) => expect(verifyHand(h, r.texts[i]), h.id).toEqual([]));
  });

  it('GG: cubre los casos raros del formato', async () => {
    const { hands } = await read(FIXTURES['./fixtures/ggpoker.txt'] ?? '');
    const some = (f: (h: ParsedHand) => boolean) => hands.some(f);
    expect(some((h) => h.boards.length === 2)).toBe(true); // run it twice
    expect(some((h) => h.cashouts.some((c) => c.received > 0))).toBe(true); // EV Cashout
    expect(some((h) => h.cashouts.some((c) => c.paid > 0))).toBe(true);
    expect(some((h) => h.stakes.ante > 0)).toBe(true);
    expect(some((h) => h.players.length === 2)).toBe(true);
    expect(some((h) => h.actions.some((a) => a.type === 'dead-blind'))).toBe(true);
  });

  it('GG: EV Cashout y run it twice, con el resultado de cada jugador', async () => {
    const { hands } = await read(FIXTURES['./fixtures/ggpoker.txt'] ?? '');
    // Resultado de Hero en cada mano, calculado a mano al escribir el fixture.
    expect(hands.map((h) => netResult(h, h.heroSeat))).toEqual([77, -28, -600, 809, 140, 212, -32]);
    for (const h of hands) {
      // Lo que se reparten los jugadores es el pozo menos rake y fees, más los cashouts.
      const nets = h.players.reduce((a, p) => a + netResult(h, p.seat), 0);
      const outside = h.cashouts.reduce((a, c) => a + c.received - c.paid, 0);
      expect(nets, h.id).toBe(outside - h.pot.rake - h.pot.fees);
    }
    const cashout = hands.find((h) => h.cashouts.some((c) => c.received > 0))!;
    const loser = cashout.cashouts.find((c) => c.received > 0)!;
    // Perdió el all-in, pero el seguro le devuelve casi todo.
    expect(netResult(cashout, loser.seat)).toBeGreaterThan(-cashout.stakes.bb * 10);
  });

  it('Stars: torneos y Omaha se saltean, y los resultados de Hero', async () => {
    const r = await read(FIXTURES['./fixtures/pokerstars.txt'] ?? '');
    expect(r.skipped).toEqual({
      'Torneos: todavía no se analizan': 1,
      "Omaha Pot Limit: por ahora solo se analiza Hold'em No Limit": 1,
    });
    // Mano 1: pierde el all-in (4.10). Mano 2: gana 2.08 con la ciega muerta. Mano 3: pozo lateral.
    expect(r.hands.map((h) => netResult(h, h.heroSeat))).toEqual([-410, 208, 170]);
    expect(r.hands.map((h) => h.players.length)).toEqual([5, 5, 3]);
    expect(r.hands[1]!.actions.slice(2, 4)).toEqual([
      { street: 0, seat: 4, type: 'dead-blind', amount: 5 },
      { street: 0, seat: 4, type: 'big-blind', amount: 10 },
    ]);
    expect(heroNetBb(r.hands[2]!)).toBe(17);
  });
});

describe.skipIf(Object.keys(LOCAL).length === 0)('historiales reales (solo local)', () => {
  it('todas las manos de .hist se leen y cierran', async () => {
    const registry = newRegistry();
    let total = 0;
    for (const [file, text] of Object.entries(LOCAL)) {
      const r = await parseHistory(text, { registry, keepText: true });
      expect(r.errors, file).toEqual([]);
      r.hands.forEach((h, i) => expect(verifyHand(h, r.texts[i]), `${file} ${h.id}`).toEqual([]));
      total += r.hands.length;
    }
    expect(total).toBeGreaterThan(0);
  });
});
