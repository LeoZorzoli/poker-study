/**
 * Estadísticas de Hero (VPIP, PFR, 3-bet, C-bet, WTSD…), con las definiciones habituales de
 * los trackers. Cada mano da un conjunto de "oportunidades" y "aciertos", y las estadísticas
 * son la suma de aciertos sobre la suma de oportunidades: así se ve siempre el tamaño de la
 * muestra (24 % de 310 manos no es lo mismo que 24 % de 12).
 */
import { won } from './results';
import type { HandAction, ParsedHand } from './types';

/** Una estadística en una mano: `opp` si tuvo la oportunidad, `hit` si la hizo. */
export interface Flag {
  opp: boolean;
  hit: boolean;
}

export interface HandStats {
  /** Pagó o subió preflop. Oportunidad: tomó alguna decisión preflop (un walk no cuenta). */
  vpip: Flag;
  /** Subió preflop. */
  pfr: Flag;
  /** Resubió la primera vez que enfrentó exactamente una subida. */
  threeBet: Flag;
  /** Abrió, le resubieron y se retiró. */
  foldTo3Bet: Flag;
  /** Fue el último en subir preflop y apostó el flop sin que nadie apostara antes. */
  cbet: Flag;
  /** Vio el flop y llegó al showdown. */
  wtsd: Flag;
  /** Llegó al showdown y cobró algo. */
  wsd: Flag;
  /** Vio el flop y cobró algo. */
  wwsf: Flag;
  /** Postflop: apuestas y subidas, y pagadas (para el factor de agresión). */
  aggressive: number;
  passive: number;
}

const POSTS = new Set<HandAction['type']>(['ante', 'small-blind', 'big-blind', 'dead-blind']);
const flag = (opp: boolean, hit: boolean): Flag => ({ opp, hit: opp && hit });

export function handStats(hand: ParsedHand): HandStats {
  const hero = hand.heroSeat;
  const pre = hand.actions.filter((a) => a.street === 0 && !POSTS.has(a.type));
  const heroPre = pre.filter((a) => a.seat === hero);

  // Recorrido preflop: cuántas subidas había antes de cada decisión de Hero.
  let raises = 0;
  let lastRaiser = -1;
  let heroOpened = false;
  let threeBet: Flag = flag(false, false);
  let foldTo3Bet: Flag = flag(false, false);
  let facedFirstRaise = false;
  for (const a of pre) {
    if (a.seat === hero) {
      if (raises === 1 && !facedFirstRaise && !heroOpened) {
        facedFirstRaise = true;
        threeBet = flag(true, a.type === 'raise');
      }
      if (heroOpened && raises === 2 && !foldTo3Bet.opp) foldTo3Bet = flag(true, a.type === 'fold');
    }
    if (a.type === 'raise') {
      raises++;
      lastRaiser = a.seat;
      if (raises === 1 && a.seat === hero) heroOpened = true;
    }
  }

  const foldedPre = heroPre.some((a) => a.type === 'fold');
  const sawFlop = !foldedPre && (hand.boards[0]?.length ?? 0) >= 3;

  // C-bet: Hero subió último preflop y en el flop nadie apostó antes que él.
  let cbet: Flag = flag(false, false);
  if (sawFlop && lastRaiser === hero) {
    let bets = 0;
    for (const a of hand.actions.filter((x) => x.street === 1)) {
      if (a.seat === hero) {
        cbet = flag(bets === 0, a.type === 'bet');
        break;
      }
      if (a.type === 'bet' || a.type === 'raise') bets++;
    }
  }

  // Showdown: Hero no se retiró y quedó al menos un rival sin retirarse.
  const folded = new Set(hand.actions.filter((a) => a.type === 'fold').map((a) => a.seat));
  const showdown =
    sawFlop && !folded.has(hero) && hand.players.some((p) => !p.hero && !folded.has(p.seat));
  const cashed = won(hand, hero) > 0;

  const post = hand.actions.filter((a) => a.street > 0 && a.seat === hero);
  return {
    vpip: flag(
      heroPre.length > 0,
      heroPre.some((a) => a.type === 'call' || a.type === 'raise'),
    ),
    pfr: flag(
      heroPre.length > 0,
      heroPre.some((a) => a.type === 'raise'),
    ),
    threeBet,
    foldTo3Bet,
    cbet,
    wtsd: flag(sawFlop, showdown),
    wsd: flag(showdown, cashed),
    wwsf: flag(sawFlop, cashed),
    aggressive: post.filter((a) => a.type === 'bet' || a.type === 'raise').length,
    passive: post.filter((a) => a.type === 'call').length,
  };
}

/** Una estadística sumada: aciertos sobre oportunidades. */
export interface Ratio {
  hit: number;
  opp: number;
  /** hit / opp, o `null` sin oportunidades. */
  value: number | null;
}

export const STAT_KEYS = [
  'vpip',
  'pfr',
  'threeBet',
  'foldTo3Bet',
  'cbet',
  'wtsd',
  'wsd',
  'wwsf',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];

export type PlayerStats = Record<StatKey, Ratio> & {
  /** Factor de agresión postflop: (apuestas + subidas) / pagadas. `null` sin pagadas. */
  af: number | null;
};

export function sumStats(list: readonly HandStats[]): PlayerStats {
  const out = {} as Record<StatKey, Ratio>;
  for (const k of STAT_KEYS) {
    const opp = list.filter((s) => s[k].opp).length;
    const hit = list.filter((s) => s[k].hit).length;
    out[k] = { hit, opp, value: opp ? hit / opp : null };
  }
  const aggressive = list.reduce((a, s) => a + s.aggressive, 0);
  const passive = list.reduce((a, s) => a + s.passive, 0);
  return { ...out, af: passive ? aggressive / passive : null };
}

/** Nombre y explicación de cada estadística, para la pantalla. */
export const STAT_INFO: Readonly<Record<StatKey | 'af', { label: string; help: string }>> = {
  vpip: {
    label: 'VPIP',
    help: 'Manos en las que pusiste plata por voluntad propia preflop (pagar o subir).',
  },
  pfr: { label: 'PFR', help: 'Manos en las que subiste preflop.' },
  threeBet: { label: '3-bet', help: 'Veces que resubiste cuando alguien abrió antes que vos.' },
  foldTo3Bet: {
    label: 'Fold a 3-bet',
    help: 'Veces que tiraste la mano cuando abriste y te resubieron.',
  },
  cbet: {
    label: 'C-bet',
    help: 'Veces que apostaste el flop después de ser el último en subir preflop.',
  },
  wtsd: { label: 'WTSD', help: 'De las manos en que viste el flop, cuántas llegaron al showdown.' },
  wsd: { label: 'W$SD', help: 'De las manos que llegaron al showdown, en cuántas cobraste.' },
  wwsf: { label: 'WWSF', help: 'De las manos en que viste el flop, en cuántas cobraste.' },
  af: { label: 'AF', help: 'Agresión postflop: apuestas y subidas por cada vez que pagaste.' },
};
