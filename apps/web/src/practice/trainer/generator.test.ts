import { describe, expect, it } from 'vitest';
import {
  POSITIONS,
  defenseAction,
  handCode,
  openerTier,
  parseCard,
  RFI_MAP,
  shouldOpen,
} from '../../engine';
import { generateHands, generationStats } from './generator';
import type { Hand } from './types';

const HANDS = generateHands(300, 20261207);

/** Hash FNV-1a de 32 bits: alcanza para detectar cualquier cambio en la salida. */
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

describe('generateHands', () => {
  it('es determinístico: misma semilla, mismas manos; otra semilla, otras', () => {
    expect(JSON.stringify(generateHands(50, 20261207))).toBe(JSON.stringify(HANDS.slice(0, 50)));
    expect(JSON.stringify(generateHands(50, 1))).not.toBe(JSON.stringify(HANDS.slice(0, 50)));
  });

  it('no cambia sin querer (huella de las primeras 300 manos)', () => {
    // Si cambiás el generador a propósito, actualizá la huella y explicá el cambio en el PR.
    expect(fnv1a(JSON.stringify(HANDS))).toBe('a477053');
  });

  it('ids correlativos y mesas rotando 6 → 8 → 9', () => {
    HANDS.forEach((h, i) => {
      expect(h.id).toBe(i + 1);
      expect(h.n).toBe([6, 8, 9][i % 3]);
    });
  });

  it('mezcla folds preflop y manos que llegan al postflop', () => {
    const s = generationStats(HANDS);
    expect(s.preflopFolds / HANDS.length).toBeGreaterThan(0.1);
    expect(s.preflopFolds / HANDS.length).toBeLessThan(0.3);
    expect(s.byTable).toEqual({ 6: 100, 8: 100, 9: 100 });
  });
});

describe('cada mano generada', () => {
  const each = (fn: (h: Hand) => void) => HANDS.forEach((h) => fn(h));

  it('usa posiciones de su mesa', () => {
    each((h) => {
      const P = POSITIONS[h.n];
      expect(P).toContain(h.hp);
      if (h.vp) expect(P).toContain(h.vp);
      if (h.op) expect(P).toContain(h.op);
    });
  });

  it('no repite cartas', () => {
    each((h) => {
      const all = [...h.hc, ...(h.vc ?? []), ...(h.b ?? [])];
      expect(new Set(all).size).toBe(all.length);
    });
  });

  it('la mejor jugada es aceptable y es una opción', () => {
    each((h) => {
      for (const n of h.nodes) {
        expect(n.ok).toContain(n.best);
        for (const o of n.ok) expect(n.opts).toContain(o);
        expect(n.why.length).toBeGreaterThan(20);
      }
    });
  });

  it('la decisión preflop coincide con las tablas del motor', () => {
    each((h) => {
      const [first] = h.nodes;
      const code = handCode(parseCard(h.hc[0]), parseCard(h.hc[1]));
      if (h.t === 'rfi') {
        expect(first!.best).toBe(shouldOpen(code, h.n, h.hp) ? 'raise' : 'fold');
      } else {
        const tier = openerTier(RFI_MAP[h.n][h.op!]!);
        expect(first!.best).toBe(defenseAction(code, h.hp, tier));
      }
    });
  });

  it('las decisiones postflop traen equidad entre 0 y 1', () => {
    each((h) => {
      for (const n of h.nodes.slice(1)) {
        expect(n.eq).toBeGreaterThanOrEqual(0);
        expect(n.eq).toBeLessThanOrEqual(1);
      }
    });
  });

  it('el showdown nombra las dos manos', () => {
    each((h) => {
      if (h.end.how === 'showdown') {
        expect(h.end.hn).toBeTruthy();
        expect(h.end.vn).toBeTruthy();
      }
    });
  });
});
