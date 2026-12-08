import './styles/base.css';
import './styles/chart.css';
import './styles/trainer.css';
import './styles/ranges.css';
import './styles/progress.css';
import './styles/history.css';
import './styles/bankroll.css';
import { mountBankroll } from './bankroll/view';
import { type HistoryView, mountHistory } from './history/view';
import { buildLabel } from './lib/build-info';
import { type ProgressView, mountProgress } from './progress/view';
import { mountRanges } from './ranges/view';
import { loadHands } from './trainer/hands-file';
import { loadProgress } from './trainer/progress';
import { mountTrainer, type TrainerApi } from './trainer/view';
import { byId, esc } from './ui/dom';

type TabId = 'trainer' | 'ranges' | 'progress' | 'history' | 'bankroll';

const TABS: { id: TabId; label: string }[] = [
  { id: 'trainer', label: 'Entrenador' },
  { id: 'ranges', label: 'Rangos' },
  { id: 'progress', label: 'Progreso' },
  { id: 'history', label: 'Historial' },
  { id: 'bankroll', label: 'Banca' },
];

const app = byId('app');
app.innerHTML = `
  <header class="topbar">
    <div class="brand"><span class="brand-suit">♠</span> Poker Study <small>Texas Hold'em No Limit</small></div>
    <nav class="tabs" role="tablist">
      ${TABS.map((t, i) => `<button class="tab${i === 0 ? ' active' : ''}" role="tab" data-tab="${t.id}">${t.label}</button>`).join('')}
    </nav>
  </header>
  <main>
    ${TABS.map((t, i) => `<section id="tab-${t.id}" class="panel${i === 0 ? ' active' : ''}" role="tabpanel"></section>`).join('')}
  </main>
  <footer class="foot muted">${buildLabel(__APP_VERSION__, __APP_COMMIT__)}</footer>`;

let active: TabId = 'trainer';
let progress: ProgressView | null = null;
let history: HistoryView | null = null;
let trainerApi: TrainerApi | null = null;

function goTab(id: TabId): void {
  active = id;
  for (const b of app.querySelectorAll<HTMLElement>('.tab'))
    b.classList.toggle('active', b.dataset['tab'] === id);
  for (const p of app.querySelectorAll('.panel'))
    p.classList.toggle('active', p.id === `tab-${id}`);
  // Progreso se recalcula al mostrarse: el entrenador sumó respuestas mientras tanto.
  if (id === 'progress') progress?.refresh();
  // El gráfico del historial se dibuja con el ancho real, que es 0 mientras la pestaña está oculta.
  if (id === 'history') history?.refresh();
  window.scrollTo({ top: 0 });
}
for (const btn of app.querySelectorAll<HTMLButtonElement>('.tab'))
  btn.addEventListener('click', () => goTab(btn.dataset['tab'] as TabId));

mountRanges(byId('tab-ranges'));
mountBankroll(byId('tab-bankroll'));
history = mountHistory(byId('tab-history'), {
  practice: (f) => {
    if (!trainerApi) return;
    trainerApi.practice(f);
    goTab('trainer');
  },
});

// El progreso es un solo objeto compartido: el entrenador lo escribe y Progreso lo lee.
const stats = loadProgress();
const trainerTab = byId('tab-trainer');
const progressTab = byId('tab-progress');
trainerTab.innerHTML = '<div class="loading">Cargando la base de manos…</div>';
progressTab.innerHTML = trainerTab.innerHTML;
loadHands()
  .then((hands) => {
    const trainer = mountTrainer(trainerTab, hands, () => active === 'trainer', stats);
    trainerApi = trainer;
    progress = mountProgress(progressTab, {
      hands,
      stats,
      trainer,
      goTrainer: () => goTab('trainer'),
    });
  })
  .catch((err: unknown) => {
    const html = `<div class="placeholder"><h2>No se pudo cargar la base de manos</h2>
      <p>${esc(err instanceof Error ? err.message : err)}</p>
      <p class="small">En desarrollo, generala con <code>npm run generate:hands -w @poker-study/web</code>.</p></div>`;
    trainerTab.innerHTML = html;
    progressTab.innerHTML = html;
  });
