import { describe, expect, it } from 'vitest';
import { newRegistry } from './anonymize';
import { describeHand } from './describe';
import { parseHistory } from './parse';
import { handKey, newHands } from './store';
import {
  ALL_HANDS,
  byPosition,
  byStake,
  byTableSize,
  curve,
  filterHands,
  formatBb,
  formatMoney,
  rowOf,
  sessions,
  stakeKey,
  totals,
} from './summary';
import type { ParsedHand } from './types';
import gg from './fixtures/ggpoker.txt?raw';

/** Las 7 manos inventadas de GG, con el resultado de Hero calculado a mano (en centavos). */
const NETS = [77, -28, -600, 809, 140, 212, -32];
const hands = (await parseHistory(gg, { registry: newRegistry() })).hands;
const rows = hands.map(rowOf);

/** La misma mano, en otro día. */
const onDay = (h: ParsedHand, day: string, id: string): ParsedHand => ({
  ...h,
  id,
  playedAt: `${day}${h.playedAt.slice(10)}`,
});

describe('totales', () => {
  it('resultado en plata y en bb, y bb/100', () => {
    expect(rows.map((r) => r.net)).toEqual(NETS);
    const t = totals(rows);
    expect(t).toMatchObject({ hands: 7, net: 578, currency: 'USD' });
    // Todas son de $0.10/$0.25: 578 centavos son 23.12 bb.
    expect(t.bb).toBeCloseTo(23.12);
    expect(t.bb100).toBeCloseTo((23.12 / 7) * 100);
  });

  it('sin manos no hay bb/100; con dos monedas no se suma la plata', () => {
    expect(totals([]).bb100).toBeNull();
    const eur = rowOf({ ...hands[0]!, stakes: { ...hands[0]!.stakes, currency: 'EUR' } });
    expect(totals([...rows, eur]).net).toBeNull();
  });
});

describe('desgloses', () => {
  it('por posición, en orden de la mesa', () => {
    expect(byPosition(rows).map((g) => [g.key, g.hands, g.net])).toEqual([
      ['HJ', 1, -28],
      ['CO', 1, 77],
      ['BTN', 2, -632],
      ['SB', 1, 809],
      ['BB', 2, 352],
    ]);
  });

  it('por stake y por tamaño de mesa', () => {
    expect(byStake(rows).map((g) => [g.label, g.hands])).toEqual([
      ['$0.10/$0.25', 5],
      ['$0.10/$0.25 (ante $0.05)', 2],
    ]);
    expect(byTableSize(rows).map((g) => [g.label, g.hands, g.net])).toEqual([
      ['6-max', 5, 466],
      ['9-max', 2, 112],
    ]);
  });

  it('sesiones: una por día, la más nueva primero', () => {
    const more = [...rows, rowOf(onDay(hands[0]!, '2026-12-03', 'X1'))];
    expect(sessions(more).map((s) => [s.date, s.hands, s.net, s.tables, s.first, s.last])).toEqual([
      ['2026-12-03', 1, 77, 1, '20:00', '20:00'],
      ['2026-12-01', 7, 578, 5, '20:00', '20:30'],
    ]);
  });
});

describe('curva de ganancia', () => {
  it('acumula mano a mano, en orden de tiempo', () => {
    expect(curve(rows, 'money').map((p) => p.value)).toEqual([77, 49, -551, 258, 398, 610, 578]);
    expect(curve(rows, 'bb').at(-1)!.value).toBeCloseTo(23.12);
  });

  it('con muchas manos se achica, pero siempre termina en el total', () => {
    const many = Array.from({ length: 1000 }, (_, i) =>
      rowOf(onDay(hands[i % 7]!, '2026-12-01', `M${String(i).padStart(4, '0')}`)),
    );
    const c = curve(many, 'money', 300);
    expect(c.length).toBeLessThanOrEqual(300);
    expect(c.at(-1)).toMatchObject({ n: 1000, value: totals(many).net });
  });
});

describe('filtros de la lista', () => {
  it('por día, posición, stake y resultado; y los órdenes', () => {
    const f = { ...ALL_HANDS };
    expect(filterHands(rows, f).map((r) => r.hand.id)).toEqual([
      'HD000007',
      'HD000006',
      'HD000005',
      'HD000004',
      'HD000003',
      'HD000002',
      'HD000001',
    ]);
    expect(filterHands(rows, { ...f, position: 'BTN' }).map((r) => r.net)).toEqual([-32, -600]);
    expect(filterHands(rows, { ...f, result: 'won', sort: 'best' }).map((r) => r.net)).toEqual([
      809, 212, 140, 77,
    ]);
    expect(filterHands(rows, { ...f, sort: 'worst' })[0]!.net).toBe(-600);
    expect(filterHands(rows, { ...f, sort: 'pot' })[0]!.hand.id).toBe('HD000004');
    const ante = stakeKey(rows[1]!);
    expect(filterHands(rows, { ...f, stake: ante }).map((r) => r.hand.id)).toEqual([
      'HD000005',
      'HD000002',
    ]);
    expect(filterHands(rows, { ...f, date: '2026-12-02' })).toEqual([]);
  });
});

describe('relato de la mano', () => {
  it('calles, acciones en español, cartas vistas y resultado', () => {
    const s = describeHand(hands[0]!);
    expect(s.setup).toBe('Ciegas $0.10/$0.25 · 6 jugadores en una mesa de 6');
    expect(s.streets.map((st) => [st.name, st.board.length, st.pot])).toEqual([
      ['Preflop', 0, 0],
      ['Flop', 3, 160],
    ]);
    expect(s.streets[0]!.lines.slice(2, 4)).toEqual([
      { who: 'Villano-UTG #4', hero: false, text: 'se retira' },
      { who: 'Villano-HJ #5', hero: false, text: 'se retira' },
    ]);
    expect(s.streets[0]!.lines[4]).toEqual({ who: 'Hero', hero: true, text: 'sube a $0.75' });
    expect(s.shown).toEqual([{ who: 'Hero', hero: true, cards: ['Ad', 'Qc'] }]);
    expect(s.results).toEqual([
      'Hero recupera $0.60 que nadie pagó',
      'Hero cobra $1.52',
      'Pozo $1.60 · rake $0.08',
    ]);
  });

  it('antes resumidas, all-in, run it twice y EV Cashout', () => {
    const rit = describeHand(hands[1]!);
    expect(rit.setup).toBe(
      'Ciegas $0.10/$0.25 · ante $0.05 (5 jugadores) · 5 jugadores en una mesa de 9',
    );
    expect(rit.streets[0]!.lines.find((l) => l.who === 'Villano-CO #6')!.text).toBe(
      'sube a $7.95 (all-in)',
    );
    expect(rit.secondBoard).toEqual(['3c', '9h', 'Qs', '4d', 'Ah']);
    // Hubo all-in preflop: las calles siguientes no tienen acciones.
    expect(rit.streets.slice(1).every((st) => st.lines.length === 0)).toBe(true);
    // El número de rival lo pone la tabla local, en orden de aparición: no se fija acá.
    expect(describeHand(hands[3]!).results).toContainEqual(
      expect.stringMatching(/^Villano-HJ #\d+ cobra \$15\.90 del seguro \(EV Cashout\)$/),
    );
    expect(describeHand(hands[2]!).results).toContainEqual(
      expect.stringMatching(/^Villano-BB #\d+ paga \$0\.85 de seguro \(EV Cashout\)$/),
    );
  });
});

describe('guardado', () => {
  it('reimportar no duplica: ni lo que ya estaba ni lo repetido en la misma importación', () => {
    const existing = new Set([handKey(hands[0]!)]);
    const { fresh, repeated } = newHands(existing, [...hands, hands[2]!]);
    expect(fresh.map((h) => h.id)).toEqual(hands.slice(1).map((h) => h.id));
    expect(repeated).toBe(2);
    expect(handKey(hands[0]!)).toBe('ggpoker:HD000001');
  });
});

describe('formato', () => {
  it('plata y bb', () => {
    expect(formatMoney(578, 'USD', true)).toBe('+$5.78');
    expect(formatMoney(-600)).toBe('-$6.00');
    expect(formatMoney(150000, 'chips')).toBe('1,500');
    expect(formatMoney(5, 'EUR')).toBe('€0.05');
    expect(formatBb(23.12)).toBe('+23.1 bb');
    expect(formatBb(-0.04)).toBe('-0.0 bb');
  });
});
