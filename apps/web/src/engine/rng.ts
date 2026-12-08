/**
 * Generador pseudoaleatorio con semilla (mulberry32).
 * Con la misma semilla da la misma secuencia: los generadores de manos y los tests son reproducibles.
 */
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Entero uniforme en [0, n). */
export const randInt = (rng: Rng, n: number): number => Math.floor(rng() * n);
