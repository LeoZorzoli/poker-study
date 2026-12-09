/**
 * Backup JSON del progreso del entrenador:
 *   { app: "poker-study", kind: "progress", v: 2, exportedAt, stats: { ans, hands } }
 *
 * v2 (hito 2.6) agrega a cada respuesta la opción elegida y el índice de la decisión. Se
 * siguen leyendo los backups v1, con respuestas de 7 campos.
 *
 * Al importar se valida cada respuesta: un registro roto se descarta en vez de
 * romper las estadísticas. No se aceptan backups del prototipo: sus ids apuntan
 * a otra base de manos, así que "Repetir" abriría manos distintas.
 */
import { ALL_POSITIONS, type Position, TABLE_SIZES, type TableSize } from '../../engine';
import type { AnswerRecord, HandRecord, ProgressStats } from '../trainer/progress';
import type { Option } from '../trainer/types';

const OPTIONS: readonly Option[] = ['fold', 'call', 'raise', '3bet', 'check', 'bet'];

export interface ProgressBackup {
  app: 'poker-study';
  kind: 'progress';
  v: 2;
  exportedAt: string;
  stats: ProgressStats;
}

export function toProgressBackup(stats: ProgressStats, now = new Date()): ProgressBackup {
  return { app: 'poker-study', kind: 'progress', v: 2, exportedAt: now.toISOString(), stats };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function isAnswer(v: unknown): v is AnswerRecord {
  if (!Array.isArray(v) || (v.length !== 7 && v.length !== 9)) return false;
  const [id, street, table, pos, grade, spot, ts, choice, node] = v as unknown[];
  if (v.length === 9 && !(OPTIONS.includes(choice as Option) && isInt(node) && node >= 0))
    return false;
  return (
    isInt(id) &&
    id > 0 &&
    isInt(street) &&
    street >= 0 &&
    street <= 3 &&
    TABLE_SIZES.includes(table as TableSize) &&
    ALL_POSITIONS.includes(pos as Position) &&
    (grade === 0 || grade === 1 || grade === 2) &&
    (spot === 'rfi' || spot === 'vso') &&
    isInt(ts) &&
    ts > 0
  );
}

function isHandRecord(v: unknown): v is HandRecord {
  return (
    isObj(v) &&
    isInt(v['c']) &&
    isInt(v['t']) &&
    v['c'] >= 0 &&
    v['t'] > 0 &&
    v['c'] <= v['t'] &&
    isInt(v['ts'])
  );
}

/** Lee un backup de progreso. Tira un Error con un mensaje para mostrar. */
export function parseProgressBackup(text: string): ProgressStats {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
  if (!isObj(data) || data['app'] !== 'poker-study' || data['kind'] !== 'progress') {
    if (isObj(data) && data['kind'] === 'bankroll')
      throw new Error('Ese es un backup de la banca: importalo desde la pestaña Banca.');
    throw new Error('El archivo no es un backup de progreso de Poker Study.');
  }
  if (typeof data['v'] === 'number' && data['v'] > 2)
    throw new Error('El backup es de una versión más nueva de la app. Actualizá la página.');
  const stats = data['stats'];
  if (!isObj(stats) || !Array.isArray(stats['ans']) || !isObj(stats['hands']))
    throw new Error('El backup de progreso está incompleto.');

  const ans = stats['ans'].filter(isAnswer).sort((a, b) => a[6] - b[6]);
  const hands: Record<number, HandRecord> = {};
  for (const [id, rec] of Object.entries(stats['hands']))
    if (/^\d+$/.test(id) && isHandRecord(rec))
      hands[Number(id)] = { c: rec.c, t: rec.t, ts: rec.ts };
  return { ans, hands };
}
