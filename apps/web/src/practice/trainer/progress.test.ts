import { describe, expect, it } from 'vitest';
import { generateHands } from './generator';
import {
  type HandFilter,
  filterHands,
  loadProgress,
  recordAnswer,
  recordHand,
  saveProgress,
} from './progress';

const HANDS = generateHands(60, 20261207);
const ALL: HandFilter = { table: 'all', type: 'all', pos: 'all', order: 'random' };

class MemoryStorage implements Pick<Storage, 'getItem' | 'setItem'> {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

describe('progreso', () => {
  it('guarda y vuelve a leer', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    const stats = loadProgress(storage);
    expect(stats).toEqual({ ans: [], hands: {} });
    recordAnswer(stats, HANDS[0]!, 0, HANDS[0]!.nodes[0]!.best, 2, 1000);
    recordHand(stats, HANDS[0]!, [2, 0, 1], 1000);
    saveProgress(stats, storage);
    const again = loadProgress(storage);
    expect(again.ans).toHaveLength(1);
    expect(again.hands[HANDS[0]!.id]).toEqual({ c: 2, t: 3, ts: 1000 });
  });

  it('si el dato está corrupto, empieza de cero', () => {
    const storage = new MemoryStorage() as unknown as Storage;
    storage.setItem('pk_stats', '{no es json');
    expect(loadProgress(storage)).toEqual({ ans: [], hands: {} });
  });
});

describe('filterHands', () => {
  it('filtra por mesa, tipo y posición', () => {
    expect(filterHands(HANDS, ALL, { ans: [], hands: {} })).toHaveLength(60);
    expect(
      filterHands(HANDS, { ...ALL, table: 9 }, { ans: [], hands: {} }).every((h) => h.n === 9),
    ).toBe(true);
    expect(
      filterHands(HANDS, { ...ALL, type: 'vso' }, { ans: [], hands: {} }).every(
        (h) => h.t === 'vso',
      ),
    ).toBe(true);
    expect(
      filterHands(HANDS, { ...ALL, pos: 'BTN' }, { ans: [], hands: {} }).every(
        (h) => h.hp === 'BTN',
      ),
    ).toBe(true);
  });

  it('"repasar errores" y "solo no jugadas" usan el progreso', () => {
    const [a, b] = HANDS;
    const stats = {
      ans: [],
      hands: { [a!.id]: { c: 1, t: 2, ts: 0 }, [b!.id]: { c: 2, t: 2, ts: 0 } },
    };
    expect(filterHands(HANDS, { ...ALL, order: 'mistakes' }, stats).map((h) => h.id)).toEqual([
      a!.id,
    ]);
    expect(filterHands(HANDS, { ...ALL, order: 'new' }, stats)).toHaveLength(58);
  });
});
