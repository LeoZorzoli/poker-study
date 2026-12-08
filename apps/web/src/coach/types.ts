/**
 * Modelo de una mano importada de un historial, igual para cualquier sala.
 *
 * Los montos son enteros en centavos de la moneda de la mesa (como en la banca), para no
 * arrastrar errores de punto flotante en pozos, rake y resultados.
 *
 * Ningún nick original llega a este modelo (ADR 0004): el jugador propio es `Hero` y cada
 * rival es `Villano-<posición>`, con un número local fijo para reconocerlo entre manos.
 */
import type { Card, Position } from '../engine';

/** Salas que el parser lee. */
export type SiteId = 'ggpoker' | 'pokerstars';

/** 0 preflop · 1 flop · 2 turn · 3 river. */
export type HandStreet = 0 | 1 | 2 | 3;

export type ActionType =
  /** Ante: plata muerta, no cuenta para igualar apuestas. */
  | 'ante'
  | 'small-blind'
  | 'big-blind'
  /** Ciega perdida que se paga al volver a la mesa: plata muerta. */
  | 'dead-blind'
  | 'fold'
  | 'check'
  | 'call'
  | 'bet'
  | 'raise';

export interface HandAction {
  street: HandStreet;
  seat: number;
  type: ActionType;
  /** Fichas que el jugador agrega al pozo con esta acción (0 en fold y check). */
  amount: number;
  /** En un raise, el total apostado en la calle después de subir. */
  to?: number;
  allIn?: true;
}

export interface HandPlayer {
  seat: number;
  /** `Hero` o `Villano-<posición>`. Para mostrar con el número, usar `playerLabel`. */
  name: string;
  hero: boolean;
  /** Número local fijo del rival (`#12`). Solo en rivales. */
  rival?: number;
  position: Position;
  /** Stack al empezar la mano. */
  stack: number;
  /** Cartas propias, o las que el rival mostró. */
  cards?: Card[];
}

export interface Stakes {
  sb: number;
  bb: number;
  ante: number;
  /** `USD`, `EUR`, `GBP`, o `chips` si el historial no trae moneda. */
  currency: string;
}

/** Seguro de all-in de GGPoker (EV Cashout). Es plata de afuera del pozo. */
export interface Cashout {
  seat: number;
  /** Lo que pagó por asegurar mientras iba adelante (Cashout Risk). */
  paid: number;
  /** Lo que cobró porque iba adelante y perdió. */
  received: number;
}

export interface ParsedHand {
  site: SiteId;
  /** Id de la mano en la sala. */
  id: string;
  /** Fecha y hora como las escribe la sala (`2026-12-06 13:47:22`), sin zona horaria. */
  playedAt: string;
  table: { name: string; max: number; buttonSeat: number };
  stakes: Stakes;
  /** Jugadores repartidos en la mano, en orden de asiento. */
  players: HandPlayer[];
  heroSeat: number;
  actions: HandAction[];
  /** Board de cada corrida: uno, o dos si se corrió dos veces. Vacío si no hubo flop. */
  boards: Card[][];
  /** Apuestas que nadie pagó y volvieron al jugador. */
  uncalled: { seat: number; amount: number }[];
  /** Lo que cobró cada ganador (una entrada por corrida y por pozo). */
  collected: { seat: number; amount: number }[];
  cashouts: Cashout[];
  pot: {
    total: number;
    rake: number;
    /** Otros descuentos del pozo: jackpot, bingo, fortune, tax… */
    fees: number;
  };
}

export interface ParseIssue {
  /** Número de la mano dentro del archivo (desde 1). Nunca el texto: podría traer nicks. */
  index: number;
  handId?: string;
  reason: string;
}

export interface ParseResult {
  hands: ParsedHand[];
  /** Manos que no se pudieron leer, con el motivo. */
  errors: ParseIssue[];
  /** Manos que se saltearon a propósito (otro juego, torneos…), agrupadas por motivo. */
  skipped: Record<string, number>;
}
