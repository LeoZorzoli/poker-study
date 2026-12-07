/**
 * Rangos de manos iniciales en notación estándar: "77+, A9s+, KQo, A5s-A3s".
 *
 * Un código de mano es una de las 169 manos distintas:
 * - pareja: "77" (6 combos)
 * - suited: "AKs" (4 combos)
 * - offsuit: "AKo" (12 combos)
 */
import { type Card, RANKS, rankOf, suitOf } from './cards';

export type HandCode = string;
export type Range = ReadonlySet<HandCode>;

/** Total de combinaciones de 2 cartas en una baraja de 52. */
export const TOTAL_COMBOS = 1326;

/** Código de mano de dos cartas: (As, Kd) → "AKo". */
export function handCode(c1: Card, c2: Card): HandCode {
  let r1 = rankOf(c1);
  let r2 = rankOf(c2);
  if (r1 < r2) [r1, r2] = [r2, r1];
  const hi = RANKS[r1]!;
  const lo = RANKS[r2]!;
  if (r1 === r2) return hi + lo;
  return hi + lo + (suitOf(c1) === suitOf(c2) ? 's' : 'o');
}

/** Las 169 manos, en el orden de la grilla 13×13: fila = carta alta, de A a 2. */
export function allHandCodes(): HandCode[] {
  const out: HandCode[] = [];
  for (let i = 12; i >= 0; i--) {
    for (let j = 12; j >= 0; j--) {
      if (i === j) out.push(RANKS[i]! + RANKS[j]!);
      else if (j < i) out.push(RANKS[i]! + RANKS[j]! + 's', RANKS[i]! + RANKS[j]! + 'o');
    }
  }
  return out;
}

const rankIdx = (ch: string | undefined, tok: string): number => {
  // Ojo: indexOf('') devuelve 0, así que un carácter faltante tiene que fallar antes.
  const r = ch && ch.length === 1 ? RANKS.indexOf(ch) : -1;
  if (r < 0) throw new Error(`Rango inválido: "${tok}"`);
  return r;
};

/**
 * Convierte la notación de rangos en un conjunto de códigos.
 * Soporta: "QQ", "77+", "TT-66", "AKs", "AKo", "AK" (s y o), "A9s+", "KTo+", "A5s-A2s".
 */
export function parseRange(str: string): Range {
  const set = new Set<HandCode>();
  for (const raw of str.split(',')) {
    let tok = raw.trim();
    if (!tok) continue;
    const plus = tok.endsWith('+');
    if (plus) tok = tok.slice(0, -1);
    const [a = '', b] = tok.split('-');
    const r1 = rankIdx(a[0], raw);
    const r2 = rankIdx(a[1], raw);
    const suf = a.slice(2);
    if (suf !== '' && suf !== 's' && suf !== 'o') throw new Error(`Rango inválido: "${raw}"`);

    if (r1 === r2) {
      let lo = r1;
      let hi = plus ? 12 : r1;
      if (b) {
        const rb = rankIdx(b[0], raw);
        lo = Math.min(r1, rb);
        hi = Math.max(r1, rb);
      }
      for (let r = lo; r <= hi; r++) set.add(RANKS[r]! + RANKS[r]!);
      continue;
    }

    if (r2 > r1) throw new Error(`Rango inválido (la carta alta va primero): "${raw}"`);
    const sufs = suf ? [suf] : ['s', 'o'];
    let kLo = r2;
    let kHi = r2;
    if (plus) kHi = r1 - 1;
    if (b) {
      const kb = rankIdx(b[1], raw);
      kLo = Math.min(r2, kb);
      kHi = Math.max(r2, kb);
    }
    for (let k = kLo; k <= kHi; k++) for (const sf of sufs) set.add(RANKS[r1]! + RANKS[k]! + sf);
  }
  return set;
}

/** Cantidad de combos de un código: pareja 6, suited 4, offsuit 12. */
export function combosOf(code: HandCode): number {
  if (code.length === 2) return 6;
  return code[2] === 's' ? 4 : 12;
}

/** Porcentaje de las 1326 combinaciones que cubre el rango, con un decimal. */
export function rangePct(range: Range): number {
  let n = 0;
  for (const code of range) n += combosOf(code);
  return Math.round((n / TOTAL_COMBOS) * 1000) / 10;
}

/** Todas las combinaciones concretas de un rango, sin las que usan cartas muertas. */
export function rangeCombos(range: Range, dead: readonly Card[] = []): [Card, Card][] {
  const deadSet = new Set(dead);
  const out: [Card, Card][] = [];
  for (let a = 0; a < 52; a++) {
    if (deadSet.has(a)) continue;
    for (let b = a + 1; b < 52; b++) {
      if (!deadSet.has(b) && range.has(handCode(a, b))) out.push([b, a]);
    }
  }
  return out;
}
