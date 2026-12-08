/**
 * Pestaña Historial: importar historiales (.zip/.txt), ver el resultado, las sesiones, los
 * desgloses y cada mano con su relato. Las manos quedan en IndexedDB y no salen del navegador.
 */
import { ALL_POSITIONS, cardStr, type Position } from '../engine';
import { formatDate } from '../bankroll/model';
import { drawLine, type Point } from '../ui/chart';
import { byId, cardsInline, esc } from '../ui/dom';
import { describeHand } from './describe';
import { findLeaks, type Leak, type LeakReport, type Strength } from './leaks';
import { readHistoryFiles } from './files';
import { parseHistory } from './parse';
import { SUPPORTED_SITES } from './sites';
import { STAT_INFO, STAT_KEYS, sumStats, type PlayerStats } from './stats';
import { handKey, newHands, openHistoryStore, type HistoryStore } from './store';
import {
  ALL_HANDS,
  byPosition,
  byStake,
  byTableSize,
  curve,
  filterHands,
  formatBb,
  formatMoney,
  rowOf,
  sessions,
  stakeKey,
  totals,
  type Group,
  type HandFilter,
  type HandRow,
  type Totals,
  type Unit,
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
  <dialog class="hs-dialog" id="hs-leaks-dialog" aria-labelledby="hs-leaks-title">
    <div class="hs-dialog-head"><h2 id="hs-leaks-title">Dónde mejorar</h2>
      <button type="button" class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
    <div class="hs-dialog-body" id="hs-leaks-detail"></div>
  </dialog>`;

const kpi = (k: string, v: string, s = '', cls = '') =>
  `<div class="kpi"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;

const signCls = (x: number) => (x > 0 ? 'pos-num' : x < 0 ? 'neg-num' : '');

const money = (t: Pick<Totals, 'net' | 'currency'>) =>
  t.net === null ? '—' : formatMoney(t.net, t.currency, true);

const bb100 = (t: Pick<Totals, 'bb100'>) =>
  t.bb100 === null ? '—' : `${t.bb100 > 0 ? '+' : ''}${t.bb100.toFixed(1)}`;

/** "2026-12-06 13:47:22" → "06/12 13:47". */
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

const shortTime = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}`;

function groupTable(groups: readonly Group[], first: string): string {
  if (!groups.length) return '<p class="muted small">Sin manos.</p>';
  return `<div class="table-scroll"><table class="data-table">
    <thead><tr><th class="l">${first}</th><th>Manos</th><th>Resultado</th><th>bb/100</th></tr></thead>
    <tbody>${groups
      .map(
        (g) => `<tr><td class="l">${esc(g.label)}</td><td>${g.hands.toLocaleString('es-AR')}</td>
          <td class="${signCls(g.net ?? g.bb)}">${money(g)}</td><td class="${signCls(g.bb)}">${bb100(g)}</td></tr>`,
      )
      .join('')}</tbody></table></div>`;
}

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

export interface HistoryView {
  /** Vuelve a dibujar el gráfico (al mostrarse la pestaña cambia el ancho). */
  refresh(): void;
}

export interface HistoryOptions {
  /** Lleva al entrenador a practicar ese spot (lo conecta main cuando el entrenador cargó). */
  practice?: (f: { pos: Position; type: 'rfi' | 'vso' }) => void;
}

export function mountHistory(root: HTMLElement, options: HistoryOptions = {}): HistoryView {
  root.innerHTML = TEMPLATE;
  mountTips(root);
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId<T>(id, root);

  let store: HistoryStore | null = null;
  let rows: HandRow[] = [];
  let filter: HandFilter = { ...ALL_HANDS };
  let unit: Unit = 'money';
  let statsBy: 'position' | 'stake' = 'position';
  let report: LeakReport | null = null;
  let shown = PAGE;
  const open = new Set<string>();
  let confirmClear = false;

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
  function drawChart(): void {
    const box = root.querySelector<HTMLElement>('#hs-chart');
    if (!box) return;
    const t = totals(rows);
    const u: Unit = unit === 'money' && t.net === null ? 'bb' : unit;
    const pts: Point[] = curve(rows, u).map((p) => ({
      label: `${p.hand.playedAt.slice(8, 10)}/${p.hand.playedAt.slice(5, 7)}`,
      value: u === 'money' ? p.value : Math.round(p.value * 10) / 10,
      tip: `Mano ${p.n.toLocaleString('es-AR')} · ${shortTime(p.hand.playedAt)}<br><b>${
        u === 'money' ? formatMoney(p.value, t.currency, true) : formatBb(p.value)
      }</b>`,
    }));
    drawLine(box, pts, u === 'money' ? 100 : 1);
  }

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
          <td class="${signCls(r.net)}">${formatMoney(r.net, r.hand.stakes.currency, true)}</td>
          <td class="${signCls(r.net)}">${formatBb(r.bb)}</td>
        </tr>`;
        return open.has(k)
          ? `${row}<tr class="hs-detail"><td colspan="7">${storyHtml(r.hand)}</td></tr>`
          : row;
      })
      .join('');
    const more =
      list.length > shown
        ? `<button type="button" class="btn ghost" data-hs="more">Ver ${Math.min(PAGE, list.length - shown)} más (quedan ${(list.length - shown).toLocaleString('es-AR')})</button>`
        : '';
    return `${head}<div class="table-scroll"><table class="data-table hs-hands">
      <thead><tr><th class="l">Fecha</th><th class="l">Stake</th><th class="l">Posición</th><th class="l">Cartas</th><th class="l">Board</th><th>Resultado</th><th>bb</th></tr></thead>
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
    const t = totals(rows);
    const days = sessions(rows);
    const canMoney = t.net !== null;
    body.innerHTML =
      `<div class="kpis">` +
      kpi('Manos', t.hands.toLocaleString('es-AR')) +
      kpi(
        'Resultado',
        money(t),
        `${formatBb(t.bb)}${byStake(rows).length > 1 ? ' sumando todos los stakes' : ''}`,
        signCls(t.net ?? t.bb),
      ) +
      kpi('bb/100', bb100(t), 'ciegas grandes cada 100 manos', signCls(t.bb)) +
      kpi(
        'Días jugados',
        String(days.length),
        `${new Set(rows.map((r) => r.hand.table.name)).size} mesas`,
      ) +
      `</div>` +
      `<div class="card-box chart-box"><div class="chart-head"><h3>Ganancia acumulada</h3>
        <div class="seg" id="hs-unit" role="group" aria-label="Unidad">
          <button type="button" data-v="money" class="${unit === 'money' && canMoney ? 'active' : ''}"${canMoney ? '' : ' disabled'}>${t.currency === 'chips' ? 'Fichas' : 'Plata'}</button><button type="button" data-v="bb" class="${unit === 'bb' || !canMoney ? 'active' : ''}">bb</button>
        </div></div><div class="chart" id="hs-chart"></div></div>` +
      `<div class="card-box hs-leaks">${leaksBox()}</div>` +
      `<div class="card-box" id="hs-stats">${statsBox()}</div>` +
      `<div class="progress-grid">` +
      `<div class="card-box"><h3>Por stake</h3>${groupTable(byStake(rows), 'Stake')}</div>` +
      `<div class="card-box"><h3>Por posición</h3>${groupTable(byPosition(rows), 'Posición')}</div>` +
      `<div class="card-box"><h3>Por tamaño de mesa</h3>${groupTable(byTableSize(rows), 'Mesa')}</div>` +
      `</div>` +
      `<div class="card-box"><h3>Sesiones</h3><div class="table-scroll"><table class="data-table hs-sessions">
        <thead><tr><th class="l">Día</th><th class="l">Horario</th><th>Mesas</th><th class="l">Stakes</th><th>Manos</th><th>Resultado</th><th>bb/100</th></tr></thead>
        <tbody>${days
          .map(
            (
              d,
            ) => `<tr class="hs-session${filter.date === d.date ? ' active' : ''}" data-date="${d.date}" tabindex="0" title="Ver las manos de este día">
              <td class="l">${formatDate(d.date)}</td><td class="l">${d.first}–${d.last}</td><td>${d.tables}</td>
              <td class="l">${esc(d.stakes.join(', '))}</td><td>${d.hands.toLocaleString('es-AR')}</td>
              <td class="${signCls(d.net ?? d.bb)}">${money(d)}</td><td class="${signCls(d.bb)}">${bb100(d)}</td></tr>`,
          )
          .join('')}</tbody></table></div></div>` +
      `<div class="card-box" id="hs-hands-box"><h3>Manos</h3><div id="hs-hands">${handsTable()}</div></div>`;
    drawChart();
  }

  function leaksBox(): string {
    report = findLeaks(rows);
    const r = report;
    const pct = r.checked ? Math.round((r.matched / r.checked) * 100) : 0;
    const line = (l: Leak) =>
      `<li class="hs-leak-line ${l.severity}">
        <span class="hs-sev">${l.severity === 'strong' ? 'Importante' : 'A mejorar'}</span>
        <span class="hs-leak-name">${esc(l.title)}</span>
        <span class="muted small">${l.hits} de ${l.base}</span></li>`;
    const goodLine = (g: Strength) =>
      `<li class="hs-leak-line good"><span class="hs-sev">Bien</span>
        <span class="hs-leak-name">${esc(g.title)}</span>
        <span class="muted small">${esc(g.value)}</span></li>`;
    return `<div class="chart-head"><h3>Dónde mejorar</h3>
        <button type="button" class="btn primary" data-leak-open>Ver detalle y cómo mejorar</button></div>
      <p class="small muted">${
        r.checked
          ? `Coincidiste con los rangos del entrenador en el <b>${pct} %</b> de ${r.checked.toLocaleString('es-AR')} decisiones antes del flop.`
          : 'Todavía no hay decisiones antes del flop para revisar.'
      }</p>
      ${
        r.leaks.length || r.good.length
          ? `<ul class="hs-leak-list">${r.leaks.map(line).join('')}${r.good.map(goodLine).join('')}</ul>`
          : '<p class="muted small">Todavía hay pocas manos para decir algo.</p>'
      }`;
  }

  function openLeaks(): void {
    if (!report) return;
    $('hs-leaks-detail').innerHTML = leaksDetail(report);
    const dialog = $<HTMLDialogElement>('hs-leaks-dialog');
    if (!dialog.open) dialog.showModal();
    $('hs-leaks-detail').scrollTop = 0;
  }

  // Acciones dentro del modal: cerrar (botón, Esc o tocando afuera), ver manos y practicar.
  const dialog = $<HTMLDialogElement>('hs-leaks-dialog');
  dialog.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t === dialog || t.closest('[data-close]')) {
      dialog.close();
      return;
    }
    const btn = t.closest<HTMLElement>('[data-leak]');
    const leak = btn && report?.leaks.find((l) => l.id === btn.dataset['leak']);
    if (!btn || !leak) return;
    dialog.close();
    if (btn.dataset['do'] === 'practice' && leak.practice) {
      options.practice?.(leak.practice);
      return;
    }
    filter = { ...ALL_HANDS, sort: 'worst', only: { label: leak.title, keys: new Set(leak.keys) } };
    shown = PAGE;
    render();
    root.querySelector('#hs-hands-box')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function leaksDetail(r: LeakReport): string {
    const intro = r.checked
      ? `Revisé ${r.checked.toLocaleString('es-AR')} decisiones antes del flop contra los rangos del entrenador: coincidiste en el <b>${Math.round((r.matched / r.checked) * 100)} %</b>.`
      : 'Todavía no hay decisiones antes del flop para revisar.';
    const leak = (l: Leak) => {
      const sev = l.severity === 'strong' ? 'Importante' : 'A mejorar';
      const result = `resultado de esas manos: ${formatBb(l.bb)}`;
      const practice =
        l.practice && options.practice
          ? `<button type="button" class="btn ghost" data-leak="${l.id}" data-do="practice">Practicar ${l.practice.type === 'rfi' ? 'aperturas' : 'defensa ante apertura'} desde ${l.practice.pos}</button>`
          : '';
      return `<article class="hs-leak ${l.severity}">
        <div class="hs-leak-head"><span class="hs-sev">${sev}</span><h4>${esc(l.title)}</h4>
          <span class="muted small">${l.hits} de ${l.base} · <span class="${signCls(l.bb)}">${result}</span></span></div>
        <p>${esc(l.what)}</p>
        <p class="hs-how"><b>Cómo mejorar:</b> ${esc(l.how)}</p>
        ${l.examples.length ? `<p class="small muted">Manos: ${l.examples.map((e) => `<code>${esc(e)}</code>`).join(' ')}</p>` : ''}
        <div class="hs-leak-actions"><button type="button" class="btn ghost" data-leak="${l.id}" data-do="hands">Ver esas ${l.keys.length} manos</button>${practice}</div>
      </article>`;
    };
    return `<p class="small">${intro}</p>
      ${r.leaks.length ? r.leaks.map(leak).join('') : '<p class="muted">No encontré errores que se repitan. Con más manos el diagnóstico es más confiable.</p>'}
      ${r.good.length ? `<h3 class="hs-good-title">Lo que hacés bien</h3>${r.good.map((g) => `<article class="hs-leak good"><div class="hs-leak-head"><span class="hs-sev">Bien</span><h4>${esc(g.title)}</h4><span class="muted small">${esc(g.value)}</span></div><p>${esc(g.what)}</p><p class="hs-how"><b>Por qué suma:</b> ${esc(g.why)}</p></article>`).join('')}` : ''}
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
    const unitBtn = t.closest<HTMLButtonElement>('#hs-unit button');
    if (unitBtn && !unitBtn.disabled) {
      unit = unitBtn.dataset['v'] as Unit;
      for (const b of root.querySelectorAll('#hs-unit button'))
        b.classList.toggle('active', b === unitBtn);
      drawChart();
      return;
    }
    const byBtn = t.closest<HTMLButtonElement>('#hs-stats-by button');
    if (byBtn) {
      statsBy = byBtn.dataset['v'] as typeof statsBy;
      $('hs-stats').innerHTML = statsBox();
      return;
    }
    const act = t.closest<HTMLElement>('[data-hs]')?.dataset['hs'];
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
    const row = (e.target as HTMLElement).closest<HTMLElement>('.hs-row, .hs-session');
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

  new ResizeObserver(() => drawChart()).observe(root);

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

  return { refresh: drawChart };
}
