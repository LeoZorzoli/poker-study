import { describe, expect, it } from 'vitest';
import type { Position, TableSize } from '../../engine';
import type { Grade } from '../trainer/table';
import type { AnswerRecord, ProgressStats } from '../trainer/progress';
import type { Hand, SpotType, Street } from '../trainer/types';
import {
  accuracy,
  byPosition,
  bySpot,
  byStreet,
  byTable,
  daily,
  localDay,
  mistakeHands,
  overview,
  weakSpots,
} from './model';

/** 8 de diciembre de 2026, 10:00 hora local, más `d` días. */
const at = (d: number, h = 10) => new Date(2026, 11, 8 + d, h).getTime();

function ans(
  id: number,
  street: Street,
  grade: Grade,
  opts: { n?: TableSize; pos?: Position; spot?: SpotType; ts?: number } = {},
): AnswerRecord {
  return [id, street, opts.n ?? 6, opts.pos ?? 'BTN', grade, opts.spot ?? 'rfi', opts.ts ?? at(0)];
}

const hand = (id: number, n: TableSize = 6, hp: Position = 'BTN'): Hand =>
  ({ id, n, hp, t: 'rfi', hc: ['Ah', 'Kd'] }) as unknown as Hand;

describe('overview', () => {
  it('cuenta decisiones, aciertos, mejor jugada, manos, errores y días', () => {
    const stats: ProgressStats = {
      ans: [
        ans(1, 0, 2, { ts: at(0) }),
        ans(1, 1, 1, { ts: at(0) }),
        ans(2, 0, 0, { ts: at(1) }),
        ans(3, 0, 2, { ts: at(1, 23) }),
      ],
      hands: {
        1: { c: 2, t: 2, ts: at(0) },
        2: { c: 0, t: 1, ts: at(1) },
        3: { c: 1, t: 1, ts: at(1) },
      },
    };
    expect(overview(stats, 3000)).toEqual({
      ok: 3,
      best: 2,
      total: 4,
      handsPlayed: 3,
      totalHands: 3000,
      mistakes: 1,
      daysActive: 2,
    });
  });

  it('precisión null sin datos', () => {
    expect(accuracy({ ok: 0, best: 0, total: 0 })).toBeNull();
    expect(accuracy({ ok: 3, best: 1, total: 4 })).toBe(0.75);
  });
});

describe('agrupaciones', () => {
  const list = [
    ans(1, 0, 2, { n: 9, pos: 'UTG' }),
    ans(1, 2, 0, { n: 9, pos: 'UTG' }),
    ans(2, 0, 1, { n: 6, pos: 'BB', spot: 'vso' }),
    ans(3, 3, 0, { n: 6, pos: 'BTN' }),
  ];

  it('por calle, mesa, posición y situación, en orden y sin grupos vacíos', () => {
    expect(byStreet(list).map((g) => [g.label, g.ok, g.total])).toEqual([
      ['Preflop', 2, 2],
      ['Turn', 0, 1],
      ['River', 0, 1],
    ]);
    expect(byTable(list).map((g) => g.label)).toEqual(['Mesa de 6', 'Mesa de 9']);
    expect(byPosition(list).map((g) => g.key)).toEqual(['UTG', 'BTN', 'BB']);
    expect(bySpot(list).map((g) => [g.key, g.total])).toEqual([
      ['rfi', 3],
      ['vso', 1],
    ]);
  });
});

describe('weakSpots', () => {
  it('solo con muestra suficiente y algún error, de peor a mejor', () => {
    const list: AnswerRecord[] = [
      // BTN flop rfi: 2/8 → 25 %
      ...Array.from({ length: 8 }, (_, i) => ans(10 + i, 1, i < 2 ? 1 : 0)),
      // BB preflop vso: 6/10 → 60 %
      ...Array.from({ length: 10 }, (_, i) =>
        ans(30 + i, 0, i < 6 ? 2 : 0, { pos: 'BB', spot: 'vso' }),
      ),
      // CO turn: 1/3 → muestra chica, no entra
      ...Array.from({ length: 3 }, (_, i) => ans(50 + i, 2, i < 1 ? 1 : 0, { pos: 'CO' })),
      // SB river: 8/8 → sin errores, no entra
      ...Array.from({ length: 8 }, (_, i) => ans(60 + i, 3, 2, { pos: 'SB' })),
    ];
    const w = weakSpots(list);
    expect(w.map((g) => [g.key, g.ok, g.total])).toEqual([
      ['BTN|1|rfi', 2, 8],
      ['BB|0|vso', 6, 10],
    ]);
    expect(w[0]!.label).toBe('BTN · Flop · te foldean hasta vos');
  });
});

describe('daily', () => {
  it('precisión por día local, en orden, con los últimos N días', () => {
    const list = [
      ans(1, 0, 0, { ts: at(2) }),
      ans(2, 0, 2, { ts: at(0, 0) }),
      ans(3, 0, 0, { ts: at(0, 23) }),
      ans(4, 0, 1, { ts: at(1) }),
    ];
    expect(daily(list).map((d) => [d.date, d.ok, d.total])).toEqual([
      ['2026-12-08', 1, 2],
      ['2026-12-09', 1, 1],
      ['2026-12-10', 0, 1],
    ]);
    expect(daily(list, 2).map((d) => d.date)).toEqual(['2026-12-09', '2026-12-10']);
    expect(localDay(at(0, 23))).toBe('2026-12-08');
  });
});

describe('mistakeHands', () => {
  it('manos con errores en la última jugada, con las calles falladas, de la más reciente a la más vieja', () => {
    const stats: ProgressStats = {
      ans: [
        // Mano 1, primera vez: falló el flop. Segunda vez (la que cuenta): falló el turn y el river.
        ans(1, 0, 2, { ts: at(0) }),
        ans(1, 1, 0, { ts: at(0) }),
        ans(1, 0, 2, { ts: at(1) }),
        ans(1, 1, 1, { ts: at(1) }),
        ans(1, 2, 0, { ts: at(1) }),
        ans(1, 3, 0, { ts: at(1) }),
        // Mano 2: falló preflop.
        ans(2, 0, 0, { ts: at(2) }),
        // Mano 3: sin errores.
        ans(3, 0, 2, { ts: at(2) }),
      ],
      hands: {
        1: { c: 2, t: 4, ts: at(1) },
        2: { c: 0, t: 1, ts: at(2) },
        3: { c: 1, t: 1, ts: at(2) },
        // Una mano que ya no está en la base: se ignora.
        9999: { c: 0, t: 1, ts: at(3) },
      },
    };
    const byId = new Map([1, 2, 3].map((id) => [id, hand(id)]));
    expect(mistakeHands(stats, byId).map((m) => [m.hand.id, m.streets])).toEqual([
      [2, [0]],
      [1, [2, 3]],
    ]);
  });
});
