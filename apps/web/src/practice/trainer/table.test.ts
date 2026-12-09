import { describe, expect, it } from 'vitest';
import { generateHands } from './generator';
import { applyEvent, gradeAnswer, newTable, optionForKey, potTotal, toCall } from './table';
import type { DecisionNode } from './types';

const HANDS = generateHands(300, 20261207);

describe('reproducir manos completas', () => {
  it('las fichas se conservan y el bote de cada decisión coincide con el del generador', () => {
    for (const h of HANDS) {
      const t = newTable(h);
      const total = () => potTotal(t) + t.positions.reduce((s, p) => s + t.seats[p].stack, 0);
      for (const node of h.nodes) {
        for (const e of node.log) applyEvent(t, e);
        expect(total()).toBeCloseTo(100 * h.n, 6);
        expect(potTotal(t)).toBe(node.pot);
        if (node.req !== undefined) {
          const tc = toCall(t);
          expect(node.req).toBeCloseTo(tc / (node.pot + tc), 10);
        }
        applyEvent(t, node.hero);
      }
      for (const e of h.tail) applyEvent(t, e);
      expect(total()).toBeCloseTo(100 * h.n, 6);
      expect(potTotal(t)).toBeCloseTo(h.end.pot, 1);
      // El resultado de Hero es coherente con lo que invirtió.
      const invested = 100 - t.seats[h.hp].stack;
      if (h.end.w === 'v') expect(h.end.net).toBeCloseTo(-invested, 1);
      if (h.end.w === 'h') expect(h.end.net).toBeCloseTo(potTotal(t) - invested, 1);
    }
  });

  it('marca como foldeados a los que tiran la mano y muestra las cartas del board', () => {
    const h = HANDS.find((x) => x.end.how === 'showdown')!;
    const t = newTable(h);
    for (const n of h.nodes) {
      for (const e of n.log) applyEvent(t, e);
      applyEvent(t, n.hero);
    }
    for (const e of h.tail) applyEvent(t, e);
    expect(t.shown).toBe(5);
    expect(t.street).toBe(3);
    const alive = t.positions.filter((p) => !t.seats[p].folded);
    expect(alive.sort()).toEqual([h.hp, h.vp].sort());
  });

  it('describe las acciones en español', () => {
    const h = HANDS.find((x) => x.hp !== 'SB')!;
    const t = newTable(h);
    expect(applyEvent(t, ['SB', 'post', 0.5])).toBe('SB pone ciega de 0.5 bb');
    expect(applyEvent(t, [h.hp, 'f'])).toBe(`Vos (${h.hp}) foldea`);
    expect(t.seats[h.hp].act).toBe('Fold');
  });
});

describe('gradeAnswer', () => {
  const node = { best: 'call', ok: ['call', 'fold'] } as DecisionNode;
  it('2 la mejor, 1 aceptable, 0 error', () => {
    expect(gradeAnswer(node, 'call')).toBe(2);
    expect(gradeAnswer(node, 'fold')).toBe(1);
    expect(gradeAnswer(node, 'raise')).toBe(0);
  });
});

describe('optionForKey', () => {
  it('C es call o check y B/R son bet o raise según lo disponible', () => {
    expect(optionForKey('c', ['fold', 'call', 'raise'])).toBe('call');
    expect(optionForKey('c', ['check', 'bet'])).toBe('check');
    expect(optionForKey('B', ['check', 'bet'])).toBe('bet');
    expect(optionForKey('r', ['fold', 'call', 'raise'])).toBe('raise');
    expect(optionForKey('3', ['fold', 'call', '3bet'])).toBe('3bet');
    expect(optionForKey('3', ['fold', 'raise'])).toBeNull();
    expect(optionForKey('x', ['fold', 'raise'])).toBeNull();
  });
});
