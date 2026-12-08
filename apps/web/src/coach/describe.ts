/**
 * Relato de una mano para la lista del Historial: qué hizo cada uno en cada calle, en
 * español y con los nombres anonimizados. Sin DOM: devuelve datos que la vista pinta.
 */
import { cardStr } from '../engine';
import { playerLabel } from './anonymize';
import { formatMoney } from './summary';
import type { HandAction, HandPlayer, ParsedHand } from './types';

export interface StreetBlock {
  /** "Preflop", "Flop", "Turn", "River". */
  name: string;
  /** Board al llegar a esta calle (la primera corrida). */
  board: string[];
  /** Tamaño del pozo al empezar la calle. */
  pot: number;
  lines: { who: string; hero: boolean; text: string }[];
}

export interface HandStory {
  /** "Antes de $0.05 · ciegas $0.10/$0.25", resumido en una línea. */
  setup: string;
  streets: StreetBlock[];
  /** Segunda corrida, si se corrió dos veces. */
  secondBoard?: string[];
  /** Cartas que se vieron: Hero y los que mostraron. */
  shown: { who: string; hero: boolean; cards: string[] }[];
  /** Quién cobró y cuánto, y el EV Cashout. */
  results: string[];
}

const STREETS = ['Preflop', 'Flop', 'Turn', 'River'] as const;
const BOARD_SIZE = [0, 3, 4, 5] as const;

function verb(a: HandAction, money: (c: number) => string): string {
  const allIn = a.allIn ? ' (all-in)' : '';
  switch (a.type) {
    case 'fold':
      return 'se retira';
    case 'check':
      return 'pasa';
    case 'call':
      return `paga ${money(a.amount)}${allIn}`;
    case 'bet':
      return `apuesta ${money(a.amount)}${allIn}`;
    case 'raise':
      return `sube a ${money(a.to ?? a.amount)}${allIn}`;
    case 'small-blind':
      return `pone la ciega chica (${money(a.amount)})`;
    case 'big-blind':
      return `pone la ciega grande (${money(a.amount)})`;
    case 'dead-blind':
      return `pone una ciega muerta (${money(a.amount)})`;
    case 'ante':
      return `pone el ante (${money(a.amount)})`;
  }
}

export function describeHand(hand: ParsedHand): HandStory {
  const money = (c: number) => formatMoney(c, hand.stakes.currency);
  const bySeat = new Map<number, HandPlayer>(hand.players.map((p) => [p.seat, p]));
  const who = (seat: number) => {
    const p = bySeat.get(seat);
    return { who: p ? playerLabel(p) : `Asiento ${seat}`, hero: p?.hero ?? false };
  };
  const board = (hand.boards[0] ?? []).map(cardStr);

  // Las antes van resumidas en la línea de arriba: son una por jugador y no dicen nada.
  const antes = hand.actions.filter((a) => a.type === 'ante');
  const setup = [
    `Ciegas ${money(hand.stakes.sb)}/${money(hand.stakes.bb)}`,
    antes.length ? `ante ${money(hand.stakes.ante)} (${antes.length} jugadores)` : '',
    `${hand.players.length} jugadores en una mesa de ${hand.table.max}`,
  ]
    .filter(Boolean)
    .join(' · ');

  const streets: StreetBlock[] = [];
  let pot = antes.reduce((a, x) => a + x.amount, 0);
  for (let s = 0; s < 4; s++) {
    const acts = hand.actions.filter((a) => a.street === s && a.type !== 'ante');
    const reached = s === 0 || board.length >= (BOARD_SIZE[s] ?? 5);
    if (!reached) break;
    streets.push({
      name: STREETS[s] ?? '',
      board: board.slice(0, BOARD_SIZE[s]),
      pot,
      lines: acts.map((a) => ({ ...who(a.seat), text: verb(a, money) })),
    });
    pot += acts.reduce((a, x) => a + x.amount, 0);
  }

  const shown = hand.players
    .filter((p) => p.cards?.length)
    .sort((a, b) => Number(b.hero) - Number(a.hero))
    .map((p) => ({ who: playerLabel(p), hero: p.hero, cards: (p.cards ?? []).map(cardStr) }));

  const results = [
    ...hand.uncalled.map((u) => `${who(u.seat).who} recupera ${money(u.amount)} que nadie pagó`),
    ...hand.collected.map((c) => `${who(c.seat).who} cobra ${money(c.amount)}`),
    ...hand.cashouts.flatMap((c) => [
      ...(c.paid ? [`${who(c.seat).who} paga ${money(c.paid)} de seguro (EV Cashout)`] : []),
      ...(c.received
        ? [`${who(c.seat).who} cobra ${money(c.received)} del seguro (EV Cashout)`]
        : []),
    ]),
    `Pozo ${money(hand.pot.total)} · rake ${money(hand.pot.rake)}${hand.pot.fees ? ` · otros ${money(hand.pot.fees)}` : ''}`,
  ];

  const second = hand.boards[1];
  return {
    setup,
    streets,
    ...(second ? { secondBoard: second.map(cardStr) } : {}),
    shown,
    results,
  };
}
