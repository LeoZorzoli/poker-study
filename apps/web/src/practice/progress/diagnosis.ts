/**
 * Diagnóstico del entrenador: qué errores repetís y qué hacés bien, con una enseñanza por spot.
 *
 * Cada respuesta guardada (`AnswerRecord`) se cruza con su decisión en la base de manos
 * (`DecisionNode`): qué era lo mejor, qué era aceptable, la equidad y el precio. Un error es un
 * tipo de desvío (por ejemplo, pagar una apuesta sin el precio) que se repite.
 *
 * Las respuestas anteriores al hito 2.6 no guardaban la opción elegida ni la decisión: se
 * deducen cuando hay una sola posibilidad (una sola decisión en esa calle, una sola opción
 * equivocada). Si no se puede, esa respuesta no entra en el diagnóstico.
 *
 * Todo puro: sin DOM ni storage.
 */
import { type Position, handCode, parseCard } from '../../engine';
import type { AnswerRecord } from '../trainer/progress';
import { STREETS, type Grade } from '../trainer/table';
import type { DecisionNode, Hand, Option, SpotType } from '../trainer/types';

/** Familia de spot: las dos situaciones preflop y las dos postflop. */
export type Family = 'rfi' | 'vso' | 'open' | 'facing';

export const FAMILY_LABEL: Readonly<Record<Family, string>> = {
  rfi: 'Te foldean hasta vos',
  vso: 'Contra una apertura',
  open: 'Apostar o pasar',
  facing: 'Ante una apuesta',
};

/** Una respuesta con su mano y su decisión. */
export interface Played {
  hand: Hand;
  node: DecisionNode;
  grade: Grade;
  /** Lo que elegiste. Puede faltar en respuestas viejas acertadas (no hace falta para juzgar). */
  choice: Option | null;
  family: Family;
  ts: number;
}

export function familyOf(hand: Hand, node: DecisionNode): Family {
  if (node.s === 0) return hand.t;
  return node.opts.includes('fold') ? 'facing' : 'open';
}

/**
 * Busca la mano y la decisión de una respuesta, y la opción elegida. Devuelve null si la mano
 * ya no está en la base o si en una respuesta vieja no se puede saber qué se eligió.
 */
export function resolveAnswer(
  a: AnswerRecord,
  handsById: ReadonlyMap<number, Hand>,
): Played | null {
  const [id, street, , , grade, , ts, savedChoice, savedNode] = a;
  const hand = handsById.get(id);
  if (!hand) return null;
  let ni = savedNode;
  if (ni === undefined) {
    const same = hand.nodes.flatMap((n, i) => (n.s === street ? [i] : []));
    if (same.length !== 1) return null;
    ni = same[0];
  }
  const node = ni === undefined ? undefined : hand.nodes[ni];
  if (!node || node.s !== street) return null;

  let choice: Option | null = savedChoice ?? null;
  if (!choice) {
    const candidates =
      grade === 2
        ? [node.best]
        : grade === 1
          ? node.ok.filter((o) => o !== node.best)
          : node.opts.filter((o) => !node.ok.includes(o));
    if (candidates.length === 1) choice = candidates[0]!;
    else if (grade === 0) return null;
  }
  return { hand, node, grade, choice, family: familyOf(hand, node), ts };
}

// ---------------------------------------------------------------------------------------------
// Tipos de error

export type MistakeId =
  | 'rfi-loose'
  | 'rfi-tight'
  | 'vso-call-loose'
  | 'vso-3bet-loose'
  | 'vso-fold-tight'
  | 'vso-flat-strong'
  | 'vso-3bet-light'
  | 'check-strong'
  | 'bet-weak'
  | 'call-no-odds'
  | 'fold-with-odds'
  | 'raise-light';

interface Rule {
  family: Family;
  /** Las decisiones donde el error es posible (el denominador). */
  base: (n: DecisionNode) => boolean;
  /** El error en sí. */
  hit: (choice: Option) => boolean;
  title: string;
  /** Qué pasó: `{hit}`, `{base}`, `{pct}`, `{where}`, `{eq}`, `{req}`. */
  what: string;
  /** La enseñanza del spot. */
  how: string;
}

const RULES: Readonly<Record<MistakeId, Rule>> = {
  'rfi-loose': {
    family: 'rfi',
    base: (n) => n.best === 'fold',
    hit: (c) => c === 'raise',
    title: 'Abrís manos que tu rango tira',
    what: 'Te foldearon hasta vos {base} veces con una mano fuera de tu rango, y abriste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Cuantos más jugadores quedan detrás, más chance hay de que alguno tenga una mano mejor, y después del flop vas a jugar sin posición contra varios. Por eso el rango se abre de a poco: estrecho en UTG, amplio en el BTN. Antes de abrir, preguntate cuántos hablan después de vos. Repasá el rango de tu posición en Rangos.',
  },
  'rfi-tight': {
    family: 'rfi',
    base: (n) => n.best === 'raise',
    hit: (c) => c === 'fold',
    title: 'Tirás manos que deberías abrir',
    what: 'Te foldearon hasta vos {base} veces con una mano de tu rango, y la tiraste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Desde el CO, el BTN y la SB quedan pocos jugadores detrás: muchas veces te llevás las ciegas sin pelear, y si te pagan jugás con posición. Una mano mediocre que acá parece floja gana plata abriendo. Si está en el rango, abrí.',
  },
  'vso-call-loose': {
    family: 'vso',
    base: (n) => n.best === 'fold',
    hit: (c) => c === 'call',
    title: 'Pagás aperturas con manos para tirar',
    what: 'Ante una apertura, en {base} manos para tirar, pagaste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'El que abre tiene un rango fuerte, y más cuanto antes habla. Pagar con manos marginales (Ax débil, Kx, offsuit conectadas) te deja dominado: cuando ligás, muchas veces él ligó mejor. Contra una apertura, preguntate en orden: ¿es para resubir? ¿Es para pagar? Si no, tirala.',
  },
  'vso-3bet-loose': {
    family: 'vso',
    base: (n) => n.best === 'fold',
    hit: (c) => c === '3bet',
    title: 'Resubís con manos que tu rango tira',
    what: 'Ante una apertura, en {base} manos para tirar, resubiste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Un 3-bet arma un bote grande antes del flop. Si te pagan o te vuelven a subir con una mano débil, perdés mucho. Las resubidas del rango son por valor (QQ+, AK) más unas pocas manos que bloquean (A5s, A4s), no manos sueltas.',
  },
  'vso-fold-tight': {
    family: 'vso',
    base: (n) => n.best !== 'fold',
    hit: (c) => c === 'fold',
    title: 'Tirás manos que defienden ante una apertura',
    what: 'Ante una apertura, en {base} manos para pagar o resubir, tiraste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Si tirás todo menos las mejores manos, el que abre gana las ciegas casi gratis. Desde la BB ya pusiste 1 bb y cerrás la acción: el precio es bueno y se defiende con muchas manos. Cuanto más tarde abre el rival, más ancho es su rango y más manos podés jugar.',
  },
  'vso-flat-strong': {
    family: 'vso',
    base: (n) => n.best === '3bet',
    hit: (c) => c === 'call',
    title: 'Pagás en vez de resubir con manos fuertes',
    what: 'Ante una apertura, en {base} manos para resubir, solo pagaste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Con tus mejores manos querés el bote grande antes del flop: resubiendo ganás más, le sacás la iniciativa al que abrió y no dejás entrar baratos a los demás. Pagar las disimula, pero deja que te ganen manos peores que ligan algo.',
  },
  'vso-3bet-light': {
    family: 'vso',
    base: (n) => n.best === 'call',
    hit: (c) => c === '3bet',
    title: 'Resubís manos que son para pagar',
    what: 'Ante una apertura, en {base} manos para pagar, resubiste {hit} ({pct}). Sobre todo desde {where}.',
    how: 'Las manos para pagar (parejas medias, suited conectadas, broadways suited) juegan bien en botes chicos, buscando ligar fuerte. Resubiéndolas, solo te siguen manos mejores y el bote crece cuando estás detrás.',
  },
  'check-strong': {
    family: 'open',
    base: (n) => n.best === 'bet' && !n.ok.includes('check'),
    hit: (c) => c === 'check',
    title: 'Pasás con manos para apostar por valor',
    what: 'Con {base} manos que van adelante del rango rival (equidad media {eq}), pasaste {hit} veces ({pct}). Sobre todo en el {where}.',
    how: 'Si vas adelante, apostá: las manos peores que te pagan son tu ganancia. Pasando, el rival ve cartas gratis y vos no cobrás. El slowplay casi nunca conviene en límites bajos, donde la gente paga de más. Con más de 60 % de equidad contra su rango, apostá entre la mitad y dos tercios del bote.',
  },
  'bet-weak': {
    family: 'open',
    base: (n) => n.best === 'check' && !n.ok.includes('bet'),
    hit: (c) => c === 'bet',
    title: 'Apostás sin mano ni proyecto',
    what: 'Con {base} manos que van detrás y sin proyecto (equidad media {eq}), apostaste {hit} veces ({pct}). Sobre todo en el {where}.',
    how: 'Una apuesta tiene que hacer algo: que te pague una mano peor (valor) o que tire una mejor (farol con proyecto, que todavía puede ligar). Si vas detrás y no tenés proyecto, te pagan solo manos mejores. Pasá y, si apuesta fuerte, abandoná.',
  },
  'call-no-odds': {
    family: 'facing',
    base: (n) => !n.ok.includes('call'),
    hit: (c) => c === 'call',
    title: 'Pagás apuestas sin el precio',
    what: 'Ante una apuesta, en {base} manos para tirar, pagaste {hit} ({pct}). Tenías {eq} de equidad media y el precio pedía {req}. Sobre todo en el {where}.',
    how: 'Antes de pagar, hacé la cuenta: lo que ponés dividido el bote final (bote + apuesta + tu pago). Esa es la equidad que necesitás. Contra una apuesta de medio bote, 25 %; de bote entero, 33 %. Si tu mano no llega, tirala aunque duela: pagar "para ver" es la forma más común de perder fichas.',
  },
  'fold-with-odds': {
    family: 'facing',
    base: (n) => !n.ok.includes('fold'),
    hit: (c) => c === 'fold',
    title: 'Tirás cuando el precio alcanza',
    what: 'Ante una apuesta, en {base} manos para seguir, tiraste {hit} ({pct}). Tenías {eq} de equidad media y el precio pedía {req}. Sobre todo en el {where}.',
    how: 'Si tu equidad supera lo que pide el precio, pagar gana a largo plazo aunque esta vez pierdas. Tirar de más le regala el bote a cualquier apuesta, y un rival atento va a farolear más. Mirá la cuenta, no el miedo: con proyectos de color o escalera, muchas veces el precio alcanza.',
  },
  'raise-light': {
    family: 'facing',
    base: (n) => !n.ok.includes('raise'),
    hit: (c) => c === 'raise',
    title: 'Subís apuestas sin una mano muy fuerte',
    what: 'Ante una apuesta, en {base} manos que no eran para subir, subiste {hit} ({pct}). Tenías {eq} de equidad media. Sobre todo en el {where}.',
    how: 'Subir una apuesta es la jugada más fuerte que tenés: el rival sigue con manos buenas y tira las malas, así que si no vas muy adelante (más de 70 % contra su rango) lo que hacés es aislarte contra lo que te gana. Con manos medias, pagá o tirá según el precio.',
  },
};

// ---------------------------------------------------------------------------------------------
// Reporte

export type Severity = 'strong' | 'mild';

export interface Mistake {
  id: MistakeId;
  family: Family;
  severity: Severity;
  title: string;
  what: string;
  how: string;
  /** Veces que pasó y sobre cuántas pudo pasar. */
  hits: number;
  base: number;
  /** Manos con el error, sin repetir, de la más reciente a la más vieja. */
  handIds: number[];
  /** Preflop: hasta 8 manos, las más repetidas primero (`K9o ×3`). */
  examples: string[];
  /** Dónde practicarlo (solo preflop): la posición donde más pasa. */
  practice?: { pos: Position; type: SpotType };
}

/** Una familia de spots que jugás bien. */
export interface Strength {
  family: Family;
  title: string;
  /** El número corto, para el resumen ("92 % de 40"). */
  value: string;
  what: string;
  why: string;
}

export interface FamilyTally {
  family: Family;
  ok: number;
  total: number;
}

export interface Diagnosis {
  mistakes: Mistake[];
  good: Strength[];
  /** Precisión por familia, con las respuestas que se pudieron revisar. */
  families: FamilyTally[];
  /** Respuestas revisadas y acertadas (la mejor jugada o una aceptable). */
  checked: number;
  matched: number;
}

/** Con menos de esto no se juzga: es poca muestra. */
export const MIN_BASE = 10;
export const MIN_HITS = 3;
/** Desde qué porcentaje es un error que se repite; desde `STRONG`, importante. */
export const MILD = 0.15;
export const STRONG = 0.3;
/** Para "lo que hacés bien": decisiones mínimas y precisión. */
export const MIN_GOOD = 20;
export const GOOD_ACC = 0.85;

const STRENGTHS: Readonly<Record<Family, { title: string; what: string; why: string }>> = {
  rfi: {
    title: 'Abrís bien cuando te foldean',
    what: 'Cuando te foldearon hasta vos, acertaste {pct} de {total} decisiones: abrís lo que tu rango abre y tirás el resto.',
    why: 'Abrir el rango correcto según la posición es la base de todo lo demás: entrás a los botes con manos que ganan y con la iniciativa.',
  },
  vso: {
    title: 'Defendés bien ante una apertura',
    what: 'Ante una apertura, acertaste {pct} de {total} decisiones entre tirar, pagar y resubir.',
    why: 'Saber cuándo pagar, cuándo resubir y cuándo tirar ante una subida evita los botes dominados, que son donde más se pierde en límites bajos.',
  },
  open: {
    title: 'Elegís bien cuándo apostar y cuándo pasar',
    what: 'Cuando te tocó apostar o pasar después del flop, acertaste {pct} de {total} decisiones.',
    why: 'Apostar por valor cuando vas adelante y controlar el bote cuando no, es lo que hace que tus manos buenas cobren y las regulares no pierdan de más.',
  },
  facing: {
    title: 'Respetás el precio ante una apuesta',
    what: 'Ante una apuesta después del flop, acertaste {pct} de {total} decisiones entre tirar, pagar y subir.',
    why: 'Comparar tu equidad con el precio es la cuenta más rentable del poker: no pagás de más y no regalás botes.',
  },
};

const FAMILIES: readonly Family[] = ['rfi', 'vso', 'open', 'facing'];
const pctOf = (x: number) => `${Math.round(x * 100)} %`;
const fill = (s: string, v: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

/** "UTG (9), SB (7) y CO (4)": dónde se concentra, de más a menos. */
function whereOf<K extends string>(keys: readonly K[]): { text: string; top: K | undefined } {
  const count = new Map<K, number>();
  for (const k of keys) count.set(k, (count.get(k) ?? 0) + 1);
  const sorted = [...count].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const parts = sorted.map(([k, n]) => `${k} (${n})`);
  const text =
    parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}` : (parts[0] ?? '');
  return { text, top: sorted[0]?.[0] };
}

function examplesOf(list: readonly Played[]): string[] {
  const count = new Map<string, number>();
  for (const p of list) {
    const code = handCode(parseCard(p.hand.hc[0]), parseCard(p.hand.hc[1]));
    count.set(code, (count.get(code) ?? 0) + 1);
  }
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([c, n]) => (n > 1 ? `${c} ×${n}` : c));
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Diagnóstico de un conjunto de respuestas ya resueltas. */
export function diagnose(played: readonly Played[]): Diagnosis {
  const families = FAMILIES.map((family) => {
    const list = played.filter((p) => p.family === family);
    return { family, ok: list.filter((p) => p.grade > 0).length, total: list.length };
  }).filter((f) => f.total > 0);

  const mistakes: Mistake[] = [];
  for (const [id, rule] of Object.entries(RULES) as [MistakeId, Rule][]) {
    const base = played.filter((p) => p.family === rule.family && rule.base(p.node));
    const hits = base.filter((p) => p.grade === 0 && p.choice !== null && rule.hit(p.choice));
    if (base.length < MIN_BASE || hits.length < MIN_HITS) continue;
    const rate = hits.length / base.length;
    if (rate < MILD) continue;

    const preflop = rule.family === 'rfi' || rule.family === 'vso';
    const where = preflop
      ? whereOf(hits.map((p) => p.hand.hp))
      : whereOf(hits.map((p) => STREETS[p.node.s].toLowerCase()));
    const eqs = hits.flatMap((p) => (p.node.eq === undefined ? [] : [p.node.eq]));
    const reqs = hits.flatMap((p) => (p.node.req === undefined ? [] : [p.node.req]));
    const recent = [...hits].sort((a, b) => b.ts - a.ts);
    const pos = preflop ? (where.top as Position | undefined) : undefined;

    mistakes.push({
      id,
      family: rule.family,
      severity: rate >= STRONG ? 'strong' : 'mild',
      title: rule.title,
      what: fill(rule.what, {
        hit: hits.length,
        base: base.length,
        pct: pctOf(rate),
        where: where.text,
        eq: pctOf(mean(eqs)),
        req: pctOf(mean(reqs)),
      }),
      how: rule.how,
      hits: hits.length,
      base: base.length,
      handIds: [...new Set(recent.map((p) => p.hand.id))],
      examples: preflop ? examplesOf(hits) : [],
      ...(pos ? { practice: { pos, type: rule.family as SpotType } } : {}),
    });
  }
  mistakes.sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === 'strong' ? -1 : 1) ||
      b.hits / b.base - a.hits / a.base,
  );

  const withMistakes = new Set(mistakes.map((m) => m.family));
  const good: Strength[] = families
    .filter((f) => f.total >= MIN_GOOD && f.ok / f.total >= GOOD_ACC && !withMistakes.has(f.family))
    .map((f) => {
      const s = STRENGTHS[f.family];
      const v = { pct: pctOf(f.ok / f.total), total: f.total };
      return {
        family: f.family,
        title: s.title,
        value: `${v.pct} de ${f.total}`,
        what: fill(s.what, v),
        why: s.why,
      };
    });

  return {
    mistakes,
    good,
    families,
    checked: played.length,
    matched: played.filter((p) => p.grade > 0).length,
  };
}

/** Diagnóstico de las respuestas guardadas: resuelve cada una contra la base y diagnostica. */
export function diagnoseAnswers(
  ans: readonly AnswerRecord[],
  handsById: ReadonlyMap<number, Hand>,
): Diagnosis {
  return diagnose(ans.flatMap((a) => resolveAnswer(a, handsById) ?? []));
}
