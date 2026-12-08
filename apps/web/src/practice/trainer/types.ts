/**
 * Formato de la base de manos del entrenador.
 *
 * Es compacto a propósito (claves de 1–4 letras): la base de 3000 manos pesa ~4 MB en JSON
 * y se descarga entera al abrir el entrenador.
 */
import type { Position, TableSize } from '../../engine';
import type { PlayerAction } from '../../ui/actions';

/** 0 preflop · 1 flop · 2 turn · 3 river */
export type Street = 0 | 1 | 2 | 3;

/** Acciones en el historial: ciega, fold, check, call, bet, raise. */
export type Act = 'post' | 'f' | 'x' | 'c' | 'b' | 'r';

/** `[posición, acción]` o `[posición, acción, apuesta total en la calle]`. */
export type ActionEvent = [Position, Act] | [Position, Act, number];
/** Se reparten cartas comunitarias: 1 flop, 2 turn, 3 river. */
export type DealEvent = ['', 'deal', 1 | 2 | 3];
export type HandEvent = ActionEvent | DealEvent;

/** Opciones que puede elegir Hero en una decisión. */
export type Option = PlayerAction;

/** Situación preflop: rfi = le foldean hasta Hero · vso = Hero enfrenta una apertura. */
export type SpotType = 'rfi' | 'vso';

export interface DecisionNode {
  /** Calle de la decisión. */
  s: Street;
  /** Eventos que pasan antes de que le toque a Hero. */
  log: HandEvent[];
  /** Bote total (incluidas las apuestas de la calle) al momento de decidir. */
  pot: number;
  opts: Option[];
  /** La mejor jugada. */
  best: Option;
  /** Jugadas aceptables (incluye la mejor). */
  ok: Option[];
  /** Explicación en español. */
  why: string;
  /** La jugada recomendada, como evento: con ella sigue la mano. */
  hero: ActionEvent;
  t?: SpotType;
  op?: Position;
  /** Equidad estimada de Hero contra el rango del rival (postflop). */
  eq?: number;
  /** Equidad necesaria por pot odds, si Hero enfrenta una apuesta. */
  req?: number;
}

export type EndHow = 'fold' | 'hfold' | 'vfold' | 'showdown';

export interface HandEnd {
  /** fold = Hero foldea preflop · hfold = Hero foldea postflop · vfold = foldea el rival · showdown */
  how: EndHow;
  /** Ganador: h = Hero · v = villano · s = bote dividido */
  w: 'h' | 'v' | 's';
  /** Resultado neto de Hero en bb. */
  net: number;
  hn?: string;
  vn?: string;
  pot: number;
}

export interface Hand {
  id: number;
  n: TableSize;
  t: SpotType;
  /** Posición de Hero. */
  hp: Position;
  /** Cartas de Hero, por ejemplo ['Ah', 'Kd']. */
  hc: [string, string];
  nodes: DecisionNode[];
  /** Eventos después de la última decisión de Hero. */
  tail: HandEvent[];
  end: HandEnd;
  /** Quién abrió (en spots vso). */
  op?: Position;
  /** Posición del villano que sigue en la mano. */
  vp?: Position;
  vc?: [string, string];
  /** Board completo (las 5 cartas, aunque la mano termine antes). */
  b?: string[];
}
