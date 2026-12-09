import { describe, expect, it } from 'vitest';
import { generateHands } from '../trainer/generator';
import type { AnswerRecord } from '../trainer/progress';
import { gradeAnswer } from '../trainer/table';
import type { DecisionNode, Hand, Option } from '../trainer/types';
import {
  type Played,
  diagnose,
  diagnoseAnswers,
  familyOf,
  GOOD_ACC,
  MIN_BASE,
  resolveAnswer,
} from './diagnosis';

const HANDS = generateHands(600, 20261208);
const BY_ID = new Map(HANDS.map((h) => [h.id, h]));

interface Spot {
  hand: Hand;
  ni: number;
  node: DecisionNode;
}
const SPOTS: Spot[] = HANDS.flatMap((hand) => hand.nodes.map((node, ni) => ({ hand, ni, node })));

/** Respuesta nueva (con elección y decisión). */
function answer({ hand, ni, node }: Spot, choice: Option, ts = 1000): AnswerRecord {
  const grade = gradeAnswer(node, choice);
  return [hand.id, node.s, hand.n, hand.hp, grade, hand.t, ts, choice, ni];
}
/** Respuesta como las de antes del hito 2.6: sin elección ni decisión. */
function legacy(s: Spot, choice: Option): AnswerRecord {
  return answer(s, choice).slice(0, 7) as AnswerRecord;
}

const spotsWhere = (f: (s: Spot) => boolean) => SPOTS.filter(f);

describe('resolver una respuesta', () => {
  it('una respuesta nueva trae su elección y su decisión', () => {
    const s = SPOTS.find((x) => x.ni > 0)!;
    const p = resolveAnswer(answer(s, s.node.best), BY_ID)!;
    expect(p.node).toBe(s.node);
    expect(p.choice).toBe(s.node.best);
    expect(p.grade).toBe(2);
    expect(p.family).toBe(familyOf(s.hand, s.node));
  });

  it('en una respuesta vieja se deduce la elección si hay una sola posibilidad', () => {
    // Abrir o tirar: si fue error, se eligió la otra opción.
    const s = SPOTS.find((x) => x.node.s === 0 && x.hand.t === 'rfi' && x.node.best === 'fold')!;
    const p = resolveAnswer(legacy(s, 'raise'), BY_ID)!;
    expect(p).toMatchObject({ grade: 0, choice: 'raise', family: 'rfi' });
  });

  it('una respuesta vieja ambigua no entra', () => {
    // Ante una apertura con mano para tirar, el error pudo ser pagar o resubir.
    const s = SPOTS.find((x) => x.node.s === 0 && x.hand.t === 'vso' && x.node.best === 'fold')!;
    expect(resolveAnswer(legacy(s, 'call'), BY_ID)).toBeNull();
    // Dos decisiones en la misma calle: no se sabe a cuál corresponde.
    const two = SPOTS.find(
      (x) => x.hand.nodes.filter((n) => n.s === x.node.s).length > 1 && x.node.s > 0,
    )!;
    expect(resolveAnswer(legacy(two, two.node.best), BY_ID)).toBeNull();
    // Una mano que ya no está en la base.
    const gone = answer(SPOTS[0]!, SPOTS[0]!.node.best);
    gone[0] = 999_999;
    expect(resolveAnswer(gone, BY_ID)).toBeNull();
  });
});

describe('diagnóstico', () => {
  it('un error que se repite: pagar apuestas sin el precio', () => {
    const spots = spotsWhere(
      (x) => familyOf(x.hand, x.node) === 'facing' && !x.node.ok.includes('call'),
    );
    expect(spots.length).toBeGreaterThanOrEqual(MIN_BASE);
    const d = diagnoseAnswers(
      spots.map((s, i) => answer(s, 'call', 1000 + i)),
      BY_ID,
    );
    const m = d.mistakes.find((x) => x.id === 'call-no-odds')!;
    expect(m).toMatchObject({ severity: 'strong', hits: spots.length, base: spots.length });
    expect(m.what).toMatch(/Tenías \d+ % de equidad media y el precio pedía \d+ %/);
    expect(m.how).toContain('lo que ponés dividido el bote final');
    expect(m.examples).toEqual([]);
    expect(m.practice).toBeUndefined();
    // La más reciente primero.
    expect(m.handIds[0]).toBe(spots.at(-1)!.hand.id);
  });

  it('preflop: ejemplos de manos y dónde practicarlo', () => {
    const spots = spotsWhere(
      (x) => x.node.s === 0 && x.hand.t === 'rfi' && x.node.best === 'fold',
    ).slice(0, 20);
    expect(spots.length).toBe(20);
    const d = diagnoseAnswers(
      spots.map((s) => answer(s, 'raise')),
      BY_ID,
    );
    const m = d.mistakes.find((x) => x.id === 'rfi-loose')!;
    expect(m.severity).toBe('strong');
    expect(m.what).toContain('abriste 20 (100 %)');
    expect(m.examples.length).toBeGreaterThan(0);
    expect(m.examples[0]).toMatch(/^[2-9TJQKA]{2}[so]?( ×\d+)?$/);
    expect(m.practice?.type).toBe('rfi');
    expect(spots.map((s) => s.hand.hp)).toContain(m.practice?.pos);
  });

  it('un error de vez en cuando es "a mejorar", y con pocas veces no se juzga', () => {
    const spots = spotsWhere(
      (x) => x.node.s === 0 && x.hand.t === 'rfi' && x.node.best === 'raise',
    ).slice(0, 20);
    // 4 de 20 (20 %): a mejorar.
    const mild = diagnoseAnswers(
      spots.map((s, i) => answer(s, i < 4 ? 'fold' : 'raise')),
      BY_ID,
    );
    expect(mild.mistakes.find((x) => x.id === 'rfi-tight')?.severity).toBe('mild');
    // 2 de 20: menos de 3 errores, no se dice nada.
    const few = diagnoseAnswers(
      spots.map((s, i) => answer(s, i < 2 ? 'fold' : 'raise')),
      BY_ID,
    );
    expect(few.mistakes).toEqual([]);
  });

  it('lo que hacés bien: familias con muestra y casi sin errores', () => {
    const d = diagnoseAnswers(
      SPOTS.map((s) => answer(s, s.node.best)),
      BY_ID,
    );
    expect(d.mistakes).toEqual([]);
    expect(d.checked).toBe(SPOTS.length);
    expect(d.matched).toBe(SPOTS.length);
    expect(d.good.map((g) => g.family).sort()).toEqual(['facing', 'open', 'rfi', 'vso']);
    expect(d.good.find((g) => g.family === 'facing')?.title).toBe(
      'Respetás el precio ante una apuesta',
    );
    expect(d.good[0]!.value).toMatch(/^100 % de \d+$/);
  });

  it('no dice que algo está bien si en esa familia hay un error que se repite', () => {
    const facing = spotsWhere(
      (x) => familyOf(x.hand, x.node) === 'facing' && !x.node.ok.includes('call'),
    );
    const callNoOdds = new Set(facing);
    const played: Played[] = SPOTS.map((s) => {
      const choice: Option = callNoOdds.has(s) ? 'call' : s.node.best;
      return resolveAnswer(answer(s, choice), BY_ID)!;
    });
    const d = diagnose(played);
    const acc = d.families.find((f) => f.family === 'facing')!;
    // Aunque la precisión general en "ante una apuesta" fuera alta, el error manda.
    expect(acc.ok / acc.total).toBeLessThan(1);
    expect(d.good.some((g) => g.family === 'facing')).toBe(false);
    expect(GOOD_ACC).toBeGreaterThan(0.5);
  });
});
