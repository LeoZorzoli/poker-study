/**
 * Una mano importada, cuadro por cuadro, para verla en la mesa: un cuadro con las ciegas, uno
 * por cada acción, uno por cada reparto del board y el final con las cartas que se mostraron
 * y quién cobró. Los montos van en bb.
 *
 * Cada decisión de Hero lleva su índice: es el mismo orden de `HandAnalysis.decisions`, así el
 * replayer muestra el análisis del motor en el momento justo.
 *
 * Las cartas de los rivales solo se ven en el cuadro final, y solo si las mostraron.
 */
import { type Position, cardStr } from '../engine';
import { playerLabel } from './anonymize';
import type { HandAction, HandStreet, ParsedHand } from './types';

export interface ReplaySeat {
  seat: number;
  /** `Hero` o `Villano-CO #12`. */
  name: string;
  position: Position;
  hero: boolean;
  /** Stack detrás, en bb. */
  stack: number;
  /** Lo apostado en la calle, en bb. */
  bet: number;
  folded: boolean;
  /** Última acción en la calle ("Call", "Bet 3"…). */
  act: string;
  /** Cartas a la vista: las de Hero siempre; las del rival, al final si las mostró. */
  cards: string[] | null;
}

export interface ReplayFrame {
  street: HandStreet;
  /** Cartas del board a la vista. */
  board: string[];
  /** Cuántas había antes del último reparto (para animar las nuevas). */
  lastDeal: number;
  /** Bote de las calles anteriores (sin las apuestas de esta calle), en bb. */
  pot: number;
  seats: ReplaySeat[];
  /** Lo que pasó en este cuadro, para el historial de acciones. */
  line: string;
  /** Asiento que actuó (null en repartos y en el final). */
  actor: number | null;
  /** Índice de la decisión de Hero, si este cuadro es una. */
  decision: number | null;
  final: boolean;
}

export interface Replay {
  frames: ReplayFrame[];
  /** Índice de Hero en `seats` (los asientos van en orden de mesa). */
  heroIndex: number;
}

const STREETS = ['Preflop', 'Flop', 'Turn', 'River'] as const;
const BOARD_SIZE = [0, 3, 4, 5] as const;
const POSTS = new Set<HandAction['type']>(['ante', 'small-blind', 'big-blind', 'dead-blind']);
const DEAD = new Set<HandAction['type']>(['ante', 'dead-blind']);

/** 2.5 → "2.5", 3 → "3", 2.25 → "2.3". */
export const fmtBb = (x: number): string => (Math.round(x * 10) / 10).toString();

function actLabel(a: HandAction, bb: number): string {
  if (a.allIn && a.type !== 'fold') return 'All-in';
  switch (a.type) {
    case 'fold':
      return 'Fold';
    case 'check':
      return 'Check';
    case 'call':
      return 'Call';
    case 'bet':
      return `Bet ${fmtBb(a.amount / bb)}`;
    case 'raise':
      return `Raise ${fmtBb((a.to ?? a.amount) / bb)}`;
    default:
      return '';
  }
}

function verb(a: HandAction, bb: number): string {
  const allIn = a.allIn ? ' (all-in)' : '';
  switch (a.type) {
    case 'fold':
      return 'se retira';
    case 'check':
      return 'pasa';
    case 'call':
      return `paga ${fmtBb(a.amount / bb)} bb${allIn}`;
    case 'bet':
      return `apuesta ${fmtBb(a.amount / bb)} bb${allIn}`;
    case 'raise':
      return `sube a ${fmtBb((a.to ?? a.amount) / bb)} bb${allIn}`;
    default:
      return '';
  }
}

export function buildReplay(hand: ParsedHand): Replay {
  const bb = hand.stakes.bb;
  const players = [...hand.players].sort((x, y) => x.seat - y.seat);
  const board = (hand.boards[0] ?? []).map(cardStr);
  const seats: ReplaySeat[] = players.map((p) => ({
    seat: p.seat,
    name: playerLabel(p),
    position: p.position,
    hero: p.hero,
    stack: p.stack / bb,
    bet: 0,
    folded: false,
    act: '',
    cards: p.hero && p.cards ? p.cards.map(cardStr) : null,
  }));
  const bySeat = new Map(seats.map((s) => [s.seat, s]));
  const frames: ReplayFrame[] = [];
  let street: HandStreet = 0;
  let pot = 0;
  let shown = 0;
  let lastDeal = 0;
  let decision = 0;

  const snap = (line: string, actor: number | null, dec: number | null, final = false) =>
    frames.push({
      street,
      board: board.slice(0, shown),
      lastDeal,
      pot,
      seats: seats.map((s) => ({ ...s, cards: s.cards ? [...s.cards] : null })),
      line,
      actor,
      decision: dec,
      final,
    });

  const deal = (to: HandStreet) => {
    for (const s of seats) {
      pot += s.bet;
      s.bet = 0;
      if (!s.folded) s.act = '';
    }
    street = to;
    lastDeal = shown;
    shown = Math.min(BOARD_SIZE[to], board.length);
    const fresh = board.slice(lastDeal, shown).join(' ');
    snap(`${STREETS[to]}: ${fresh}`, null, null);
  };

  // Ciegas y antes, en un solo cuadro.
  const posts = hand.actions.filter((a) => a.street === 0 && POSTS.has(a.type));
  for (const a of posts) {
    const s = bySeat.get(a.seat);
    if (!s) continue;
    s.stack -= a.amount / bb;
    if (DEAD.has(a.type)) pot += a.amount / bb;
    else s.bet += a.amount / bb;
  }
  snap('Ciegas y antes', null, null);

  for (const a of hand.actions) {
    if (POSTS.has(a.type) && a.street === 0) continue;
    while (street < a.street) deal((street + 1) as HandStreet);
    const s = bySeat.get(a.seat);
    if (!s) continue;
    s.stack -= a.amount / bb;
    s.bet += a.amount / bb;
    if (a.type === 'fold') s.folded = true;
    s.act = actLabel(a, bb);
    const isHero = s.hero;
    snap(`${s.name} ${verb(a, bb)}`, a.seat, isHero ? decision : null);
    if (isHero) decision++;
  }
  // Cartas que salieron después de un all-in, sin más acción.
  while (shown < board.length && street < 3) deal((street + 1) as HandStreet);

  // Final: apuestas al bote, lo que nadie pagó vuelve, cartas mostradas y quién cobró.
  for (const s of seats) {
    pot += s.bet;
    s.bet = 0;
    s.act = '';
  }
  const lines: string[] = [];
  for (const u of hand.uncalled) {
    const s = bySeat.get(u.seat);
    if (!s) continue;
    s.stack += u.amount / bb;
    pot -= u.amount / bb;
    lines.push(`A ${s.name} le devuelven ${fmtBb(u.amount / bb)} bb que nadie pagó`);
  }
  for (const p of players) {
    const s = bySeat.get(p.seat)!;
    if (!p.hero && p.cards?.length) s.cards = p.cards.map(cardStr);
  }
  const won = new Map<number, number>();
  for (const c of hand.collected) won.set(c.seat, (won.get(c.seat) ?? 0) + c.amount);
  for (const [seat, amount] of won) {
    const s = bySeat.get(seat);
    if (!s) continue;
    s.stack += amount / bb;
    s.act = `+${fmtBb(amount / bb)}`;
    lines.push(`${s.name} cobra ${fmtBb(amount / bb)} bb`);
  }
  if (hand.boards.length > 1)
    lines.push('Se corrió dos veces: el board es el de la primera corrida');
  snap(lines.join(' · ') || 'Fin de la mano', null, null, true);

  return { frames, heroIndex: seats.findIndex((s) => s.hero) };
}
