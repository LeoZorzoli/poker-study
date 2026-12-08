/**
 * Vista de rangos: grilla 13×13 por posición (apertura o defensa), mini mesa,
 * resumen de aperturas y quiz.
 */
import {
  POSITIONS,
  POS_INFO,
  RFI,
  RFI_MAP,
  type Position,
  type TableSize,
  combosOf,
  openerTier,
  rangeOf,
  rangePct,
} from '../../engine';
import { ACT_CLASS, ACT_LABEL } from '../../ui/actions';
import { byId, cardEl, el, esc } from '../../ui/dom';
import { seatXY } from '../../ui/geometry';
import { hideTip, showTip } from '../../ui/tooltip';
import {
  type CellAction,
  type QuizSpot,
  type RangeMode,
  type RangeView,
  actionShares,
  grid,
  heroPositions,
  newQuizSpot,
  normalize,
  openerPositions,
} from './model';

const TEMPLATE = `
  <div class="filters">
    <div class="seg" id="r-table" role="group" aria-label="Mesa">
      <button data-v="6" class="active">6-max</button><button data-v="8">8 jugadores</button><button data-v="9">9 jugadores</button>
    </div>
    <div class="seg" id="r-mode" role="group" aria-label="Modo">
      <button data-v="rfi" class="active">Apertura (RFI)</button><button data-v="def">Defensa vs apertura</button>
    </div>
  </div>
  <div class="ranges-grid">
    <div>
      <div class="pos-picker">
        <div><span class="muted" id="r-pos-label">Tu posición:</span> <div class="seg wrap" id="r-pos"></div></div>
        <div id="r-op-wrap" class="hidden"><span class="muted">Abrió:</span> <div class="seg wrap" id="r-op"></div></div>
      </div>
      <div class="range-title" id="r-title"></div>
      <div class="matrix" id="matrix" role="grid" aria-label="Grilla de manos iniciales"></div>
      <div class="legend" id="r-legend"></div>
      <p class="pos-info" id="r-info"></p>
    </div>
    <div>
      <div class="card-box">
        <h3>Mini mesa</h3>
        <p class="muted small">Tocá un asiento para ver su rango.</p>
        <div class="mini-table" id="mini-table"></div>
      </div>
      <div class="card-box">
        <h3>Quiz de rangos</h3>
        <p class="muted small">Te toca una mano y una posición en la mesa elegida. ¿Qué hacés?</p>
        <div id="quiz"></div>
      </div>
      <div class="card-box">
        <h3>Resumen de aperturas</h3>
        <table class="summary-table" id="r-summary"></table>
      </div>
    </div>
  </div>`;

const TIER_ES = { early: 'temprana', mid: 'media', late: 'tardía' } as const;

export function mountRanges(root: HTMLElement): void {
  root.innerHTML = TEMPLATE;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId<T>(id, root);
  let view: RangeView = normalize({ size: 6, mode: 'rfi', pos: 'UTG', op: null });
  const quiz = { ok: 0, total: 0, cur: null as QuizSpot | null, done: false };

  /** Botones de un selector segmentado; el click llama a `onPick` con el valor. */
  function segInit(id: string, onPick: (v: string) => void) {
    $(id).addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b && !b.disabled && b.dataset['v']) onPick(b.dataset['v']);
    });
  }
  function segSet(id: string, values: readonly string[], active: string | null) {
    const s = $(id);
    s.innerHTML = '';
    for (const v of values) {
      const b = el('button', v === active ? 'active' : '', esc(v));
      b.dataset['v'] = v;
      s.append(b);
    }
  }
  function segMark(id: string, v: string) {
    for (const b of $(id).querySelectorAll<HTMLButtonElement>('button')) {
      b.classList.toggle('active', b.dataset['v'] === v);
    }
  }

  segInit('r-table', (v) => {
    view = normalize({ ...view, size: Number(v) as TableSize });
    segMark('r-table', v);
    render();
    newQuiz();
  });
  segInit('r-mode', (v) => {
    view = normalize({ ...view, mode: v as RangeMode });
    segMark('r-mode', v);
    render();
    newQuiz();
  });
  segInit('r-pos', (v) => {
    view = normalize({ ...view, pos: v as Position });
    render();
  });
  segInit('r-op', (v) => {
    view = normalize({ ...view, op: v as Position });
    render();
  });

  function render(pickCode?: string) {
    segSet('r-pos', heroPositions(view.size, view.mode), view.pos);
    $('r-pos-label').textContent = view.mode === 'rfi' ? 'Abrís desde:' : 'Tu posición:';
    $('r-op-wrap').classList.toggle('hidden', view.mode !== 'def');
    if (view.mode === 'def') segSet('r-op', openerPositions(view.size, view.pos), view.op);

    const cells = grid(view);
    const m = $('matrix');
    m.innerHTML = '';
    for (const c of cells) {
      const cell = el(
        'div',
        `cell ${ACT_CLASS[c.action]}${pickCode === c.code ? ' pick' : ''}`,
        c.code,
      );
      cell.dataset['code'] = c.code;
      cell.dataset['a'] = c.action;
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-label', `${c.code}: ${ACT_LABEL[c.action]}`);
      m.append(cell);
    }

    const shares = actionShares(cells);
    const { size, pos, op } = view;
    if (view.mode === 'rfi') {
      const key = RFI_MAP[size][pos]!;
      $('r-title').textContent =
        `Mesa de ${size} · Apertura desde ${pos} — ${shares.raise.pct}% de las manos (${shares.raise.combos} combos)`;
      $('r-legend').innerHTML =
        `<span style="--c:var(--raise)">Raise (abrir a 2.5 bb${pos === 'SB' ? ', 3 bb desde SB' : ''})</span>` +
        '<span style="--c:var(--fold)">Fold</span>';
      $('r-info').innerHTML =
        `<b>${pos}:</b> ${esc(POS_INFO[pos])}<br><span class="small">Rango: ${esc(RFI[key])}</span>`;
    } else {
      const tier = openerTier(RFI_MAP[size][op!]!);
      $('r-title').textContent =
        `Mesa de ${size} · ${pos} contra apertura de ${op} — 3-bet ${shares['3bet'].pct}% · call ${shares.call.pct}%`;
      $('r-legend').innerHTML =
        '<span style="--c:var(--threebet)">3-Bet</span><span style="--c:var(--call)">Call</span><span style="--c:var(--fold)">Fold</span>';
      $('r-info').innerHTML =
        `<b>${pos}:</b> ${esc(POS_INFO[pos])}<br>Apertura ${TIER_ES[tier]} de ${op}: cuanto más temprano abre, más fuerte es su rango y más ajustado tenés que defender.` +
        (pos === 'SB'
          ? ' Desde la SB se juega 3-bet o fold: pagar fuera de posición con la BB detrás es caro.'
          : '') +
        (pos === 'BB'
          ? ' La BB ya puso 1 bb y cierra la acción: defiende más amplio por precio.'
          : '');
    }
    renderMiniTable();
    renderSummary();
  }

  function renderMiniTable() {
    const P = POSITIONS[view.size];
    const n = P.length;
    const btn = P.indexOf('BTN');
    const w = $('mini-table');
    w.innerHTML = '';
    const heroes = heroPositions(view.size, view.mode);
    P.forEach((p, idx) => {
      // + n/2 deja el botón arriba al centro.
      const xy = seatXY(((idx - btn + n) % n) + n / 2, n, 44, 40);
      const cls = `mini-seat${p === view.pos ? ' sel' : ''}${view.mode === 'def' && p === view.op ? ' op' : ''}`;
      const key = RFI_MAP[view.size][p];
      const sub = key ? `${rangePct(rangeOf(RFI[key]))}%` : 'ciega';
      const s = el('button', cls, `${p}<small>${sub}</small>`);
      s.style.left = `${xy.x}%`;
      s.style.top = `${xy.y}%`;
      s.title = POS_INFO[p];
      s.disabled = !heroes.includes(p);
      s.addEventListener('click', () => {
        view = normalize({ ...view, pos: p });
        render();
      });
      w.append(s);
    });
  }

  function renderSummary() {
    let html = '<tr><th>Posición</th><th>% abre</th><th>Rango</th></tr>';
    for (const p of POSITIONS[view.size]) {
      const key = RFI_MAP[view.size][p];
      html += key
        ? `<tr><td>${p}</td><td>${rangePct(rangeOf(RFI[key]))}%</td><td>${esc(RFI[key])}</td></tr>`
        : `<tr><td>${p}</td><td>—</td><td>Defiende (ver modo Defensa)</td></tr>`;
    }
    $('r-summary').innerHTML = html;
  }

  function score() {
    return `<span class="muted">Puntaje: ${quiz.ok} / ${quiz.total}</span>`;
  }

  function newQuiz() {
    const spot = newQuizSpot(view.size, view.mode);
    quiz.cur = spot;
    quiz.done = false;
    const q = $('quiz');
    q.innerHTML = '';
    const hand = el('div', 'quiz-hand');
    hand.append(cardEl(spot.cards[0]), cardEl(spot.cards[1]));
    const situation = spot.op
      ? `${spot.op} abrió a ${spot.op === 'SB' ? 3 : 2.5} bb`
      : 'Te foldean hasta vos';
    hand.append(
      el('div', '', `<b>Mesa de ${spot.size}</b><br>Estás en <b>${spot.pos}</b><br>${situation}`),
    );
    q.append(hand);
    const btns = el('div', 'quiz-btns');
    for (const o of spot.options) {
      const b = el('button', `act-btn ${ACT_CLASS[o]}`, ACT_LABEL[o]);
      b.addEventListener('click', () => answer(o));
      btns.append(b);
    }
    q.append(btns, el('div', 'quiz-res', score()));
  }

  function answer(o: CellAction) {
    const c = quiz.cur;
    if (!c || quiz.done) return;
    quiz.done = true;
    quiz.total++;
    const right = o === c.answer;
    if (right) quiz.ok++;
    // Muestra en la grilla el rango de la situación del quiz, con la mano marcada.
    view = normalize({ size: c.size, mode: c.mode, pos: c.pos, op: c.op });
    render(c.code);
    const q = $('quiz');
    q.querySelector('.quiz-btns')!.innerHTML = '';
    const res = q.querySelector<HTMLDivElement>('.quiz-res')!;
    const verdict = right
      ? '<b class="pos-num">✔ Correcto</b>'
      : `<b class="neg-num">✘ Era ${ACT_LABEL[c.answer]}</b>`;
    res.innerHTML = `${verdict} — ${c.code} desde ${c.pos}${c.op ? ` vs ${c.op}` : ''}. La grilla muestra el rango (celda marcada). ${score()}`;
    const next = el('button', 'btn primary', 'Otra mano');
    next.style.marginTop = '8px';
    next.addEventListener('click', newQuiz);
    res.append(el('br'), next);
  }

  const matrix = $('matrix');
  matrix.addEventListener('mousemove', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>('.cell');
    if (!c) return hideTip();
    const code = c.dataset['code']!;
    const action = c.dataset['a'] as CellAction;
    showTip(
      `<b>${code}</b> · ${ACT_LABEL[action]}<br><span class="muted">${combosOf(code)} combinaciones</span>`,
      e.clientX,
      e.clientY,
    );
  });
  matrix.addEventListener('mouseleave', hideTip);

  render();
  newQuiz();
}
