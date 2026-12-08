/**
 * Detector de leaks: dónde pierde Hero y cómo mejorar, con sus propios números.
 *
 * - **Preflop**, decisión por decisión: cada mano trae las cartas de Hero, así que se compara lo
 *   que hizo con los rangos del entrenador (abrir o tirar si nadie entró; tirar, pagar o resubir
 *   ante una apertura; seguir o tirar ante un 3-bet). Un leak es un tipo de desvío que se repite.
 * - **Postflop**, por estadísticas: C-bet, WTSD, W$SD y AF contra rangos de referencia.
 *
 * Los rangos del entrenador son una referencia simple para cash de límites bajos, no un solver:
 * los textos lo dicen así.
 */
import {
  CALL_3BET,
  RFI_MAP,
  defenseAction,
  handCode,
  openerTier,
  rangeOf,
  shouldOpen,
  type HandCode,
  type Position,
  type TableSize,
} from '../engine';
import { sumStats } from './stats';
import type { HandRow } from './summary';
import type { HandAction } from './types';

// ---------------------------------------------------------------------------------------------
// Decisiones preflop

/** El spot preflop, con los mismos nombres que el entrenador (`rfi`, `vso`) más el 3-bet. */
export type Spot = 'rfi' | 'vso' | 'vs3bet';
export type Move = 'fold' | 'call' | 'raise';

export interface Decision {
  /** Clave de la mano (`sala:id`), para listarlas. */
  key: string;
  spot: Spot;
  pos: Position;
  size: TableSize;
  code: HandCode;
  /** Lo que dicen los rangos del entrenador. En `vs3bet`, `call` es "seguir" (pagar o 4-bet). */
  expected: Move;
  actual: Move;
  /** Resultado de Hero en la mano, en bb. */
  bb: number;
}

const POSTS = new Set<HandAction['type']>(['ante', 'small-blind', 'big-blind', 'dead-blind']);
const sizeOf = (max: number): TableSize => (max <= 6 ? 6 : max <= 8 ? 8 : 9);
const moveOf = (t: HandAction['type']): Move | null =>
  t === 'fold' ? 'fold' : t === 'call' ? 'call' : t === 'raise' ? 'raise' : null;

/**
 * Las decisiones preflop de Hero que los rangos del entrenador saben juzgar:
 * - `rfi`: nadie entró antes (ni pagando la ciega). En la BB no hay decisión de apertura.
 * - `vso`: exactamente una apertura y nadie pagó entre medio (si hubo, es otro spot).
 * - `vs3bet`: Hero abrió y le resubieron.
 */
export function preflopDecisions(row: HandRow): Decision[] {
  const { hand } = row;
  const hero = hand.heroSeat;
  const me = hand.players.find((p) => p.seat === hero);
  const [c1, c2] = me?.cards ?? [];
  if (!me || !c1 || !c2) return [];
  const code = handCode(c1, c2);
  const size = sizeOf(hand.table.max);
  const posOf = (seat: number) => hand.players.find((p) => p.seat === seat)?.position;
  const base = { key: `${hand.site}:${hand.id}`, pos: me.position, size, code, bb: row.bb };

  const out: Decision[] = [];
  let raises = 0;
  let callers = 0;
  let opener = -1;
  let first = true;
  let heroOpened = false;
  for (const a of hand.actions) {
    if (a.street !== 0 || POSTS.has(a.type)) continue;
    const move = moveOf(a.type);
    if (a.seat === hero && move) {
      if (first) {
        first = false;
        if (raises === 0 && callers === 0 && me.position !== 'BB') {
          const expected = shouldOpen(code, size, me.position) ? 'raise' : 'fold';
          out.push({ ...base, spot: 'rfi', expected, actual: move });
          heroOpened = move === 'raise';
        } else if (raises === 1 && callers === 0) {
          const key = RFI_MAP[size][posOf(opener) ?? 'BB'];
          if (key) {
            const d = defenseAction(code, me.position, openerTier(key));
            out.push({ ...base, spot: 'vso', expected: d === '3bet' ? 'raise' : d, actual: move });
          }
        }
      } else if (heroOpened && raises === 2) {
        heroOpened = false;
        const expected = rangeOf(CALL_3BET).has(code) ? 'call' : 'fold';
        out.push({ ...base, spot: 'vs3bet', expected, actual: move === 'raise' ? 'call' : move });
      }
    }
    if (a.type === 'raise') {
      raises++;
      if (raises === 1) opener = a.seat;
    } else if (a.type === 'call' && a.seat !== hero) {
      callers++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Tipos de desvío

export type LeakId =
  | 'rfi-loose'
  | 'rfi-tight'
  | 'limp'
  | 'vso-call-loose'
  | 'vso-3bet-loose'
  | 'vso-fold-tight'
  | 'vso-flat-strong'
  | 'vs3bet-fold-tight'
  | 'vs3bet-continue-loose'
  | 'cbet-high'
  | 'cbet-low'
  | 'showdown-calling'
  | 'showdown-low'
  | 'passive';

interface Rule {
  spot: Spot;
  /** Las decisiones donde el desvío es posible (el denominador). */
  base: (d: Decision) => boolean;
  /** El desvío. */
  hit: (d: Decision) => boolean;
  /** Desde qué porcentaje es un leak; al doble es fuerte. */
  min: number;
  title: string;
  /** Qué pasó, con los números: `{hit}`, `{base}`, `{pct}`, `{where}`. */
  what: string;
  how: string;
}

const RULES: Readonly<Record<Exclude<LeakId, PostflopId>, Rule>> = {
  'rfi-loose': {
    spot: 'rfi',
    base: (d) => d.expected === 'fold',
    hit: (d) => d.actual === 'raise',
    min: 0.08,
    title: 'Abrís manos que tu rango tira',
    what: 'En {base} manos en que nadie había entrado y tu rango dice tirar, abriste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Cuanto antes hablás, más jugadores quedan detrás que pueden tener una mano mejor, y vas a jugar sin posición. Antes de abrir, mirá el rango de tu posición en la pestaña Rangos. Las manos offsuit con kicker débil (K9o, Q8o, J9o, A8o) son las que más cuestan desde las primeras posiciones.',
  },
  'rfi-tight': {
    spot: 'rfi',
    base: (d) => d.expected === 'raise',
    hit: (d) => d.actual === 'fold',
    min: 0.15,
    title: 'Tirás manos que deberías abrir',
    what: 'En {base} manos de tu rango de apertura, tiraste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Desde el CO, el BTN y la SB conviene abrir mucho: quedan pocos jugadores detrás y muchas veces te llevás las ciegas sin pelear. Si tu rango dice abrir, abrí.',
  },
  limp: {
    spot: 'rfi',
    base: () => true,
    hit: (d) => d.actual === 'call',
    min: 0.04,
    title: 'Entrás pagando la ciega (limp)',
    what: 'En {base} manos en que fuiste el primero en entrar, pagaste la ciega {hit} veces ({pct}). Sobre todo desde {where}.',
    how: 'Si nadie entró, la regla es subir o tirar. Pagando solo la ciega no podés ganar el pozo en ese momento, dejás entrar barato a las ciegas y jugás un pozo sin iniciativa. Si la mano no alcanza para subir, tirala.',
  },
  'vso-call-loose': {
    spot: 'vso',
    base: (d) => d.expected === 'fold',
    hit: (d) => d.actual === 'call',
    min: 0.08,
    title: 'Pagás aperturas con manos para tirar',
    what: 'Contra una apertura, en {base} manos que tu rango tira, pagaste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Es lo que separa tu VPIP de tu PFR. Pagar una subida con una mano marginal te deja en pozos más grandes con manos dominadas (el que abrió suele tener las mejores) y muchas veces sin posición. Ante una apertura, preguntate: ¿está para resubir? ¿Está para pagar? Si no, tirala.',
  },
  'vso-3bet-loose': {
    spot: 'vso',
    base: (d) => d.expected === 'fold',
    hit: (d) => d.actual === 'raise',
    min: 0.06,
    title: 'Resubís con manos que tu rango tira',
    what: 'Contra una apertura, en {base} manos que tu rango tira, resubiste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Algún 3-bet de farol está bien, pero con manos que bloqueen (A5s, A4s) y no con manos sueltas. En límites bajos, la gente paga mucho los 3-bets: tus resubidas tienen que ser sobre todo por valor.',
  },
  'vso-fold-tight': {
    spot: 'vso',
    base: (d) => d.expected !== 'fold',
    hit: (d) => d.actual === 'fold',
    min: 0.2,
    title: 'Tirás manos que defienden contra una apertura',
    what: 'Contra una apertura, en {base} manos que tu rango juega, tiraste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Si tirás demasiado, el que abre gana las ciegas sin pelear. Desde la BB ya pusiste 1 bb y cerrás la acción: ahí se defiende con muchas manos. Repasá qué pagar y qué resubir según quién abrió.',
  },
  'vso-flat-strong': {
    spot: 'vso',
    base: (d) => d.expected === 'raise',
    hit: (d) => d.actual === 'call',
    min: 0.25,
    title: 'Pagás en vez de resubir con manos fuertes',
    what: 'Contra una apertura, en {base} manos que tu rango resube, solo pagaste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Con QQ+, AK y las demás manos de 3-bet, resubí: ganás más con tus mejores manos, sacás la iniciativa al que abrió y no dejás entrar a los demás baratos.',
  },
  'vs3bet-fold-tight': {
    spot: 'vs3bet',
    base: (d) => d.expected === 'call',
    hit: (d) => d.actual === 'fold',
    min: 0.2,
    title: 'Abandonás demasiado ante un 3-bet',
    what: 'Abriste y te resubieron: en {base} manos para seguir, tiraste {hit} ({pct}).',
    how: `Si te resuben y tirás casi siempre, cualquiera te puede resubir de farol. Seguí (pagando o con 4-bet) con ${CALL_3BET}.`,
  },
  'vs3bet-continue-loose': {
    spot: 'vs3bet',
    base: (d) => d.expected === 'fold',
    hit: (d) => d.actual === 'call',
    min: 0.25,
    title: 'Seguís ante un 3-bet con manos débiles',
    what: 'Abriste y te resubieron: en {base} manos para tirar, seguiste {hit} ({pct}).',
    how: `En límites bajos un 3-bet suele ser una mano fuerte. Pagarlo con manos débiles cuesta mucho, porque el pozo ya es grande y vas detrás. Seguí con ${CALL_3BET} y tirá el resto.`,
  },
};

type PostflopId = 'cbet-high' | 'cbet-low' | 'showdown-calling' | 'showdown-low' | 'passive';

// ---------------------------------------------------------------------------------------------
// Reporte

export type Severity = 'strong' | 'mild';

export interface Leak {
  id: LeakId;
  severity: Severity;
  title: string;
  what: string;
  how: string;
  /** Veces que pasó y sobre cuántas pudo pasar. */
  hits: number;
  base: number;
  /** Resultado de Hero en esas manos, en bb. */
  bb: number;
  /** Manos con el desvío, para listarlas. */
  keys: string[];
  /** Hasta 8 manos de ejemplo, las más repetidas primero (`K9o ×3`). */
  examples: string[];
  /** Dónde practicarlo en el entrenador: la posición donde más pasa. */
  practice?: { pos: Position; type: 'rfi' | 'vso' };
}

/** Algo que Hero hace bien, con su número y por qué importa. */
export interface Strength {
  title: string;
  /** El número corto, para el resumen ("70 % de 102"). */
  value: string;
  /** Qué hizo, con sus números. */
  what: string;
  /** Por qué está bien. */
  why: string;
}

export interface LeakReport {
  leaks: Leak[];
  /** Lo que está bien, con su número. */
  good: Strength[];
  /** Decisiones preflop revisadas y cuántas coinciden con los rangos. */
  checked: number;
  matched: number;
}

/** Con menos de esto, no se juzga: es poca muestra. */
const MIN_BASE = 15;
const MIN_HITS = 3;
const MIN_POSTFLOP = 30;

const pct = (x: number) => `${Math.round(x * 100)} %`;
const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

/** "UTG (9), SB (7) y CO (4)": dónde se concentra, de más a menos. */
function whereOf(list: readonly Decision[]): { text: string; top: Position } {
  const count = new Map<Position, number>();
  for (const d of list) count.set(d.pos, (count.get(d.pos) ?? 0) + 1);
  const sorted = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const parts = sorted.map(([p, n]) => `${p} (${n})`);
  const text =
    parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}` : (parts[0] ?? '');
  return { text, top: sorted[0]?.[0] ?? 'BTN' };
}

function examplesOf(list: readonly Decision[]): string[] {
  const count = new Map<string, number>();
  for (const d of list) count.set(d.code, (count.get(d.code) ?? 0) + 1);
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([c, n]) => (n > 1 ? `${c} ×${n}` : c));
}

export function findLeaks(rows: readonly HandRow[]): LeakReport {
  const decisions = rows.flatMap(preflopDecisions);
  const leaks: Leak[] = [];
  const good: Strength[] = [];

  for (const [id, rule] of Object.entries(RULES) as [keyof typeof RULES, Rule][]) {
    const base = decisions.filter((d) => d.spot === rule.spot && rule.base(d));
    const hits = base.filter(rule.hit);
    if (base.length < MIN_BASE) continue;
    const rate = hits.length / base.length;
    if (hits.length < MIN_HITS || rate < rule.min) continue;
    const where = whereOf(hits);
    leaks.push({
      id,
      severity: rate >= rule.min * 2 ? 'strong' : 'mild',
      title: rule.title,
      what: fill(rule.what, {
        base: base.length,
        hit: hits.length,
        pct: pct(rate),
        where: where.text,
      }),
      how: rule.how,
      hits: hits.length,
      base: base.length,
      bb: hits.reduce((a, d) => a + d.bb, 0),
      keys: hits.map((d) => d.key),
      examples: examplesOf(hits),
      ...(rule.spot === 'vs3bet' ? {} : { practice: { pos: where.top, type: rule.spot } }),
    });
  }

  // Lo preflop que coincide: aperturas y defensa, si hay muestra.
  const rfi = decisions.filter((d) => d.spot === 'rfi');
  const vso = decisions.filter((d) => d.spot === 'vso');
  const ok = (list: readonly Decision[]) => list.filter((d) => d.actual === d.expected).length;
  if (
    rfi.length >= MIN_BASE &&
    !leaks.some((l) => l.id === 'rfi-loose' || l.id === 'rfi-tight' || l.id === 'limp')
  )
    good.push({
      title: 'Seguís tu rango de apertura',
      value: `${pct(ok(rfi) / rfi.length)} de ${rfi.length}`,
      what: `Cuando fuiste el primero en entrar, hiciste lo que dice tu rango (abrir o tirar) en ${ok(rfi)} de ${rfi.length} manos.`,
      why: 'Abrir las manos correctas desde cada posición es la base de todo lo demás: entrás a los pozos con ventaja y no regalás fichas con manos que pierden a largo plazo.',
    });
  if (vso.length >= MIN_BASE && !leaks.some((l) => l.id.startsWith('vso-')))
    good.push({
      title: 'Defendés bien ante una apertura',
      value: `${pct(ok(vso) / vso.length)} de ${vso.length}`,
      what: `Contra una apertura, tiraste, pagaste o resubiste como dice tu rango en ${ok(vso)} de ${vso.length} manos.`,
      why: 'No pagás de más con manos dominadas ni regalás tus ciegas: es donde más se pierde en límites bajos.',
    });

  // Postflop, por estadísticas.
  const s = sumStats(rows.map((r) => r.stats));
  const keysWhere = (f: (r: HandRow) => boolean) =>
    rows.filter(f).map((r) => `${r.hand.site}:${r.hand.id}`);
  const post = (
    id: PostflopId,
    severity: Severity,
    title: string,
    what: string,
    how: string,
    hits: number,
    base: number,
    filter: (r: HandRow) => boolean,
  ) => {
    const list = rows.filter(filter);
    leaks.push({
      id,
      severity,
      title,
      what,
      how,
      hits,
      base,
      bb: list.reduce((a, r) => a + r.bb, 0),
      keys: keysWhere(filter),
      examples: [],
    });
  };

  const { cbet, wtsd, wsd } = s;
  if (cbet.opp >= MIN_POSTFLOP && cbet.value !== null) {
    if (cbet.value > 0.8)
      post(
        'cbet-high',
        cbet.value > 0.9 ? 'strong' : 'mild',
        'Apostás el flop casi siempre (c-bet)',
        `Después de subir preflop, apostaste el flop ${cbet.hit} de ${cbet.opp} veces (${pct(cbet.value)}).`,
        'Apostar siempre te hace previsible y regala fichas en flops que le pegan al rival (cartas medias conectadas, contra varios jugadores). Apostá sobre todo en flops secos y con cartas altas, y pasá más en los que conectan con quien pagó.',
        cbet.hit,
        cbet.opp,
        (r) => r.stats.cbet.hit,
      );
    else if (cbet.value < 0.5)
      post(
        'cbet-low',
        cbet.value < 0.35 ? 'strong' : 'mild',
        'Dejás de apostar flops después de subir',
        `Después de subir preflop, apostaste el flop solo ${cbet.hit} de ${cbet.opp} veces (${pct(cbet.value)}).`,
        'Subiste preflop, así que tu rango es más fuerte: en flops secos con cartas altas (K72, A83) apostá chico (un tercio del pozo) casi siempre. Muchas veces el rival no conectó y se retira.',
        cbet.hit,
        cbet.opp,
        (r) => r.stats.cbet.opp && !r.stats.cbet.hit,
      );
    else
      good.push({
        title: 'Apostás el flop en su justa medida (c-bet)',
        value: `${pct(cbet.value)} de ${cbet.opp}`,
        what: `Después de subir preflop, apostaste el flop ${cbet.hit} de ${cbet.opp} veces (${pct(cbet.value)}). Lo sano está entre 50 y 80 %.`,
        why: 'Aprovechás la iniciativa de haber subido sin apostar en piloto automático: los rivales no pueden pagarte siempre ni tirarse siempre.',
      });
  }

  if (wtsd.opp >= MIN_POSTFLOP && wtsd.value !== null && wsd.value !== null) {
    if (wtsd.value > 0.34 && wsd.value < 0.5)
      post(
        'showdown-calling',
        wsd.value < 0.45 ? 'strong' : 'mild',
        'Llegás mucho al showdown y perdés',
        `Viste el flop en ${wtsd.opp} manos y llegaste al showdown en ${pct(wtsd.value)}, pero ganaste solo ${pct(wsd.value)} de esos showdowns.`,
        'Estás pagando hasta el final con manos que van perdiendo. En límites bajos, cuando un rival apuesta fuerte en turn y river, casi siempre tiene algo: con un par medio o un proyecto que no entró, tirá.',
        wtsd.hit - wsd.hit,
        wtsd.hit,
        (r) => r.stats.wsd.opp && !r.stats.wsd.hit,
      );
    else if (wtsd.value < 0.22)
      post(
        'showdown-low',
        wtsd.value < 0.18 ? 'strong' : 'mild',
        'Abandonás muchas manos antes del showdown',
        `Viste el flop en ${wtsd.opp} manos y llegaste al showdown solo en ${pct(wtsd.value)}.`,
        'Si te retirás ante cualquier apuesta, los rivales te ganan pozos apostando. Con un par decente o un buen proyecto, pagá alguna apuesta más.',
        wtsd.hit,
        wtsd.opp,
        (r) => r.stats.wtsd.opp && !r.stats.wtsd.hit,
      );
    else
      good.push({
        title: 'Elegís bien qué manos llevar al showdown',
        value: `WTSD ${pct(wtsd.value)} · W$SD ${pct(wsd.value)}`,
        what: `De ${wtsd.opp} manos en que viste el flop, llegaste al showdown en ${pct(wtsd.value)} y ganaste ${pct(wsd.value)} de esos showdowns. Lo sano: llegar en 24–34 % y ganar al menos la mitad.`,
        why: 'No te dejás sacar de las manos por cualquier apuesta, pero tampoco pagás hasta el final con manos que van perdiendo.',
      });
  }

  const passive = rows.reduce((a, r) => a + r.stats.passive, 0);
  if (passive >= MIN_POSTFLOP && s.af !== null) {
    if (s.af < 1.5)
      post(
        'passive',
        s.af < 1 ? 'strong' : 'mild',
        'Muy pasivo después del flop',
        `Después del flop, apostás o subís ${s.af.toFixed(1)} veces por cada vez que pagás.`,
        'Pagando no ganás el pozo; apostando sí, y además cobrás más con tus manos buenas. Con manos fuertes y proyectos fuertes, apostá o subí en vez de pagar.',
        rows.reduce((a, r) => a + r.stats.aggressive, 0),
        passive,
        (r) => r.stats.passive > 0 && r.stats.aggressive === 0,
      );
    else
      good.push({
        title: 'Sos agresivo después del flop',
        value: `AF ${s.af.toFixed(1)}`,
        what: `Después del flop apostás o subís ${s.af.toFixed(1)} veces por cada vez que pagás. Lo sano está entre 1.5 y 4.`,
        why: 'Apostando ganás pozos sin llegar al showdown y cobrás más con tus manos buenas; pagando, solo podés ganar si tenés la mejor al final.',
      });
  }

  // Primero los fuertes; dentro de cada grupo, los que más se repiten.
  leaks.sort((a, b) =>
    a.severity === b.severity ? b.hits - a.hits : a.severity === 'strong' ? -1 : 1,
  );
  return {
    leaks,
    good,
    checked: decisions.length,
    matched: decisions.filter((d) => d.actual === d.expected).length,
  };
}
