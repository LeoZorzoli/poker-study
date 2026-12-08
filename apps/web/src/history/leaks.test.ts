import { describe, expect, it } from 'vitest';
import { newRegistry } from './anonymize';
import { findLeaks, preflopDecisions } from './leaks';
import { parseHistory } from './parse';
import { rowOf } from './summary';
import gg from './fixtures/ggpoker.txt?raw';

/**
 * Mano inventada de 3 jugadores en una mesa de 6 (BTN, SB y BB), formato de PokerStars.
 * En `lines`, `{BTN}`, `{SB}` y `{BB}` se cambian por el nombre de cada asiento.
 */
const hand = (id: number, heroSeat: 1 | 3, cards: string, lines: string, pot: string) => {
  const names: Record<string, string> = {
    BTN: heroSeat === 1 ? 'Hero' : 'Villano-BTN #1',
    SB: 'Villano-SB #2',
    BB: heroSeat === 3 ? 'Hero' : 'Villano-BB #3',
  };
  const n = (s: string) => s.replace(/\{(BTN|SB|BB)\}/g, (_, k: string) => names[k] ?? k);
  return n(`PokerStars Hand #${id}:  Hold'em No Limit ($0.05/$0.10 USD) - 2026/12/01 10:00:00 ET
Table 'Prueba' 6-max Seat #1 is the button
Seat 1: {BTN} ($10 in chips)
Seat 2: {SB} ($10 in chips)
Seat 3: {BB} ($10 in chips)
{SB}: posts small blind $0.05
{BB}: posts big blind $0.10
*** HOLE CARDS ***
Dealt to Hero [${cards}]
${lines}
*** SUMMARY ***
Total pot ${pot} | Rake $0
`);
};

/** Hero en el BTN entra pagando la ciega con 7-2 y se retira ante la subida de la BB. */
const limp = (id: number) =>
  hand(
    id,
    1,
    '7h 2c',
    `Hero: calls $0.10
{SB}: folds
{BB}: raises $0.30 to $0.40
Hero: folds
Uncalled bet ($0.30) returned to {BB}
{BB} collected $0.25 from pot`,
    '$0.25',
  );

const rows = async (text: string) =>
  (await parseHistory(text, { registry: newRegistry() })).hands.map(rowOf);

describe('decisiones preflop contra los rangos del entrenador', () => {
  it('abrir, pagar la ciega, defender y seguir ante un 3-bet', async () => {
    const text = [
      // Abre 7-2 desde el BTN: el rango dice tirar.
      hand(
        1,
        1,
        '7h 2c',
        `Hero: raises $0.20 to $0.30
{SB}: folds
{BB}: folds
Uncalled bet ($0.20) returned to Hero
Hero collected $0.25 from pot`,
        '$0.25',
      ),
      limp(2),
      // En la BB paga la apertura del BTN con 7-2: el rango dice tirar.
      hand(
        3,
        3,
        '7h 2c',
        `{BTN}: raises $0.20 to $0.30
{SB}: folds
Hero: calls $0.20
*** FLOP *** [Kc 9d 4s]
Hero: checks
{BTN}: bets $0.40
Hero: folds
Uncalled bet ($0.40) returned to {BTN}
{BTN} collected $0.65 from pot`,
        '$0.65',
      ),
      // Abre AK, le resuben y sigue: lo que dice el rango.
      hand(
        4,
        1,
        'Ah Kd',
        `Hero: raises $0.20 to $0.30
{SB}: raises $0.70 to $1
{BB}: folds
Hero: calls $0.70
*** FLOP *** [2c 7h 9d]
{SB}: bets $1
Hero: folds
Uncalled bet ($1) returned to {SB}
{SB} collected $2.10 from pot`,
        '$2.10',
      ),
      // Walk en la BB: no hay decisión.
      hand(
        5,
        3,
        '7h 2c',
        `{BTN}: folds
{SB}: folds
Uncalled bet ($0.05) returned to Hero
Hero collected $0.10 from pot`,
        '$0.10',
      ),
      // Paga la SB antes que Hero: ya no es una apertura limpia, no se juzga.
      hand(
        6,
        3,
        '7h 2c',
        `{BTN}: raises $0.20 to $0.30
{SB}: calls $0.25
Hero: folds
{BTN} collected $0.70 from pot`,
        '$0.70',
      ),
    ].join('\n\n');
    const decisions = (await rows(text)).map((r) =>
      preflopDecisions(r).map(({ spot, pos, code, expected, actual }) => ({
        spot,
        pos,
        code,
        expected,
        actual,
      })),
    );
    expect(decisions).toEqual([
      [{ spot: 'rfi', pos: 'BTN', code: '72o', expected: 'fold', actual: 'raise' }],
      [{ spot: 'rfi', pos: 'BTN', code: '72o', expected: 'fold', actual: 'call' }],
      [{ spot: 'vso', pos: 'BB', code: '72o', expected: 'fold', actual: 'call' }],
      [
        { spot: 'rfi', pos: 'BTN', code: 'AKo', expected: 'raise', actual: 'raise' },
        { spot: 'vs3bet', pos: 'BTN', code: 'AKo', expected: 'call', actual: 'call' },
      ],
      [],
      [],
    ]);
  });

  it('las manos inventadas de GG: cada decisión tiene cartas, spot y posición de Hero', async () => {
    const list = (await rows(gg)).flatMap(preflopDecisions);
    expect(list.length).toBeGreaterThan(0);
    for (const d of list) {
      expect(d.code).toMatch(/^[AKQJT2-9]{2}[so]?$/);
      expect(['rfi', 'vso', 'vs3bet']).toContain(d.spot);
    }
  });
});

describe('reporte de leaks', () => {
  it('un error que se repite es un leak, con números, ejemplos y dónde practicarlo', async () => {
    const r = findLeaks(
      await rows(Array.from({ length: 20 }, (_, i) => limp(100 + i)).join('\n\n')),
    );
    expect(r.checked).toBe(20);
    expect(r.matched).toBe(0);
    const leak = r.leaks.find((l) => l.id === 'limp');
    expect(leak).toMatchObject({
      severity: 'strong',
      hits: 20,
      base: 20,
      examples: ['72o ×20'],
      practice: { pos: 'BTN', type: 'rfi' },
    });
    expect(leak?.what).toBe(
      'En 20 manos en que fuiste el primero en entrar, pagaste la ciega 20 veces (100 %). Sobre todo desde BTN (20).',
    );
    expect(leak?.keys).toHaveLength(20);
    expect(leak?.bb).toBeCloseTo(-20);
  });

  it('lo que hace bien también se detalla, con su número y por qué suma', async () => {
    const open = (id: number) =>
      hand(
        id,
        1,
        'Ah Kd',
        `Hero: raises $0.20 to $0.30
{SB}: folds
{BB}: folds
Uncalled bet ($0.20) returned to Hero
Hero collected $0.25 from pot`,
        '$0.25',
      );
    const r = findLeaks(
      await rows(Array.from({ length: 20 }, (_, i) => open(300 + i)).join('\n\n')),
    );
    expect(r.leaks).toEqual([]);
    expect(r.good).toEqual([
      {
        title: 'Seguís tu rango de apertura',
        value: '100 % de 20',
        what: 'Cuando fuiste el primero en entrar, hiciste lo que dice tu rango (abrir o tirar) en 20 de 20 manos.',
        why: expect.stringContaining('base de todo'),
      },
    ]);
  });

  it('con poca muestra no se juzga', async () => {
    const r = findLeaks(
      await rows(Array.from({ length: 10 }, (_, i) => limp(200 + i)).join('\n\n')),
    );
    expect(r.leaks).toEqual([]);
    expect(r.good).toEqual([]);
  });
});
