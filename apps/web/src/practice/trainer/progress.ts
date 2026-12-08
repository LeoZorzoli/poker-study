/**
 * Progreso del entrenador guardado en localStorage (clave `pk_stats`).
 * La pestaña Progreso (hito 1.5) lee estos mismos datos.
 */
import type { Position, TableSize } from '../../engine';
import type { Grade } from './table';
import type { Hand, Option, SpotType, Street } from './types';

/**
 * [idMano, calle, mesa, posición, nota, tipo, timestamp, elección, decisión] — compacto para
 * guardar miles. La elección y el índice de la decisión en `hand.nodes` se guardan desde el
 * hito 2.6 (el diagnóstico los usa); las respuestas anteriores no los tienen.
 */
export type AnswerRecord = [
  number,
  Street,
  TableSize,
  Position,
  Grade,
  SpotType,
  number,
  Option?,
  number?,
];

export interface HandRecord {
  /** Decisiones correctas (nota ≥ 1) en la última vez que se jugó. */
  c: number;
  /** Decisiones totales. */
  t: number;
  ts: number;
}

export interface ProgressStats {
  ans: AnswerRecord[];
  hands: Record<number, HandRecord>;
}

const KEY = 'pk_stats';
const MAX_ANSWERS = 20_000;

export function loadProgress(storage: Storage = localStorage): ProgressStats {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? 'null') as ProgressStats | null;
    if (v && Array.isArray(v.ans) && typeof v.hands === 'object') return v;
  } catch {
    // Dato corrupto: se empieza de cero.
  }
  return { ans: [], hands: {} };
}

/** Vacía el progreso en el lugar: el entrenador y la pestaña Progreso comparten el mismo objeto. */
export function resetProgress(stats: ProgressStats): void {
  stats.ans.length = 0;
  for (const k of Object.keys(stats.hands)) delete stats.hands[Number(k)];
}

/** Reemplaza el progreso en el lugar con el de `src` (al importar un backup). */
export function replaceProgress(stats: ProgressStats, src: ProgressStats): void {
  resetProgress(stats);
  stats.ans.push(...src.ans);
  Object.assign(stats.hands, src.hands);
}

export function saveProgress(stats: ProgressStats, storage: Storage = localStorage): void {
  storage.setItem(KEY, JSON.stringify(stats));
}

export function recordAnswer(
  stats: ProgressStats,
  hand: Hand,
  node: number,
  choice: Option,
  grade: Grade,
  now = Date.now(),
) {
  const street = hand.nodes[node]?.s ?? 0;
  stats.ans.push([hand.id, street, hand.n, hand.hp, grade, hand.t, now, choice, node]);
  if (stats.ans.length > MAX_ANSWERS) stats.ans = stats.ans.slice(-MAX_ANSWERS);
}

export function recordHand(
  stats: ProgressStats,
  hand: Hand,
  grades: readonly Grade[],
  now = Date.now(),
) {
  stats.hands[hand.id] = { c: grades.filter((g) => g > 0).length, t: grades.length, ts: now };
}

export type Order = 'random' | 'seq' | 'mistakes' | 'new';

export interface HandFilter {
  table: TableSize | 'all';
  type: SpotType | 'all';
  pos: Position | 'all';
  order: Order;
}

/** Manos que cumplen el filtro. "mistakes" = la última vez hubo algún error; "new" = nunca jugadas. */
export function filterHands(hands: readonly Hand[], f: HandFilter, stats: ProgressStats): Hand[] {
  return hands.filter((h) => {
    if (f.table !== 'all' && h.n !== f.table) return false;
    if (f.type !== 'all' && h.t !== f.type) return false;
    if (f.pos !== 'all' && h.hp !== f.pos) return false;
    const rec = stats.hands[h.id];
    if (f.order === 'mistakes' && !(rec && rec.c < rec.t)) return false;
    if (f.order === 'new' && rec) return false;
    return true;
  });
}
