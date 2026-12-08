import type { ParsedHand } from './types';

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Lo que el jugador puso en el pozo: ante, ciegas y apuestas, menos lo que le devolvieron. */
export function invested(hand: ParsedHand, seat: number): number {
  return (
    sum(hand.actions.filter((a) => a.seat === seat).map((a) => a.amount)) -
    sum(hand.uncalled.filter((u) => u.seat === seat).map((u) => u.amount))
  );
}

/** Lo que cobró del pozo (todas las corridas y pozos laterales). */
export function won(hand: ParsedHand, seat: number): number {
  return sum(hand.collected.filter((c) => c.seat === seat).map((c) => c.amount));
}

/** Resultado neto de la mano, con el EV Cashout de GG incluido. */
export function netResult(hand: ParsedHand, seat: number): number {
  const c = hand.cashouts.find((x) => x.seat === seat);
  return won(hand, seat) - invested(hand, seat) + (c ? c.received - c.paid : 0);
}

/** Resultado de Hero en ciegas grandes. */
export const heroNetBb = (hand: ParsedHand): number =>
  netResult(hand, hand.heroSeat) / hand.stakes.bb;
