/**
 * Tablas preflop: con qué abrir (RFI) y cómo defender ante una apertura.
 * Son aproximaciones estándar de estudio para cash 100bb, no una solución GTO exacta.
 */
import type { Position, TableSize } from './positions';
import { type HandCode, type Range, parseRange } from './ranges';

/** Rangos de apertura, de más ajustado (EP1) a más amplio (BTN). */
export type RfiKey = 'EP1' | 'EP2' | 'EP3' | 'LJ' | 'HJ' | 'CO' | 'BTN' | 'SB';

export const RFI: Readonly<Record<RfiKey, string>> = {
  EP1: '77+, A9s+, A5s, KTs+, QTs+, JTs, AJo+, KQo',
  EP2: '66+, A8s+, A5s-A4s, KTs+, QTs+, JTs, T9s, AJo+, KQo',
  EP3: '55+, A7s+, A5s-A3s, K9s+, Q9s+, J9s+, T9s, 98s, ATo+, KQo',
  LJ: '44+, A2s+, K9s+, Q9s+, J9s+, T9s, 98s, 87s, ATo+, KJo+',
  HJ: '33+, A2s+, K8s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, ATo+, KJo+, QJo',
  CO: '22+, A2s+, K6s+, Q8s+, J8s+, T8s+, 97s+, 86s+, 76s, 65s, 54s, A8o+, KTo+, QTo+, JTo',
  BTN: '22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 74s+, 64s+, 53s+, 43s, A2o+, K8o+, Q9o+, J9o+, T8o+, 98o, 87o',
  SB: '22+, A2s+, K3s+, Q5s+, J7s+, T7s+, 97s+, 86s+, 75s+, 65s, 54s, A2o+, K9o+, Q9o+, J9o+, T9o, 98o',
};

/**
 * Qué rango de apertura usa cada posición según el tamaño de mesa.
 * El UTG de 6-max abre como el LJ de 9-max: tiene los mismos jugadores detrás.
 * El BB no abre (si todos foldean, gana las ciegas).
 */
export const RFI_MAP: Readonly<Record<TableSize, Partial<Record<Position, RfiKey>>>> = {
  6: { UTG: 'LJ', HJ: 'HJ', CO: 'CO', BTN: 'BTN', SB: 'SB' },
  8: { UTG: 'EP2', 'UTG+1': 'EP3', LJ: 'LJ', HJ: 'HJ', CO: 'CO', BTN: 'BTN', SB: 'SB' },
  9: {
    UTG: 'EP1',
    'UTG+1': 'EP2',
    'UTG+2': 'EP3',
    LJ: 'LJ',
    HJ: 'HJ',
    CO: 'CO',
    BTN: 'BTN',
    SB: 'SB',
  },
};

const cache = new Map<string, Range>();
/** parseRange con cache: las tablas se consultan miles de veces al generar manos. */
export function rangeOf(notation: string): Range {
  let r = cache.get(notation);
  if (!r) {
    r = parseRange(notation);
    cache.set(notation, r);
  }
  return r;
}

/** Rango de apertura de una posición, o undefined si la posición no abre (BB). */
export function rfiRange(size: TableSize, pos: Position): Range | undefined {
  const key = RFI_MAP[size][pos];
  return key ? rangeOf(RFI[key]) : undefined;
}

/** ¿Se abre esta mano desde esta posición si todos foldearon antes? */
export function shouldOpen(code: HandCode, size: TableSize, pos: Position): boolean {
  return rfiRange(size, pos)?.has(code) ?? false;
}

/** Qué tan temprano abrió el rival: cuanto más temprano, más fuerte es su rango. */
export type OpenerTier = 'early' | 'mid' | 'late';

export function openerTier(key: RfiKey): OpenerTier {
  if (key === 'EP1' || key === 'EP2' || key === 'EP3') return 'early';
  if (key === 'BTN' || key === 'SB') return 'late';
  return 'mid';
}

export interface DefenseRanges {
  /** Resubir (3-bet) desde cualquier posición. */
  threeBet: string;
  /** Pagar desde cualquier posición salvo la SB. */
  call: string;
  /** Pagar extra desde el BB, que ya puso 1bb y cierra la acción. */
  bbCall: string;
}

export const DEFENSE: Readonly<Record<OpenerTier, DefenseRanges>> = {
  early: {
    threeBet: 'QQ+, AKs, AKo, A5s',
    call: 'JJ-22, AQs-ATs, KQs, KJs, QJs, JTs, T9s, AQo',
    bbCall: '98s, 87s, 76s, A9s-A6s, KTs, QTs, AJo, KQo',
  },
  mid: {
    threeBet: 'JJ+, AQs+, AKo, A5s-A4s, KQs',
    call: 'TT-22, AJs-ATs, KJs-KTs, QJs, QTs, JTs, T9s, 98s, AQo, AJo, KQo',
    bbCall: 'A9s-A6s, A3s-A2s, K9s, Q9s, J9s, T8s, 97s, 87s, 76s, 65s, ATo, KJo, QJo',
  },
  late: {
    threeBet: 'TT+, AJs+, KQs, AQo+, A5s-A2s, K9s, 76s, 65s',
    call: '99-22, ATs-A6s, KJs-KTs, QTs+, J9s+, T8s+, 97s+, 87s, AJo-ATo, KJo+, QJo',
    bbCall:
      'K8s-K2s, Q9s-Q6s, J8s-J7s, T7s, 96s, 86s-85s, 75s-74s, 64s, 54s-53s, 43s, A9o-A2o, KTo-K8o, QTo-Q9o, JTo-J9o, T9o, 98o, 87o',
  },
};

/** Con qué seguir después de abrir y recibir un 3-bet. */
export const CALL_3BET = '77+, ATs+, KJs+, QJs, JTs, AQo+';

export type DefenseAction = '3bet' | 'call' | 'fold';

/**
 * Acción recomendada ante una apertura.
 * La SB nunca paga: o resube o foldea, porque jugaría fuera de posición contra dos rivales.
 */
export function defenseAction(code: HandCode, heroPos: Position, tier: OpenerTier): DefenseAction {
  const d = DEFENSE[tier];
  if (rangeOf(d.threeBet).has(code)) return '3bet';
  if (heroPos === 'SB') return 'fold';
  if (rangeOf(d.call).has(code)) return 'call';
  if (heroPos === 'BB' && rangeOf(d.bbCall).has(code)) return 'call';
  return 'fold';
}
