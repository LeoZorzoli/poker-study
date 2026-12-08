import { describe, expect, it } from 'vitest';
import { TABLE_SIZES, allHandCodes, mulberry32, rangePct, rfiRange } from '../../engine';
import {
  actionShares,
  cellAction,
  grid,
  gridCode,
  heroPositions,
  newQuizSpot,
  normalize,
  openerPositions,
} from './model';

describe('grilla 13×13', () => {
  it('diagonal = parejas, arriba = suited, abajo = offsuit', () => {
    expect(gridCode(0, 0)).toBe('AA');
    expect(gridCode(12, 12)).toBe('22');
    expect(gridCode(0, 1)).toBe('AKs');
    expect(gridCode(1, 0)).toBe('AKo');
    expect(gridCode(12, 0)).toBe('A2o');
  });

  it('cubre las 169 manos una sola vez', () => {
    const codes = grid({ size: 6, mode: 'rfi', pos: 'BTN', op: null }).map((c) => c.code);
    expect(new Set(codes)).toEqual(new Set(allHandCodes()));
  });
});

describe('posiciones', () => {
  it('en apertura el BB no aparece; en defensa UTG no aparece', () => {
    expect(heroPositions(6, 'rfi')).toEqual(['UTG', 'HJ', 'CO', 'BTN', 'SB']);
    expect(heroPositions(6, 'def')).toEqual(['HJ', 'CO', 'BTN', 'SB', 'BB']);
  });

  it('los que abren antes de Hero, sin el BB', () => {
    expect(openerPositions(6, 'CO')).toEqual(['UTG', 'HJ']);
    expect(openerPositions(9, 'BB')).toEqual([
      'UTG',
      'UTG+1',
      'UTG+2',
      'LJ',
      'HJ',
      'CO',
      'BTN',
      'SB',
    ]);
  });

  it('normalize corrige posiciones que no existen en la mesa o el modo', () => {
    expect(normalize({ size: 6, mode: 'rfi', pos: 'UTG+2', op: null }).pos).toBe('UTG');
    expect(normalize({ size: 9, mode: 'def', pos: 'UTG', op: null })).toMatchObject({
      pos: 'BB',
      op: 'SB',
    });
    expect(normalize({ size: 9, mode: 'def', pos: 'CO', op: 'BTN' })).toMatchObject({
      pos: 'CO',
      op: 'HJ',
    });
    expect(normalize({ size: 9, mode: 'rfi', pos: 'CO', op: 'HJ' }).op).toBeNull();
  });
});

describe('acciones de la grilla', () => {
  it('en apertura coinciden con el porcentaje del rango del motor', () => {
    for (const size of TABLE_SIZES) {
      for (const pos of heroPositions(size, 'rfi')) {
        const shares = actionShares(grid({ size, mode: 'rfi', pos, op: null }));
        expect(shares.raise.pct).toBe(rangePct(rfiRange(size, pos)!));
        expect(shares.raise.combos + shares.fold.combos).toBe(1326);
      }
    }
  });

  it('en defensa: la SB no paga y el BB paga más que el BTN', () => {
    const sb = actionShares(grid({ size: 6, mode: 'def', pos: 'SB', op: 'BTN' }));
    expect(sb.call.combos).toBe(0);
    const btn = actionShares(grid({ size: 6, mode: 'def', pos: 'BTN', op: 'CO' }));
    const bb = actionShares(grid({ size: 6, mode: 'def', pos: 'BB', op: 'CO' }));
    expect(bb.call.combos).toBeGreaterThan(btn.call.combos);
  });

  it('casos puntuales', () => {
    expect(cellAction({ size: 9, mode: 'rfi', pos: 'UTG', op: null }, '72o')).toBe('fold');
    expect(cellAction({ size: 9, mode: 'rfi', pos: 'UTG', op: null }, 'AA')).toBe('raise');
    expect(cellAction({ size: 9, mode: 'def', pos: 'BTN', op: 'UTG' }, 'AA')).toBe('3bet');
  });
});

describe('quiz', () => {
  it('la respuesta siempre es una de las opciones ofrecidas', () => {
    const rng = mulberry32(3);
    for (let i = 0; i < 2000; i++) {
      const size = TABLE_SIZES[i % 3]!;
      const spot = newQuizSpot(size, i % 2 ? 'def' : 'rfi', rng);
      expect(spot.options).toContain(spot.answer);
      expect(spot.cards[0]).not.toBe(spot.cards[1]);
      if (spot.mode === 'def') expect(openerPositions(size, spot.pos)).toContain(spot.op);
      else expect(spot.op).toBeNull();
    }
  });

  it('es reproducible con la misma semilla', () => {
    expect(newQuizSpot(9, 'def', mulberry32(7))).toEqual(newQuizSpot(9, 'def', mulberry32(7)));
  });
});
