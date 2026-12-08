/**
 * Estadísticas del entrenador a partir de lo que guarda `trainer/progress.ts`:
 * cada respuesta (`AnswerRecord`) y la última vez que se jugó cada mano.
 * Todo puro: sin DOM ni storage.
 */
import { ALL_POSITIONS, TABLE_SIZES } from '../../engine';
import type { AnswerRecord, HandRecord, ProgressStats } from '../trainer/progress';
import { STREETS } from '../trainer/table';
import type { Hand, SpotType, Street } from '../trainer/types';

/** Aciertos sobre total. "ok" = la mejor jugada o una aceptable (nota ≥ 1). */
export interface Tally {
  ok: number;
  best: number;
  total: number;
}

export interface Group extends Tally {
  key: string;
  label: string;
}

const tally = (): Tally => ({ ok: 0, best: 0, total: 0 });
function add(t: Tally, a: AnswerRecord): void {
  t.total++;
  if (a[4] > 0) t.ok++;
  if (a[4] === 2) t.best++;
}

/** Precisión en [0, 1]; null sin datos. */
export const accuracy = (t: Tally): number | null => (t.total ? t.ok / t.total : null);

export interface Overview extends Tally {
  /** Manos distintas jugadas al menos una vez. */
  handsPlayed: number;
  totalHands: number;
  /** Manos cuya última jugada tuvo algún error. */
  mistakes: number;
  /** Días distintos con al menos una respuesta. */
  daysActive: number;
}

export function overview(stats: ProgressStats, totalHands: number): Overview {
  const t = tally();
  const days = new Set<string>();
  for (const a of stats.ans) {
    add(t, a);
    days.add(localDay(a[6]));
  }
  const recs = Object.values(stats.hands);
  return {
    ...t,
    handsPlayed: recs.length,
    totalHands,
    mistakes: recs.filter((r) => r.c < r.t).length,
    daysActive: days.size,
  };
}

type KeyFn = (a: AnswerRecord) => string;

function groupBy(
  ans: readonly AnswerRecord[],
  key: KeyFn,
  order: readonly { key: string; label: string }[],
): Group[] {
  const map = new Map<string, Tally>();
  for (const a of ans) {
    const k = key(a);
    let t = map.get(k);
    if (!t) map.set(k, (t = tally()));
    add(t, a);
  }
  return order.filter((o) => map.has(o.key)).map((o) => ({ ...o, ...map.get(o.key)! }));
}

const SPOT_LABEL: Record<SpotType, string> = {
  rfi: 'Te foldean hasta vos',
  vso: 'Contra una apertura',
};

export const byStreet = (ans: readonly AnswerRecord[]) =>
  groupBy(
    ans,
    (a) => String(a[1]),
    STREETS.map((label, i) => ({ key: String(i), label })),
  );

export const byTable = (ans: readonly AnswerRecord[]) =>
  groupBy(
    ans,
    (a) => String(a[2]),
    TABLE_SIZES.map((n) => ({ key: String(n), label: `Mesa de ${n}` })),
  );

export const byPosition = (ans: readonly AnswerRecord[]) =>
  groupBy(
    ans,
    (a) => a[3],
    ALL_POSITIONS.map((p) => ({ key: p, label: p })),
  );

export const bySpot = (ans: readonly AnswerRecord[]) =>
  groupBy(
    ans,
    (a) => a[5],
    (['rfi', 'vso'] as const).map((s) => ({ key: s, label: SPOT_LABEL[s] })),
  );

/** Decisiones mínimas para que un spot cuente en "dónde más fallás". */
export const MIN_SAMPLE = 6;

/**
 * Dónde más fallás: posición × calle × situación, con al menos `minSample` decisiones
 * para que un par de errores sueltos no lo dominen. De menor a mayor precisión.
 */
export function weakSpots(
  ans: readonly AnswerRecord[],
  minSample = MIN_SAMPLE,
  limit = 5,
): Group[] {
  const map = new Map<string, { label: string; t: Tally; order: number }>();
  for (const a of ans) {
    const [, street, , pos, , spot] = a;
    const key = `${pos}|${street}|${spot}`;
    let g = map.get(key);
    if (!g) {
      g = {
        label: `${pos} · ${STREETS[street]} · ${SPOT_LABEL[spot].toLowerCase()}`,
        t: tally(),
        order: ALL_POSITIONS.indexOf(pos) * 10 + street,
      };
      map.set(key, g);
    }
    add(g.t, a);
  }
  return [...map.entries()]
    .filter(([, g]) => g.t.total >= minSample && g.t.ok < g.t.total)
    .sort(
      ([, x], [, y]) =>
        x.t.ok / x.t.total - y.t.ok / y.t.total || y.t.total - x.t.total || x.order - y.order,
    )
    .slice(0, limit)
    .map(([key, g]) => ({ key, label: g.label, ...g.t }));
}

/** Fecha local (YYYY-MM-DD) de un timestamp. */
export function localDay(ts: number): string {
  const d = new Date(ts);
  const off = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
  return off.toISOString().slice(0, 10);
}

export interface DayTally extends Tally {
  date: string;
}

/** Precisión por día con actividad, en orden cronológico; los últimos `limit` días. */
export function daily(ans: readonly AnswerRecord[], limit = 30): DayTally[] {
  const map = new Map<string, Tally>();
  for (const a of ans) {
    const d = localDay(a[6]);
    let t = map.get(d);
    if (!t) map.set(d, (t = tally()));
    add(t, a);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-limit)
    .map(([date, t]) => ({ date, ...t }));
}

export interface MistakeHand {
  hand: Hand;
  rec: HandRecord;
  /** Calles en las que hubo error la última vez que se jugó. */
  streets: Street[];
}

/**
 * Manos cuya última jugada tuvo errores, de la más reciente a la más vieja.
 * Las calles salen de las últimas `rec.t` respuestas de esa mano.
 */
export function mistakeHands(
  stats: ProgressStats,
  handsById: ReadonlyMap<number, Hand>,
): MistakeHand[] {
  const lastAnswers = new Map<number, AnswerRecord[]>();
  for (const a of stats.ans) {
    const list = lastAnswers.get(a[0]);
    if (list) list.push(a);
    else lastAnswers.set(a[0], [a]);
  }
  const out: MistakeHand[] = [];
  for (const [id, rec] of Object.entries(stats.hands)) {
    if (rec.c >= rec.t) continue;
    const hand = handsById.get(Number(id));
    if (!hand) continue;
    const last = (lastAnswers.get(hand.id) ?? []).slice(-rec.t);
    const streets = [...new Set(last.filter((a) => a[4] === 0).map((a) => a[1]))].sort();
    out.push({ hand, rec, streets });
  }
  return out.sort((a, b) => b.rec.ts - a.rec.ts);
}
