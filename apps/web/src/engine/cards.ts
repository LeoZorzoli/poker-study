/**
 * Cartas de una baraja francesa de 52.
 *
 * Una carta es un entero 0..51 con la codificación `rango << 2 | palo`:
 * - rango: 0 = 2, 1 = 3, …, 8 = T, 9 = J, 10 = Q, 11 = K, 12 = A
 * - palo:  0 = ♠ (s), 1 = ♥ (h), 2 = ♦ (d), 3 = ♣ (c)
 *
 * Con enteros, el evaluador trabaja con máscaras de bits y arrays chicos, sin strings.
 */

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

export type Card = number;
export type Suit = 's' | 'h' | 'd' | 'c';

export const SUIT_SYM: Readonly<Record<Suit, string>> = { s: '♠', h: '♥', d: '♦', c: '♣' };

export const rankOf = (c: Card): number => c >> 2;
export const suitOf = (c: Card): number => c & 3;

export function isCard(c: number): c is Card {
  return Number.isInteger(c) && c >= 0 && c < 52;
}

/** 'As' → 48. Acepta el rango en mayúscula o minúscula y "10" como sinónimo de "T". */
export function parseCard(s: string): Card {
  const txt = s.trim().replace(/^10/, 'T');
  const r = RANKS.indexOf(txt[0]?.toUpperCase() ?? '');
  const p = SUITS.indexOf(txt[1]?.toLowerCase() ?? '');
  if (txt.length !== 2 || r < 0 || p < 0) throw new Error(`Carta inválida: "${s}"`);
  return (r << 2) | p;
}

/** 'AsKd' o 'As Kd' → [48, 46]. */
export function parseCards(s: string): Card[] {
  const compact = s.replace(/[\s,]+/g, '');
  if (compact.length % 2 !== 0) throw new Error(`Cartas inválidas: "${s}"`);
  const out: Card[] = [];
  for (let i = 0; i < compact.length; i += 2) out.push(parseCard(compact.slice(i, i + 2)));
  return out;
}

/** 48 → 'As'. */
export function cardStr(c: Card): string {
  if (!isCard(c)) throw new Error(`Carta fuera de rango: ${c}`);
  return (RANKS[rankOf(c)] ?? '') + (SUITS[suitOf(c)] ?? '');
}

/** Las 52 cartas en orden. */
export function fullDeck(): Card[] {
  return Array.from({ length: 52 }, (_, i) => i);
}
