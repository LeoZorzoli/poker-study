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

/**
 * Tres secciones, cada una con un rol:
 * - **Práctica:** el entrenador, su progreso y los rangos que enseña.
 * - **Coach:** tus manos reales (el historial importado), con lo que hacés bien y mal.
 * - **Banca:** la plata, cargada a mano. Coach no trae plata de la sala, solo partidas.
 */
type Section = 'practice' | 'coach' | 'bankroll';
type PracticeView = 'trainer' | 'progress' | 'ranges';
type TabId = PracticeView | Exclude<Section, 'practice'>;

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'practice', label: 'Práctica' },
  { id: 'coach', label: 'Coach' },
  { id: 'bankroll', label: 'Banca' },
];
const PRACTICE: { id: PracticeView; label: string }[] = [
  { id: 'trainer', label: 'Entrenar' },
  { id: 'progress', label: 'Progreso' },
  { id: 'ranges', label: 'Rangos' },
];
const isPractice = (id: TabId): id is PracticeView => PRACTICE.some((p) => p.id === id);
const sectionOf = (id: TabId): Section => (isPractice(id) ? 'practice' : id);

const app = byId('app');
app.innerHTML = `
  <header class="topbar">
    <div class="brand"><span class="brand-suit">♠</span> Poker Study <small>Texas Hold'em No Limit</small></div>
    <nav class="tabs" role="tablist" aria-label="Secciones">
      ${SECTIONS.map((t, i) => `<button class="tab${i === 0 ? ' active' : ''}" role="tab" data-section="${t.id}">${t.label}</button>`).join('')}
    </nav>
  </header>
  <main>
    <section id="sec-practice" class="panel active" role="tabpanel">
      <nav class="seg subtabs" role="tablist" aria-label="Práctica">
        ${PRACTICE.map((t, i) => `<button type="button" class="${i === 0 ? 'active' : ''}" role="tab" data-tab="${t.id}">${t.label}</button>`).join('')}
      </nav>
      ${PRACTICE.map((t, i) => `<div id="tab-${t.id}" class="subpanel${i === 0 ? ' active' : ''}"></div>`).join('')}
    </section>
    <section id="tab-coach" class="panel" role="tabpanel"></section>
    <section id="tab-bankroll" class="panel" role="tabpanel"></section>
  </main>
  <footer class="foot muted">${buildLabel(__APP_VERSION__, __APP_COMMIT__)}</footer>`;

let active: TabId = 'trainer';
/** Al volver a Práctica se abre la última vista que usaste ahí. */
let lastPractice: PracticeView = 'trainer';
let progress: ProgressView | null = null;
let coach: HistoryView | null = null;
let trainerApi: TrainerApi | null = null;

function goTab(id: TabId): void {
  active = id;
  const section = sectionOf(id);
  if (isPractice(id)) lastPractice = id;
  for (const b of app.querySelectorAll<HTMLElement>('.tab'))
    b.classList.toggle('active', b.dataset['section'] === section);
  for (const p of app.querySelectorAll('.panel'))
    p.classList.toggle('active', p.id === (section === 'practice' ? 'sec-practice' : `tab-${id}`));
  for (const b of app.querySelectorAll<HTMLElement>('.subtabs button'))
    b.classList.toggle('active', b.dataset['tab'] === lastPractice);
  for (const p of app.querySelectorAll('.subpanel'))
    p.classList.toggle('active', p.id === `tab-${lastPractice}`);
  // Progreso se recalcula al mostrarse: el entrenador sumó respuestas mientras tanto.
  if (id === 'progress') progress?.refresh();
  // El gráfico de Coach se dibuja con el ancho real, que es 0 mientras la pestaña está oculta.
  if (id === 'coach') coach?.refresh();
  window.scrollTo({ top: 0 });
}
for (const btn of app.querySelectorAll<HTMLButtonElement>('.tab'))
  btn.addEventListener('click', () => {
    const section = btn.dataset['section'] as Section;
    goTab(section === 'practice' ? lastPractice : section);
  });
for (const btn of app.querySelectorAll<HTMLButtonElement>('.subtabs button'))
  btn.addEventListener('click', () => goTab(btn.dataset['tab'] as PracticeView));

mountRanges(byId('tab-ranges'));
mountBankroll(byId('tab-bankroll'));
coach = mountHistory(byId('tab-coach'), {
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
