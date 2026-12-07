import { describe, expect, it } from 'vitest';
import { parseCard, parseCards } from './cards';
import {
  TOTAL_COMBOS,
  allHandCodes,
  combosOf,
  handCode,
  parseRange,
  rangeCombos,
  rangePct,
} from './ranges';

const codes = (s: string) => [...parseRange(s)].sort();

describe('handCode', () => {
  it('pareja, suited y offsuit, sin importar el orden', () => {
    expect(handCode(parseCard('7s'), parseCard('7d'))).toBe('77');
    expect(handCode(parseCard('Kh'), parseCard('Ah'))).toBe('AKs');
    expect(handCode(parseCard('2c'), parseCard('Ad'))).toBe('A2o');
  });
});

describe('allHandCodes', () => {
  it('son 169 manos que suman las 1326 combinaciones', () => {
    const all = allHandCodes();
    expect(all).toHaveLength(169);
    expect(new Set(all).size).toBe(169);
    expect(all.reduce((n, c) => n + combosOf(c), 0)).toBe(TOTAL_COMBOS);
    expect(rangePct(new Set(all))).toBe(100);
  });
});

describe('parseRange', () => {
  it('parejas: sola, con + y con guion', () => {
    expect(codes('QQ')).toEqual(['QQ']);
    expect(codes('JJ+')).toEqual(['AA', 'JJ', 'KK', 'QQ']);
    expect(codes('44-22')).toEqual(['22', '33', '44']);
  });

  it('suited y offsuit con +', () => {
    expect(codes('KTs+')).toEqual(['KJs', 'KQs', 'KTs']);
    expect(codes('AJo+')).toEqual(['AJo', 'AKo', 'AQo']);
  });

  it('sin sufijo incluye suited y offsuit', () => {
    expect(codes('AK')).toEqual(['AKo', 'AKs']);
  });

  it('tramos con guion', () => {
    expect(codes('A5s-A3s')).toEqual(['A3s', 'A4s', 'A5s']);
  });

  it('ignora espacios y comas sobrantes', () => {
    expect(codes(' AA ,, KK ')).toEqual(['AA', 'KK']);
    expect(parseRange('').size).toBe(0);
  });

  it('rechaza notación inválida', () => {
    for (const bad of ['AX', 'A', 'AKx', 'KAs', 'ZZ+']) expect(() => parseRange(bad)).toThrow();
  });
});

describe('rangePct', () => {
  it('cuenta combos', () => {
    expect(rangePct(parseRange('AA'))).toBe(0.5); // 6/1326
    expect(rangePct(parseRange('AKs'))).toBe(0.3); // 4/1326
    expect(rangePct(parseRange('AKo'))).toBe(0.9); // 12/1326
  });
});

describe('rangeCombos', () => {
  it('lista las combinaciones y saca las cartas muertas', () => {
    expect(rangeCombos(parseRange('AA'))).toHaveLength(6);
    expect(rangeCombos(parseRange('AA'), [parseCard('As')])).toHaveLength(3);
    expect(rangeCombos(parseRange('AKs, QQ'), parseCards('Ah Qd'))).toHaveLength(3 + 3);
  });
});
