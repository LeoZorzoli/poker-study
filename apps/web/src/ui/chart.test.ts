import { describe, expect, it } from 'vitest';
import { niceTicks, shortNumber } from './chart';

describe('niceTicks', () => {
  it('marcas redondas que cubren el rango e incluyen el cero', () => {
    expect(niceTicks(-37, 112)).toEqual([-50, 0, 50, 100, 150]);
    expect(niceTicks(0, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('rango vacío: no divide por cero', () => {
    const t = niceTicks(5, 5);
    expect(t[0]).toBeLessThanOrEqual(4);
    expect(t.at(-1)).toBeGreaterThanOrEqual(6);
  });
});

describe('shortNumber', () => {
  it('abrevia miles y millones', () => {
    expect(shortNumber(950)).toBe('950');
    expect(shortNumber(1500)).toBe('1,5k');
    expect(shortNumber(-2_000_000)).toBe('−2M');
  });
});
