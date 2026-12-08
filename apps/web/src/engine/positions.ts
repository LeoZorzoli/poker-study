/** Posiciones de la mesa para 6, 8 y 9 jugadores, en orden de acción preflop. */

export type TableSize = 6 | 8 | 9;
export type Position = 'UTG' | 'UTG+1' | 'UTG+2' | 'LJ' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB';

export const TABLE_SIZES: readonly TableSize[] = [6, 8, 9];

export const POSITIONS: Readonly<Record<TableSize, readonly Position[]>> = {
  6: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  8: ['UTG', 'UTG+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
  9: ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'],
};

export const ALL_POSITIONS: readonly Position[] = POSITIONS[9];

export function isPosition(s: string): s is Position {
  return (ALL_POSITIONS as readonly string[]).includes(s);
}

export const POS_INFO: Readonly<Record<Position, string>> = {
  UTG: 'Under the Gun: primero en hablar preflop. Posición más temprana: rango más ajustado.',
  'UTG+1': 'Segundo en hablar. Posición temprana: todavía hay muchos jugadores detrás.',
  'UTG+2': 'Tercero en hablar (solo en mesas de 9). Posición temprana.',
  LJ: 'Lojack: posición media. Se empieza a abrir un poco más.',
  HJ: 'Hijack: posición media-tardía, dos lugares antes del botón.',
  CO: 'Cutoff: a la derecha del botón. Posición tardía, rango amplio.',
  BTN: 'Botón (dealer): actúa último postflop. La mejor posición, rango más amplio.',
  SB: 'Ciega chica: pone 0.5bb. Actúa primero postflop (fuera de posición).',
  BB: 'Ciega grande: pone 1bb. Cierra la acción preflop y defiende con muchas manos por precio.',
};
