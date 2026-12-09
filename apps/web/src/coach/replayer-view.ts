/**
 * Replayer: una mano en la mesa, acción por acción, con el análisis del motor en cada decisión
 * de Hero. Puede recorrer una lista de manos (un grupo de manos importantes o un leak) y
 * arrancar cada una en la decisión que importa ("acá te desviaste").
 *
 * Teclas: ← → paso a paso · espacio reproduce o frena · Inicio / Fin · RePág / AvPág mano
 * anterior o siguiente · D tu próxima decisión.
 */
import { byId, cardsInline, esc } from '../ui/dom';
import { gloss } from '../ui/glossary';
import { type SeatView, drawBoard, drawSeats } from '../ui/table';
import type { DecisionFacts, HandAnalysis, PatternId, Verdict } from './analysis';
import { decisionLine } from './analysis-view';
import { type Replay, type ReplayFrame, buildReplay, fmtBb } from './replay';
import { formatMoney } from './summary';
import type { ParsedHand } from './types';

export interface ReplayerSource {
  /** La mano y su análisis (si ya está calculado). */
  get(key: string): { hand: ParsedHand; analysis: HandAnalysis | null } | undefined;
}

export interface OpenOptions {
  /** Arrancar cada mano en esta decisión: un patrón, o el primer error. */
  focus?: PatternId | 'mistake';
  /** Qué se está repasando ("Pagaste sin el precio"). */
  label?: string;
}

export interface Replayer {
  open(keys: readonly string[], opts?: OpenOptions): void;
}

const STREETS = ['Preflop', 'Flop', 'Turn', 'River'] as const;
const VERDICT: Readonly<Record<Verdict, string>> = {
  good: 'Bien',
  doubtful: 'Dudosa',
  mistake: 'Error',
};
/** Pausa entre cuadros al reproducir. */
const STEP_MS = 900;

const TEMPLATE = `
  <dialog class="dx-dialog rp-dialog" id="rp-dialog" aria-labelledby="rp-title">
    <div class="dx-dialog-head">
      <div><h2 id="rp-title">Replayer</h2><div class="muted small" id="rp-sub"></div></div>
      <div class="rp-hands">
        <button type="button" class="btn ghost" data-rp="hand-prev" title="Mano anterior (RePág)">◀ Mano</button>
        <span class="muted small" id="rp-count"></span>
        <button type="button" class="btn ghost" data-rp="hand-next" title="Mano siguiente (AvPág)">Mano ▶</button>
        <button type="button" class="btn ghost" data-close aria-label="Cerrar">✕</button>
      </div>
    </div>
    <div class="dx-dialog-body rp-body">
      <div class="rp-main">
        <div class="felt-outer"><div class="felt">
          <div class="center">
            <div class="pot" id="rp-pot"></div>
            <div class="board" id="rp-board"></div>
            <div class="street-label" id="rp-street"></div>
          </div>
          <div id="rp-seats"></div>
        </div></div>
        <div class="rp-controls">
          <button type="button" class="btn ghost" data-rp="first" title="Inicio">⏮</button>
          <button type="button" class="btn ghost" data-rp="prev" title="Anterior (←)">◀</button>
          <button type="button" class="btn primary" data-rp="play" id="rp-play" title="Reproducir (espacio)">▶ Reproducir</button>
          <button type="button" class="btn ghost" data-rp="next" title="Siguiente (→)">▶</button>
          <button type="button" class="btn ghost" data-rp="last" title="Fin">⏭</button>
          <button type="button" class="btn ghost" data-rp="decision" title="Tu próxima decisión (D)">Tu próxima decisión</button>
          <span class="muted small" id="rp-step"></span>
        </div>
        <div class="rp-decision" id="rp-decision" aria-live="polite"></div>
      </div>
      <aside class="rp-side"><h3>Acción</h3><ol class="log" id="rp-log"></ol></aside>
    </div>
  </dialog>`;

/** El cuadro donde arranca una mano según lo que se repasa. */
function startFrame(r: Replay, a: HandAnalysis | null, focus?: OpenOptions['focus']): number {
  if (!a || !focus) return 0;
  const idx = a.decisions.findIndex((d) =>
    focus === 'mistake' ? d.verdict === 'mistake' : d.pattern === focus,
  );
  if (idx < 0) return 0;
  const f = r.frames.findIndex((x) => x.decision === idx);
  return f < 0 ? 0 : f;
}

function seatViews(f: ReplayFrame, d: DecisionFacts | null): SeatView[] {
  return f.seats.map((s) => ({
    label: s.hero ? `VOS · ${s.position}` : s.name.replace(/^Villano-/, ''),
    sub: `${fmtBb(s.stack)} bb`,
    hero: s.hero,
    folded: s.folded,
    dealer: s.position === 'BTN',
    act: s.act,
    bet: s.bet > 0 ? fmtBb(s.bet) : '',
    cards: s.cards ?? (s.folded ? null : 'back'),
    ...(s.hero && d?.verdict ? { extra: `verdict-${d.verdict}` } : {}),
  }));
}

function decisionPanel(d: DecisionFacts, hero: boolean): string {
  const v = d.verdict;
  const tag = v
    ? `<span class="an-v ${v}">${VERDICT[v]}</span>`
    : '<span class="muted">Sin veredicto</span>';
  const villain = d.villain
    ? `<p class="small muted">Rival de referencia: <b>${esc(d.villain.name)}</b>, que ${esc(d.villain.line)}.</p>`
    : '';
  const extra = [
    d.texture ? `board ${esc(d.texture)}` : '',
    d.spr !== null ? `SPR ${d.spr.toFixed(1)}` : '',
    d.inPosition === null ? '' : d.inPosition ? 'en posición' : 'fuera de posición',
  ]
    .filter(Boolean)
    .join(' · ');
  return gloss(`<div class="rp-panel ${v ?? ''}">
    <div class="rp-panel-head">${hero ? '<b>Tu decisión</b>' : ''} ${tag}</div>
    <p>${decisionLine(d)}</p>
    ${extra ? `<p class="small muted">${extra}</p>` : ''}
    ${villain}
  </div>`);
}

export function mountReplayer(host: HTMLElement, src: ReplayerSource): Replayer {
  host.insertAdjacentHTML('beforeend', TEMPLATE);
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId<T>(id, host);
  const dialog = $<HTMLDialogElement>('rp-dialog');

  let keys: string[] = [];
  let opts: OpenOptions = {};
  let hi = 0;
  let replay: Replay | null = null;
  let analysis: HandAnalysis | null = null;
  let hand: ParsedHand | null = null;
  let fi = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const decisionOf = (f: ReplayFrame): DecisionFacts | null =>
    f.decision === null ? null : (analysis?.decisions[f.decision] ?? null);

  function stop(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    $('rp-play').textContent = '▶ Reproducir';
  }

  function loadHand(i: number): void {
    stop();
    hi = Math.max(0, Math.min(keys.length - 1, i));
    const item = src.get(keys[hi]!);
    if (!item) return;
    hand = item.hand;
    analysis = item.analysis;
    replay = buildReplay(hand);
    fi = startFrame(replay, analysis, opts.focus);
    const s = hand.stakes;
    const m = (c: number) => formatMoney(c, s.currency);
    $('rp-title').textContent = opts.label ? `Repaso: ${opts.label}` : 'Replayer';
    $('rp-sub').textContent =
      `${hand.playedAt.slice(8, 10)}/${hand.playedAt.slice(5, 7)} ${hand.playedAt.slice(11, 16)} · ${m(s.sb)}/${m(s.bb)} · ${hand.table.max}-max · ${replay.frames[0]!.seats[replay.heroIndex]?.position ?? ''}`;
    $('rp-count').textContent = keys.length > 1 ? `Mano ${hi + 1} de ${keys.length}` : '';
    for (const b of host.querySelectorAll<HTMLButtonElement>('[data-rp^="hand-"]'))
      b.hidden = keys.length < 2;
    show(false);
  }

  function show(animate = true): void {
    if (!replay) return;
    const f = replay.frames[fi]!;
    const d = decisionOf(f);
    drawSeats($('rp-seats'), seatViews(f, d), replay.heroIndex);
    const isDeal = animate && f.actor === null && !f.final && fi > 0;
    drawBoard($('rp-board'), f.board, isDeal ? { lastDeal: f.lastDeal } : {});
    const bets = f.seats.reduce((x, s) => x + s.bet, 0);
    $('rp-pot').textContent = `Bote: ${fmtBb(f.pot + bets)} bb`;
    $('rp-street').textContent = f.final ? 'Final' : STREETS[f.street];
    $('rp-step').textContent = `Paso ${fi + 1} de ${replay.frames.length}`;

    $('rp-log').innerHTML = replay.frames
      .slice(0, fi + 1)
      .map((x, i) => {
        const dx = decisionOf(x);
        const cls = [
          x.actor === null ? 'street' : '',
          dx?.verdict ? `rp-v-${dx.verdict}` : '',
          i === fi ? 'current' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const tag = dx?.verdict
          ? ` <span class="an-v ${dx.verdict}">${VERDICT[dx.verdict]}</span>`
          : '';
        const isDeal = x.actor === null && !x.final && i > 0;
        const text = isDeal
          ? `${STREETS[x.street]}: ${cardsInline(x.board.slice(x.lastDeal))}`
          : esc(x.line);
        return `<li class="${cls}" data-frame="${i}">${text}${tag}</li>`;
      })
      .join('');
    $('rp-log').querySelector('.current')?.scrollIntoView({ block: 'nearest' });

    const next = replay.frames.findIndex((x, i) => i > fi && x.decision !== null);
    $('rp-decision').innerHTML = d
      ? decisionPanel(d, true)
      : f.final
        ? `<p class="muted small">${esc(f.line)}</p>`
        : next >= 0
          ? '<p class="muted small">Avanzá con → o con Reproducir: la reproducción se frena en cada decisión tuya.</p>'
          : '<p class="muted small">No te quedan decisiones en esta mano.</p>';
  }

  function go(i: number): void {
    if (!replay) return;
    const to = Math.max(0, Math.min(replay.frames.length - 1, i));
    const forward = to === fi + 1;
    fi = to;
    show(forward);
  }

  function play(): void {
    if (!replay) return;
    if (timer) {
      stop();
      return;
    }
    if (fi >= replay.frames.length - 1) go(0);
    $('rp-play').textContent = '⏸ Pausa';
    const tick = () => {
      if (!replay || fi >= replay.frames.length - 1) {
        stop();
        return;
      }
      go(fi + 1);
      // Se frena en cada decisión de Hero, para leer el análisis.
      if (replay.frames[fi]!.decision !== null) stop();
      else timer = setTimeout(tick, STEP_MS);
    };
    timer = setTimeout(tick, 0);
  }

  function nextDecision(): void {
    if (!replay) return;
    const i = replay.frames.findIndex((x, k) => k > fi && x.decision !== null);
    if (i >= 0) go(i);
  }

  function act(what: string | undefined): void {
    if (!replay || !what) return;
    if (what !== 'play') stop();
    if (what === 'first') go(0);
    else if (what === 'prev') go(fi - 1);
    else if (what === 'next') go(fi + 1);
    else if (what === 'last') go(replay.frames.length - 1);
    else if (what === 'play') play();
    else if (what === 'decision') nextDecision();
    else if (what === 'hand-prev') loadHand(hi - 1);
    else if (what === 'hand-next') loadHand(hi + 1);
  }

  dialog.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === dialog || t.closest('[data-close]')) {
      stop();
      dialog.close();
      return;
    }
    const li = t.closest<HTMLElement>('[data-frame]');
    if (li) {
      stop();
      go(Number(li.dataset['frame']));
      return;
    }
    act(t.closest<HTMLElement>('[data-rp]')?.dataset['rp']);
  });
  dialog.addEventListener('close', stop);
  dialog.addEventListener('keydown', (e) => {
    const map: Record<string, string> = {
      ArrowRight: 'next',
      ArrowLeft: 'prev',
      ' ': 'play',
      Home: 'first',
      End: 'last',
      PageDown: 'hand-next',
      PageUp: 'hand-prev',
      d: 'decision',
      D: 'decision',
    };
    const what = map[e.key];
    if (!what || (e.target as HTMLElement).closest('select, input')) return;
    e.preventDefault();
    act(what);
  });

  return {
    open(list, o = {}) {
      keys = list.filter((k) => src.get(k));
      if (!keys.length) return;
      opts = o;
      if (!dialog.open) dialog.showModal();
      loadHand(0);
      $('rp-play').focus();
    },
  };
}
