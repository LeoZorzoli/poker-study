/**
 * Rango estimado del rival: con qué manos llega a cada punto de la mano, según lo que hizo.
 *
 * - **Antes del flop** se parte de las tablas del entrenador según su línea: si abrió, su rango
 *   de apertura; si pagó una apertura, su rango de defensa; si resubió, su rango de 3-bet…
 * - **Después del flop** cada acción cambia el peso de cada combo (`narrowRange`): si apuesta,
 *   pesan más sus manos fuertes y sus proyectos; si pasa, pesan menos.
 *
 * Es una estimación para jugadores de límites bajos, no una lectura exacta: un rival concreto
 * puede jugar más suelto o más agresivo. Por eso el coach la usa como punto de partida.
 */
import type { Card } from './cards';
import type { WeightedCombo } from './equity';
import type { Position, TableSize } from './positions';
import { CALL_3BET, DEFENSE, RFI, RFI_MAP, type OpenerTier, openerTier, rangeOf } from './preflop';
import { type Range, allHandCodes, rangeCombos, rangePct } from './ranges';
import { draws, strengthClass } from './strength';

/** Proyecto fuerte: color u open-ended (los gutshots no cuentan). */
export function isDraw(hole: readonly [Card, Card], board: readonly Card[]): boolean {
  const d = draws(hole, board);
  return d.flush || d.oesd;
}

/**
 * Estrecha el rango del rival según lo que hizo: si apuesta, pesan más sus manos fuertes;
 * si pasa, pesan menos. Los combos que chocan con el board quedan en 0.
 */
export function narrowRange(
  range: WeightedCombo[],
  board: readonly Card[],
  action: 'bet' | 'call' | 'check',
): void {
  for (const r of range) {
    if (r.weight <= 0) continue;
    if (board.some((c) => r.cards[0] === c || r.cards[1] === c)) {
      r.weight = 0;
      continue;
    }
    const cls = strengthClass(r.cards, board);
    const dr = isDraw(r.cards, board);
    const f =
      action === 'bet'
        ? cls >= 3
          ? 1
          : cls === 2
            ? 0.9
            : dr
              ? 0.8
              : cls === 1
                ? 0.5
                : 0.25
        : action === 'call'
          ? cls >= 2
            ? 1
            : dr
              ? 0.8
              : cls === 1
                ? 0.7
                : 0.1
          : cls >= 3
            ? 0.4
            : cls === 2
              ? 0.7
              : 1;
    r.weight *= f;
  }
}

// ---------------------------------------------------------------------------------------------
// Antes del flop

/** Qué hizo el rival antes del flop. */
export type PreflopLine =
  /** Fue el primero en subir. */
  | { kind: 'open'; pos: Position }
  /** Entró pagando la ciega, sin subida antes. */
  | { kind: 'limp'; pos: Position }
  /** Pagó la apertura de `opener`. */
  | { kind: 'call-open'; pos: Position; opener: Position }
  /** Resubió la apertura de `opener`. */
  | { kind: '3bet'; pos: Position; opener: Position }
  /** Abrió, le resubieron y pagó. */
  | { kind: 'call-3bet'; pos: Position }
  /** 4-bet o más, o pagó un 4-bet. */
  | { kind: '4bet'; pos: Position }
  /** Pasó en la BB sin subidas (bote limpeado). */
  | { kind: 'check'; pos: Position };

/** Con qué entra un jugador que paga la ciega sin subir: ancho, sin las manos que subirían. */
export const LIMP_RANGE =
  '22-TT, A2s-AJs, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, A2o-AJo, K7o+, Q8o+, J8o+, T8o+, 98o';
/** 4-bet o pagar un 4-bet en límites bajos: casi siempre lo más alto. */
export const FOURBET_RANGE = 'QQ+, AKs, AKo';

const tierOf = (size: TableSize, opener: Position): OpenerTier => {
  const key = RFI_MAP[size][opener];
  return key ? openerTier(key) : 'late';
};

/** Notación del rango estimado para esa línea. */
export function preflopNotation(line: PreflopLine, size: TableSize): string {
  switch (line.kind) {
    case 'open': {
      const key = RFI_MAP[size][line.pos];
      // La BB no tiene rango de apertura: si sube, es contra limpers; se usa uno amplio.
      return RFI[key ?? 'BTN'];
    }
    case 'limp':
      return LIMP_RANGE;
    case 'call-open': {
      const d = DEFENSE[tierOf(size, line.opener)];
      return line.pos === 'BB' ? `${d.call}, ${d.bbCall}` : d.call;
    }
    case '3bet':
      return DEFENSE[tierOf(size, line.opener)].threeBet;
    case 'call-3bet':
      return CALL_3BET;
    case '4bet':
      return FOURBET_RANGE;
    case 'check':
      return '';
  }
}

/** Rango estimado (códigos de mano). En `check` son todas las manos. */
export function preflopRange(line: PreflopLine, size: TableSize): Range {
  return line.kind === 'check' ? new Set(allHandCodes()) : rangeOf(preflopNotation(line, size));
}

/** Combos del rango, sin las cartas que ya se ven, todos con peso 1. */
export function rangeWeights(range: Range, dead: readonly Card[] = []): WeightedCombo[] {
  return rangeCombos(range, dead).map((cards) => ({ cards, weight: 1 }));
}

/** "Abrió desde CO (~27 % de las manos)". */
export function describeLine(line: PreflopLine, size: TableSize): string {
  const pct = `~${Math.round(rangePct(preflopRange(line, size)))} % de las manos`;
  switch (line.kind) {
    case 'open':
      return `abrió desde ${line.pos} (${pct})`;
    case 'limp':
      return `entró pagando la ciega desde ${line.pos} (${pct})`;
    case 'call-open':
      return `pagó la apertura de ${line.opener} desde ${line.pos} (${pct})`;
    case '3bet':
      return `resubió la apertura de ${line.opener} desde ${line.pos} (${pct})`;
    case 'call-3bet':
      return `abrió desde ${line.pos} y pagó el 3-bet (${pct})`;
    case '4bet':
      return `jugó un 4-bet desde ${line.pos} (${pct})`;
    case 'check':
      return `pasó en la BB sin subidas (cualquier mano)`;
  }
}
