/**
 * Salas soportadas.
 *
 * GGPoker y PokerStars, igual que muchas otras salas, escriben el historial en el mismo formato
 * de texto ("familia PokerStars"): asientos, `Nombre: acción`, `*** FLOP ***`, `*** SUMMARY ***`.
 * Lo único que cambia es el encabezado de cada mano, así que cada sala es un "dialecto" que sabe
 * leer su encabezado, y el cuerpo lo lee un solo parser (`parse.ts`).
 *
 * Para sumar una sala de esta familia alcanza con agregar su dialecto acá y un fixture.
 */
import { currencyOf, HandError, parseAmount } from './money';
import type { SiteId, Stakes } from './types';

export interface HandHeader {
  id: string;
  playedAt: string;
  stakes: Stakes;
}

/** El encabezado se leyó, pero la mano es de un juego que todavía no se analiza. */
export interface Skip {
  skip: string;
}

export interface Dialect {
  site: SiteId;
  name: string;
  /** La línea empieza una mano de esta sala. */
  isHeader(line: string): boolean;
  header(line: string): HandHeader | Skip;
}

const DATE = /(\d{4})\/(\d{2})\/(\d{2}) (\d{1,2}):(\d{2}):(\d{2})/;

function playedAt(text: string): string {
  const m = DATE.exec(text);
  if (!m) throw new HandError('fecha inválida');
  const [, y, mo, d, h, mi, s] = m;
  return `${y}-${mo}-${d} ${(h ?? '').padStart(2, '0')}:${mi}:${s}`;
}

/**
 * Juego y ciegas: `Hold'em No Limit ($0.1/$0.25)`, con ante entre paréntesis en GG
 * (`($0.1/$0.25($0.05))`) y moneda al final en Stars (`($0.01/$0.02 USD)`).
 */
function cashGame(game: string): Stakes | Skip {
  if (/Tournament|Torneo/i.test(game)) return { skip: 'Torneos: todavía no se analizan' };
  const m = /^Hold'em No Limit \(([^/()]+)\/([^/()\s]+)(?:\(([^()]+)\))?(?: ([A-Z]{3}))?\)$/.exec(
    game.trim(),
  );
  if (!m?.[1] || !m[2]) {
    const name = game.replace(/\(.*$/, '').trim() || 'Otro juego';
    return { skip: `${name}: por ahora solo se analiza Hold'em No Limit` };
  }
  return {
    sb: parseAmount(m[1]),
    bb: parseAmount(m[2]),
    ante: m[3] ? parseAmount(m[3]) : 0,
    currency: m[4] ?? currencyOf(m[1]),
  };
}

function header(re: RegExp, line: string): HandHeader | Skip {
  const m = re.exec(line);
  if (!m?.[1] || !m[2]) throw new HandError('encabezado inválido');
  const stakes = cashGame(m[2]);
  if ('skip' in stakes) return stakes;
  return { id: m[1], playedAt: playedAt(line), stakes };
}

/** `Poker Hand #HD000001: Hold'em No Limit ($0.1/$0.25) - 2026/12/01 20:00:00` */
const GG_HEADER = /^Poker Hand #([A-Z]*\d+): (.+?) - \d{4}\/\d{2}\/\d{2} /;

/**
 * `PokerStars Hand #254321987654:  Hold'em No Limit ($0.01/$0.02 USD) - 2026/12/01 19:15:03 ET`
 * También `PokerStars Zoom Hand #…` y `PokerStars Home Game Hand #…`.
 */
const STARS_HEADER = /^PokerStars (?:Zoom |Home Game )?Hand #(\d+):\s+(.+?) - \d{4}\/\d{2}\/\d{2} /;

export const DIALECTS: readonly Dialect[] = [
  {
    site: 'ggpoker',
    name: 'GGPoker',
    isHeader: (l) => l.startsWith('Poker Hand #'),
    header: (l) => header(GG_HEADER, l),
  },
  {
    site: 'pokerstars',
    name: 'PokerStars',
    isHeader: (l) => /^PokerStars (?:Zoom |Home Game )?Hand #/.test(l),
    header: (l) => header(STARS_HEADER, l),
  },
];

export function dialectOf(line: string): Dialect | undefined {
  return DIALECTS.find((d) => d.isHeader(line));
}

/**
 * Salas que se reconocen pero todavía no se leen (otro formato de texto, o XML). Sirve para
 * decir "esto es de 888poker y todavía no está soportado" en vez de "archivo vacío".
 */
const UNSUPPORTED: readonly [RegExp, string][] = [
  [/888poker Hand History|^#Game No :/m, '888poker'],
  [/^Winamax Poker - /m, 'Winamax'],
  [/^\*{5} Hand History for Game \d+/m, 'partypoker'],
  [/<session[\s>][\s\S]*<game gamecode=/, 'iPoker'],
  [/^(?:Ignition|Bovada|Bodog) Hand #/m, 'Ignition / Bovada'],
];

export function unsupportedSite(text: string): string | undefined {
  return UNSUPPORTED.find(([re]) => re.test(text))?.[1];
}

export const SUPPORTED_SITES = DIALECTS.map((d) => d.name);
