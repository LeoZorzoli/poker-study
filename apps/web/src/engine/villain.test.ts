import { describe, expect, it } from 'vitest';
import { parseCard } from './cards';
import { RFI } from './preflop';
import { rangeOf } from './preflop';
import {
  FOURBET_RANGE,
  describeLine,
  narrowRange,
  preflopNotation,
  preflopRange,
  rangeWeights,
} from './villain';

describe('rango estimado del rival', () => {
  it('antes del flop, según su línea', () => {
    expect(preflopNotation({ kind: 'open', pos: 'CO' }, 6)).toBe(RFI.CO);
    expect(preflopNotation({ kind: '4bet', pos: 'BTN' }, 9)).toBe(FOURBET_RANGE);
    // La BB defiende más ancho que el resto ante la misma apertura.
    const bb = preflopRange({ kind: 'call-open', pos: 'BB', opener: 'BTN' }, 6);
    const co = preflopRange({ kind: 'call-open', pos: 'CO', opener: 'UTG' }, 6);
    expect(bb.size).toBeGreaterThan(co.size);
    // Pasar en la BB sin subidas: cualquier mano.
    expect(preflopRange({ kind: 'check', pos: 'BB' }, 6).size).toBe(169);
    expect(describeLine({ kind: 'open', pos: 'UTG' }, 9)).toMatch(
      /^abrió desde UTG \(~\d+ % de las manos\)$/,
    );
  });

  it('sin las cartas que ya se ven', () => {
    const dead = ['As', 'Ah'].map(parseCard);
    const combos = rangeWeights(rangeOf('AA'), dead);
    expect(combos).toHaveLength(1); // de los 6 AA solo queda Ad Ac
  });

  it('si apuesta, pesan más sus manos fuertes', () => {
    const board = ['Kh', '7c', '2d'].map(parseCard);
    const range = rangeWeights(rangeOf('KK, 65s'), []);
    narrowRange(range, board, 'bet');
    const weightOf = (c: string) =>
      range.find((r) => r.cards.includes(parseCard(c)) && r.weight > 0)?.weight ?? 0;
    // Set de reyes (con la K que no está en el board) contra aire.
    expect(weightOf('Ks')).toBe(1);
    expect(weightOf('6s')).toBe(0.25);
    // Los combos que chocan con el board quedan en 0.
    expect(
      range.filter((r) => r.cards.includes(parseCard('Kh'))).every((r) => r.weight === 0),
    ).toBe(true);
  });
});
