/**
 * Modelo del visor de rangos: qué acción corresponde a cada mano según la mesa, el modo
 * (abrir o defender), la posición de Hero y quién abrió. Sin DOM.
 */
import {
  POSITIONS,
  RANKS,
  RFI,
  RFI_MAP,
  TOTAL_COMBOS,
  type HandCode,
  type Position,
  type Rng,
  type TableSize,
  cardStr,
  combosOf,
  defenseAction,
  handCode,
  openerTier,
  randInt,
  rangeOf,
} from '../../engine';
import type { PlayerAction } from '../../ui/actions';

export type RangeMode = 'rfi' | 'def';

export interface RangeView {
  size: TableSize;
  mode: RangeMode;
  /** Posición de Hero. */
  pos: Position;
  /** Quién abrió (solo en modo defensa). */
  op: Position | null;
}

/** Acción de una celda: abrir, resubir, pagar o tirar. */
export type CellAction = Extract<PlayerAction, 'raise' | '3bet' | 'call' | 'fold'>;

const GRID = RANKS.split('').reverse(); // A, K, Q, … 2

/**
 * Código de la celda (fila i, columna j) de la grilla 13×13:
 * diagonal = parejas, arriba a la derecha = suited, abajo a la izquierda = offsuit.
 */
export function gridCode(i: number, j: number): HandCode {
  const a = GRID[i]!;
  const b = GRID[j]!;
  if (i === j) return a + b;
  return i < j ? `${a}${b}s` : `${b}${a}o`;
}

/** Desde dónde puede actuar Hero: en apertura todos menos el BB; en defensa todos menos UTG. */
export function heroPositions(size: TableSize, mode: RangeMode): Position[] {
  const P = POSITIONS[size];
  return mode === 'rfi' ? P.filter((p) => p !== 'BB') : P.slice(1);
}

/** Quiénes pueden haber abierto antes de Hero (el BB nunca abre). */
export function openerPositions(size: TableSize, hero: Position): Position[] {
  const P = POSITIONS[size];
  return P.slice(0, P.indexOf(hero)).filter((p) => p !== 'BB');
}

/**
 * Corrige una vista inválida después de cambiar mesa o modo. Por ejemplo, UTG+2 no existe
 * en 6-max, y en defensa UTG no tiene a nadie antes.
 */
export function normalize(v: RangeView): RangeView {
  const hps = heroPositions(v.size, v.mode);
  const pos = hps.includes(v.pos) ? v.pos : v.mode === 'rfi' ? hps[0]! : 'BB';
  if (v.mode === 'rfi') return { ...v, pos, op: null };
  const ops = openerPositions(v.size, pos);
  const op = v.op && ops.includes(v.op) ? v.op : ops[ops.length - 1]!;
  return { ...v, pos, op };
}

export function cellAction(v: RangeView, code: HandCode): CellAction {
  if (v.mode === 'rfi') {
    const key = RFI_MAP[v.size][v.pos];
    return key && rangeOf(RFI[key]).has(code) ? 'raise' : 'fold';
  }
  const key = RFI_MAP[v.size][v.op!]!;
  return defenseAction(code, v.pos, openerTier(key));
}

export interface Cell {
  code: HandCode;
  action: CellAction;
}

/** Las 169 celdas en orden de lectura (fila por fila). */
export function grid(v: RangeView): Cell[] {
  const cells: Cell[] = [];
  for (let i = 0; i < 13; i++)
    for (let j = 0; j < 13; j++) {
      const code = gridCode(i, j);
      cells.push({ code, action: cellAction(v, code) });
    }
  return cells;
}

export interface ActionShare {
  combos: number;
  /** Porcentaje de las 1326 combinaciones, con un decimal. */
  pct: number;
}

/** Combos y porcentaje de cada acción en la grilla. */
export function actionShares(cells: readonly Cell[]): Record<CellAction, ActionShare> {
  const combos: Record<CellAction, number> = { raise: 0, '3bet': 0, call: 0, fold: 0 };
  for (const c of cells) combos[c.action] += combosOf(c.code);
  const share = (n: number) => ({ combos: n, pct: Math.round((n / TOTAL_COMBOS) * 1000) / 10 });
  return {
    raise: share(combos.raise),
    '3bet': share(combos['3bet']),
    call: share(combos.call),
    fold: share(combos.fold),
  };
}

export interface QuizSpot {
  size: TableSize;
  mode: RangeMode;
  pos: Position;
  op: Position | null;
  cards: [string, string];
  code: HandCode;
  /** Botones que se ofrecen. La SB contra una apertura no tiene "call". */
  options: CellAction[];
  answer: CellAction;
}

/** Sortea una mano y una posición para el quiz, en la mesa y el modo elegidos. */
export function newQuizSpot(size: TableSize, mode: RangeMode, rng: Rng = Math.random): QuizSpot {
  const hps = heroPositions(size, mode);
  const pos = hps[randInt(rng, hps.length)]!;
  let op: Position | null = null;
  if (mode === 'def') {
    const ops = openerPositions(size, pos);
    op = ops[randInt(rng, ops.length)]!;
  }
  const a = randInt(rng, 52);
  let b: number;
  do b = randInt(rng, 52);
  while (b === a);
  const code = handCode(a, b);
  const options: CellAction[] =
    mode === 'rfi' ? ['fold', 'raise'] : pos === 'SB' ? ['fold', '3bet'] : ['fold', 'call', '3bet'];
  return {
    size,
    mode,
    pos,
    op,
    cards: [cardStr(a), cardStr(b)],
    code,
    options,
    answer: cellAction({ size, mode, pos, op }, code),
  };
}
