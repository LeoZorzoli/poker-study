/**
 * Chequeos de consistencia de una mano leída. Los usan los tests (sobre los fixtures) y el
 * script `npm run history -- check` (sobre historiales reales): si el parser lee mal un monto
 * o una posición, alguno de estos números no cierra.
 */
import { invested } from './results';
import type { ParsedHand } from './types';

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** Problemas de una mano; vacío si todo cierra. */
export function verifyHand(hand: ParsedHand, text?: string): string[] {
  const out: string[] = [];
  const put = sum(hand.players.map((p) => invested(hand, p.seat)));
  if (put !== hand.pot.total) out.push(`lo apostado (${put}) no da el pozo (${hand.pot.total})`);

  const paid = sum(hand.collected.map((c) => c.amount)) + hand.pot.rake + hand.pot.fees;
  if (paid !== hand.pot.total) {
    out.push(`cobrado + rake (${paid}) no da el pozo (${hand.pot.total})`);
  }

  if (text) {
    for (const [seat, marker] of summaryMarkers(text)) {
      const p = hand.players.find((x) => x.seat === seat);
      const heads = hand.players.length === 2;
      const ok =
        marker === 'button'
          ? p?.position === 'BTN' || (heads && p?.position === 'SB')
          : marker === 'small blind'
            ? p?.position === 'SB'
            : p?.position === 'BB';
      if (!ok) out.push(`asiento ${seat}: la sala dice "${marker}" y el parser ${p?.position}`);
    }
  }
  return out;
}

/** Marcas del resumen: `Seat 4: … (button) …`. */
export function summaryMarkers(text: string): Map<number, string> {
  const out = new Map<number, string>();
  const summary = text.slice(text.indexOf('*** SUMMARY ***'));
  for (const m of summary.matchAll(/^Seat (\d+): .*?\((button|small blind|big blind)\)/gm)) {
    out.set(Number(m[1]), m[2] ?? '');
  }
  return out;
}
