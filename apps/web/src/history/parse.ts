/**
 * Parser de historiales de la familia PokerStars (GGPoker, PokerStars…).
 *
 * Trabaja en dos pasadas:
 * 1. Prólogo de cada mano: encabezado, mesa, asientos y quién es Hero. Con eso se juntan los
 *    nicks rivales de todo el archivo y se les asigna su número (SHA-256 es asincrónico).
 * 2. Cuerpo: acciones, boards, pozo y resultado, ya con los nicks reemplazados.
 *
 * Los nicks se reconocen comparando con los de los asientos, del más largo al más corto, y no
 * con una regex: así funcionan nicks con espacios, dos puntos o palabras como "calls".
 *
 * Ningún nick sale de este módulo (ADR 0004): ni en las manos, ni en los errores, ni en el
 * texto anonimizado.
 */
import { parseCards, type Card } from '../engine';
import { HERO, rivalNumbers, villain, type RivalRegistry } from './anonymize';
import { HandError, parseAmount } from './money';
import { assignPositions } from './positions';
import {
  dialectOf,
  SUPPORTED_SITES,
  unsupportedSite,
  type Dialect,
  type HandHeader,
} from './sites';
import type {
  ActionType,
  Cashout,
  HandAction,
  HandPlayer,
  HandStreet,
  ParsedHand,
  ParseResult,
} from './types';

export interface ParseOptions {
  /** Tabla de números de rivales del usuario. Se modifica en el lugar con los nuevos. */
  registry: RivalRegistry;
  /** Nick propio. Si no se indica: el jugador llamado `Hero`, o el único con cartas a la vista. */
  heroName?: string;
  /** Devolver también el texto de cada mano con los nicks reemplazados (para fixtures). */
  keepText?: boolean;
}

export interface ParseOutput extends ParseResult {
  /** Texto anonimizado de cada mano, en el mismo orden que `hands`. Solo con `keepText`. */
  texts: string[];
}

interface RawHand {
  index: number;
  dialect: Dialect;
  lines: string[];
}

interface Seat {
  seat: number;
  nick: string;
  stack: number;
  active: boolean;
}

interface Prologue {
  raw: RawHand;
  header: HandHeader;
  table: ParsedHand['table'];
  seats: Seat[];
  heroNick: string;
  bodyStart: number;
}

/** Corta el texto en manos: cada una empieza en un encabezado de alguna sala conocida. */
export function splitHands(text: string): RawHand[] {
  const out: RawHand[] = [];
  let current: RawHand | undefined;
  for (const raw of text.replace(BOM, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const dialect = dialectOf(line);
    if (dialect) {
      current = { index: out.length + 1, dialect, lines: [line] };
      out.push(current);
    } else {
      current?.lines.push(line);
    }
  }
  return out;
}

const BOM = new RegExp(`^${String.fromCharCode(0xfeff)}`);
const TABLE = /^Table '(.+)' (\d+)-max.*?Seat #(\d+) is the button/;
const SEAT = /^Seat (\d+): (.+) \((\S+) in chips[^)]*\)(.*)$/;
const DEALT_WITH_CARDS = /^Dealt to (.+) \[([^\]]+)\]$/;

function prologue(raw: RawHand, heroName: string | undefined): Prologue | { skip: string } {
  const header = raw.dialect.header(raw.lines[0] ?? '');
  if ('skip' in header) return header;

  const t = TABLE.exec(raw.lines[1] ?? '');
  if (!t?.[1] || !t[2] || !t[3]) throw new HandError('falta la línea de la mesa');
  const table = { name: t[1], max: Number(t[2]), buttonSeat: Number(t[3]) };

  const seats: Seat[] = [];
  let i = 2;
  for (; i < raw.lines.length; i++) {
    const m = SEAT.exec(raw.lines[i] ?? '');
    if (!m?.[1] || !m[2] || !m[3]) break;
    const rest = m[4] ?? '';
    seats.push({
      seat: Number(m[1]),
      nick: m[2],
      stack: parseAmount(m[3]),
      active: !/sitting out|out of hand/i.test(rest),
    });
  }
  if (seats.length < 2) throw new HandError('faltan los asientos');

  const active = seats.filter((s) => s.active);
  const seated = (nick: string | undefined) => active.find((s) => s.nick === nick)?.nick;
  const dealt = raw.lines.map((l) => DEALT_WITH_CARDS.exec(l)?.[1]).filter(Boolean);
  const heroNick =
    seated(heroName) ?? seated(HERO) ?? (dealt.length === 1 ? seated(dealt[0]) : undefined);
  if (!heroNick) throw new HandError('no se encontró a Hero (el jugador con cartas a la vista)');

  return { raw, header, table, seats, heroNick, bodyStart: i };
}

const STREET = /^\*\*\* (?:(FIRST|SECOND|THIRD) )?(FLOP|TURN|RIVER) \*\*\*(.*)$/;
const STREET_NUMBER: Record<string, HandStreet> = { FLOP: 1, TURN: 2, RIVER: 3 };
const RUN: Record<string, number> = { FIRST: 0, SECOND: 1, THIRD: 2 };
const UNCALLED = /^Uncalled bet \((\S+)\) returned to (.+)$/;
const COLLECTED = /^ collected (\S+) from (?:(?:side|main) )?pot(?:-\d+)?$/;
const IGNORED_ACTION =
  /^(?:Chooses to EV Cashout|mucks hand|doesn't show hand|is sitting out|sits out|has timed out|is disconnected|is connected|has returned|leaves the table|will be allowed to play)/;

const cardsIn = (s: string): Card[] =>
  [...s.matchAll(/\[([^\]]+)\]/g)].flatMap((m) => parseCards(m[1] ?? ''));

/** Texto de una acción desconocida sin montos ni cartas, para el mensaje de error. */
const describe = (rest: string) =>
  rest
    .replace(/[$€£]?\d[\d.,]*/g, 'N')
    .replace(/\[[^\]]*\]/g, '[…]')
    .slice(0, 40);

function body(
  p: Prologue,
  numbers: ReadonlyMap<string, number>,
): { hand: ParsedHand; text: string } {
  const { raw, header, table } = p;
  const active = p.seats.filter((s) => s.active);
  const positions = assignPositions(
    active.map((s) => s.seat),
    table.buttonSeat,
    table.max,
  );

  const players: HandPlayer[] = active.map((s) => {
    const position = positions.get(s.seat);
    if (!position) throw new HandError('posición desconocida');
    const hero = s.nick === p.heroNick;
    const rival = numbers.get(s.nick);
    return {
      seat: s.seat,
      name: hero ? HERO : villain(position),
      hero,
      ...(hero || rival === undefined ? {} : { rival }),
      position,
      stack: s.stack,
    };
  });
  const bySeat = new Map(players.map((pl) => [pl.seat, pl]));
  const alias = new Map<string, string>(
    active.map((s) => {
      const pl = bySeat.get(s.seat) as HandPlayer;
      return [s.nick, pl.rival === undefined ? pl.name : `${pl.name} #${pl.rival}`];
    }),
  );
  const nicks = [...p.seats].sort((a, b) => b.nick.length - a.nick.length);

  /** Jugador al principio de `s`, seguido de ":", espacio o fin de línea. */
  const leading = (s: string): { seat: Seat; rest: string } | undefined => {
    for (const seat of nicks) {
      if (!s.startsWith(seat.nick)) continue;
      const rest = s.slice(seat.nick.length);
      if (rest === '' || rest[0] === ':' || rest[0] === ' ') return { seat, rest };
    }
    return undefined;
  };
  const inHand = (seat: number): HandPlayer => {
    const pl = bySeat.get(seat);
    if (!pl) throw new HandError('acción de un jugador que no está en la mano');
    return pl;
  };

  const actions: HandAction[] = [];
  const uncalled: ParsedHand['uncalled'] = [];
  const collected: ParsedHand['collected'] = [];
  const cashouts = new Map<number, Cashout>();
  const boards: Card[][] = [];
  const pot = { total: -1, rake: 0, fees: 0 };
  const committed = new Map<number, number>();
  let street: HandStreet = 0;
  let summary = false;
  const text: string[] = [];

  const act = (seat: number, type: ActionType, amount: number, extra: Partial<HandAction> = {}) => {
    actions.push({ street, seat, type, amount, ...extra });
    if (type !== 'ante' && type !== 'dead-blind') {
      committed.set(seat, (committed.get(seat) ?? 0) + amount);
    }
  };
  const cashout = (seat: number) => {
    let c = cashouts.get(seat);
    if (!c) cashouts.set(seat, (c = { seat, paid: 0, received: 0 }));
    return c;
  };

  /** Una línea con la acción de un jugador (`Nick: acción`). */
  const playerAction = (seat: number, rest: string) => {
    const allIn = rest.endsWith(' and is all-in') ? ({ allIn: true } as const) : {};
    const a = rest.replace(/ and is all-in$/, '');
    let m: RegExpExecArray | null;
    if ((m = /^posts the ante (\S+)$/.exec(a))) act(seat, 'ante', parseAmount(m[1] ?? ''));
    else if ((m = /^posts small blind (\S+)$/.exec(a)))
      act(seat, 'small-blind', parseAmount(m[1] ?? ''), allIn);
    else if ((m = /^posts big blind (\S+)$/.exec(a)))
      act(seat, 'big-blind', parseAmount(m[1] ?? ''), allIn);
    else if ((m = /^posts missed blind (\S+)$/.exec(a)))
      act(seat, 'dead-blind', parseAmount(m[1] ?? ''));
    else if ((m = /^posts small & big blinds (\S+)$/.exec(a))) {
      const total = parseAmount(m[1] ?? '');
      const live = Math.min(header.stakes.bb, total);
      if (total > live) act(seat, 'dead-blind', total - live);
      act(seat, 'big-blind', live, allIn);
    } else if ((m = /^folds(?: \[([^\]]+)\])?$/.exec(a))) {
      act(seat, 'fold', 0);
      if (m[1]) inHand(seat).cards = parseCards(m[1]);
    } else if (a === 'checks') act(seat, 'check', 0);
    else if ((m = /^calls (\S+)$/.exec(a))) act(seat, 'call', parseAmount(m[1] ?? ''), allIn);
    else if ((m = /^bets (\S+)$/.exec(a))) act(seat, 'bet', parseAmount(m[1] ?? ''), allIn);
    else if ((m = /^raises (\S+) to (\S+)$/.exec(a))) {
      const to = parseAmount(m[2] ?? '');
      const amount = to - (committed.get(seat) ?? 0);
      if (amount <= 0) throw new HandError('raise menor a lo ya apostado');
      act(seat, 'raise', amount, { to, ...allIn });
    } else if ((m = /^shows \[([^\]]+)\]/.exec(a))) inHand(seat).cards = parseCards(m[1] ?? '');
    else if ((m = /^Pays Cashout Risk \((\S+)\)$/.exec(a)))
      cashout(seat).paid += parseAmount(m[1] ?? '');
    else if ((m = /^Receives Cashout \((\S+)\)$/.exec(a)))
      cashout(seat).received += parseAmount(m[1] ?? '');
    else if (!IGNORED_ACTION.test(a)) throw new HandError(`acción no reconocida: "${describe(a)}"`);
  };

  /** Reescribe una línea con alias. `null` la saca del texto (chat, o algo con un nick suelto). */
  const anonymize = (line: string): string | null => {
    const rename = (prefix: string, s: string) => {
      const lead = leading(s);
      if (!lead) return undefined;
      const name = alias.get(lead.seat.nick);
      return name === undefined ? null : prefix + name + lead.rest;
    };
    let m: RegExpExecArray | null;
    let out: string | null | undefined;
    if ((m = /^(Seat \d+: )(.*)$/.exec(line))) out = rename(m[1] ?? '', m[2] ?? '');
    else if (line.startsWith('Dealt to ')) out = rename('Dealt to ', line.slice(9));
    else if ((m = UNCALLED.exec(line))) {
      const name = alias.get(m[2] ?? '');
      out = name === undefined ? null : `Uncalled bet (${m[1]}) returned to ${name}`;
    } else {
      const lead = leading(line);
      if (lead && lead.rest.startsWith(' said, ')) out = null;
      else out = rename('', line);
    }
    if (out !== undefined) return out;
    return p.seats.some((s) => line.includes(s.nick)) ? null : line;
  };

  for (const line of raw.lines.slice(0, p.bodyStart)) {
    const out = anonymize(line);
    if (out !== null) text.push(out);
  }

  for (const line of raw.lines.slice(p.bodyStart)) {
    const out = anonymize(line);
    if (out !== null) text.push(out);

    if (summary) {
      if (line.startsWith('Total pot ')) {
        const [first = '', ...parts] = line.split('|').map((s) => s.trim());
        pot.total = parseAmount(/^Total pot (\S+)/.exec(first)?.[1] ?? '');
        for (const part of parts) {
          const m = /^(.+?) (\S+)$/.exec(part);
          if (!m?.[1] || !m[2]) continue;
          if (m[1].toLowerCase() === 'rake') pot.rake += parseAmount(m[2]);
          else pot.fees += parseAmount(m[2]);
        }
      }
      continue;
    }

    let m: RegExpExecArray | null;
    if (line === '*** SUMMARY ***') summary = true;
    else if ((m = STREET.exec(line))) {
      const next: HandStreet = STREET_NUMBER[m[2] ?? ''] ?? street;
      const run = RUN[m[1] ?? 'FIRST'] ?? 0;
      if (run === 0 && next !== street) committed.clear();
      if (run === 0) street = next;
      boards[run] = cardsIn(m[3] ?? '');
    } else if (line.startsWith('***')) continue;
    else if (line.startsWith('Dealt to ')) {
      const lead = leading(line.slice(9));
      const cards = /\[([^\]]+)\]$/.exec(line)?.[1];
      if (lead && cards) {
        inHand(lead.seat.seat).cards = parseCards(cards);
      }
    } else if ((m = UNCALLED.exec(line))) {
      const seat = p.seats.find((s) => s.nick === m?.[2]);
      if (!seat) throw new HandError('apuesta devuelta a un jugador desconocido');
      uncalled.push({ seat: seat.seat, amount: parseAmount(m[1] ?? '') });
    } else {
      const lead = leading(line);
      if (!lead) continue; // líneas generales: "Hand was run two times", avisos de la mesa…
      if (lead.rest.startsWith(': ')) playerAction(inHand(lead.seat.seat).seat, lead.rest.slice(2));
      else if ((m = COLLECTED.exec(lead.rest))) {
        collected.push({ seat: inHand(lead.seat.seat).seat, amount: parseAmount(m[1] ?? '') });
      }
      // El resto ("said", "joins the table"…) no cambia la mano.
    }
  }

  if (pot.total < 0) throw new HandError('falta el resumen (¿mano cortada?)');
  const hero = players.find((pl) => pl.hero) as HandPlayer;
  if (hero.cards?.length !== 2) throw new HandError('no están las cartas de Hero');

  return {
    hand: {
      site: raw.dialect.site,
      id: header.id,
      playedAt: header.playedAt,
      table,
      stakes: header.stakes,
      players,
      heroSeat: hero.seat,
      actions,
      boards: boards.filter(Boolean),
      uncalled,
      collected,
      cashouts: [...cashouts.values()],
      pot,
    },
    text: text.join('\n'),
  };
}

const reasonOf = (e: unknown) => (e instanceof HandError ? e.message : 'formato inesperado');

/** Lee un historial completo (uno o varios archivos concatenados). */
export async function parseHistory(text: string, opts: ParseOptions): Promise<ParseOutput> {
  const out: ParseOutput = { hands: [], errors: [], skipped: {}, texts: [] };
  const raws = splitHands(text);
  if (raws.length === 0) {
    const other = unsupportedSite(text);
    out.errors.push({
      index: 0,
      reason: other
        ? `Es un historial de ${other}: todavía no se puede importar (por ahora: ${SUPPORTED_SITES.join(' y ')}).`
        : `No se encontraron manos de ${SUPPORTED_SITES.join(' ni de ')}.`,
    });
    return out;
  }

  const pre = raws.map((raw) => {
    try {
      return prologue(raw, opts.heroName);
    } catch (e) {
      return { index: raw.index, error: reasonOf(e) };
    }
  });
  const rivals = pre.flatMap((x) =>
    'seats' in x ? x.seats.filter((s) => s.active && s.nick !== x.heroNick).map((s) => s.nick) : [],
  );
  const numbers = await rivalNumbers(opts.registry, rivals);

  for (const x of pre) {
    if ('skip' in x) out.skipped[x.skip] = (out.skipped[x.skip] ?? 0) + 1;
    else if ('error' in x) out.errors.push({ index: x.index, reason: x.error });
    else {
      try {
        const { hand, text: anon } = body(x, numbers);
        out.hands.push(hand);
        if (opts.keepText) out.texts.push(anon);
      } catch (e) {
        out.errors.push({ index: x.raw.index, handId: x.header.id, reason: reasonOf(e) });
      }
    }
  }
  return out;
}
