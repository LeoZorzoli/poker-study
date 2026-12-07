import { describe, expect, it } from 'vitest';
import { type Card, parseCards } from './cards';
import { Strength, draws, strengthClass } from './strength';

const hole = (s: string) => parseCards(s) as [Card, Card];
const sc = (h: string, b: string) => strengthClass(hole(h), parseCards(b));
const dr = (h: string, b: string) => draws(hole(h), parseCards(b));

describe('strengthClass', () => {
  it('aire', () => {
    expect(sc('As Kd', '9h 7c 2s')).toBe(Strength.Air);
  });

  it('top pair y overpair', () => {
    expect(sc('As Kd', 'Kh 7c 2s')).toBe(Strength.TopPair);
    expect(sc('Qs Qd', 'Jh 7c 2s')).toBe(Strength.TopPair);
  });

  it('pareja débil: segunda pareja y underpair', () => {
    expect(sc('As 7d', 'Kh 7c 2s')).toBe(Strength.WeakPair);
    expect(sc('5s 5d', 'Jh 7c 2s')).toBe(Strength.WeakPair);
  });

  it('una pareja que está toda en el board es aire', () => {
    expect(sc('As Kd', '9h 9c 2s')).toBe(Strength.Air);
  });

  it('doble pareja y set con cartas propias', () => {
    expect(sc('Ks 7d', 'Kh 7c 2s')).toBe(Strength.TwoPairPlus);
    expect(sc('7s 7d', 'Kh 7c 2s')).toBe(Strength.TwoPairPlus);
  });

  it('trío en el board sin cartas propias es aire', () => {
    expect(sc('As Kd', '7h 7c 7s')).toBe(Strength.Air);
  });

  it('board pareado: vale la pareja propia', () => {
    expect(sc('Ks Qd', 'Kh 7c 7s')).toBe(Strength.TopPair);
    expect(sc('As 2d', 'Kh 7c 7s 2s')).toBe(Strength.WeakPair);
    expect(sc('As Ad', 'Kh 7c 7s')).toBe(Strength.TopPair);
  });

  it('escalera y color con cartas propias son monstruos; si están en el board, no', () => {
    expect(sc('8s 9d', 'Th Jc Qs')).toBe(Strength.Monster);
    expect(sc('As 2s', 'Ks 7s 4s')).toBe(Strength.Monster);
    expect(sc('2c 3d', '9h Tc Js Qd Kh')).toBe(Strength.Air);
  });
});

describe('draws', () => {
  it('proyecto de color con carta propia', () => {
    expect(dr('As 2s', 'Ks 7s 4d')).toMatchObject({ flush: true, outs: 9 });
  });

  it('cuatro del mismo palo en el board sin carta propia no es proyecto', () => {
    expect(dr('Ad 2c', 'Ks 7s 4s 9s').flush).toBe(false);
  });

  it('proyecto abierto de escalera', () => {
    expect(dr('8s 9d', 'Th Jc 2s')).toMatchObject({ oesd: true, gut: false, outs: 8 });
  });

  it('gutshot', () => {
    expect(dr('8s 9d', 'Jh Qc 2s')).toMatchObject({ oesd: false, gut: true, outs: 4 });
  });

  it('combo draw descuenta los outs repetidos', () => {
    expect(dr('8s 9s', 'Ts Jc 2s')).toMatchObject({ flush: true, oesd: true, outs: 15 });
  });

  it('en el river no hay proyectos', () => {
    expect(dr('8s 9s', 'Ts Jc 2s 3d 4h')).toEqual({
      flush: false,
      oesd: false,
      gut: false,
      outs: 0,
    });
  });
});
