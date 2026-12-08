/**
 * Estado de la mesa mientras se reproduce una mano. Es lógica pura (sin DOM): la vista
 * solo dibuja este estado. Así se puede testear la reproducción completa de una mano.
 */
import { POSITIONS, type Position } from '../engine';
import type { DecisionNode, Hand, HandEvent, Option, Street } from './types';

export interface SeatState {
  stack: number;
  /** Lo apostado en la calle actual. */
  bet: number;
  folded: boolean;
  /** Etiqueta de la última acción: "Call", "Bet 3", "Fold"… */
  act: string;
}

export interface TableState {
  hand: Hand;
  positions: readonly Position[];
  seats: Record<Position, SeatState>;
  /** Bote de las calles anteriores (sin las apuestas de la calle actual). */
  pot: number;
  street: Street;
  /** Cartas del board visibles. */
  shown: number;
  /** Cuántas cartas había antes del último reparto (para animar las nuevas). */
  lastDeal: number;
}

export const STREETS = ['Preflop', 'Flop', 'Turn', 'River'] as const;

export const fmtBB = (x: number) => (Math.round(x * 10) / 10).toString();

export function newTable(hand: Hand): TableState {
  const positions = POSITIONS[hand.n];
  const seats = {} as Record<Position, SeatState>;
  for (const p of positions) seats[p] = { stack: 100, bet: 0, folded: false, act: '' };
  return { hand, positions, seats, pot: 0, street: 0, shown: 0, lastDeal: 0 };
}

export function potTotal(t: TableState): number {
  let s = t.pot;
  for (const p of t.positions) s += t.seats[p].bet;
  return s;
}

/** Cuánto tiene que poner Hero para seguir (limitado por su stack). */
export function toCall(t: TableState): number {
  let max = 0;
  for (const p of t.positions) max = Math.max(max, t.seats[p].bet);
  const hero = t.seats[t.hand.hp];
  return Math.min(max - hero.bet, hero.stack);
}

/** Junta las apuestas de la calle en el bote. */
export function collectBets(t: TableState): void {
  for (const p of t.positions) {
    t.pot += t.seats[p].bet;
    t.seats[p].bet = 0;
  }
}

const who = (t: TableState, p: Position) => (p === t.hand.hp ? `Vos (${p})` : p);

/**
 * Aplica un evento al estado y devuelve la línea para el historial.
 * En los repartos, la línea no incluye las cartas: la vista las dibuja.
 */
export function applyEvent(t: TableState, e: HandEvent): string {
  if (e[1] === 'deal') {
    const street = e[2];
    collectBets(t);
    for (const p of t.positions) if (!t.seats[p].folded) t.seats[p].act = '';
    t.lastDeal = t.shown;
    t.shown = street + 2;
    t.street = street;
    return STREETS[street];
  }
  const [p, a, v] = e;
  const s = t.seats[p];
  if (v !== undefined) {
    s.stack -= v - s.bet;
    s.bet = v;
  }
  let txt = '';
  switch (a) {
    case 'post':
      txt = `${who(t, p)} pone ciega de ${fmtBB(v ?? 0)} bb`;
      s.act = '';
      break;
    case 'f':
      txt = `${who(t, p)} foldea`;
      s.folded = true;
      s.act = 'Fold';
      break;
    case 'x':
      txt = `${who(t, p)} pasa`;
      s.act = 'Check';
      break;
    case 'c':
      txt = `${who(t, p)} paga ${fmtBB(v ?? 0)} bb`;
      s.act = 'Call';
      break;
    case 'b':
      txt = `${who(t, p)} apuesta ${fmtBB(v ?? 0)} bb`;
      s.act = `Bet ${fmtBB(v ?? 0)}`;
      break;
    case 'r': {
      txt = `${who(t, p)} sube a ${fmtBB(v ?? 0)} bb`;
      const isHero3bet = t.street === 0 && p === t.hand.hp && t.hand.t === 'vso';
      s.act = `${isHero3bet ? '3-Bet' : 'Raise'} ${fmtBB(v ?? 0)}`;
      break;
    }
  }
  if (s.stack <= 0.001 && a !== 'f') s.act = 'All-in';
  return txt;
}

/** 2 = mejor jugada · 1 = aceptable · 0 = error. */
export type Grade = 0 | 1 | 2;

export function gradeAnswer(node: DecisionNode, choice: Option): Grade {
  if (choice === node.best) return 2;
  return node.ok.includes(choice) ? 1 : 0;
}

export const ACT_LABEL: Readonly<Record<Option, string>> = {
  fold: 'Fold',
  call: 'Call',
  raise: 'Raise',
  '3bet': '3-Bet',
  check: 'Check',
  bet: 'Bet',
};

/** Atajo de teclado → opción, según las opciones disponibles en la decisión. */
export function optionForKey(key: string, opts: readonly Option[]): Option | null {
  const has = (o: Option) => opts.includes(o);
  const map: Record<string, Option> = {
    f: 'fold',
    c: has('call') ? 'call' : 'check',
    b: has('bet') ? 'bet' : 'raise',
    r: has('raise') ? 'raise' : 'bet',
    '3': '3bet',
  };
  const o = map[key.toLowerCase()];
  return o && has(o) ? o : null;
}
