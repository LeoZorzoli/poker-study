import { describe, expect, it } from 'vitest';
import { type Card, parseCards } from './cards';
import { CAT_NAMES, HandCategory, category, evaluate, handName } from './evaluator';

const ev = (s: string) => evaluate(parseCards(s));
const cat = (s: string) => category(ev(s));

describe('evaluate: las 2.598.960 manos de 5 cartas', () => {
  // Conteos conocidos de la combinatoria del poker (la escalera real cuenta como escalera de color).
  const EXPECTED: Record<HandCategory, number> = {
    [HandCategory.HighCard]: 1_302_540,
    [HandCategory.Pair]: 1_098_240,
    [HandCategory.TwoPair]: 123_552,
    [HandCategory.Trips]: 54_912,
    [HandCategory.Straight]: 10_200,
    [HandCategory.Flush]: 5_108,
    [HandCategory.FullHouse]: 3_744,
    [HandCategory.Quads]: 624,
    [HandCategory.StraightFlush]: 40,
  };

  it('da exactamente la cantidad conocida de cada categoría', () => {
    const counts = new Array<number>(9).fill(0);
    const hand: Card[] = [0, 0, 0, 0, 0];
    for (let a = 0; a < 52; a++) {
      hand[0] = a;
      for (let b = a + 1; b < 52; b++) {
        hand[1] = b;
        for (let c = b + 1; c < 52; c++) {
          hand[2] = c;
          for (let d = c + 1; d < 52; d++) {
            hand[3] = d;
            for (let e = d + 1; e < 52; e++) {
              hand[4] = e;
              counts[category(evaluate(hand))]!++;
            }
          }
        }
      }
    }
    expect(counts).toEqual(Object.values(EXPECTED));
  }, 30_000);
});

describe('evaluate: casos puntuales', () => {
  it('reconoce cada categoría', () => {
    expect(cat('As Kd 9h 7c 2s')).toBe(HandCategory.HighCard);
    expect(cat('As Ad 9h 7c 2s')).toBe(HandCategory.Pair);
    expect(cat('As Ad 9h 9c 2s')).toBe(HandCategory.TwoPair);
    expect(cat('As Ad Ah 9c 2s')).toBe(HandCategory.Trips);
    expect(cat('9s Td Jh Qc Ks')).toBe(HandCategory.Straight);
    expect(cat('As Ts 7s 4s 2s')).toBe(HandCategory.Flush);
    expect(cat('As Ad Ah 9c 9s')).toBe(HandCategory.FullHouse);
    expect(cat('As Ad Ah Ac 9s')).toBe(HandCategory.Quads);
    expect(cat('9h Th Jh Qh Kh')).toBe(HandCategory.StraightFlush);
  });

  it('la rueda (A-2-3-4-5) es escalera al 5 y pierde con 2-6', () => {
    expect(handName(ev('As 2d 3h 4c 5s'))).toBe('Escalera al 5');
    expect(ev('2s 3d 4h 5c 6s')).toBeGreaterThan(ev('As 2d 3h 4c 5s'));
  });

  it('no hay escalera "dando la vuelta" (Q-K-A-2-3)', () => {
    expect(cat('Qs Kd Ah 2c 3s')).toBe(HandCategory.HighCard);
  });

  it('usa la mejor combinación de 5 entre 7 cartas', () => {
    // Color en el board y escalera con las propias: gana el color.
    expect(cat('8h 9c Th Jh 2h 3h Qd')).toBe(HandCategory.Flush);
    // Dos tríos: full con el trío más alto y el otro como pareja.
    expect(handName(ev('Ks Kd Kh 2c 2s 2d 7h'))).toBe('Full house, reyes con doses');
    // Trío + dos parejas: la pareja más alta completa el full.
    expect(handName(ev('5s 5d 5h 9c 9s Ad Ah'))).toBe('Full house, cincos con ases');
    // Tres parejas: cuentan las dos más altas y la tercera puede ser kicker.
    expect(ev('Ks Kd Qh Qc 4s 4d 3h')).toBe(ev('Ks Kd Qh Qc 4s 2d 3h'));
  });

  it('desempata por kicker', () => {
    expect(ev('As Ad Kh 7c 2s')).toBeGreaterThan(ev('Ah Ac Qh 7d 2d'));
    expect(ev('As Ad Kh 7c 3s')).toBeGreaterThan(ev('Ah Ac Kd 7d 2d'));
    expect(ev('As Ad Kh 7c 2s')).toBe(ev('Ah Ac Kd 7d 2d'));
    // El quinto kicker no juega si la mano ya tiene 5 cartas mejores.
    expect(ev('As Kd Qh Jc 9s 3d 2h')).toBe(ev('As Kd Qh Jc 9s 4d 2h'));
  });

  it('el color compara las 5 cartas', () => {
    expect(ev('As Ts 7s 4s 3s')).toBeGreaterThan(ev('Ah Th 7h 4h 2h'));
  });

  it('acepta boards parciales (1 a 4 cartas) y rechaza más de 7', () => {
    expect(cat('Ks Kd 7h')).toBe(HandCategory.Pair);
    expect(cat('Ks Kd 7h 7c')).toBe(HandCategory.TwoPair);
    expect(cat('Ks Kd Kh')).toBe(HandCategory.Trips);
    expect(() => evaluate([])).toThrow();
    expect(() => ev('As Ks Qs Js Ts 9s 8s 7s')).toThrow();
  });
});

describe('handName', () => {
  it('nombra cada categoría en español', () => {
    expect(handName(ev('As Kd 9h 7c 2s'))).toBe('Carta alta A');
    expect(handName(ev('Qs Qd 9h 7c 2s'))).toBe('Pareja de damas');
    expect(handName(ev('Js Jd 9h 9c 2s'))).toBe('Doble pareja, jotas y nueves');
    expect(handName(ev('7s 7d 7h Ac 2s'))).toBe('Trío de sietes');
    expect(handName(ev('6s 7d 8h 9c Ts'))).toBe('Escalera al 10');
    expect(handName(ev('Ks Ts 7s 4s 2s'))).toBe('Color al K');
    expect(handName(ev('3s 3d 3h 3c 2s'))).toBe('Póker de treses');
    expect(handName(ev('5h 6h 7h 8h 9h'))).toBe('Escalera de color al 9');
    expect(handName(ev('Ts Js Qs Ks As'))).toBe('Escalera real');
  });

  it('CAT_NAMES tiene un nombre por categoría', () => {
    expect(CAT_NAMES).toHaveLength(9);
  });
});
