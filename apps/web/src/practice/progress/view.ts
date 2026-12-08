/**
 * Pestaña Progreso: precisión del entrenador por calle, mesa, posición y situación,
 * evolución por día, los spots donde más fallás y las manos con errores para repasar.
 */
import type { Position } from '../../engine';
import {
  type ProgressStats,
  replaceProgress,
  resetProgress,
  saveProgress,
} from '../trainer/progress';
import { STREETS } from '../trainer/table';
import type { Hand, SpotType } from '../trainer/types';
import type { TrainerApi } from '../trainer/view';
import { drawLine } from '../../ui/chart';
import { byId, cardsInline, esc } from '../../ui/dom';
import { parseProgressBackup, toProgressBackup } from './backup';
import {
  type Group,
  type Tally,
  accuracy,
  byPosition,
  bySpot,
  byStreet,
  byTable,
  daily,
  localDay,
  MIN_SAMPLE,
  mistakeHands,
  overview,
  weakSpots,
} from './model';

type Range = 'all' | '30' | '7';

const TEMPLATE = `
  <div class="filters pr-bar">
    <div class="seg" id="pr-range" role="group" aria-label="Período">
      <button type="button" data-v="all" class="active">Todo</button><button type="button" data-v="30">Últimos 30 días</button><button type="button" data-v="7">Últimos 7 días</button>
    </div>
    <span class="spacer"></span>
    <button class="btn ghost" id="pr-export" type="button">Exportar progreso</button>
    <label class="btn ghost file-btn">Importar progreso <input type="file" id="pr-import" accept=".json,application/json"></label>
    <button class="btn ghost danger" id="pr-reset" type="button">Borrar progreso</button>
  </div>
  <div class="notice hidden" id="pr-notice" role="status"></div>
  <div id="pr-body"></div>`;

/** Umbrales de color de las barras. El porcentaje siempre se muestra en texto. */
const GOOD = 0.7;
const FAIR = 0.5;
const levelCls = (acc: number) => (acc >= GOOD ? 'good' : acc >= FAIR ? 'fair' : 'bad');
const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);

const kpi = (k: string, v: string, s = '') =>
  `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;

function bars(groups: readonly Group[], action?: (g: Group) => string): string {
  if (!groups.length) return '<p class="muted small">Sin datos en este período.</p>';
  return `<div class="bars">${groups
    .map((g) => {
      const acc = accuracy(g) ?? 0;
      return (
        `<div class="bar-row"><span class="bar-label">${esc(g.label)}</span>` +
        `<div class="track" role="img" aria-label="${esc(g.label)}: ${pct(acc)}"><div class="fill ${levelCls(acc)}" style="width:${Math.round(acc * 100)}%"></div></div>` +
        `<span class="bar-val">${pct(acc)} <span class="muted">(${g.ok}/${g.total})</span></span>` +
        (action ? action(g) : '') +
        `</div>`
      );
    })
    .join('')}</div>`;
}

export interface ProgressView {
  /** Vuelve a calcular todo (al mostrar la pestaña). */
  refresh(): void;
}

export function mountProgress(
  root: HTMLElement,
  opts: {
    hands: readonly Hand[];
    stats: ProgressStats;
    trainer: TrainerApi;
    goTrainer: () => void;
  },
): ProgressView {
  const { hands, stats, trainer, goTrainer } = opts;
  root.innerHTML = TEMPLATE;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId<T>(id, root);
  const handsById = new Map(hands.map((h) => [h.id, h]));
  let range: Range = 'all';
  let confirmReset = false;
  let pendingImport: ProgressStats | null = null;

  function notice(text: string, kind: 'ok' | 'error' | 'ask' = 'ok', html = false): void {
    const n = $('pr-notice');
    n.className = `notice ${kind}`;
    n.innerHTML = html ? text : esc(text);
  }
  const clearNotice = () => $('pr-notice').classList.add('hidden');

  // ---------- período ----------
  for (const b of $('pr-range').querySelectorAll<HTMLButtonElement>('button'))
    b.addEventListener('click', () => {
      range = b.dataset['v'] as Range;
      for (const x of $('pr-range').querySelectorAll('button'))
        x.classList.toggle('active', x === b);
      render();
    });

  function answersInRange() {
    if (range === 'all') return stats.ans;
    const days = Number(range);
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - (days - 1));
    return stats.ans.filter((a) => a[6] >= from.getTime());
  }

  // ---------- backup / borrar ----------
  $('pr-export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(toProgressBackup(stats))], { type: 'application/json' }),
    );
    a.download = `poker-study-progreso-${localDay(Date.now())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  const file = $<HTMLInputElement>('pr-import');
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    f.text()
      .then((text) => {
        pendingImport = parseProgressBackup(text);
        notice(
          `El backup tiene <b>${pendingImport.ans.length}</b> decisiones en <b>${Object.keys(pendingImport.hands).length}</b> manos. ` +
            `Importarlo <b>reemplaza</b> tu progreso actual (${stats.ans.length} decisiones). ` +
            `<button type="button" class="btn danger" data-act="import-yes">Reemplazar</button> ` +
            `<button type="button" class="btn ghost" data-act="cancel">Cancelar</button>`,
          'ask',
          true,
        );
      })
      .catch((err: unknown) => {
        pendingImport = null;
        notice(`No se pudo importar: ${err instanceof Error ? err.message : String(err)}`, 'error');
      });
  });
  $('pr-reset').addEventListener('click', () => {
    if (!stats.ans.length && !Object.keys(stats.hands).length) {
      notice('No hay progreso para borrar.');
      return;
    }
    confirmReset = true;
    notice(
      `¿Borrar todo el progreso del entrenador (${stats.ans.length} decisiones)? No se puede deshacer: si querés conservarlo, exportalo antes. ` +
        `<button type="button" class="btn danger" data-act="reset-yes">Borrar</button> ` +
        `<button type="button" class="btn ghost" data-act="cancel">Cancelar</button>`,
      'ask',
      true,
    );
  });
  $('pr-notice').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
    if (!b) return;
    const act = b.dataset['act'];
    if (act === 'import-yes' && pendingImport) {
      replaceProgress(stats, pendingImport);
      saveProgress(stats);
      notice(`Importaste ${stats.ans.length} decisiones.`);
      render();
    } else if (act === 'reset-yes' && confirmReset) {
      resetProgress(stats);
      saveProgress(stats);
      notice('Borraste el progreso del entrenador.');
      render();
    } else clearNotice();
    pendingImport = null;
    confirmReset = false;
  });

  // ---------- acciones hacia el entrenador ----------
  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-go]');
    if (!b) return;
    goTrainer();
    if (b.dataset['go'] === 'replay') trainer.playHand(Number(b.dataset['id']));
    else if (b.dataset['go'] === 'mistakes') trainer.reviewMistakes();
    else if (b.dataset['go'] === 'practice')
      trainer.practice({ pos: b.dataset['pos'] as Position, type: b.dataset['spot'] as SpotType });
  });

  // ---------- render ----------
  function render(): void {
    const ans = answersInRange();
    const body = $('pr-body');
    if (!stats.ans.length) {
      body.innerHTML = `<div class="placeholder"><h2>Todavía no hay progreso</h2>
        <p>Jugá manos en Entrenar: cada decisión se guarda y acá vas a ver tu precisión por calle, mesa y posición, en qué spots fallás más y las manos para repasar.</p>
        <p><button type="button" class="btn primary" data-go="start">Ir al entrenador</button></p></div>`;
      return;
    }
    const all = overview(stats, hands.length);
    const inRange: Tally = { ok: 0, best: 0, total: 0 };
    for (const a of ans) {
      inRange.total++;
      if (a[4] > 0) inRange.ok++;
      if (a[4] === 2) inRange.best++;
    }
    const mistakes = mistakeHands(stats, handsById);
    const weak = weakSpots(ans);
    const rangeTxt = range === 'all' ? 'en total' : `en los últimos ${range} días`;

    body.innerHTML =
      `<div class="kpis">` +
      kpi('Decisiones', inRange.total.toLocaleString('es-AR'), rangeTxt) +
      kpi('Precisión', pct(accuracy(inRange)), 'la mejor jugada o una aceptable') +
      kpi(
        'Mejor jugada',
        pct(inRange.total ? inRange.best / inRange.total : null),
        'coincidencia exacta',
      ) +
      kpi(
        'Manos jugadas',
        all.handsPlayed.toLocaleString('es-AR'),
        `de ${all.totalHands.toLocaleString('es-AR')} de la base`,
      ) +
      kpi('Manos con errores', String(all.mistakes), 'la última vez que las jugaste') +
      kpi('Días de práctica', String(all.daysActive), '') +
      `</div>` +
      `<div class="card-box chart-box"><h3>Precisión por día (%)</h3><div class="chart" id="pr-chart"></div></div>` +
      `<div class="progress-grid">` +
      `<div class="card-box"><h3>Por calle</h3>${bars(byStreet(ans))}</div>` +
      `<div class="card-box"><h3>Por tamaño de mesa</h3>${bars(byTable(ans))}<h3 class="sub">Por situación preflop</h3>${bars(bySpot(ans))}</div>` +
      `<div class="card-box"><h3>Por posición</h3>${bars(byPosition(ans))}</div>` +
      `<div class="card-box"><h3>Dónde más fallás</h3>` +
      (weak.length
        ? `<p class="muted small">Posición, calle y situación con al menos ${MIN_SAMPLE} decisiones, de peor a mejor.</p>` +
          bars(weak, (g) => {
            const [pos, , spot] = g.key.split('|');
            return `<button type="button" class="btn ghost small-btn" data-go="practice" data-pos="${esc(pos)}" data-spot="${esc(spot)}" title="Jugar manos de ${esc(pos)} en esta situación">Practicar</button>`;
          })
        : `<p class="muted small">Todavía no hay spots con suficientes decisiones y errores. Seguí jugando.</p>`) +
      `</div>` +
      `</div>` +
      `<div class="card-box"><div class="chart-head"><h3>Errores para repasar</h3>` +
      (mistakes.length
        ? `<button type="button" class="btn ghost" data-go="mistakes">Repasar todos en el entrenador</button>`
        : '') +
      `</div>` +
      (mistakes.length
        ? `<ul class="mistakes">${mistakes
            .slice(0, 60)
            .map(
              ({ hand: h, rec, streets }) =>
                `<li><span><b>#${h.id}</b> · Mesa de ${h.n} · ${h.hp} · ${cardsInline(h.hc)}` +
                ` · <span class="neg-num">${rec.c}/${rec.t}</span>` +
                (streets.length
                  ? ` · <span class="muted">fallaste en ${streets.map((s) => STREETS[s].toLowerCase()).join(', ')}</span>`
                  : '') +
                ` · <span class="muted">${new Date(rec.ts).toLocaleDateString('es-AR')}</span></span>` +
                `<button type="button" class="btn ghost small-btn" data-go="replay" data-id="${h.id}">Repetir</button></li>`,
            )
            .join('')}</ul>` +
          (mistakes.length > 60
            ? `<p class="muted small">Y ${mistakes.length - 60} más: repasalas todas desde el entrenador.</p>`
            : '')
        : `<p class="muted small">No tenés manos con errores. 👏</p>`) +
      `</div>`;
    drawChart();
  }

  function drawChart(): void {
    const box = root.querySelector<HTMLElement>('#pr-chart');
    if (!box || !box.clientWidth) return;
    const days = daily(answersInRange());
    if (days.length < 2) {
      box.innerHTML = `<div class="empty">${days.length ? 'Con práctica en más de un día vas a ver acá cómo evoluciona tu precisión.' : 'Sin datos en este período'}</div>`;
      return;
    }
    drawLine(
      box,
      days.map((d) => {
        const acc = accuracy(d) ?? 0;
        const label = `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}`;
        return {
          label,
          value: Math.round(acc * 100),
          tip: `<b>${label}/${d.date.slice(0, 4)}</b><br>Precisión: ${pct(acc)}<br><span class="muted">${d.ok} de ${d.total} decisiones</span>`,
        };
      }),
      1,
    );
  }

  // Redibuja el gráfico al cambiar el ancho o al mostrarse la pestaña.
  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const w = Math.round(entry?.contentRect.width ?? 0);
    if (w && w !== lastWidth) {
      lastWidth = w;
      drawChart();
    }
  }).observe(root);

  render();
  return { refresh: render };
}
