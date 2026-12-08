import { describe, expect, it } from 'vitest';
import { cardStr, fullDeck, parseCard, parseCards, rankOf, suitOf } from './cards';

describe('cartas', () => {
  it('parseCard y cardStr son inversas para las 52 cartas', () => {
    for (const c of fullDeck()) expect(parseCard(cardStr(c))).toBe(c);
  });

  it('codifica rango y palo', () => {
    const as = parseCard('As');
    expect(rankOf(as)).toBe(12);
    expect(suitOf(as)).toBe(0);
    expect(parseCard('2c')).toBe(3);
  });

  it('acepta minúsculas y "10"', () => {
    expect(parseCard('ah')).toBe(parseCard('Ah'));
    expect(parseCard('10d')).toBe(parseCard('Td'));
  });

  it('rechaza cartas inválidas', () => {
    for (const bad of ['', 'A', 'Ax', '1s', 'AsK', 'ZZ']) expect(() => parseCard(bad)).toThrow();
    expect(() => cardStr(52)).toThrow();
  });

  it('parseCards acepta con y sin espacios', () => {
    expect(parseCards('AsKd')).toEqual(parseCards('As Kd'));
    expect(parseCards('Ah, 7c, 2d').map(cardStr)).toEqual(['Ah', '7c', '2d']);
    expect(() => parseCards('AsK')).toThrow();
  });
});
