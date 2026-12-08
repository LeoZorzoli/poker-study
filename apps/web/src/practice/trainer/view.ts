/**
 * Vista del entrenador: reproduce una mano de la base, frena en cada decisión de Hero,
 * califica la respuesta y explica la jugada recomendada.
 */
import { ALL_POSITIONS, type Position, type TableSize } from '../../engine';
import { ACT_CLASS, ACT_ES, ACT_LABEL } from '../../ui/actions';
import { backEl, byId, cardEl, cardsInline, el, esc } from '../../ui/dom';
import { seatXY } from '../../ui/geometry';
import {
  type HandFilter,
  type Order,
  type ProgressStats,
  filterHands,
  loadProgress,
  recordAnswer,
  recordHand,
  saveProgress,
} from './progress';
import {
  type Grade,
  type TableState,
  STREETS,
  applyEvent,
  collectBets,
  fmtBB,
  gradeAnswer,
  newTable,
  optionForKey,
  potTotal,
  toCall,
} from './table';
import type { Hand, HandEvent, Option, SpotType } from './types';

const KEY_HINT: Record<Option, string> = {
  fold: 'F',
  call: 'C',
  check: 'C',
  bet: 'B',
  raise: 'R',
  '3bet': '3',
};

const TEMPLATE = `
  <div class="filters">
    <label>Mesa
      <select id="f-table">
        <option value="all">Todas</option><option value="6">6 jugadores</option>
        <option value="8">8 jugadores</option><option value="9">9 jugadores</option>
      </select>
    </label>
    <label>Situación
      <select id="f-type">
        <option value="all">Todas</option><option value="rfi">Apertura (te foldean)</option>
        <option value="vso">Contra una apertura</option>
      </select>
    </label>
    <label>Tu posición <select id="f-pos"><option value="all">Todas</option></select></label>
    <label>Orden
      <select id="f-order">
        <option value="random">Aleatorio</option><option value="seq">Secuencial</option>
        <option value="mistakes">Repasar errores</option><option value="new">Solo no jugadas</option>
      </select>
    </label>
    <label>Velocidad
      <select id="f-speed">
        <option value="600">Lenta</option><option value="350" selected>Normal</option><option value="120">Rápida</option>
      </select>
    </label>
    <label class="goto">Mano # <input id="f-goto" type="number" min="1" placeholder="1-3000"></label>
    <span id="f-count" class="muted"></span>
  </div>
  <div class="trainer-grid">
    <div class="table-wrap">
      <div id="hand-header" class="hand-header"></div>
      <div class="felt-outer">
        <div class="felt">
          <div class="center">
            <div class="pot" id="pot">Bote: 0 bb</div>
            <div class="board" id="board"></div>
            <div class="street-label" id="street-label"></div>
          </div>
          <div id="seats"></div>
        </div>
      </div>
      <div class="action-bar" id="action-bar"></div>
      <div class="feedback hidden" id="feedback" aria-live="polite"></div>
    </div>
    <aside class="side">
      <h3>Acción</h3>
      <ol class="log" id="log"></ol>
      <div class="session-score" id="session-score"></div>
    </aside>
  </div>`;

interface Playback {
  table: TableState;
  /** Índice de la decisión actual. */
  ni: number;
  grades: Grade[];
  busy: boolean;
  answered: boolean;
  finished: boolean;
  /** Mostrar las cartas del villano (al final de la mano). */
  reveal: boolean;
}

/** Lo que el entrenador expone a otras pestañas (Progreso). */
export interface TrainerApi {
  /** Juega esa mano. */
  playHand(id: number): void;
  /** Cambia el orden a "Repasar errores" y reparte una mano. */
  reviewMistakes(): void;
  /** Filtra por posición y situación (todas las mesas, orden aleatorio) y reparte una mano. */
  practice(f: { pos: Position; type: SpotType }): void;
  /** Repasa esas manos en orden, una tras otra; después sigue con el filtro. */
  review(ids: readonly number[]): void;
}

/**
 * Monta el entrenador en `root`. `isActive` dice si la pestaña está visible (para los atajos
 * de teclado). `stats` es el progreso compartido con la pestaña Progreso: se modifica en el lugar.
 */
export function mountTrainer(
  root: HTMLElement,
  hands: readonly Hand[],
  isActive: () => boolean,
  stats: ProgressStats = loadProgress(),
): TrainerApi {
  root.innerHTML = TEMPLATE;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId<T>(id, root);
  const byIdMap = new Map(hands.map((h) => [h.id, h]));
  const session = { dec: 0, ok: 0, hands: 0, bb: 0 };
  let pb: Playback | null = null;
  let timers: number[] = [];
  const recent: number[] = [];
  /** Manos de un repaso (desde el diagnóstico de Progreso): ids pendientes y total. */
  let queue: number[] = [];
  let queueTotal = 0;

  $<HTMLInputElement>('f-goto').max = String(hands.length);
  $<HTMLInputElement>('f-goto').placeholder = `1-${hands.length}`;
  for (const p of ALL_POSITIONS) $('f-pos').append(new Option(p, p));

  const filter = (): HandFilter => {
    const table = $<HTMLSelectElement>('f-table').value;
    return {
      table: table === 'all' ? 'all' : (Number(table) as TableSize),
      type: $<HTMLSelectElement>('f-type').value as SpotType | 'all',
      pos: $<HTMLSelectElement>('f-pos').value as Position | 'all',
      order: $<HTMLSelectElement>('f-order').value as Order,
    };
  };

  function pool(): Hand[] {
    const p = filterHands(hands, filter(), stats);
    $('f-count').textContent = `${p.length} manos en el filtro`;
    return p;
  }

  function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
  }

  function clearTable() {
    clearTimers();
    for (const id of ['seats', 'board', 'action-bar', 'log']) $(id).innerHTML = '';
    $('feedback').classList.add('hidden');
    $('pot').textContent = 'Bote: 0 bb';
    $('street-label').textContent = '';
  }

  function nextHand() {
    while (queue.length) {
      const h = byIdMap.get(queue.shift()!);
      if (h) {
        startHand(h);
        return;
      }
    }
    const p = pool();
    if (!p.length) {
      clearTable();
      pb = null;
      const extra = filter().order === 'mistakes' ? ' ¡No tenés errores para repasar!' : '';
      $('hand-header').innerHTML =
        `<span class="muted">No hay manos con ese filtro.${extra}</span>`;
      return;
    }
    let h: Hand;
    if (filter().order === 'seq') {
      const cur = pb?.table.hand.id ?? 0;
      h = p.find((x) => x.id > cur) ?? p[0]!;
    } else {
      let tries = 0;
      do {
        h = p[Math.floor(Math.random() * p.length)]!;
        tries++;
      } while (recent.includes(h.id) && tries < 20);
    }
    recent.push(h.id);
    if (recent.length > 30) recent.shift();
    startHand(h);
  }

  function addLog(html: string, cls = '') {
    const li = el('li', cls, html);
    $('log').append(li);
    li.scrollIntoView({ block: 'nearest' });
  }

  function startHand(h: Hand) {
    clearTable();
    pb = {
      table: newTable(h),
      ni: 0,
      grades: [],
      busy: false,
      answered: false,
      finished: false,
      reveal: false,
    };
    const tags: [string, boolean][] = [
      [`#${h.id}`, false],
      [`Mesa de ${h.n}`, false],
      [`Vos: ${h.hp}`, true],
      [h.t === 'rfi' ? 'Te foldean hasta vos' : `Contra apertura de ${h.op}`, false],
      ['NLHE · ciegas 0.5/1 · stacks 100 bb', false],
    ];
    const rec = stats.hands[h.id];
    if (rec) tags.push([`Jugada antes: ${rec.c}/${rec.t}`, false]);
    if (queueTotal) tags.push([`Repaso: ${queueTotal - queue.length} de ${queueTotal}`, true]);
    if (queueTotal && !queue.length) queueTotal = 0;
    $('hand-header').innerHTML = tags
      .map(([text, gold]) => `<span class="chip-tag${gold ? ' gold' : ''}">${esc(text)}</span>`)
      .join('');
    renderSeats();
    addLog(`Mano #${h.id} — ${STREETS[0]}`, 'street');
    play(h.nodes[0]!.log, showDecision);
  }

  function renderSeats() {
    if (!pb) return;
    const { table } = pb;
    const h = table.hand;
    const n = h.n;
    const hi = table.positions.indexOf(h.hp);
    const wrap = $('seats');
    wrap.innerHTML = '';
    table.positions.forEach((p, idx) => {
      const k = (idx - hi + n) % n;
      const xy = seatXY(k, n, 45, 45);
      const bxy = seatXY(k, n, 31, 27);
      const s = table.seats[p];
      const seat = el('div', `seat${p === h.hp ? ' hero' : ''}${s.folded ? ' folded' : ''}`);
      seat.style.left = `${xy.x}%`;
      seat.style.top = `${xy.y}%`;
      const hole = el('div', 'hole');
      if (p === h.hp) hole.append(cardEl(h.hc[0], true), cardEl(h.hc[1], true));
      else if (!s.folded) {
        if (pb!.reveal && p === h.vp && h.vc)
          hole.append(cardEl(h.vc[0], true), cardEl(h.vc[1], true));
        else hole.append(backEl(true), backEl(true));
      }
      seat.append(hole);
      seat.append(
        el(
          'div',
          'plate',
          `<div class="pos">${p === h.hp ? 'VOS · ' : ''}${p}</div><div class="stack">${fmtBB(s.stack)} bb</div>`,
        ),
      );
      if (s.act) seat.append(el('div', `act${s.act === 'Fold' ? ' f' : ''}`, esc(s.act)));
      wrap.append(seat);
      if (s.bet > 0) {
        const b = el('div', 'chip-bet', fmtBB(s.bet));
        b.style.left = `${bxy.x}%`;
        b.style.top = `${bxy.y}%`;
        wrap.append(b);
      }
      if (p === 'BTN') {
        const dxy = seatXY(k + 0.32, n, 37, 34);
        const d = el('div', 'dealer', 'D');
        d.style.left = `${dxy.x}%`;
        d.style.top = `${dxy.y}%`;
        wrap.append(d);
      }
    });
    $('pot').textContent = `Bote: ${fmtBB(potTotal(table))} bb`;
  }

  function renderBoard(ghostRest = false) {
    if (!pb) return;
    const { table } = pb;
    const cards = table.hand.b ?? [];
    const board = $('board');
    board.innerHTML = '';
    for (let i = 0; i < table.shown; i++) {
      board.append(
        cardEl(cards[i]!, false, table.lastDeal && i >= table.lastDeal ? 'deal-in' : ''),
      );
    }
    if (ghostRest)
      for (let i = table.shown; i < cards.length; i++)
        board.append(cardEl(cards[i]!, false, 'ghost'));
    $('street-label').textContent =
      STREETS[table.street] +
      (ghostRest && table.shown < cards.length ? ' · (en gris: lo que venía)' : '');
  }

  function apply(e: HandEvent) {
    if (!pb) return;
    const txt = applyEvent(pb.table, e);
    if (e[1] === 'deal') {
      const shown = (pb.table.hand.b ?? []).slice(0, pb.table.shown);
      addLog(`${txt}: ${cardsInline(shown)}`, 'street');
      renderBoard();
    } else {
      addLog(esc(txt), e[0] === pb.table.hand.hp ? 'me' : '');
    }
    renderSeats();
  }

  /** Reproduce eventos con pausas, como si fuera una mesa real. */
  function play(events: readonly HandEvent[], then: () => void) {
    if (!pb) return;
    pb.busy = true;
    $('action-bar').innerHTML = '<div class="hint">…</div>';
    const speed = Number($<HTMLSelectElement>('f-speed').value);
    let t = 0;
    for (const e of events) {
      const fastFold = e[1] === 'f' && pb.table.street === 0;
      t += e[1] === 'deal' ? speed * 1.4 : fastFold ? speed * 0.45 : speed;
      timers.push(window.setTimeout(() => apply(e), t));
    }
    timers.push(
      window.setTimeout(
        () => {
          if (pb) pb.busy = false;
          then();
        },
        t + speed * 0.6,
      ),
    );
  }

  function showDecision() {
    if (!pb) return;
    const nd = pb.table.hand.nodes[pb.ni]!;
    const bar = $('action-bar');
    bar.innerHTML = '';
    const tc = toCall(pb.table);
    for (const o of nd.opts) {
      let label = ACT_LABEL[o];
      if (o === 'call' && tc > 0) label += ` ${fmtBB(tc)}`;
      if (o === 'raise' && nd.s === 0) label = `Raise ${pb.table.hand.hp === 'SB' ? '3' : '2.5'}`;
      const b = el('button', `act-btn ${ACT_CLASS[o]}`, label);
      b.title = `${ACT_ES[o]} (tecla ${KEY_HINT[o]})`;
      b.addEventListener('click', () => answer(o));
      bar.append(b);
    }
    const price =
      tc > 0
        ? `Para seguir tenés que poner ${fmtBB(tc)} bb (bote ${fmtBB(potTotal(pb.table))} bb).`
        : 'Nadie apostó en esta calle.';
    const hint = el('div', 'hint', `Te toca. ${price} Atajos: F / C / B-R / 3`);
    hint.style.width = '100%';
    bar.append(hint);
  }

  function answer(o: Option) {
    if (!pb || pb.busy || pb.answered || pb.finished) return;
    const h = pb.table.hand;
    const nd = h.nodes[pb.ni]!;
    const grade = gradeAnswer(nd, o);
    pb.answered = true;
    pb.grades.push(grade);
    session.dec++;
    if (grade) session.ok++;
    recordAnswer(stats, h, pb.ni, o, grade);
    saveProgress(stats);

    $('action-bar').innerHTML = '';
    const fb = $('feedback');
    fb.className = `feedback ${grade === 2 ? 'ok' : grade === 1 ? 'near' : 'ko'}`;
    const head = grade === 2 ? '✔ Correcto' : grade === 1 ? '≈ Aceptable' : '✘ Incorrecto';
    let html = `<h4>${head} — elegiste ${ACT_LABEL[o]}. Mejor jugada: ${ACT_LABEL[nd.best]}</h4>`;
    const others = nd.ok.filter((x) => x !== nd.best);
    if (others.length)
      html += `<p class="muted small">También vale: ${others.map((x) => ACT_LABEL[x]).join(', ')}</p>`;
    html += `<p>${esc(nd.why)}</p>`;
    if (nd.eq !== undefined) {
      const e = Math.round(nd.eq * 100);
      const req = nd.req !== undefined ? Math.round(nd.req * 100) : null;
      const color = req !== null && nd.eq < nd.req! ? 'var(--bad)' : 'var(--good)';
      html += `<div class="meter"><div class="lbl"><span>Tu equidad estimada: ${e}%</span>${req !== null ? `<span>Necesaria (pot odds): ${req}%</span>` : ''}</div>
        <div class="track"><div class="fill" style="width:${e}%;background:${color}"></div>${req !== null ? `<div class="mark" style="left:${req}%"></div>` : ''}</div></div>`;
    }
    if (o !== nd.best)
      html += `<p class="muted small">La mano continúa con la jugada recomendada (${ACT_LABEL[nd.best]}).</p>`;
    html +=
      '<div class="row"><button class="btn primary" id="btn-continue">Continuar ⏎</button></div>';
    fb.innerHTML = html;
    fb.classList.remove('hidden');
    const mark = grade === 2 ? ' ✔' : grade === 1 ? ' ≈' : ` ✘ (mejor: ${ACT_LABEL[nd.best]})`;
    addLog(`Tu decisión: ${ACT_LABEL[o]}${mark}`, grade ? 'res-ok' : 'res-ko');
    const btn = $('btn-continue');
    btn.addEventListener('click', proceed);
    btn.focus();
    updateSessionScore();
  }

  function proceed() {
    if (!pb || !pb.answered) return;
    pb.answered = false;
    $('feedback').classList.add('hidden');
    const h = pb.table.hand;
    apply(h.nodes[pb.ni]!.hero);
    pb.ni++;
    if (pb.ni < h.nodes.length) play(h.nodes[pb.ni]!.log, showDecision);
    else play(h.tail, showEnd);
  }

  function showEnd() {
    if (!pb) return;
    const h = pb.table.hand;
    const en = h.end;
    pb.reveal = Boolean(h.vc);
    pb.finished = true;
    collectBets(pb.table);
    renderSeats();
    renderBoard(Boolean(h.b));
    const correct = pb.grades.filter((g) => g > 0).length;
    recordHand(stats, h, pb.grades);
    saveProgress(stats);
    session.hands++;
    session.bb += en.net;

    const how = {
      fold: 'Foldeaste preflop. Mano terminada para vos.',
      hfold: `Foldeaste en el ${STREETS[pb.table.street]}.`,
      vfold: `El rival (${h.vp}) foldeó. Ganás el bote sin showdown.`,
      showdown: `Showdown: tu ${en.hn ?? ''} contra ${en.vn ?? ''} del rival.`,
    }[en.how];
    const resTxt = en.w === 'h' ? 'Ganaste' : en.w === 's' ? 'Bote dividido' : 'Perdiste';
    addLog(how, 'street');
    const best = pb.grades.filter((g) => g === 2).length;
    let html = `<h4>Fin de la mano — ${how}</h4><div class="end-summary">
      <div>Resultado<b class="${en.net >= 0 ? 'pos-num' : 'neg-num'}">${en.net > 0 ? '+' : ''}${fmtBB(en.net)} bb</b>${resTxt}</div>
      <div>Decisiones<b>${correct} / ${pb.grades.length}</b>${best} mejor jugada</div>
      ${h.vc ? `<div>El rival (${h.vp}) tenía<b>${cardsInline(h.vc)}</b>${en.vn ?? ''}</div>` : ''}
      <div>Bote final<b>${fmtBB(en.pot)} bb</b></div></div>`;
    if (en.how === 'fold' || en.how === 'hfold') {
      html +=
        '<p class="muted small">Foldear una mano no es perder: lo que importa es que la decisión sea correcta a largo plazo.</p>';
    }
    html +=
      '<div class="row"><button class="btn ghost" id="btn-replay">Repetir mano</button><button class="btn primary" id="btn-next">Siguiente mano ⏎</button></div>';
    const fb = $('feedback');
    fb.className = `feedback ${correct === pb.grades.length ? 'ok' : 'ko'}`;
    fb.innerHTML = html;
    fb.classList.remove('hidden');
    $('action-bar').innerHTML = '';
    $('btn-next').addEventListener('click', nextHand);
    $('btn-replay').addEventListener('click', () => startHand(h));
    $('btn-next').focus();
    updateSessionScore();
  }

  function updateSessionScore() {
    const pctTxt = session.dec ? ` (${Math.round((session.ok / session.dec) * 100)}%)` : '';
    $('session-score').innerHTML =
      `Esta sesión: <b>${session.hands}</b> manos · <b>${session.ok}/${session.dec}</b> decisiones correctas${pctTxt} · ` +
      `<b class="${session.bb >= 0 ? 'pos-num' : 'neg-num'}">${session.bb > 0 ? '+' : ''}${fmtBB(session.bb)} bb</b>`;
  }

  for (const id of ['f-table', 'f-type', 'f-pos', 'f-order']) {
    $(id).addEventListener('change', () => {
      queue = [];
      queueTotal = 0;
      nextHand();
    });
  }
  $<HTMLInputElement>('f-goto').addEventListener('change', (ev) => {
    const input = ev.currentTarget as HTMLInputElement;
    const h = byIdMap.get(Number(input.value));
    if (h) startHand(h);
    input.value = '';
  });

  document.addEventListener('keydown', (ev) => {
    if (!isActive() || !pb) return;
    if (ev.target instanceof HTMLElement && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) return;
    const k = ev.key.toLowerCase();
    if (k === 'enter' || k === ' ') {
      if (pb.answered) {
        ev.preventDefault();
        proceed();
      } else if (pb.finished) {
        ev.preventDefault();
        nextHand();
      }
      return;
    }
    if (pb.busy || pb.answered || pb.finished) return;
    const nd = pb.table.hand.nodes[pb.ni];
    const o = nd && optionForKey(k, nd.opts);
    if (o) answer(o);
  });

  updateSessionScore();
  pool();
  nextHand();

  return {
    playHand(id) {
      queue = [];
      queueTotal = 0;
      const h = byIdMap.get(id);
      if (h) startHand(h);
    },
    reviewMistakes() {
      $<HTMLSelectElement>('f-order').value = 'mistakes';
      queue = [];
      queueTotal = 0;
      nextHand();
    },
    practice({ pos, type }) {
      $<HTMLSelectElement>('f-table').value = 'all';
      $<HTMLSelectElement>('f-pos').value = pos;
      $<HTMLSelectElement>('f-type').value = type;
      $<HTMLSelectElement>('f-order').value = 'random';
      queue = [];
      queueTotal = 0;
      nextHand();
    },
    review(ids) {
      queue = ids.filter((id) => byIdMap.has(id));
      queueTotal = queue.length;
      nextHand();
    },
  };
}
