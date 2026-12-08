/**
 * Generador de la base de manos de estudio (Texas Hold'em No Limit, cash 100bb).
 *
 * Cada mano es una partida completa (preflop → river) en una mesa de 6, 8 o 9 jugadores.
 * Las respuestas "correctas" salen de:
 * - Preflop: tablas de apertura (RFI) y de defensa por posición del motor.
 * - Postflop: equidad estimada (Monte Carlo) contra el rango del rival, que se va
 *   estrechando según sus acciones, comparada con las pot odds.
 *
 * Es una heurística de estudio, no un solver GTO. Es determinístico: con la misma
 * semilla genera exactamente las mismas manos.
 */
import {
  CALL_3BET,
  DEFENSE,
  POSITIONS,
  RFI,
  RFI_MAP,
  type Card,
  type Position,
  type Rng,
  type TableSize,
  type WeightedCombo,
  allHandCodes,
  cardStr,
  defenseAction,
  draws,
  equityVsRange,
  evaluate,
  handCode,
  handName,
  mulberry32,
  openerTier,
  parseRange,
  randInt,
  rangeCombos,
  rangePct,
  strengthClass,
  type Draws,
  type Range,
} from '../../engine';
import type {
  ActionEvent,
  Act,
  DecisionNode,
  EndHow,
  Hand,
  HandEnd,
  HandEvent,
  Option,
  SpotType,
  Street,
} from './types';

export const DEFAULT_SEED = 20261207;
export const DEFAULT_TOTAL = 3000;
const TABLE_ROTATION: readonly TableSize[] = [6, 8, 9];
/** Simulaciones de Monte Carlo por decisión postflop. */
const EQUITY_ITERATIONS = 500;
/**
 * Probabilidad de conservar una mano cuya respuesta correcta es fold preflop.
 * Sin este filtro la mitad de la base serían folds preflop; así quedan ~20%.
 */
const KEEP_FOLD_RFI = 0.07;
const KEEP_FOLD_VSO = 0.05;

type Hole = [Card, Card];

/** Redondea a 0.5 bb, con mínimo 1 bb. */
const r05 = (x: number) => Math.max(1, Math.round(x * 2) / 2);
const fmt = (x: number) => (Math.round(x * 10) / 10).toString();
const pct = (x: number) => Math.round(x * 100) + '%';

const STRENGTH_TXT = [
  'sin pareja útil (aire)',
  'pareja débil / media',
  'top pair u overpair',
  'mano fuerte (doble pareja o trío)',
  'mano muy fuerte (escalera o mejor)',
];

function drawTxt(d: Draws): string {
  const t: string[] = [];
  if (d.flush) t.push('proyecto de color');
  if (d.oesd) t.push('proyecto de escalera abierta');
  else if (d.gut) t.push('gutshot (escalera interna)');
  return t.length ? `${t.join(' + ')} (~${d.outs} outs)` : '';
}

function heroDesc(hole: Hole, board: Card[]) {
  const cls = strengthClass(hole, board);
  const name = handName(evaluate([...hole, ...board]));
  const d = draws(hole, board);
  let txt = `Tenés ${name} → ${STRENGTH_TXT[cls]}.`;
  const dt = drawTxt(d);
  if (dt) txt += ` Además: ${dt}.`;
  return { txt, cls, draw: d.flush || d.oesd };
}

function isDraw(hole: Hole, board: Card[]): boolean {
  const d = draws(hole, board);
  return d.flush || d.oesd;
}

/**
 * Estrecha el rango del rival según lo que hizo: si apuesta, pesan más sus manos fuertes;
 * si pasa, pesan menos. Los combos que chocan con el board quedan en 0.
 */
function updateRange(range: WeightedCombo[], board: Card[], action: 'bet' | 'call' | 'check') {
  for (const r of range) {
    if (r.weight <= 0) continue;
    if (board.some((c) => r.cards[0] === c || r.cards[1] === c)) {
      r.weight = 0;
      continue;
    }
    const cls = strengthClass(r.cards, board);
    const dr = isDraw(r.cards as Hole, board);
    const f =
      action === 'bet'
        ? cls >= 3
          ? 1
          : cls === 2
            ? 0.9
            : dr
              ? 0.8
              : cls === 1
                ? 0.5
                : 0.25
        : action === 'call'
          ? cls >= 2
            ? 1
            : dr
              ? 0.8
              : cls === 1
                ? 0.7
                : 0.1
          : cls >= 3
            ? 0.4
            : cls === 2
              ? 0.7
              : 1;
    r.weight *= f;
  }
}

/** Genera manos con un único generador aleatorio compartido (el orden de las llamadas importa). */
export class HandGenerator {
  private readonly rng: Rng;
  private readonly comboCache = new Map<string, Hole[]>();

  constructor(seed: number = DEFAULT_SEED) {
    this.rng = mulberry32(seed);
  }

  private rnd(n: number): number {
    return randInt(this.rng, n);
  }

  private pick<T>(arr: readonly T[]): T {
    return arr[this.rnd(arr.length)]!;
  }

  private combos(key: string, set: Range): Hole[] {
    let c = this.comboCache.get(key);
    if (!c) {
      c = rangeCombos(set);
      this.comboCache.set(key, c);
    }
    return c;
  }

  /** Una mano completa, o null si el sorteo se descarta (fold preflop no conservado o sin combos). */
  generate(id: number, n: TableSize): Hand | null {
    const rng = this.rng;
    const P = POSITIONS[n];
    const postOrder: Position[] = ['SB', 'BB', ...P.filter((p) => p !== 'SB' && p !== 'BB')];
    const deadAll = new Set<Card>();
    const take = (c: Card) => {
      deadAll.add(c);
      return c;
    };
    const randomCard = () => {
      let c: Card;
      do c = this.rnd(52);
      while (deadAll.has(c));
      return take(c);
    };
    const sampleFrom = (list: Hole[]): Hole | null => {
      const ok = list.filter((c) => !deadAll.has(c[0]) && !deadAll.has(c[1]));
      if (!ok.length) return null;
      const c = this.pick(ok);
      take(c[0]);
      take(c[1]);
      return [c[0], c[1]];
    };

    // Las claves se insertan en el orden de P: el orden de las sumas se mantiene estable.
    const bets = {} as Record<Position, number>;
    const stack = {} as Record<Position, number>;
    for (const p of P) {
      bets[p] = 0;
      stack[p] = 100;
    }
    const st = { pot: 0, bets, stack };
    let log: HandEvent[] = [];
    const nodes: DecisionNode[] = [];

    const ev = (p: Position, a: Act, v?: number) => {
      if (v !== undefined) {
        const add = v - st.bets[p];
        st.stack[p] -= add;
        st.bets[p] = v;
        log.push([p, a, v]);
      } else log.push([p, a]);
    };
    const collect = () => {
      for (const p of P) {
        st.pot += st.bets[p];
        st.bets[p] = 0;
      }
    };
    const potTotal = () => {
      let s = st.pot;
      for (const p of P) s += st.bets[p];
      return s;
    };
    const node = (
      s: Street,
      opts: Option[],
      best: Option,
      ok: Option[],
      why: string,
      heroEv: ActionEvent,
      extra: Partial<DecisionNode> = {},
    ) => {
      nodes.push({ s, log, pot: potTotal(), opts, best, ok, why, hero: heroEv, ...extra });
      log = [];
      const v = heroEv[2];
      if (v !== undefined) {
        const p = heroEv[0];
        st.stack[p] -= v - st.bets[p];
        st.bets[p] = v;
      }
    };

    ev('SB', 'post', 0.5);
    ev('BB', 'post', 1);

    const type: SpotType = rng() < 0.45 ? 'rfi' : 'vso';
    let hp: Position;
    let vp: Position | undefined;
    let op: Position | null = null;
    let hero: Hole;
    let villain: Hole | null = null;
    let vRangeList: Hole[];
    let board: Card[] | null = null;

    const finish = (how: EndHow): Hand => {
      const potAll = potTotal();
      const heroInv = 100 - st.stack[hp];
      const end = { how } as HandEnd;
      if (how === 'fold' || how === 'hfold') {
        end.w = 'v';
        end.net = -heroInv;
      } else if (how === 'vfold') {
        end.w = 'h';
        end.net = potAll - heroInv;
      } else {
        const hs = evaluate([...hero, ...board!]);
        const vs = evaluate([...villain!, ...board!]);
        end.w = hs > vs ? 'h' : hs < vs ? 'v' : 's';
        end.net =
          end.w === 'h' ? potAll - heroInv : end.w === 's' ? potAll / 2 - heroInv : -heroInv;
        end.hn = handName(hs);
        end.vn = handName(vs);
      }
      end.net = Math.round(end.net * 10) / 10;
      end.pot = Math.round(potAll * 10) / 10;
      const out: Hand = {
        id,
        n,
        t: type,
        hp,
        hc: [cardStr(hero[0]), cardStr(hero[1])],
        nodes,
        tail: log,
        end,
      };
      if (op) out.op = op;
      if (vp && villain) {
        out.vp = vp;
        out.vc = [cardStr(villain[0]), cardStr(villain[1])];
      }
      if ((how !== 'fold' || villain) && board) out.b = board.map(cardStr);
      return out;
    };

    if (type === 'rfi') {
      hp = this.pick(P.slice(0, -1));
      const hIdx = P.indexOf(hp);
      hero = [randomCard(), randomCard()];
      const key = RFI_MAP[n][hp]!;
      const set = parseRange(RFI[key]);
      const code = handCode(hero[0], hero[1]);
      const best: Option = set.has(code) ? 'raise' : 'fold';
      if (best === 'fold' && rng() > KEEP_FOLD_RFI) return null;
      const tier = openerTier(key);
      // ¿Quién paga la apertura? El BB, casi la mitad de las veces.
      const cands = P.slice(hIdx + 1).filter((p) => p !== 'SB');
      vp = cands.includes('BB') && rng() < 0.45 ? 'BB' : this.pick(cands);
      const callerPos = vp;
      const callSet = new Set(
        allHandCodes().filter((c) => defenseAction(c, callerPos, tier) === 'call'),
      );
      vRangeList = this.combos(`call|${vp}|${tier}`, callSet);
      for (const p of P.slice(0, hIdx)) ev(p, 'f');
      const open = hp === 'SB' ? 3 : 2.5;
      const why =
        `Mesa de ${n}, te foldean hasta vos en ${hp}. Rango de apertura recomendado desde ${hp}: ~${rangePct(set)}% de las manos (${RFI[key]}). ` +
        code +
        (set.has(code)
          ? ` está dentro del rango → abrí (raise a ${open} bb).`
          : ' NO está en el rango → fold.');
      if (best === 'fold') {
        node(0, ['fold', 'raise'], 'fold', ['fold'], why, [hp, 'f'], { t: 'rfi' });
        return finish('fold');
      }
      node(0, ['fold', 'raise'], 'raise', ['raise'], why, [hp, 'r', open], { t: 'rfi' });
      villain = sampleFrom(vRangeList);
      if (!villain) return null;
      for (const p of P.slice(hIdx + 1)) {
        if (p === vp) ev(p, 'c', open);
        else ev(p, 'f');
      }
    } else {
      hp = this.pick(P.slice(1));
      const hIdx = P.indexOf(hp);
      const opener = this.pick(P.slice(0, hIdx).filter((p) => p !== 'BB'));
      op = opener;
      vp = opener;
      const oKey = RFI_MAP[n][opener]!;
      const oSet = parseRange(RFI[oKey]);
      hero = [randomCard(), randomCard()];
      const hcode = handCode(hero[0], hero[1]);
      const tier = openerTier(oKey);
      const act = defenseAction(hcode, hp, tier);
      if (act === 'fold' && rng() > KEEP_FOLD_VSO) return null;
      const oIdx = P.indexOf(opener);
      for (const p of P.slice(0, oIdx)) ev(p, 'f');
      const open = opener === 'SB' ? 3 : 2.5;
      ev(opener, 'r', open);
      for (const p of P.slice(oIdx + 1, hIdx)) ev(p, 'f');
      const d = DEFENSE[tier];
      const tierTxt = { early: 'temprana', mid: 'media', late: 'tardía' }[tier];
      const why =
        `${opener} abre a ${open} bb (posición ${tierTxt}, rango ~${rangePct(oSet)}%). Desde ${hp} contra una apertura ${tierTxt}: 3-bet con ${d.threeBet}` +
        (hp === 'SB'
          ? '; desde la ciega chica se juega 3-bet o fold (sin call).'
          : `; call con ${d.call}${hp === 'BB' ? `, y además la BB defiende con ${d.bbCall}` : ''}.`) +
        ` ${hcode} → ${act === '3bet' ? '3-BET' : act === 'call' ? 'CALL' : 'FOLD'}.`;
      const size3 = hp === 'SB' || hp === 'BB' ? open * 4 : open * 3;
      const heroEv: ActionEvent =
        act === 'fold' ? [hp, 'f'] : act === 'call' ? [hp, 'c', open] : [hp, 'r', size3];
      node(0, ['fold', 'call', '3bet'], act, [act], why, heroEv, { t: 'vso', op: opener });
      if (act === 'fold') return finish('fold');
      for (const p of P.slice(hIdx + 1)) ev(p, 'f');
      if (act === 'call') {
        vRangeList = this.combos(`rfi|${oKey}`, oSet);
      } else {
        const c3 = parseRange(CALL_3BET);
        vRangeList = this.combos(`c3|${oKey}`, new Set([...oSet].filter((k) => c3.has(k))));
        ev(opener, 'c', size3);
      }
      villain = sampleFrom(vRangeList);
      if (!villain) return null;
    }

    // ---------- Postflop ----------
    const v: Hole = villain;
    const villainPos: Position = vp;
    board = [randomCard(), randomCard(), randomCard(), randomCard(), randomCard()];
    const fullBoard = board;
    const range: WeightedCombo[] = vRangeList.map((c) => ({ cards: c, weight: 1 }));
    const heroIP = postOrder.indexOf(hp) > postOrder.indexOf(villainPos);
    let ended: EndHow | null = null;
    const allIn = () => st.stack[hp] <= 0 || st.stack[villainPos] <= 0;
    const equity = (b: Card[]) =>
      equityVsRange(hero, b, range, { iterations: EQUITY_ITERATIONS, rng });

    const villainOpenAct = (b: Card[], s: Street): number => {
      const cls = strengthClass(v, b);
      const dr = isDraw(v, b);
      const x = rng();
      const pot = potTotal();
      let size = 0;
      if (cls >= 3) {
        if (x < 0.7) size = 0.66;
      } else if (cls === 2) {
        if (x < 0.6) size = 0.5;
      } else if (dr && s < 3) {
        if (x < 0.45) size = 0.5;
      } else if (cls === 1) {
        if (x < 0.25) size = 0.33;
      } else if (x < (s === 3 ? 0.25 : 0.2)) size = s === 3 ? 0.66 : 0.33;
      if (!size) return 0;
      return Math.min(r05(pot * size), st.stack[villainPos] + st.bets[villainPos]);
    };

    const villainRespond = (b: Card[], s: Street, vsRaise: boolean): boolean => {
      const cls = strengthClass(v, b);
      const dr = isDraw(v, b);
      const x = rng();
      if (vsRaise) return cls >= 3 || (cls === 2 && x < 0.5) || (dr && s < 3 && x < 0.3);
      if (cls >= 2) return true;
      if (cls === 1) return x < 0.6;
      if (dr && s < 3) return x < 0.8;
      return s === 1 && x < 0.1;
    };

    /** Hero actúa primero en la calle (o le pasaron): ¿apostar o pasar? */
    const decideOpen = (s: Street, b: Card[]) => {
      const hd = heroDesc(hero, b);
      const e = equity(b);
      let best: Option;
      let ok: Option[];
      let why = `${hd.txt} Equidad estimada contra el rango del rival: ${pct(e)}. `;
      if (e >= 0.62) {
        best = 'bet';
        ok = ['bet'];
        why += 'Vas adelante de su rango: apostá por valor para que te paguen manos peores.';
      } else if (e >= 0.55) {
        best = 'bet';
        ok = ['bet', 'check'];
        why +=
          'Ventaja moderada: apostar por valor/protección es lo mejor, pasar también es aceptable.';
      } else if (hd.draw && s < 3 && e >= 0.3) {
        best = 'bet';
        ok = ['bet', 'check'];
        why +=
          'Con proyecto, apostar como semi-farol gana el bote de inmediato a veces y si te pagan todavía tenés outs.';
      } else if (e >= 0.45) {
        best = 'check';
        ok = ['check', 'bet'];
        why += 'Mano de valor de showdown: controlá el bote pasando.';
      } else {
        best = 'check';
        ok = ['check'];
        why += `Estás detrás de su rango y sin proyecto fuerte: pasá${s === 3 ? ' y abandoná si apuesta fuerte.' : '.'}`;
      }
      const size = e >= 0.75 || hd.cls >= 3 ? 0.66 : 0.5;
      if (best === 'bet') why += ` Tamaño sugerido: ~${Math.round(size * 100)}% del bote.`;
      return { e, best, ok, why, size };
    };

    /** Hero enfrenta una apuesta: ¿fold, call o raise? */
    const decideFacing = (s: Street, b: Card[], toCall: number) => {
      const hd = heroDesc(hero, b);
      const e = equity(b);
      const potNow = potTotal();
      const req = toCall / (potNow + toCall);
      const drawBonus = hd.draw && s < 3;
      const eff = e + (drawBonus ? 0.04 : 0);
      let best: Option;
      let ok: Option[];
      let why =
        `${hd.txt} El rival apuesta: tenés que poner ${fmt(toCall)} bb para un bote final de ${fmt(potNow + toCall)} bb → necesitás ${pct(req)} de equidad (pot odds). Tu equidad estimada contra su rango de apuesta: ${pct(e)}` +
        `${drawBonus ? ' (+ odds implícitas por el proyecto)' : ''}. `;
      const raiseT = s === 3 ? 0.75 : 0.7;
      if (e >= raiseT) {
        best = 'raise';
        ok = ['raise', 'call'];
        why += 'Estás muy por delante: subí por valor (pagar también es correcto).';
      } else if (eff >= req + 0.05) {
        best = 'call';
        ok = ['call'];
        why += 'La equidad supera lo que pide el precio: pagá.';
      } else if (eff >= req - 0.05) {
        best = eff >= req ? 'call' : 'fold';
        ok = ['call', 'fold'];
        why += 'Decisión ajustada (equidad ≈ precio): pagar y foldear están cerca.';
      } else {
        best = 'fold';
        ok = ['fold'];
        why += 'No te dan el precio para continuar: foldeá.';
      }
      return { e, req, best, ok, why };
    };

    for (let s = 1 as Street; s <= 3 && !ended; s = (s + 1) as Street) {
      collect();
      const b = fullBoard.slice(0, s + 2);
      log.push(['', 'deal', s as 1 | 2 | 3]);
      if (allIn()) continue;

      let villainBet: number;
      if (heroIP) {
        villainBet = villainOpenAct(b, s);
        if (villainBet) {
          ev(villainPos, 'b', villainBet);
          updateRange(range, b, 'bet');
        } else {
          ev(villainPos, 'x');
          updateRange(range, b, 'check');
        }
      } else {
        const dOpen = decideOpen(s, b);
        if (dOpen.best === 'bet') {
          const hb = Math.min(r05(potTotal() * dOpen.size), st.stack[hp]);
          node(s, ['check', 'bet'], 'bet', dOpen.ok, dOpen.why, [hp, 'b', hb], { eq: dOpen.e });
          if (villainRespond(b, s, false)) {
            ev(villainPos, 'c', Math.min(hb, st.stack[villainPos] + st.bets[villainPos]));
            updateRange(range, b, 'call');
          } else {
            ev(villainPos, 'f');
            ended = 'vfold';
          }
          continue;
        }
        node(s, ['check', 'bet'], 'check', dOpen.ok, dOpen.why, [hp, 'x'], { eq: dOpen.e });
        villainBet = villainOpenAct(b, s);
        if (villainBet) {
          ev(villainPos, 'b', villainBet);
          updateRange(range, b, 'bet');
        } else {
          ev(villainPos, 'x');
          updateRange(range, b, 'check');
          continue;
        }
      }

      if (villainBet) {
        const toCall = Math.min(villainBet - st.bets[hp], st.stack[hp]);
        const dF = decideFacing(s, b, toCall);
        const extra = { eq: dF.e, req: dF.req };
        const opts: Option[] = ['fold', 'call', 'raise'];
        if (dF.best === 'fold') {
          node(s, opts, 'fold', dF.ok, dF.why, [hp, 'f'], extra);
          ended = 'hfold';
        } else if (dF.best === 'call') {
          node(s, opts, 'call', dF.ok, dF.why, [hp, 'c', st.bets[hp] + toCall], extra);
        } else {
          const rs = Math.min(r05(villainBet * 3), st.stack[hp] + st.bets[hp]);
          node(
            s,
            opts,
            'raise',
            dF.ok,
            `${dF.why} Tamaño sugerido: subir a ~${fmt(rs)} bb (3x).`,
            [hp, 'r', rs],
            extra,
          );
          if (villainRespond(b, s, true))
            ev(villainPos, 'c', Math.min(rs, st.stack[villainPos] + st.bets[villainPos]));
          else {
            ev(villainPos, 'f');
            ended = 'vfold';
          }
        }
      } else if (heroIP) {
        const dO = decideOpen(s, b);
        if (dO.best === 'bet') {
          const hb = Math.min(r05(potTotal() * dO.size), st.stack[hp]);
          node(s, ['check', 'bet'], 'bet', dO.ok, dO.why, [hp, 'b', hb], { eq: dO.e });
          if (villainRespond(b, s, false)) {
            ev(villainPos, 'c', Math.min(hb, st.stack[villainPos] + st.bets[villainPos]));
            updateRange(range, b, 'call');
          } else {
            ev(villainPos, 'f');
            ended = 'vfold';
          }
        } else {
          node(s, ['check', 'bet'], 'check', dO.ok, dO.why, [hp, 'x'], { eq: dO.e });
        }
      }
    }
    return finish(ended ?? 'showdown');
  }
}

export interface GenerationStats {
  byTable: Record<TableSize, number>;
  preflopFolds: number;
  postflop: number;
  decisions: number;
}

/** Genera la base completa: rota 6 → 8 → 9 jugadores hasta llegar a `total` manos. */
export function generateHands(total = DEFAULT_TOTAL, seed = DEFAULT_SEED): Hand[] {
  const gen = new HandGenerator(seed);
  const hands: Hand[] = [];
  let id = 1;
  let guard = 0;
  while (hands.length < total && guard < total * 200) {
    guard++;
    const n = TABLE_ROTATION[hands.length % 3]!;
    const h = gen.generate(id, n);
    if (!h) continue;
    hands.push(h);
    id++;
  }
  return hands;
}

export function generationStats(hands: readonly Hand[]): GenerationStats {
  const stats: GenerationStats = {
    byTable: { 6: 0, 8: 0, 9: 0 },
    preflopFolds: 0,
    postflop: 0,
    decisions: 0,
  };
  for (const h of hands) {
    stats.byTable[h.n]++;
    if (h.end.how === 'fold') stats.preflopFolds++;
    else stats.postflop++;
    stats.decisions += h.nodes.length;
  }
  return stats;
}
