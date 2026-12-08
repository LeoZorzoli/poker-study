/**
 * Cuentas de la pestaña Historial, sin DOM: totales, sesiones, desgloses, curva de ganancia y
 * filtros de la lista de manos. Todo sale de `netResult` (centavos) y de las ciegas de cada mano.
 */
import { ALL_POSITIONS, type Position } from '../engine';
import { netResult } from './results';
import { handStats, type HandStats } from './stats';
import type { ParsedHand } from './types';

/** Una mano con su resultado ya calculado, para no recalcularlo en cada filtro. */
export interface HandRow {
  hand: ParsedHand;
  /** Resultado de Hero en centavos. */
  net: number;
  /** Resultado de Hero en ciegas grandes. */
  bb: number;
  position: Position;
  /** Qué estadísticas tuvo y cumplió Hero en esta mano (VPIP, PFR…). */
  stats: HandStats;
}

export const rowOf = (hand: ParsedHand): HandRow => {
  const net = netResult(hand, hand.heroSeat);
  const hero = hand.players.find((p) => p.seat === hand.heroSeat);
  return {
    hand,
    net,
    bb: net / hand.stakes.bb,
    position: hero?.position ?? 'BB',
    stats: handStats(hand),
  };
};

/** De la más vieja a la más nueva (la sala escribe la fecha como texto ordenable). */
export const byTime = (a: HandRow, b: HandRow) =>
  a.hand.playedAt.localeCompare(b.hand.playedAt) || a.hand.id.localeCompare(b.hand.id);

export interface Totals {
  hands: number;
  /** Resultado en centavos; `null` si hay manos en más de una moneda (no se suman). */
  net: number | null;
  currency: string;
  bb: number;
  /** Ciegas grandes ganadas cada 100 manos; `null` sin manos. */
  bb100: number | null;
}

export function totals(rows: readonly HandRow[]): Totals {
  const currencies = new Set(rows.map((r) => r.hand.stakes.currency));
  const bb = rows.reduce((a, r) => a + r.bb, 0);
  return {
    hands: rows.length,
    net: currencies.size <= 1 ? rows.reduce((a, r) => a + r.net, 0) : null,
    currency: [...currencies][0] ?? 'USD',
    bb,
    bb100: rows.length ? (bb / rows.length) * 100 : null,
  };
}

export interface Group extends Totals {
  key: string;
  label: string;
}

function group(
  rows: readonly HandRow[],
  keyOf: (r: HandRow) => string,
  labelOf: (r: HandRow) => string,
  order?: readonly string[],
): Group[] {
  const map = new Map<string, HandRow[]>();
  for (const r of rows) {
    const k = keyOf(r);
    const list = map.get(k);
    if (list) list.push(r);
    else map.set(k, [r]);
  }
  const groups = [...map].map(([key, list]) => ({
    key,
    label: labelOf(list[0] as HandRow),
    ...totals(list),
  }));
  return order
    ? groups.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
    : groups.sort((a, b) => a.key.localeCompare(b.key));
}

/** `$0.1/$0.25` → "$0.10/$0.25". */
export function stakeLabel(h: ParsedHand): string {
  const m = (c: number) => formatMoney(c, h.stakes.currency);
  return `${m(h.stakes.sb)}/${m(h.stakes.bb)}${h.stakes.ante ? ` (ante ${m(h.stakes.ante)})` : ''}`;
}

/** Clave de stake: ordena de menor a mayor ciega grande. */
export const stakeKey = (r: HandRow) =>
  `${String(r.hand.stakes.bb).padStart(9, '0')}|${r.hand.stakes.ante}|${r.hand.stakes.currency}`;

/** Por stake, de menor a mayor ciega grande. */
export const byStake = (rows: readonly HandRow[]) =>
  group(rows, stakeKey, (r) => stakeLabel(r.hand));

export const byPosition = (rows: readonly HandRow[]) =>
  group(
    rows,
    (r) => r.position,
    (r) => r.position,
    ALL_POSITIONS,
  );

export const byTableSize = (rows: readonly HandRow[]) =>
  group(
    rows,
    (r) => String(r.hand.table.max).padStart(2, '0'),
    (r) => `${r.hand.table.max}-max`,
  );

export interface Session extends Totals {
  /** Fecha `YYYY-MM-DD`, tal como la escribe la sala. */
  date: string;
  tables: number;
  stakes: string[];
  first: string;
  last: string;
}

/** Una sesión por día de juego, de la más nueva a la más vieja. */
export function sessions(rows: readonly HandRow[]): Session[] {
  return group(
    rows,
    (r) => r.hand.playedAt.slice(0, 10),
    (r) => r.hand.playedAt.slice(0, 10),
  )
    .map((g) => {
      const list = rows.filter((r) => r.hand.playedAt.startsWith(g.key)).sort(byTime);
      return {
        ...g,
        date: g.key,
        tables: new Set(list.map((r) => r.hand.table.name)).size,
        stakes: [...new Set(list.map((r) => stakeLabel(r.hand)))],
        first: list[0]?.hand.playedAt.slice(11, 16) ?? '',
        last: list.at(-1)?.hand.playedAt.slice(11, 16) ?? '',
      };
    })
    .reverse();
}

export type Unit = 'money' | 'bb';

export interface CurvePoint {
  /** Número de mano (desde 1). */
  n: number;
  value: number;
  hand: ParsedHand;
}

/**
 * Ganancia acumulada mano a mano, en centavos o en bb. Con muchas manos se queda con a lo sumo
 * `max` puntos (siempre el último), para que el gráfico siga siendo liviano.
 */
export function curve(rows: readonly HandRow[], unit: Unit, max = 300): CurvePoint[] {
  const sorted = [...rows].sort(byTime);
  const step = Math.max(1, Math.ceil(sorted.length / max));
  const out: CurvePoint[] = [];
  let acc = 0;
  sorted.forEach((r, i) => {
    acc += unit === 'money' ? r.net : r.bb;
    if ((i + 1) % step === 0 || i === sorted.length - 1) {
      out.push({ n: i + 1, value: acc, hand: r.hand });
    }
  });
  return out;
}

export interface HandFilter {
  /** Día `YYYY-MM-DD` (una sesión) o todos. */
  date: string | 'all';
  position: Position | 'all';
  stake: string | 'all';
  result: 'all' | 'won' | 'lost';
  sort: 'recent' | 'best' | 'worst' | 'pot';
  /** Solo estas manos (`sala:id`), por ejemplo las de un leak. */
  only: { label: string; keys: ReadonlySet<string> } | null;
}

export const ALL_HANDS: HandFilter = {
  only: null,
  date: 'all',
  position: 'all',
  stake: 'all',
  result: 'all',
  sort: 'recent',
};

export function filterHands(
  rows: readonly HandRow[],
  f: HandFilter,
  stakeKeyOf = stakeKey,
): HandRow[] {
  const out = rows.filter(
    (r) =>
      (f.date === 'all' || r.hand.playedAt.startsWith(f.date)) &&
      (f.position === 'all' || r.position === f.position) &&
      (f.stake === 'all' || stakeKeyOf(r) === f.stake) &&
      (f.result === 'all' || (f.result === 'won' ? r.net > 0 : r.net < 0)) &&
      (!f.only || f.only.keys.has(`${r.hand.site}:${r.hand.id}`)),
  );
  const sorts: Record<HandFilter['sort'], (a: HandRow, b: HandRow) => number> = {
    recent: (a, b) => byTime(b, a),
    best: (a, b) => b.bb - a.bb || byTime(b, a),
    worst: (a, b) => a.bb - b.bb || byTime(b, a),
    pot: (a, b) =>
      b.hand.pot.total / b.hand.stakes.bb - a.hand.pot.total / a.hand.stakes.bb || byTime(b, a),
  };
  return out.sort(sorts[f.sort]);
}

/** Centavos → "$1.25", "-$0.40", "1,500" (fichas). Con `signed`, "+$1.25". */
export function formatMoney(cents: number, currency = 'USD', signed = false): string {
  const sign = cents < 0 ? '-' : signed && cents > 0 ? '+' : '';
  const abs = Math.abs(cents);
  if (currency === 'chips') return `${sign}${(abs / 100).toLocaleString('en-US')}`;
  const symbol = currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  return `${sign}${symbol}${(abs / 100).toFixed(2)}`;
}

/** Ciegas grandes con signo y un decimal: "+12.5 bb". */
export const formatBb = (bb: number) =>
  `${bb > 0 ? '+' : bb < 0 ? '-' : ''}${Math.abs(bb).toFixed(1)} bb`;
