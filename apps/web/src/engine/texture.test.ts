import { describe, expect, it } from 'vitest';
import { parseCard } from './cards';
import { boardTexture } from './texture';

const tex = (s: string) => boardTexture(s.split(' ').map(parseCard));

describe('textura del board', () => {
  it('seco: sin color ni escalera posibles ni proyectos', () => {
    expect(tex('Ah 7c 2d')).toMatchObject({ dry: true, label: 'seco' });
    expect(tex('Ks Kd 4c')).toMatchObject({ dry: true, paired: true, label: 'seco, pareado' });
  });

  it('proyectos en el flop', () => {
    expect(tex('9h 7h 2c')).toMatchObject({
      flushDraw: true,
      straightDraw: true,
      dry: false,
      label: 'proyecto de color, proyectos de escalera',
    });
  });

  it('color y escalera ya posibles', () => {
    expect(tex('8s 7s 6s')).toMatchObject({ flush: true, straight: true });
    expect(tex('8s 7s 6s').label).toBe('color posible, escalera posible');
    // Rueda: A-2-3 ya permite A-2-3-4-5.
    expect(tex('Ad 2c 3h').straight).toBe(true);
  });

  it('en el river ya no hay proyectos', () => {
    const r = tex('Kh 9h 4c 2d 7s');
    expect(r.flushDraw).toBe(false);
    expect(r.straightDraw).toBe(false);
    expect(r.label).toBe('seco');
  });
});
