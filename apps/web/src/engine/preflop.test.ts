import { describe, expect, it } from 'vitest';
import { POSITIONS, TABLE_SIZES } from './positions';
import {
  DEFENSE,
  RFI,
  type RfiKey,
  defenseAction,
  openerTier,
  rangeOf,
  rfiRange,
  shouldOpen,
} from './preflop';
import { parseRange, rangePct } from './ranges';

const ORDER: RfiKey[] = ['EP1', 'EP2', 'EP3', 'LJ', 'HJ', 'CO', 'BTN'];

describe('rangos de apertura (RFI)', () => {
  it('todos se pueden parsear', () => {
    for (const notation of Object.values(RFI)) expect(() => parseRange(notation)).not.toThrow();
  });

  it('se amplían de EP1 a BTN y cada uno contiene al anterior', () => {
    for (let i = 1; i < ORDER.length; i++) {
      const prev = rangeOf(RFI[ORDER[i - 1]!]);
      const cur = rangeOf(RFI[ORDER[i]!]);
      expect(rangePct(cur)).toBeGreaterThan(rangePct(prev));
      for (const code of prev)
        expect(cur.has(code), `${ORDER[i]} debería incluir ${code}`).toBe(true);
    }
  });

  it('tienen tamaños razonables para cash 100bb', () => {
    expect(rangePct(rangeOf(RFI.EP1))).toBeGreaterThan(8);
    expect(rangePct(rangeOf(RFI.EP1))).toBeLessThan(14);
    expect(rangePct(rangeOf(RFI.BTN))).toBeGreaterThan(40);
    expect(rangePct(rangeOf(RFI.BTN))).toBeLessThan(55);
  });

  it('cada posición que abre tiene rango, y el BB no', () => {
    for (const size of TABLE_SIZES) {
      for (const pos of POSITIONS[size]) {
        if (pos === 'BB') expect(rfiRange(size, pos)).toBeUndefined();
        else expect(rfiRange(size, pos), `${size}-max ${pos}`).toBeDefined();
      }
    }
  });

  it('el UTG de 6-max abre más que el de 9-max', () => {
    expect(shouldOpen('A2s', 6, 'UTG')).toBe(true);
    expect(shouldOpen('A2s', 9, 'UTG')).toBe(false);
    expect(shouldOpen('AA', 9, 'UTG')).toBe(true);
    expect(shouldOpen('72o', 6, 'BTN')).toBe(false);
  });
});

describe('defensa ante una apertura', () => {
  it('tier según quién abrió', () => {
    expect(openerTier('EP1')).toBe('early');
    expect(openerTier('HJ')).toBe('mid');
    expect(openerTier('BTN')).toBe('late');
  });

  it('las tres listas de cada tier no se pisan', () => {
    for (const d of Object.values(DEFENSE)) {
      const t = rangeOf(d.threeBet);
      const c = rangeOf(d.call);
      const b = rangeOf(d.bbCall);
      for (const code of c) expect(t.has(code), code).toBe(false);
      for (const code of b) expect(t.has(code) || c.has(code), code).toBe(false);
    }
  });

  it('3-bet, call y fold', () => {
    expect(defenseAction('AA', 'BTN', 'early')).toBe('3bet');
    expect(defenseAction('99', 'BTN', 'early')).toBe('call');
    expect(defenseAction('72o', 'BTN', 'late')).toBe('fold');
  });

  it('la SB nunca paga', () => {
    expect(defenseAction('99', 'SB', 'early')).toBe('fold');
    expect(defenseAction('AA', 'SB', 'early')).toBe('3bet');
  });

  it('el BB defiende más amplio', () => {
    expect(defenseAction('98s', 'CO', 'early')).toBe('fold');
    expect(defenseAction('98s', 'BB', 'early')).toBe('call');
  });
});
