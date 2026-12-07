import './style.css';

// Esqueleto de la app. El entrenador, los rangos y la banca se migran acá
// en la sección 1 del roadmap (docs/ROADMAP.md).
const root = document.querySelector<HTMLDivElement>('#app');

if (root) {
  root.innerHTML = `
    <main class="shell">
      <h1>♠ Poker Study</h1>
      <p>Plataforma de estudio de Texas Hold'em No Limit.</p>
      <p class="muted">En construcción: ver <code>docs/ROADMAP.md</code>.</p>
    </main>
  `;
}
