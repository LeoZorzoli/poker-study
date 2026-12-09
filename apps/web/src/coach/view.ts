/**
 * Pestaña Coach: importar historiales (.zip/.txt) y ver lo accionable: dónde mejorar, tus
 * estadísticas, las sesiones y cada mano con su relato. Sin resultado global ni gráfico de
 * ganancia: con pocos miles de manos son casi todo ruido. Las manos quedan en IndexedDB.
 */
import { ALL_POSITIONS, cardStr, type Position } from '../engine';
import { formatDate } from '../ui/dates';
import {
  bindDxDialog,
  dxArticle,
  dxDialog,
  dxGoodTitle,
  dxLine,
  dxList,
  openDxDialog,
} from '../ui/diagnosis';
import { byId, cardsInline, esc } from '../ui/dom';
import { analyzeHand, type HandAnalysis, type PatternId } from './analysis';
import { analysisTable, groupHtml } from './analysis-view';
import { describeHand } from './describe';
import { type GroupId, type HandGroup, groupHands } from './important';
import { mountReplayer } from './replayer-view';
import { findLeaks, type Leak, type LeakReport, type Strength } from './leaks';
import { readHistoryFiles } from './files';
import { parseHistory } from './parse';
import { SUPPORTED_SITES } from './sites';
import { STAT_INFO, STAT_KEYS, sumStats, type PlayerStats } from './stats';
import { handKey, newHands, openHistoryStore, type HistoryStore } from './store';
import {
  ALL_HANDS,
  byStake,
  filterHands,
  formatBb,
  formatMoney,
  rowOf,
  sessions,
  stakeKey,
  type HandFilter,
  type HandRow,
} from './summary';
import type { ParsedHand } from './types';

const PAGE = 50;

const TEMPLATE = `
  <div class="filters hs-bar">
    <label class="btn primary file-btn">Importar historial
      <input type="file" id="hs-file" accept=".zip,.txt,application/zip,text/plain" multiple>
    </label>
    <span class="muted small">.zip o .txt de ${SUPPORTED_SITES.join(' o ')}. Tus manos no salen de tu computadora.</span>
    <span class="spacer"></span>
    <button class="btn ghost danger" id="hs-clear" type="button">Borrar historial</button>
  </div>
  <div class="notice hidden" id="hs-notice" role="status"></div>
  <div id="hs-body"></div>
  ${dxDialog('hs-leaks', 'Dónde mejorar')}`;

const signCls = (x: number) => (x > 0 ? 'pos-num' : x < 0 ? 'neg-num' : '');

/** Menos oportunidades que esto es poca muestra: el porcentaje se muestra tenue. */
const FEW = 30;

const statCell = (s: PlayerStats, k: (typeof STAT_KEYS)[number]) => {
  const r = s[k];
  if (r.value === null) return '<td class="muted">—</td>';
  return `<td class="${r.opp < FEW ? 'hs-few' : ''}" data-tip="${r.hit} de ${r.opp}${r.opp < FEW ? ' · todavía es poca muestra' : ''}">${Math.round(r.value * 100)}%</td>`;
};

/**
 * Burbuja de ayuda para los elementos con `data-tip`: aparece al pasar el mouse o al enfocarlos
 * (con el teclado o tocándolos). Es una sola, con posición fija, para que no la corte el scroll
 * horizontal de las tablas.
 */
function mountTips(root: HTMLElement): void {
  const tip = document.createElement('div');
  tip.className = 'hs-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  root.append(tip);
  const show = (el: HTMLElement) => {
    tip.textContent = el.dataset['tip'] ?? '';
    tip.hidden = false;
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const above = r.top - h - 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${above >= 8 ? above : r.bottom + 8}px`;
  };
  const hide = () => {
    tip.hidden = true;
  };
  const target = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('[data-tip]');
  root.addEventListener('mouseover', (e) => {
    const el = target(e);
    if (el) show(el);
  });
  root.addEventListener('mouseout', (e) => {
    if (target(e)) hide();
  });
  root.addEventListener('focusin', (e) => {
    const el = target(e);
    if (el) show(el);
  });
  root.addEventListener('focusout', hide);
  window.addEventListener('scroll', hide, { passive: true });
}

/** "2026-12-06 13:47:22" → "06/12 13:47". */
const shortTime = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`;

function storyHtml(hand: ParsedHand): string {
  const s = describeHand(hand);
  const name = (who: string, hero: boolean) =>
    `<b class="${hero ? 'hs-hero' : ''}">${esc(who)}</b>`;
  const m = (c: number) => formatMoney(c, hand.stakes.currency);
  return `<div class="hs-story">
    <p class="muted small">${esc(s.setup)}</p>
    ${s.streets
      .map(
        (st) => `<div class="hs-street">
          <div class="hs-street-head"><b>${st.name}</b> ${st.board.length ? cardsInline(st.board) : ''}
            ${st.pot ? `<span class="muted small">pozo ${m(st.pot)}</span>` : ''}</div>
          <ul>${st.lines.map((l) => `<li>${name(l.who, l.hero)} ${esc(l.text)}</li>`).join('') || '<li class="muted">Sin acción (all-in antes).</li>'}</ul>
        </div>`,
      )
      .join('')}
    ${s.secondBoard ? `<p><b>Segunda corrida:</b> ${cardsInline(s.secondBoard)}</p>` : ''}
    ${s.shown.length ? `<p><b>Cartas vistas:</b> ${s.shown.map((x) => `${name(x.who, x.hero)} ${cardsInline(x.cards)}`).join(' · ')}</p>` : ''}
    <ul class="hs-results">${s.results.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
  </div>`;
}

export interface CoachOptions {
  /** Lleva al entrenador a practicar ese spot (lo conecta main cuando el entrenador cargó). */
  practice?: (f: { pos: Position; type: 'rfi' | 'vso' }) => void;
}

export function mountCoach(root: HTMLElement, options: CoachOptions = {}): void {
  root.innerHTML = TEMPLATE;
  mountTips(root);
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId<T>(id, root);

  let store: HistoryStore | null = null;
  let rows: HandRow[] = [];
  let filter: HandFilter = { ...ALL_HANDS };
  let statsBy: 'position' | 'stake' = 'position';
  let report: LeakReport | null = null;
  let shown = PAGE;
  const open = new Set<string>();
  let confirmClear = false;
  // Análisis del motor: se calcula de a tandas para no congelar la pantalla, y se guarda.
  const analyses = new Map<string, HandAnalysis>();
  let analysisRun = 0;
  let groups: HandGroup[] | null = null;
  const openGroups = new Set<GroupId>();
  /** Manos abiertas dentro de "Manos importantes" (aparte de las de la lista completa). */
  const openImportant = new Set<string>();
  /** "Todo el historial" se muestra a pedido, o cuando se filtra desde otra tarjeta. */
  let showAll = false;

  // Replayer: busca la mano por clave y usa su análisis (o lo calcula si todavía no está).
  let indexed: HandRow[] = [];
  let byKey = new Map<string, HandRow>();
  const replayer = mountReplayer(root, {
    get(k) {
      if (indexed !== rows) {
        indexed = rows;
        byKey = new Map(rows.map((r) => [handKey(r.hand), r]));
      }
      const r = byKey.get(k);
      if (!r) return undefined;
      let a = analyses.get(k);
      if (!a) {
        const fresh = analyzeHand(r.hand);
        if (fresh) analyses.set(k, (a = fresh));
      }
      return { hand: r.hand, analysis: a ?? null };
    },
  });

  /** Analiza las manos que faltan, de a 40, y dibuja los grupos al terminar. */
  function ensureAnalysis(): void {
    const pending = rows.filter((r) => !analyses.has(handKey(r.hand)));
    if (!pending.length) {
      if (!groups) groups = groupHands([...analyses.values()]);
      return;
    }
    const run = ++analysisRun;
    groups = null;
    let i = 0;
    const step = () => {
      if (run !== analysisRun) return;
      const end = Math.min(i + 40, pending.length);
      for (; i < end; i++) {
        const r = pending[i]!;
        const k = handKey(r.hand);
        analyses.set(
          k,
          analyzeHand(r.hand) ?? {
            key: k,
            position: r.position,
            code: '',
            potBb: 0,
            resultBb: r.bb,
            voluntary: false,
            decisions: [],
          },
        );
      }
      if (i < pending.length) {
        const done = rows.length - pending.length + i;
        const p = root.querySelector('#an-progress');
        if (p) p.textContent = `${Math.round((done / rows.length) * 100)} %`;
        setTimeout(step, 0);
      } else {
        groups = groupHands([...analyses.values()]);
        if (groups[0] && !openGroups.size) openGroups.add(groups[0].id);
        renderImportant();
      }
    };
    setTimeout(step, 0);
  }

  /** Detalle de una mano: el análisis del motor y el relato. */
  function detailHtml(r: HandRow): string {
    const k = handKey(r.hand);
    const a = analyses.get(k);
    return (
      `<div class="an-actions"><button type="button" class="btn primary" data-replay="${esc(k)}">▶ Ver en la mesa</button></div>` +
      (a ? analysisTable(a) : '') +
      storyHtml(r.hand)
    );
  }

  function importantBox(): string {
    const head = '<h3>Manos importantes</h3>';
    if (!groups)
      return `${head}<p class="muted small">El motor está analizando tus manos, decisión por decisión… <b id="an-progress">0 %</b></p>`;
    if (!groups.length)
      return `${head}<p class="muted small">Todavía no hay manos que se destaquen. Con más manos van a aparecer los patrones.</p>`;
    const byKey = new Map(rows.map((r) => [handKey(r.hand), r]));
    const handRow = (k: string, line: string) => {
      const r = byKey.get(k);
      if (!r) return '';
      const hero = r.hand.players.find((p) => p.hero);
      const board = (r.hand.boards[0] ?? []).map(cardStr);
      const isOpen = openImportant.has(k);
      return `<div class="an-hand${isOpen ? ' open' : ''}">
        <div class="an-hand-row" data-an-key="${esc(k)}" tabindex="0" role="button" aria-expanded="${isOpen}">
          <span class="muted small">${shortTime(r.hand.playedAt)}</span>
          <span>${r.position}</span>
          <span>${cardsInline((hero?.cards ?? []).map(cardStr))}</span>
          <span>${board.length ? cardsInline(board) : ''}</span>
          <span class="${signCls(r.bb)}">${formatBb(r.bb)}</span>
          <span class="an-line small">${line}</span>
        </div>
        ${isOpen ? `<div class="an-detail">${detailHtml(r)}</div>` : ''}
      </div>`;
    };
    return (
      `${head}<p class="small muted">El motor analizó cada decisión: el precio, tu equidad contra el rango estimado del rival y tu mano. Acá están agrupadas por lo que hiciste, con los botes más grandes primero. Tocá una mano para ver el análisis completo.</p>` +
      groups.map((g) => groupHtml(g, analyses, handRow, openGroups.has(g.id))).join('')
    );
  }

  function renderImportant(): void {
    const box = root.querySelector('#an-important');
    if (box) box.innerHTML = importantBox();
  }

  function notice(html: string, kind: 'ok' | 'error' | 'ask' = 'ok'): void {
    const n = $('hs-notice');
    n.className = `notice ${kind}`;
    n.innerHTML = html;
  }
  const clearNotice = () => $('hs-notice').classList.add('hidden');

  // ---------- importar ----------
  async function importFiles(files: readonly File[]): Promise<void> {
    if (!store || !files.length) return;
    notice(`Leyendo ${files.length} archivo${files.length === 1 ? '' : 's'}…`);
    const texts = await readHistoryFiles(
      await Promise.all(
        files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
      ),
    );
    if (!texts.length) {
      notice('No encontré archivos de historial (.txt) en lo que subiste.', 'error');
      return;
    }
    const registry = await store.loadRegistry();
    const hands: ParsedHand[] = [];
    const errors = new Map<string, number>();
    const skipped = new Map<string, number>();
    for (const t of texts) {
      const r = await parseHistory(t.text, { registry });
      hands.push(...r.hands);
      for (const e of r.errors) errors.set(e.reason, (errors.get(e.reason) ?? 0) + 1);
      for (const [k, v] of Object.entries(r.skipped)) skipped.set(k, (skipped.get(k) ?? 0) + v);
    }
    const { fresh, repeated } = newHands(new Set(rows.map((r) => handKey(r.hand))), hands);
    await store.put(fresh);
    await store.saveRegistry(registry);
    rows = [...rows, ...fresh.map(rowOf)];

    const n = (x: number) => x.toLocaleString('es-AR');
    const fileCount = `${texts.length} archivo${texts.length === 1 ? '' : 's'}`;
    const parts = [
      fresh.length
        ? `Importaste <b>${n(fresh.length)}</b> mano${fresh.length === 1 ? '' : 's'} nueva${fresh.length === 1 ? '' : 's'} de ${fileCount}.`
        : `No hay manos nuevas en ${fileCount}.`,
      repeated
        ? `${n(repeated)} ya ${repeated === 1 ? 'estaba' : 'estaban'} importada${repeated === 1 ? '' : 's'} y no se duplicaron.`
        : '',
      ...[...skipped].map(([k, v]) => `Se saltearon ${v}: ${esc(k)}.`),
      ...[...errors].map(([k, v]) => `${v} no se pudieron leer: ${esc(k)}.`),
    ].filter(Boolean);
    notice(parts.join(' '), errors.size && !fresh.length ? 'error' : 'ok');
    render();
  }

  const fileInput = $<HTMLInputElement>('hs-file');
  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    importFiles(files).catch((err: unknown) =>
      notice(`No se pudo importar: ${esc(err instanceof Error ? err.message : err)}`, 'error'),
    );
  });
  // Arrastrar y soltar en cualquier parte de la pestaña.
  root.addEventListener('dragover', (e) => {
    e.preventDefault();
    root.classList.add('hs-dragging');
  });
  root.addEventListener('dragleave', (e) => {
    if (e.target === root || !root.contains(e.relatedTarget as Node))
      root.classList.remove('hs-dragging');
  });
  root.addEventListener('drop', (e) => {
    e.preventDefault();
    root.classList.remove('hs-dragging');
    importFiles([...(e.dataTransfer?.files ?? [])]).catch((err: unknown) =>
      notice(`No se pudo importar: ${esc(err instanceof Error ? err.message : err)}`, 'error'),
    );
  });

  // ---------- borrar ----------
  $('hs-clear').addEventListener('click', () => {
    if (!rows.length) {
      notice('No hay manos para borrar.');
      return;
    }
    confirmClear = true;
    notice(
      `¿Borrar las ${rows.length.toLocaleString('es-AR')} manos importadas? Se pueden volver a importar desde los mismos archivos. ` +
        `<button type="button" class="btn danger" data-act="clear-yes">Borrar</button> ` +
        `<button type="button" class="btn ghost" data-act="cancel">Cancelar</button>`,
      'ask',
    );
  });
  $('hs-notice').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    if (!b) return;
    if (b.dataset['act'] === 'clear-yes' && confirmClear && store) {
      store
        .clear()
        .then(() => {
          rows = [];
          filter = { ...ALL_HANDS };
          analyses.clear();
          groups = null;
          showAll = false;
          notice('Borraste el historial importado.');
          render();
        })
        .catch((err: unknown) =>
          notice(`No se pudo borrar: ${esc(err instanceof Error ? err.message : err)}`, 'error'),
        );
    } else clearNotice();
    confirmClear = false;
  });

  // ---------- dibujo ----------
  function handsTable(): string {
    const list = filterHands(rows, filter);
    const stakes = byStake(rows);
    const opt = (v: string, label: string, cur: string) =>
      `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const day = filter.date === 'all' ? '' : formatDate(filter.date);
    const head = `<div class="filters hs-filters">
      ${day ? `<span class="chip">Sesión del ${day} <button type="button" class="small-btn" data-hs="all-days">Ver todas</button></span>` : ''}
      ${filter.only ? `<span class="chip">${esc(filter.only.label)} <button type="button" class="small-btn" data-hs="all-leak">Ver todas</button></span>` : ''}
      <label>Posición <select data-f="position">${opt('all', 'Todas', filter.position)}${ALL_POSITIONS.map((p) => opt(p, p, filter.position)).join('')}</select></label>
      <label>Stake <select data-f="stake">${opt('all', 'Todos', filter.stake)}${stakes.map((g) => opt(g.key, g.label, filter.stake)).join('')}</select></label>
      <label>Resultado <select data-f="result">${opt('all', 'Todas', filter.result)}${opt('won', 'Ganadas', filter.result)}${opt('lost', 'Perdidas', filter.result)}</select></label>
      <label>Orden <select data-f="sort">${opt('recent', 'Más recientes', filter.sort)}${opt('best', 'Más ganadas', filter.sort)}${opt('worst', 'Más perdidas', filter.sort)}${opt('pot', 'Pozos más grandes', filter.sort)}</select></label>
      <span class="muted small">${list.length.toLocaleString('es-AR')} mano${list.length === 1 ? '' : 's'} · tocá una para ver cómo se jugó</span>
    </div>`;
    if (!list.length) return `${head}<p class="muted small">No hay manos con este filtro.</p>`;

    const body = list
      .slice(0, shown)
      .map((r) => {
        const k = handKey(r.hand);
        const hero = r.hand.players.find((p) => p.hero);
        const board = (r.hand.boards[0] ?? []).map(cardStr);
        const row = `<tr class="hs-row${open.has(k) ? ' open' : ''}" data-key="${esc(k)}" tabindex="0">
          <td class="l">${shortTime(r.hand.playedAt)}</td>
          <td class="l">${esc(`${formatMoney(r.hand.stakes.sb, r.hand.stakes.currency)}/${formatMoney(r.hand.stakes.bb, r.hand.stakes.currency)}`)} · ${r.hand.table.max}-max</td>
          <td class="l">${r.position}</td>
          <td class="l">${cardsInline((hero?.cards ?? []).map(cardStr))}</td>
          <td class="l">${board.length ? cardsInline(board) : '<span class="muted">—</span>'}${r.hand.boards.length > 1 ? ' <span class="muted small">×2</span>' : ''}</td>
          <td class="${signCls(r.bb)}">${formatBb(r.bb)}</td>
        </tr>`;
        return open.has(k)
          ? `${row}<tr class="hs-detail"><td colspan="6">${detailHtml(r)}</td></tr>`
          : row;
      })
      .join('');
    const more =
      list.length > shown
        ? `<button type="button" class="btn ghost" data-hs="more">Ver ${Math.min(PAGE, list.length - shown)} más (quedan ${(list.length - shown).toLocaleString('es-AR')})</button>`
        : '';
    return `${head}<div class="table-scroll"><table class="data-table hs-hands">
      <thead><tr><th class="l">Fecha</th><th class="l">Stake</th><th class="l">Posición</th><th class="l">Cartas</th><th class="l">Board</th><th>Resultado (bb)</th></tr></thead>
      <tbody>${body}</tbody></table></div>${more}`;
  }

  function render(): void {
    const body = $('hs-body');
    if (!rows.length) {
      body.innerHTML = `<div class="placeholder hs-empty">
        <h2>Todavía no importaste manos</h2>
        <p>Descargá tu historial de la sala y subilo con <b>Importar historial</b>, o arrastralo acá.</p>
        <p class="small muted">En GGPoker: PokerCraft → tus sesiones → descargar historial de manos (un .zip). En PokerStars: los .txt de la carpeta de historiales.</p>
        <p class="small muted">Se lee todo en tu navegador: las manos no se suben a ningún servidor, y los rivales se guardan como <b>Villano-&lt;posición&gt; #n</b>, sin su nick.</p>
      </div>`;
      return;
    }
    const days = sessions(rows);
    const tables = new Set(rows.map((r) => r.hand.table.name)).size;
    body.innerHTML =
      `<p class="hs-meta muted small"><b>${rows.length.toLocaleString('es-AR')}</b> manos · ${days.length} día${days.length === 1 ? '' : 's'} · ${tables} mesa${tables === 1 ? '' : 's'}</p>` +
      `<div class="card-box dx-box">${leaksBox()}</div>` +
      `<div class="card-box" id="hs-stats">${statsBox()}</div>` +
      `<div class="card-box"><h3>Sesiones</h3><div class="table-scroll"><table class="data-table hs-sessions">
        <thead><tr><th class="l">Día</th><th class="l">Horario</th><th>Mesas</th><th class="l">Stakes</th><th>Manos</th><th>Resultado (bb)</th></tr></thead>
        <tbody>${days
          .map(
            (
              d,
            ) => `<tr class="hs-session${filter.date === d.date ? ' active' : ''}" data-date="${d.date}" tabindex="0" title="Ver las manos de este día">
              <td class="l">${formatDate(d.date)}</td><td class="l">${d.first}–${d.last}</td><td>${d.tables}</td>
              <td class="l">${esc(d.stakes.join(', '))}</td><td>${d.hands.toLocaleString('es-AR')}</td>
              <td class="${signCls(d.bb)}">${formatBb(d.bb)}</td></tr>`,
          )
          .join('')}</tbody></table></div></div>` +
      `<div class="card-box" id="an-important">${importantBox()}</div>` +
      `<div class="card-box" id="hs-hands-box"><div class="chart-head"><h3>Todo el historial</h3>
        <button type="button" class="btn ghost" data-hs="toggle-all">${showAll ? 'Ocultar' : `Ver todo el historial (${rows.length.toLocaleString('es-AR')} manos)`}</button></div>
        ${showAll ? `<div id="hs-hands">${handsTable()}</div>` : '<p class="muted small">Todas tus manos, con filtros por posición, stake y resultado.</p>'}</div>`;
    ensureAnalysis();
  }

  function leaksBox(): string {
    report = findLeaks(rows);
    const r = report;
    const pct = r.checked ? Math.round((r.matched / r.checked) * 100) : 0;
    return `<div class="chart-head"><h3>Dónde mejorar</h3>
        <button type="button" class="btn primary" data-leak-open>Ver detalle y cómo mejorar</button></div>
      <p class="small muted">${
        r.checked
          ? `Coincidiste con los rangos del entrenador en el <b>${pct} %</b> de ${r.checked.toLocaleString('es-AR')} decisiones antes del flop.`
          : 'Todavía no hay decisiones antes del flop para revisar.'
      }</p>
      ${
        r.leaks.length || r.good.length
          ? dxList([
              ...r.leaks.map((l) => dxLine(l.severity, l.title, `${l.hits} de ${l.base}`)),
              ...r.good.map((g) => dxLine('good', g.title, g.value)),
            ])
          : '<p class="muted small">Todavía hay pocas manos para decir algo.</p>'
      }`;
  }

  function openLeaks(): void {
    if (!report) return;
    openDxDialog(
      $<HTMLDialogElement>('hs-leaks-dialog'),
      $('hs-leaks-detail'),
      leaksDetail(report),
    );
  }

  // Acciones dentro del modal: cerrar (botón, Esc o tocando afuera), ver manos y practicar.
  bindDxDialog($<HTMLDialogElement>('hs-leaks-dialog'), (btn) => {
    const leak = report?.leaks.find((l) => l.id === btn.dataset['dx']);
    if (!leak) return;
    if (btn.dataset['do'] === 'replay') {
      replayer.open(leak.keys, { focus: 'mistake', label: leak.title });
      return;
    }
    if (btn.dataset['do'] === 'practice' && leak.practice) {
      options.practice?.(leak.practice);
      return;
    }
    filter = { ...ALL_HANDS, sort: 'worst', only: { label: leak.title, keys: new Set(leak.keys) } };
    shown = PAGE;
    showAll = true;
    render();
    root.querySelector('#hs-hands-box')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function leaksDetail(r: LeakReport): string {
    const intro = r.checked
      ? `Revisé ${r.checked.toLocaleString('es-AR')} decisiones antes del flop contra los rangos del entrenador: coincidiste en el <b>${Math.round((r.matched / r.checked) * 100)} %</b>.`
      : 'Todavía no hay decisiones antes del flop para revisar.';
    const leak = (l: Leak) => {
      const practice =
        l.practice && options.practice
          ? `<button type="button" class="btn ghost" data-dx="${l.id}" data-do="practice">Practicar ${l.practice.type === 'rfi' ? 'aperturas' : 'defensa ante apertura'} desde ${l.practice.pos}</button>`
          : '';
      return dxArticle({
        level: l.severity,
        title: l.title,
        meta: `${l.hits} de ${l.base} · <span class="${signCls(l.bb)}">resultado de esas manos: ${formatBb(l.bb)}</span>`,
        what: l.what,
        how: l.how,
        examples: l.examples,
        actions: `<button type="button" class="btn ghost" data-dx="${l.id}" data-do="hands">Ver esas ${l.keys.length} manos</button><button type="button" class="btn ghost" data-dx="${l.id}" data-do="replay">Repasar en la mesa</button>${practice}`,
      });
    };
    const good = (g: Strength) =>
      dxArticle({ level: 'good', title: g.title, meta: esc(g.value), what: g.what, how: g.why });
    return `<p class="small">${intro}</p>
      ${r.leaks.length ? r.leaks.map(leak).join('') : '<p class="muted">No encontré errores que se repitan. Con más manos el diagnóstico es más confiable.</p>'}
      ${r.good.length ? dxGoodTitle + r.good.map(good).join('') : ''}
      <p class="small muted">La referencia son los rangos del entrenador: una guía simple para cash de límites bajos, no un solver. Un leak aparece cuando el mismo error se repite (al menos 3 veces, con 15 manos o más para comparar). El resultado de esas manos es lo que pasó, no lo que se esperaba ganar: sirve como pista, no como prueba.</p>`;
  }

  function statsBox(): string {
    const groups =
      statsBy === 'position'
        ? ALL_POSITIONS.map((p) => ({ label: p, list: rows.filter((r) => r.position === p) }))
        : byStake(rows).map((g) => ({
            label: g.label,
            list: rows.filter((r) => stakeKey(r) === g.key),
          }));
    const line = (label: string, list: readonly HandRow[], cls = '') => {
      const s = sumStats(list.map((r) => r.stats));
      return `<tr class="${cls}"><td class="l">${esc(label)}</td><td>${list.length.toLocaleString('es-AR')}</td>${STAT_KEYS.map((k) => statCell(s, k)).join('')}<td>${s.af === null ? '—' : s.af.toFixed(1)}</td></tr>`;
    };
    const head = [...STAT_KEYS, 'af' as const]
      .map(
        (k) =>
          `<th><span class="hs-tip-target" tabindex="0" data-tip="${esc(STAT_INFO[k].help)}">${STAT_INFO[k].label}</span></th>`,
      )
      .join('');
    return `<div class="chart-head"><h3>Tus estadísticas</h3>
        <div class="seg" id="hs-stats-by" role="group" aria-label="Desglose">
          <button type="button" data-v="position" class="${statsBy === 'position' ? 'active' : ''}">Por posición</button><button type="button" data-v="stake" class="${statsBy === 'stake' ? 'active' : ''}">Por stake</button>
        </div></div>
      <div class="table-scroll"><table class="data-table hs-stats">
        <thead><tr><th class="l">${statsBy === 'position' ? 'Posición' : 'Stake'}</th><th>Manos</th>${head}</tr></thead>
        <tbody>${groups
          .filter((g) => g.list.length)
          .map((g) => line(g.label, g.list))
          .join('')}${line('Total', rows, 'hs-total')}</tbody></table></div>
      <p class="small muted hs-note">Pasá el mouse por el nombre de una estadística para ver qué mide, o por un porcentaje para ver de cuántas manos sale. Los números tenues son poca muestra.</p>`;
  }

  const renderHands = () => {
    const box = root.querySelector('#hs-hands');
    if (box) box.innerHTML = handsTable();
  };

  // ---------- eventos del cuerpo ----------
  const body = $('hs-body');
  body.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const byBtn = t.closest<HTMLButtonElement>('#hs-stats-by button');
    if (byBtn) {
      statsBy = byBtn.dataset['v'] as typeof statsBy;
      $('hs-stats').innerHTML = statsBox();
      return;
    }
    const replayBtn = t.closest<HTMLElement>('[data-replay]');
    if (replayBtn) {
      replayer.open([replayBtn.dataset['replay'] ?? '']);
      return;
    }
    const replayGroup = t.closest<HTMLElement>('[data-replay-group]');
    if (replayGroup) {
      const g = groups?.find((x) => x.id === replayGroup.dataset['replayGroup']);
      if (g)
        replayer.open(g.keys, {
          label: g.title,
          ...(g.kind === 'big' ? {} : { focus: g.id as PatternId }),
        });
      return;
    }
    const groupBtn = t.closest<HTMLElement>('[data-group]');
    if (groupBtn) {
      const id = groupBtn.dataset['group'] as GroupId;
      if (openGroups.has(id)) openGroups.delete(id);
      else openGroups.add(id);
      renderImportant();
      return;
    }
    const groupAll = t.closest<HTMLElement>('[data-group-all]');
    if (groupAll) {
      const g = groups?.find((x) => x.id === groupAll.dataset['groupAll']);
      if (!g) return;
      filter = { ...ALL_HANDS, sort: 'pot', only: { label: g.title, keys: new Set(g.keys) } };
      shown = PAGE;
      showAll = true;
      render();
      root.querySelector('#hs-hands-box')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const anRow = t.closest<HTMLElement>('[data-an-key]');
    if (anRow) {
      const k = anRow.dataset['anKey'] ?? '';
      if (openImportant.has(k)) openImportant.delete(k);
      else openImportant.add(k);
      renderImportant();
      return;
    }
    const act = t.closest<HTMLElement>('[data-hs]')?.dataset['hs'];
    if (act === 'toggle-all') {
      showAll = !showAll;
      render();
      return;
    }
    if (act === 'more') {
      shown += PAGE;
      renderHands();
      return;
    }
    if (act === 'all-leak') {
      filter = { ...filter, only: null };
      shown = PAGE;
      renderHands();
      return;
    }
    const openBtn = t.closest<HTMLElement>('[data-leak-open]');
    if (openBtn) {
      openLeaks();
      return;
    }
    if (act === 'all-days') {
      filter = { ...filter, date: 'all' };
      shown = PAGE;
      render();
      return;
    }
    const session = t.closest<HTMLElement>('.hs-session');
    if (session) {
      const date = session.dataset['date'] ?? 'all';
      filter = { ...filter, date: filter.date === date ? 'all' : date };
      shown = PAGE;
      showAll = true;
      render();
      root.querySelector('#hs-hands-box')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const row = t.closest<HTMLElement>('.hs-row');
    if (row) {
      const k = row.dataset['key'] ?? '';
      if (open.has(k)) open.delete(k);
      else open.add(k);
      renderHands();
    }
  });
  body.addEventListener('keydown', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>(
      '.hs-row, .hs-session, [data-an-key]',
    );
    if (row && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      row.click();
    }
  });
  body.addEventListener('change', (e) => {
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-f]');
    if (!sel) return;
    filter = { ...filter, [sel.dataset['f'] as keyof HandFilter]: sel.value } as HandFilter;
    shown = PAGE;
    renderHands();
  });

  // ---------- carga inicial ----------
  $('hs-body').innerHTML = '<div class="loading">Cargando tu historial…</div>';
  openHistoryStore()
    .then(async (s) => {
      store = s;
      rows = (await s.loadAll()).map(rowOf);
      render();
    })
    .catch((err: unknown) => {
      $('hs-body').innerHTML =
        `<div class="placeholder"><h2>No se puede guardar el historial</h2><p>${esc(err instanceof Error ? err.message : err)}</p></div>`;
    });
}
