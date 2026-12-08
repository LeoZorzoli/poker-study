import { describe, expect, it } from 'vitest';
import { cardStr } from '../engine';
import { newRegistry, playerLabel, type RivalRegistry } from './anonymize';
import { parseAmount } from './money';
import { parseHistory, splitHands } from './parse';
import { assignPositions } from './positions';
import { heroNetBb, invested, netResult } from './results';
import { verifyHand } from './verify';

/**
 * Mano con nicks inventados y difíciles a propósito: con espacios, con dos puntos, uno que es
 * una palabra del formato ("calls") y uno que es prefijo de otro ("Pepe" y "Pepe Grillo").
 */
const STARS = `PokerStars Hand #1001:  Hold'em No Limit ($0.05/$0.10 USD) - 2026/12/01 9:05:00 ET
Table 'Prueba' 6-max Seat #2 is the button
Seat 1: calls ($10 in chips)
Seat 2: Pepe ($10 in chips)
Seat 3: Pepe Grillo ($10 in chips)
Seat 4: el: raro ($10 in chips)
Seat 5: Mi Nick ($10 in chips)
Pepe Grillo: posts small blind $0.05
el: raro: posts big blind $0.10
*** HOLE CARDS ***
Dealt to Mi Nick [Kc Kd]
Mi Nick: raises $0.20 to $0.30
calls: calls $0.30
Pepe: folds
Pepe Grillo said, "vamos Pepe Grillo"
Pepe Grillo: folds
el: raro: folds
*** FLOP *** [2c 7h Jd]
calls: checks
Mi Nick: bets $0.50
calls: folds
Uncalled bet ($0.50) returned to Mi Nick
Mi Nick collected $0.72 from pot
*** SUMMARY ***
Total pot $0.75 | Rake $0.03
Board [2c 7h Jd]
Seat 1: calls folded on the Flop
Seat 2: Pepe (button) folded before Flop (didn't bet)
Seat 3: Pepe Grillo (small blind) folded before Flop
Seat 4: el: raro (big blind) folded before Flop
Seat 5: Mi Nick collected ($0.72)`;

const NICKS = ['calls', 'Pepe', 'Pepe Grillo', 'el: raro', 'Mi Nick'];

const parse = (text: string, registry: RivalRegistry = newRegistry(), heroName?: string) =>
  parseHistory(text, { registry, keepText: true, ...(heroName ? { heroName } : {}) });

describe('parseHistory', () => {
  it('lee una mano de PokerStars con nicks difíciles', async () => {
    const r = await parse(STARS);
    expect(r.errors).toEqual([]);
    const [h] = r.hands;
    expect(h).toMatchObject({
      site: 'pokerstars',
      id: '1001',
      playedAt: '2026-12-01 09:05:00',
      table: { name: 'Prueba', max: 6, buttonSeat: 2 },
      stakes: { sb: 5, bb: 10, ante: 0, currency: 'USD' },
      heroSeat: 5,
      uncalled: [{ seat: 5, amount: 50 }],
      collected: [{ seat: 5, amount: 72 }],
      pot: { total: 75, rake: 3, fees: 0 },
    });
    expect(h!.boards[0]!.map(cardStr)).toEqual(['2c', '7h', 'Jd']);
    expect(h!.players.map((p) => [p.seat, playerLabel(p), p.position])).toEqual([
      [1, 'Villano-CO #1', 'CO'],
      [2, 'Villano-BTN #2', 'BTN'],
      [3, 'Villano-SB #3', 'SB'],
      [4, 'Villano-BB #4', 'BB'],
      [5, 'Hero', 'HJ'],
    ]);
    // "calls: calls $0.30" es el jugador "calls" pagando.
    expect(h!.actions.filter((a) => a.seat === 1).map((a) => a.type)).toEqual([
      'call',
      'check',
      'fold',
    ]);
    expect(h!.actions.find((a) => a.type === 'raise')).toMatchObject({
      seat: 5,
      amount: 30,
      to: 30,
    });
    expect(h!.players.find((p) => p.hero)!.cards!.map(cardStr)).toEqual(['Kc', 'Kd']);
    expect(invested(h!, 5)).toBe(30);
    expect(netResult(h!, 5)).toBe(42);
    expect(heroNetBb(h!)).toBeCloseTo(4.2);
    expect(verifyHand(h!, r.texts[0])).toEqual([]);
  });

  it('ningún nick sale del parser: ni en las manos, ni en el texto, ni en la tabla de rivales', async () => {
    const registry = newRegistry();
    const r = await parse(STARS, registry);
    const out = JSON.stringify(r) + JSON.stringify(registry);
    // "calls" también es una palabra del formato: se chequea que no quede como nombre.
    for (const nick of NICKS.filter((n) => n !== 'calls')) expect(out).not.toContain(nick);
    expect(r.texts[0]).not.toMatch(/^(?:Seat \d+: )?calls\b/m);
    // El chat se descarta entero.
    expect(r.texts[0]).not.toContain('said');
    expect(r.texts[0]).toContain('Villano-BB #4: posts big blind $0.10');
    expect(r.texts[0]).toContain('Uncalled bet ($0.50) returned to Hero');
  });

  it('el texto anonimizado se vuelve a leer igual', async () => {
    const first = await parse(STARS);
    const again = await parse(first.texts[0]!);
    const strip = (h: (typeof first.hands)[number]) => ({
      ...h,
      players: h.players.map((p) => p.position),
    });
    expect(again.errors).toEqual([]);
    expect(strip(again.hands[0]!)).toEqual(strip(first.hands[0]!));
  });

  it('Hero: por el nick indicado, o el único con cartas a la vista', async () => {
    expect((await parse(STARS, newRegistry(), 'Mi Nick')).hands[0]!.heroSeat).toBe(5);
    // Si el nick indicado no tiene cartas, la mano no es desde su punto de vista.
    const other = await parse(STARS, newRegistry(), 'Pepe');
    expect(other.errors).toEqual([
      { index: 1, handId: '1001', reason: 'no están las cartas de Hero' },
    ]);

    const noCards = STARS.replace('Dealt to Mi Nick [Kc Kd]', 'Dealt to Mi Nick');
    const r2 = await parse(noCards);
    expect(r2.hands).toEqual([]);
    expect(r2.errors).toEqual([
      { index: 1, reason: expect.stringContaining('no se encontró a Hero') },
    ]);
  });

  it('el mismo rival conserva su número entre manos y archivos', async () => {
    const registry = newRegistry();
    const a = await parse(STARS, registry);
    const b = await parse(STARS.replace('#1001', '#1002').replace('Seat #2', 'Seat #3'), registry);
    const num = (r: typeof a, seat: number) =>
      r.hands[0]!.players.find((p) => p.seat === seat)!.rival;
    expect(num(b, 3)).toBe(num(a, 3));
    // Cambió el botón: el mismo rival ahora tiene otra posición, con el mismo número.
    expect(a.hands[0]!.players.find((p) => p.seat === 3)!.position).toBe('SB');
    expect(b.hands[0]!.players.find((p) => p.seat === 3)!.position).toBe('BTN');
    expect(registry.next).toBe(5);
    // Con otra tabla (otro usuario, otra sal) la numeración vuelve a empezar.
    expect(num(await parse(STARS), 4)).toBe(4);
  });

  it('una mano rota no frena las demás, y el error no trae nicks', async () => {
    const broken = STARS.replace('#1001', '#1000').replace(
      'el: raro: folds',
      'el: raro: posts straddle $0.20',
    );
    const cut = STARS.replace('#1001', '#999').slice(0, STARS.indexOf('*** SUMMARY ***'));
    const r = await parse([broken, cut, STARS].join('\n\n'));
    expect(r.hands.map((h) => h.id)).toEqual(['1001']);
    expect(r.errors).toEqual([
      { index: 1, handId: '1000', reason: 'acción no reconocida: "posts straddle N"' },
      { index: 2, handId: '999', reason: 'falta el resumen (¿mano cortada?)' },
    ]);
  });

  it('avisa si el archivo es de una sala que todavía no se lee', async () => {
    const r = await parse(
      'Winamax Poker - CashGame - HandId: #123 - Holdem no limit (0.01€/0.02€)',
    );
    expect(r.errors[0]!.reason).toMatch(
      /^Es un historial de Winamax: todavía no se puede importar/,
    );
    expect((await parse('hola')).errors[0]!.reason).toBe(
      'No se encontraron manos de GGPoker ni de PokerStars.',
    );
  });

  it('corta las manos por encabezado y no por líneas vacías', () => {
    const hands = splitHands(`basura\n${STARS}\n${STARS}`.replace(/\n/g, '\r\n'));
    expect(hands.map((h) => [h.index, h.dialect.site, h.lines.length])).toEqual([
      [1, 'pokerstars', 31],
      [2, 'pokerstars', 31],
    ]);
  });
});

describe('posiciones', () => {
  const pos = (seats: number[], button: number, max: number) =>
    Object.fromEntries(assignPositions(seats, button, max));

  it('mesas llenas: los mismos nombres que el motor', () => {
    expect(pos([1, 2, 3, 4, 5, 6], 4, 6)).toEqual({
      5: 'SB',
      6: 'BB',
      1: 'UTG',
      2: 'HJ',
      3: 'CO',
      4: 'BTN',
    });
    expect(Object.values(pos([1, 2, 3, 4, 5, 6, 7, 8, 9], 9, 9))).toEqual([
      'SB',
      'BB',
      'UTG',
      'UTG+1',
      'UTG+2',
      'LJ',
      'HJ',
      'CO',
      'BTN',
    ]);
  });

  it('mesas incompletas: por la cantidad de jugadores que quedan por hablar', () => {
    expect(pos([1, 2, 4, 5, 6], 2, 6)).toEqual({ 4: 'SB', 5: 'BB', 6: 'HJ', 1: 'CO', 2: 'BTN' });
    expect(pos([2, 4, 6, 7, 8, 9], 2, 9)).toEqual({
      4: 'SB',
      6: 'BB',
      7: 'LJ',
      8: 'HJ',
      9: 'CO',
      2: 'BTN',
    });
  });

  it('heads-up: el botón es la ciega chica; botón muerto: la SB es el primero después', () => {
    expect(pos([3, 5], 5, 6)).toEqual({ 5: 'SB', 3: 'BB' });
    expect(pos([1, 2, 4, 5], 3, 6)).toEqual({ 4: 'SB', 5: 'BB', 1: 'CO', 2: 'BTN' });
  });

  it('rechaza más jugadores que nombres', () => {
    expect(() => assignPositions([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 1, 10)).toThrow('máximo es 9');
  });
});

describe('montos', () => {
  it('a centavos, sin punto flotante', () => {
    expect(parseAmount('$0.1')).toBe(10);
    expect(parseAmount('$25')).toBe(2500);
    expect(parseAmount('€1,234.56')).toBe(123456);
    expect(parseAmount('0.005')).toBe(1);
    expect(parseAmount('1500')).toBe(150000);
    expect(() => parseAmount('$abc')).toThrow('monto inválido');
  });
});
