/**
 * Anonimización de rivales (ADR 0004).
 *
 * Cada rival se llama `Villano-<posición>` y además tiene un número fijo (`#12`) para
 * reconocerlo entre manos. El número sale de una tabla local `SHA-256(sal + nick) → número`:
 * el nick no se guarda, y la sal es aleatoria y queda solo en el navegador del usuario.
 */
import type { Position } from '../engine';
import type { HandPlayer } from './types';

export interface RivalRegistry {
  /** Sal aleatoria, una por usuario. */
  salt: string;
  /** Hash del nick → número del rival. */
  ids: Record<string, number>;
  /** Próximo número a asignar. */
  next: number;
}

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function newRegistry(): RivalRegistry {
  return { salt: toHex(crypto.getRandomValues(new Uint8Array(16))), ids: {}, next: 1 };
}

async function hashNick(salt: string, nick: string): Promise<string> {
  const data = new TextEncoder().encode(salt + nick);
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}

/**
 * Número de cada rival, en el orden en que aparecen. Los nuevos se agregan a la tabla, que se
 * modifica en el lugar. El mapa que devuelve tiene nicks: no tiene que salir del parser.
 */
export async function rivalNumbers(
  registry: RivalRegistry,
  nicks: readonly string[],
): Promise<Map<string, number>> {
  const unique = [...new Set(nicks)];
  const hashes = await Promise.all(unique.map((n) => hashNick(registry.salt, n)));
  const out = new Map<string, number>();
  unique.forEach((nick, i) => {
    const h = hashes[i] as string;
    let id = registry.ids[h];
    if (id === undefined) {
      id = registry.next++;
      registry.ids[h] = id;
    }
    out.set(nick, id);
  });
  return out;
}

export const HERO = 'Hero';

export const villain = (position: Position): string => `Villano-${position}`;

/** Nombre para mostrar: `Hero` o `Villano-UTG #12`. */
export function playerLabel(p: Pick<HandPlayer, 'name' | 'rival'>): string {
  return p.rival === undefined ? p.name : `${p.name} #${p.rival}`;
}

/** Los únicos nombres de jugador que pueden aparecer en un fixture o salir del parser. */
export const ANONYMOUS_NAME =
  /^(?:Hero|Villano-(?:UTG\+1|UTG\+2|UTG|LJ|HJ|CO|BTN|SB|BB)(?: #\d+)?)$/;
