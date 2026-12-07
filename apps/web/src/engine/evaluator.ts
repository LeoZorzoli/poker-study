/**
 * Evaluador de manos de 5 a 7 cartas.
 *
 * También acepta de 1 a 4 cartas, para medir lo que ya muestra un board incompleto
 * (pareja o trío en el board). Con menos de 5 cartas no hay escalera ni color.
 *
 * Devuelve un puntaje entero: mayor puntaje = mejor mano, igual puntaje = empate.
 * El puntaje es `categoría * 13^5 + desempates`, donde los desempates son hasta
 * 5 rangos en base 13 (la carta que define la mano y después los kickers).
 */
import { type Card, rankOf, suitOf } from './cards';

const B5 = 13 ** 5;

export enum HandCategory {
  HighCard = 0,
  Pair = 1,
  TwoPair = 2,
  Trips = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  Quads = 7,
  StraightFlush = 8,
}

export const CAT_NAMES: readonly string[] = [
  'Carta alta',
  'Pareja',
  'Doble pareja',
  'Trío',
  'Escalera',
  'Color',
  'Full house',
  'Póker',
  'Escalera de color',
];

/**
 * Rango de la carta alta de la mejor escalera dentro de una máscara de rangos, o -1.
 * El as también cuenta como carta baja (A-2-3-4-5, "la rueda", vale como escalera al 5).
 */
export function straightHigh(mask: number): number {
  const m = (mask << 1) | ((mask >> 12) & 1);
  for (let hi = 13; hi >= 4; hi--) {
    if (((m >> (hi - 4)) & 31) === 31) return hi - 1;
  }
  return -1;
}

function pack(cat: HandCategory, ks: readonly number[]): number {
  let v = 0;
  for (let i = 0; i < 5; i++) v = v * 13 + (ks[i] ?? 0);
  return cat * B5 + v;
}

/** Rango más alto presente en los conteos, sin contar los excluidos. */
function highestExcept(rc: readonly number[], ...skip: number[]): number {
  for (let r = 12; r >= 0; r--) if ((rc[r] ?? 0) > 0 && !skip.includes(r)) return r;
  return -1;
}

export function evaluate(cards: readonly Card[]): number {
  if (cards.length < 1 || cards.length > 7) {
    throw new Error(`Se evalúan de 1 a 7 cartas (llegaron ${cards.length})`);
  }
  const rc = new Array<number>(13).fill(0);
  const sm = [0, 0, 0, 0];
  const sc = [0, 0, 0, 0];
  let all = 0;
  for (const c of cards) {
    const r = rankOf(c);
    const s = suitOf(c);
    rc[r]!++;
    sm[s]! |= 1 << r;
    sc[s]!++;
    all |= 1 << r;
  }

  const fs = sc.findIndex((n) => n >= 5);
  if (fs >= 0) {
    const sf = straightHigh(sm[fs]!);
    if (sf >= 0) return pack(HandCategory.StraightFlush, [sf]);
  }

  const quads: number[] = [];
  const trips: number[] = [];
  const pairs: number[] = [];
  const singles: number[] = [];
  for (let r = 12; r >= 0; r--) {
    const n = rc[r]!;
    if (n === 4) quads.push(r);
    else if (n === 3) trips.push(r);
    else if (n === 2) pairs.push(r);
    else if (n === 1) singles.push(r);
  }

  const [q0] = quads;
  if (q0 !== undefined) return pack(HandCategory.Quads, [q0, highestExcept(rc, q0)]);

  const [t0, t1] = trips;
  const [p0, p1] = pairs;
  if (t0 !== undefined && (t1 !== undefined || p0 !== undefined)) {
    // Con dos tríos, el segundo cuenta como pareja del full.
    const pair = Math.max(t1 ?? -1, p0 ?? -1);
    return pack(HandCategory.FullHouse, [t0, pair]);
  }

  if (fs >= 0) {
    const fk: number[] = [];
    for (let r = 12; r >= 0 && fk.length < 5; r--) if (sm[fs]! & (1 << r)) fk.push(r);
    return pack(HandCategory.Flush, fk);
  }

  const st = straightHigh(all);
  if (st >= 0) return pack(HandCategory.Straight, [st]);

  if (t0 !== undefined) return pack(HandCategory.Trips, [t0, ...singles.slice(0, 2)]);
  if (p0 !== undefined && p1 !== undefined) {
    return pack(HandCategory.TwoPair, [p0, p1, highestExcept(rc, p0, p1)]);
  }
  if (p0 !== undefined) return pack(HandCategory.Pair, [p0, ...singles.slice(0, 3)]);
  return pack(HandCategory.HighCard, singles.slice(0, 5));
}

export function category(score: number): HandCategory {
  return Math.floor(score / B5) as HandCategory;
}

const RANK_PLURAL = [
  'doses',
  'treses',
  'cuatros',
  'cincos',
  'seises',
  'sietes',
  'ochos',
  'nueves',
  'dieces',
  'jotas',
  'damas',
  'reyes',
  'ases',
];
const RANK_ONE = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

/** Nombre de la mano en español: "Full house, reyes con doses". */
export function handName(score: number): string {
  const cat = category(score);
  let v = score % B5;
  const ks: number[] = [];
  for (let i = 0; i < 5; i++) {
    ks.unshift(v % 13);
    v = Math.floor(v / 13);
  }
  const plural = (i: number) => RANK_PLURAL[ks[i]!]!;
  const one = (i: number) => RANK_ONE[ks[i]!]!;
  switch (cat) {
    case HandCategory.HighCard:
      return `Carta alta ${one(0)}`;
    case HandCategory.Pair:
      return `Pareja de ${plural(0)}`;
    case HandCategory.TwoPair:
      return `Doble pareja, ${plural(0)} y ${plural(1)}`;
    case HandCategory.Trips:
      return `Trío de ${plural(0)}`;
    case HandCategory.Straight:
      return `Escalera al ${one(0)}`;
    case HandCategory.Flush:
      return `Color al ${one(0)}`;
    case HandCategory.FullHouse:
      return `Full house, ${plural(0)} con ${plural(1)}`;
    case HandCategory.Quads:
      return `Póker de ${plural(0)}`;
    case HandCategory.StraightFlush:
      return ks[0] === 12 ? 'Escalera real' : `Escalera de color al ${one(0)}`;
  }
}
