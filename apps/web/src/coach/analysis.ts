/**
 * Análisis de una mano real, decisión por decisión: lo que calcula el motor para que después
 * el coach (la IA, en la sección 3) explique qué estuvo bien o mal y cómo jugarla.
 *
 * La mano se reproduce acción por acción. En cada decisión de Hero se calcula:
 * - el bote, lo que había que pagar, las pot odds, el tamaño de la apuesta y el SPR;
 * - la posición respecto del rival y cuántos quedan en la mano;
 * - la mano de Hero en ese board, sus proyectos y la textura del board;
 * - el rango estimado del rival (según su línea, `engine/villain.ts`) y la equidad de Hero
 *   contra ese rango. Nunca contra sus cartas reales: se juzga la decisión, no el resultado.
 *
 * Con esos hechos, el motor da un veredicto (bien, dudosa o error) y un patrón cuando la
 * decisión es clara. Los umbrales son conservadores: el rango del rival es una estimación.
 *
 * Todo puro: sin DOM. Devuelve datos (se pueden pasar como JSON a una tool del coach).
 */
import {
  ALL_POSITIONS,
  CALL_3BET,
  RFI_MAP,
  type Card,
  type Position,
  type PreflopLine,
  type TableSize,
  type WeightedCombo,
  Strength,
  boardTexture,
  cardStr,
  defenseAction,
  describeLine,
  draws,
  equityVsRange,
  evaluate,
  handCode,
  handName,
  narrowRange,
  openerTier,
  preflopRange,
  rangeOf,
  rangeWeights,
  shouldOpen,
  strengthClass,
} from '../engine';
import { playerLabel } from './anonymize';
import { heroNetBb } from './results';
import type { HandStreet, ParsedHand } from './types';

export type HeroAction = 'fold' | 'check' | 'call' | 'bet' | 'raise';
export type Verdict = 'good' | 'doubtful' | 'mistake';

/** Patrones de decisión: con ellos se agrupan las manos importantes. */
export type PatternId =
  // Antes del flop, contra los rangos del entrenador
  | 'pf-loose'
  | 'pf-limp'
  | 'pf-tight'
  | 'pf-flat'
  | 'pf-3bet'
  // Ante una apuesta
  | 'call-no-odds'
  | 'fold-with-odds'
  | 'raise-light'
  | 'good-call'
  | 'good-fold'
  | 'value-raise'
  // Sin apuesta delante
  | 'value-bet'
  | 'semi-bluff'
  | 'bet-weak'
  | 'check-strong';

export interface VillainFacts {
  /** `Villano-CO #12`. */
  name: string;
  position: Position;
  /** "abrió desde CO (~27 % de las manos)". */
  line: string;
}

export interface DecisionFacts {
  street: HandStreet;
  action: HeroAction;
  /** Fichas que puso Hero con esta acción, en bb. */
  amountBb: number;
  /** En una subida, el total apostado en la calle después de subir, en bb. */
  toBb?: number;
  allIn: boolean;
  /** Bote antes de la acción (con las apuestas de la calle), en bb. */
  potBb: number;
  /** Lo que había que pagar para seguir, en bb. */
  toCallBb: number;
  /** Equidad necesaria para pagar (si había que pagar). */
  potOdds: number | null;
  /** Apuesta o subida de Hero en proporción al bote (0.5 = medio bote). */
  betPct: number | null;
  /** Stack efectivo / bote (después del flop). */
  spr: number | null;
  /** Rivales que siguen en la mano. */
  opponents: number;
  /** Después del flop y mano a mano: ¿Hero habla después del rival? */
  inPosition: boolean | null;
  board: string[];
  /** "seco", "proyecto de color, proyectos de escalera"… */
  texture: string | null;
  /** Código de la mano (`AKo`). */
  code: string;
  /** Lo que tiene Hero (`Pair of Kings`), después del flop. */
  made: string | null;
  /** Fuerza relativa al board (0 aire … 4 monstruo), después del flop. */
  strength: Strength | null;
  /** "proyecto de color", "escalera abierta"… */
  draws: string | null;
  /** El rival de referencia: mano a mano, el único que queda. */
  villain: VillainFacts | null;
  /** Equidad de Hero contra el rango estimado del rival (solo mano a mano, después del flop). */
  equity: number | null;
  /** Antes del flop, en los spots que cubren los rangos: qué dicen. */
  expected: 'fold' | 'call' | 'raise' | null;
  verdict: Verdict | null;
  pattern: PatternId | null;
}

export interface HandAnalysis {
  /** `sala:id`. */
  key: string;
  position: Position;
  code: string;
  /** Bote final en bb. */
  potBb: number;
  /** Resultado de Hero en bb. */
  resultBb: number;
  /** Hero puso plata de forma voluntaria (no solo las ciegas). */
  voluntary: boolean;
  decisions: DecisionFacts[];
}

/** Simulaciones por cálculo de equidad: ~2 ms cada uno, error típico ~1,5 %. */
export const EQUITY_ITERATIONS = 800;
/** Márgenes contra el precio: amplios porque el rango del rival es una estimación. */
export const CALL_MARGIN = 0.08;
export const FOLD_MARGIN = 0.1;
export const DOUBT_MARGIN = 0.03;
/** Bonus de equidad por odds implícitas con un proyecto fuerte antes del river. */
export const DRAW_BONUS = 0.04;

const sizeOf = (max: number): TableSize => (max <= 6 ? 6 : max <= 8 ? 8 : 9);
/** Orden de acción después del flop: SB, BB y después de UTG al BTN. */
const postOrder = (p: Position) => (p === 'SB' ? 0 : p === 'BB' ? 1 : 2 + ALL_POSITIONS.indexOf(p));
const BOARD_SIZE = [0, 3, 4, 5] as const;

function drawText(hole: readonly [Card, Card], board: readonly Card[]): string | null {
  const d = draws(hole, board);
  const parts: string[] = [];
  if (d.flush) parts.push('proyecto de color');
  if (d.oesd) parts.push('escalera abierta');
  else if (d.gut) parts.push('gutshot');
  return parts.length ? parts.join(' y ') : null;
}

/** Línea del rival antes del flop, según su última acción voluntaria. */
function lineOf(
  hand: ParsedHand,
  seat: number,
  posOf: (s: number) => Position | undefined,
): PreflopLine | null {
  const pos = posOf(seat);
  if (!pos) return null;
  let raises = 0;
  let opener = -1;
  let line: PreflopLine | null = null;
  for (const a of hand.actions) {
    if (a.street !== 0) break;
    if (a.type === 'raise') {
      raises++;
      if (raises === 1) opener = a.seat;
      if (a.seat === seat)
        line =
          raises === 1
            ? { kind: 'open', pos }
            : raises === 2
              ? { kind: '3bet', pos, opener: posOf(opener) ?? pos }
              : { kind: '4bet', pos };
    } else if (a.seat === seat && a.type === 'call') {
      line =
        raises === 0
          ? { kind: 'limp', pos }
          : raises === 1
            ? { kind: 'call-open', pos, opener: posOf(opener) ?? pos }
            : raises === 2
              ? { kind: 'call-3bet', pos }
              : { kind: '4bet', pos };
    } else if (a.seat === seat && a.type === 'check') {
      line = { kind: 'check', pos };
    }
  }
  return line;
}

function verdictFacing(
  action: HeroAction,
  eq: number,
  req: number,
  draw: boolean,
): [Verdict | null, PatternId | null] {
  const eff = eq + (draw ? DRAW_BONUS : 0);
  if (action === 'call') {
    if (eff < req - CALL_MARGIN) return ['mistake', 'call-no-odds'];
    if (eff < req - DOUBT_MARGIN) return ['doubtful', null];
    return ['good', eff >= req + 0.05 ? 'good-call' : null];
  }
  if (action === 'fold') {
    if (eff > req + FOLD_MARGIN) return ['mistake', 'fold-with-odds'];
    if (eff > req + DOUBT_MARGIN) return ['doubtful', null];
    // Una tirada solo es para destacar si la apuesta era de un tercio del bote o más.
    return ['good', req >= 0.2 && eff < req - 0.05 ? 'good-fold' : null];
  }
  if (action === 'raise') {
    if (eq >= 0.65) return ['good', 'value-raise'];
    if (eq < 0.4 && !draw) return ['mistake', 'raise-light'];
    return draw ? [null, null] : ['doubtful', null];
  }
  return [null, null];
}

function verdictOpen(
  action: HeroAction,
  eq: number,
  draw: boolean,
  opponents: number,
): [Verdict | null, PatternId | null] {
  if (action === 'bet') {
    if (eq >= 0.6) return ['good', 'value-bet'];
    if (draw) return ['good', 'semi-bluff'];
    if (eq < 0.35) return ['doubtful', 'bet-weak'];
    return [null, null];
  }
  if (action === 'check' && eq >= 0.7 && opponents === 1) return ['doubtful', 'check-strong'];
  return [null, null];
}

function verdictPreflop(
  expected: 'fold' | 'call' | 'raise',
  actual: 'fold' | 'call' | 'raise',
  spot: 'rfi' | 'vso' | 'vs3bet',
): [Verdict, PatternId | null] {
  if (spot === 'vs3bet') {
    // Seguir es pagar o 4-bet: los dos cuentan igual.
    const cont = actual !== 'fold';
    if (cont === (expected !== 'fold')) return ['good', null];
    return ['mistake', cont ? 'pf-loose' : 'pf-tight'];
  }
  if (actual === expected) return ['good', spot === 'vso' && actual === 'raise' ? 'pf-3bet' : null];
  if (spot === 'rfi' && actual === 'call') return ['mistake', 'pf-limp'];
  if (expected === 'fold') return ['mistake', 'pf-loose'];
  if (actual === 'fold') return ['mistake', 'pf-tight'];
  if (expected === 'raise' && actual === 'call') return ['mistake', 'pf-flat'];
  return ['doubtful', null];
}

/** Analiza una mano. Devuelve null si no se ven las cartas de Hero. */
export function analyzeHand(hand: ParsedHand): HandAnalysis | null {
  const heroSeat = hand.heroSeat;
  const me = hand.players.find((p) => p.seat === heroSeat);
  const [c1, c2] = me?.cards ?? [];
  if (!me || c1 === undefined || c2 === undefined) return null;
  const hole: [Card, Card] = [c1, c2];
  const code = handCode(c1, c2);
  const size = sizeOf(hand.table.max);
  const bb = hand.stakes.bb;
  const toBb = (c: number) => c / bb;
  const posOf = (s: number) => hand.players.find((p) => p.seat === s)?.position;
  const board = hand.boards[0] ?? [];

  const stack = new Map(hand.players.map((p) => [p.seat, p.stack]));
  const streetBet = new Map<number, number>();
  const active = new Set(hand.players.map((p) => p.seat));
  let pot = 0;
  let street: HandStreet = 0;

  // Antes del flop: lo mismo que mira el detector de leaks (rfi, vso, vs3bet).
  let raises = 0;
  let callers = 0;
  let opener = -1;
  let heroFirst = true;
  let heroOpened = false;
  let voluntary = false;

  // Rangos de los rivales después del flop, armados al llegar al flop.
  const ranges = new Map<number, WeightedCombo[]>();
  const lines = new Map<number, PreflopLine>();

  const decisions: DecisionFacts[] = [];

  for (const a of hand.actions) {
    if (a.street !== street) {
      street = a.street;
      streetBet.clear();
      if (street === 1) {
        const flop = board.slice(0, 3);
        for (const seat of active) {
          if (seat === heroSeat) continue;
          const line = lineOf(hand, seat, posOf);
          if (!line) continue;
          lines.set(seat, line);
          ranges.set(seat, rangeWeights(preflopRange(line, size), [...hole, ...flop]));
        }
      }
    }
    const shown = board.slice(0, BOARD_SIZE[street]);
    const isPost = a.type === 'ante' || a.type === 'dead-blind';
    const isBlind = a.type === 'small-blind' || a.type === 'big-blind';

    if (a.seat === heroSeat && !isPost && !isBlind) {
      const action = a.type as HeroAction;
      const maxBet = Math.max(0, ...streetBet.values());
      const mine = streetBet.get(heroSeat) ?? 0;
      const toCall = Math.min(maxBet - mine, stack.get(heroSeat) ?? 0);
      const opps = [...active].filter((s) => s !== heroSeat);
      const headsUp = opps.length === 1 ? opps[0]! : null;
      const villainP = headsUp === null ? null : hand.players.find((p) => p.seat === headsUp);
      const line = headsUp === null ? undefined : lines.get(headsUp);
      const potOdds = toCall > 0 ? toCall / (pot + toCall) : null;
      const betPct =
        a.type === 'bet'
          ? a.amount / pot
          : a.type === 'raise'
            ? (a.amount - toCall) / (pot + toCall)
            : null;
      const eff = Math.min(
        stack.get(heroSeat) ?? 0,
        Math.max(0, ...opps.map((s) => (stack.get(s) ?? 0) + (streetBet.get(s) ?? 0) - mine)),
      );

      let equity: number | null = null;
      let expected: DecisionFacts['expected'] = null;
      let verdict: Verdict | null = null;
      let pattern: PatternId | null = null;
      let made: string | null = null;
      let strength: Strength | null = null;
      let drawTxt: string | null = null;

      if (street === 0) {
        if (a.type !== 'check') voluntary = true;
        const move =
          a.type === 'fold'
            ? 'fold'
            : a.type === 'call'
              ? 'call'
              : a.type === 'raise'
                ? 'raise'
                : null;
        let spot: 'rfi' | 'vso' | 'vs3bet' | null = null;
        if (move && heroFirst) {
          heroFirst = false;
          if (raises === 0 && callers === 0 && me.position !== 'BB') {
            spot = 'rfi';
            expected = shouldOpen(code, size, me.position) ? 'raise' : 'fold';
            heroOpened = move === 'raise';
          } else if (raises === 1 && callers === 0) {
            const key = RFI_MAP[size][posOf(opener) ?? 'BB'];
            if (key) {
              spot = 'vso';
              const d = defenseAction(code, me.position, openerTier(key));
              expected = d === '3bet' ? 'raise' : d;
            }
          }
        } else if (move && heroOpened && raises === 2) {
          heroOpened = false;
          spot = 'vs3bet';
          expected = rangeOf(CALL_3BET).has(code) ? 'call' : 'fold';
        }
        if (spot && move && expected) [verdict, pattern] = verdictPreflop(expected, move, spot);
      } else {
        voluntary = voluntary || a.type === 'call' || a.type === 'bet' || a.type === 'raise';
        made = handName(evaluate([...hole, ...shown]));
        strength = strengthClass(hole, shown);
        drawTxt = drawText(hole, shown);
        const range = headsUp === null ? undefined : ranges.get(headsUp);
        if (range) {
          equity = equityVsRange(hole, shown, range, { iterations: EQUITY_ITERATIONS });
          const d = draws(hole, shown);
          const draw = street < 3 && (d.flush || d.oesd);
          [verdict, pattern] =
            toCall > 0
              ? verdictFacing(action, equity, potOdds ?? 0, draw)
              : verdictOpen(action, equity, draw, opps.length);
        }
      }

      decisions.push({
        street,
        action,
        amountBb: toBb(a.amount),
        ...(a.type === 'raise' && a.to !== undefined ? { toBb: toBb(a.to) } : {}),
        allIn: Boolean(a.allIn),
        potBb: toBb(pot),
        toCallBb: toBb(toCall),
        potOdds,
        betPct,
        spr: street > 0 && pot > 0 ? eff / pot : null,
        opponents: opps.length,
        inPosition:
          street > 0 && villainP ? postOrder(me.position) > postOrder(villainP.position) : null,
        board: shown.map(cardStr),
        texture: street > 0 ? boardTexture(shown).label : null,
        code,
        made,
        strength,
        draws: drawTxt,
        villain:
          villainP && line
            ? {
                name: playerLabel(villainP),
                position: villainP.position,
                line: describeLine(line, size),
              }
            : null,
        equity,
        expected,
        verdict,
        pattern,
      });
    } else if (a.seat !== heroSeat && street > 0) {
      // Lo que hace el rival después del flop cambia su rango.
      const range = ranges.get(a.seat);
      if (range && a.type !== 'fold') {
        const shownNow = board.slice(0, BOARD_SIZE[street]);
        narrowRange(
          range,
          shownNow,
          a.type === 'call' ? 'call' : a.type === 'check' ? 'check' : 'bet',
        );
      }
    }

    // Aplicar la acción.
    if (street === 0 && !isPost && !isBlind) {
      if (a.type === 'raise') {
        raises++;
        if (raises === 1) opener = a.seat;
      } else if (a.type === 'call' && a.seat !== heroSeat) callers++;
    }
    if (a.type === 'fold') active.delete(a.seat);
    pot += a.amount;
    stack.set(a.seat, (stack.get(a.seat) ?? 0) - a.amount);
    if (!isPost) streetBet.set(a.seat, (streetBet.get(a.seat) ?? 0) + a.amount);
  }

  return {
    key: `${hand.site}:${hand.id}`,
    position: me.position,
    code,
    potBb: toBb(pot - hand.uncalled.reduce((x, u) => x + u.amount, 0)),
    resultBb: heroNetBb(hand),
    voluntary,
    decisions,
  };
}
