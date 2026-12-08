import './styles/base.css';
import './styles/trainer.css';
import { buildLabel } from './lib/build-info';
import { loadHands } from './trainer/hands-file';
import { mountTrainer } from './trainer/view';
import { byId, esc } from './ui/dom';

type TabId = 'trainer' | 'ranges' | 'progress' | 'bankroll';

const TABS: { id: TabId; label: string }[] = [
  { id: 'trainer', label: 'Entrenador' },
  { id: 'ranges', label: 'Rangos' },
  { id: 'progress', label: 'Progreso' },
  { id: 'bankroll', label: 'Banca' },
];

/** Pestañas que llegan en los próximos hitos de la sección 1 (docs/ROADMAP.md). */
const COMING: Partial<Record<TabId, { milestone: string; text: string }>> = {
  ranges: {
    milestone: '1.3',
    text: 'Tablas de apertura y defensa por posición para 6, 8 y 9 jugadores, con quiz.',
  },
  progress: {
    milestone: '1.5',
    text: 'Tus estadísticas del entrenador y repaso de errores. Tus respuestas ya se están guardando.',
  },
  bankroll: {
    milestone: '1.4',
    text: 'Registro diario de banca: inicio, cierre, depósitos, retiros y gráficos.',
  },
};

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
for (const btn of app.querySelectorAll<HTMLButtonElement>('.tab')) {
  btn.addEventListener('click', () => {
    active = btn.dataset['tab'] as TabId;
    for (const b of app.querySelectorAll('.tab')) b.classList.toggle('active', b === btn);
    for (const p of app.querySelectorAll('.panel'))
      p.classList.toggle('active', p.id === `tab-${active}`);
  });
}

for (const [id, info] of Object.entries(COMING)) {
  const label = TABS.find((t) => t.id === id)?.label ?? id;
  byId(`tab-${id}`).innerHTML = `<div class="placeholder">
    <h2>${esc(label)}</h2>
    <p>${esc(info.text)}</p>
    <p class="small">Llega en el hito ${info.milestone} del <a href="https://github.com/LeoZorzoli/poker-study/blob/develop/docs/ROADMAP.md">roadmap</a>.</p>
  </div>`;
}

const trainer = byId('tab-trainer');
trainer.innerHTML = '<div class="loading">Cargando la base de manos…</div>';
loadHands()
  .then((hands) => mountTrainer(trainer, hands, () => active === 'trainer'))
  .catch((err: unknown) => {
    trainer.innerHTML = `<div class="placeholder"><h2>No se pudo cargar la base de manos</h2>
      <p>${esc(err instanceof Error ? err.message : err)}</p>
      <p class="small">En desarrollo, generala con <code>npm run generate:hands -w @poker-study/web</code>.</p></div>`;
  });
