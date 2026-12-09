/**
 * Tarjeta "Coach con IA": qué soporta tu equipo, qué modelo conviene, la descarga con su
 * progreso y una prueba rápida para ver que responde. Es la puerta de entrada al coach con IA
 * (sección 3); por ahora solo prepara el modelo.
 *
 * Se arma una sola vez y no depende del historial: está aunque no hayas importado manos.
 */
import {
  type Capabilities,
  type LlmState,
  type ModelFit,
  type Recommendation,
  deleteCachedModel,
  detectCapabilities,
  formatMB,
  getLlm,
  isModelCached,
  loadModelChoice,
  modelOf,
  recommend,
  saveModelChoice,
} from '../llm';
import { byId, esc } from '../ui/dom';

/**
 * Una mano inventada con su análisis, como lo arma el motor: la prueba es ver cómo la comenta
 * el modelo, igual que va a comentar tus manos (3.7). No se le hacen preguntas libres.
 */
const EXAMPLE_FACTS = [
  'Hero en BB con 9♥ 8♥, 100 bb efectivos.',
  'Preflop: Villano-BTN abrió a 2,5 bb (rango estimado: ~46 % de las manos). Hero pagó.',
  'Flop K♠ 7♣ 2♦ (board seco), bote 5,5 bb: Hero pasó, Villano-BTN apostó 1,8 bb, Hero pagó.',
  'Turn 5♠, bote 9,1 bb: Hero pasó, Villano-BTN apostó 6 bb.',
  'Decisión de Hero: pagó 6 bb. Bote 15,1 bb. El precio pedía 28 %. Equidad de Hero contra el rango estimado de Villano-BTN: ~12 % (carta alta 9 + gutshot). SPR 6,2, fuera de posición.',
  'Veredicto del motor: Error (pagó sin el precio).',
];
const EXAMPLE_TASK = `Comentá esta decisión de Hero: qué estuvo mal y qué convenía hacer.

Análisis del motor:
${EXAMPLE_FACTS.map((f) => `- ${f}`).join('\n')}`;

export function mountAiPanel(host: HTMLElement): void {
  host.innerHTML = `<details class="card-box ai-panel" id="ai-panel">
    <summary><h3>Coach con IA</h3><span class="ai-chip" id="ai-chip">Revisando tu equipo…</span></summary>
    <div id="ai-body"><p class="muted small">Revisando qué soporta tu navegador…</p></div>
  </details>`;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId<T>(id, host);
  /** Lo que puede no estar dibujado (la prueba solo existe con el modelo listo). */
  const q = <T extends HTMLElement = HTMLElement>(id: string) => host.querySelector<T>(`#${id}`);
  const llm = getLlm();

  let caps: Capabilities | null = null;
  let rec: Recommendation | null = null;
  let chosen: string | null = null;
  const cached = new Map<string, boolean>();
  let confirmDelete = false;
  let testing: AbortController | null = null;

  const fitOf = (id: string | null): ModelFit | undefined => rec?.fits.find((f) => f.id === id);

  function chip(s: LlmState): void {
    const c = $('ai-chip');
    c.className = 'ai-chip';
    if (rec && !rec.ok) {
      c.textContent = 'No disponible en este equipo';
      c.classList.add('off');
    } else if (s.kind === 'loading') {
      c.textContent = `Cargando ${Math.floor(s.progress * 100)} %`;
      c.classList.add('busy');
    } else if (s.kind === 'ready') {
      c.textContent = `Listo · ${modelOf(s.modelId)?.name ?? s.modelId}`;
      c.classList.add('ok');
    } else if (s.kind === 'error') {
      c.textContent = 'Error al cargar';
      c.classList.add('off');
    } else c.textContent = rec ? 'Sin modelo · tocá para elegir uno' : 'Revisando tu equipo…';
  }

  function capsLine(c: Capabilities): string {
    const yes = (b: boolean) => (b ? 'sí' : 'no');
    return [
      `WebGPU: ${yes(c.webgpu)}`,
      c.adapter ? `placa: ${esc(c.gpu ?? 'sí')}` : '',
      c.adapter ? `f16: ${yes(c.f16)}` : '',
      c.deviceMemoryGB !== null ? `memoria: ~${c.deviceMemoryGB} GB` : '',
      c.storageFreeMB !== null ? `espacio libre: ${formatMB(c.storageFreeMB)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  function render(): void {
    const s = llm.state;
    chip(s);
    if (!caps || !rec) return;
    const body = $('ai-body');
    if (!rec.ok) {
      body.innerHTML = `<p>${esc(rec.reason)}</p>
        <p class="muted small">El coach sigue funcionando con las explicaciones del motor. ${capsLine(caps)}</p>`;
      return;
    }
    const busy = s.kind === 'loading';
    const fit = fitOf(chosen);
    const isCached = chosen ? cached.get(chosen) : false;
    const readyHere = s.kind === 'ready' && s.modelId === chosen;
    const options = rec.fits
      .map(
        (f) => `<label class="ai-model ${f.ok ? '' : 'off'}">
          <input type="radio" name="ai-model" value="${f.id}" ${f.id === chosen ? 'checked' : ''} ${f.ok && !busy ? '' : 'disabled'}>
          <span><b>${esc(f.model.name)}</b> · ${formatMB(f.model.downloadMB)}${f.id === rec!.pick?.id ? ' <span class="ai-tag">recomendado</span>' : ''}${cached.get(f.id) ? ' <span class="ai-tag ok">bajado</span>' : ''}
          <br><span class="muted small">${esc(f.model.about)} ${esc(f.note)}</span></span>
        </label>`,
      )
      .join('');
    let actions = '';
    if (busy)
      actions = `<button type="button" class="btn ghost" data-ai="cancel">Cancelar</button>`;
    else if (readyHere)
      actions = `<button type="button" class="btn ghost" data-ai="unload">Liberar la memoria</button>`;
    else if (fit?.ok)
      actions = `<button type="button" class="btn primary" data-ai="load">${isCached ? 'Cargar el modelo' : `Bajar y cargar (${formatMB(fit.model.downloadMB)})`}</button>`;
    if (isCached && !busy)
      actions += confirmDelete
        ? ` <button type="button" class="btn danger" data-ai="delete-yes">Sí, borrar ${formatMB(fit?.model.downloadMB ?? 0)}</button> <button type="button" class="btn ghost" data-ai="delete-no">No</button>`
        : ` <button type="button" class="btn ghost danger" data-ai="delete">Borrar del navegador</button>`;

    const progress =
      s.kind === 'loading'
        ? `<div class="ai-progress"><progress max="1" value="${s.progress}"></progress><span class="small">${esc(s.text)}</span></div>`
        : s.kind === 'error'
          ? `<p class="ai-error">${esc(s.message)}</p>`
          : '';
    const test = readyHere
      ? `<div class="ai-test">
          <div class="ai-test-row"><span class="small">Probalo con una mano de ejemplo (inventada): el modelo comenta el análisis del motor, como va a comentar tus manos.</span>
          <button type="button" class="btn primary" data-ai="${testing ? 'stop' : 'test'}">${testing ? 'Detener' : 'Comentar la mano'}</button></div>
          <ul class="ai-facts small muted">${EXAMPLE_FACTS.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
          <div class="ai-answer" id="ai-answer" aria-live="polite"></div>
          <div class="muted small" id="ai-stats"></div>
        </div>`
      : '';
    const keep = s.kind === 'ready' ? (q('ai-answer')?.innerHTML ?? '') : '';
    const keepStats = s.kind === 'ready' ? (q('ai-stats')?.innerHTML ?? '') : '';
    body.innerHTML = `
      <p class="small">${esc(rec.reason)}</p>
      <p class="muted small">${capsLine(caps)}</p>
      <div class="ai-models" role="radiogroup" aria-label="Modelo">${options}</div>
      <div class="ai-actions">${actions}</div>
      ${progress}
      ${test}
      <p class="muted small">El modelo se baja una sola vez (de Hugging Face) y queda guardado en tu navegador. Corre en tu placa de video: tus manos no salen de tu computadora.</p>`;
    const ans = q('ai-answer');
    if (keep && ans) ans.innerHTML = keep;
    const st = q('ai-stats');
    if (keepStats && st) st.innerHTML = keepStats;
  }

  async function refreshCache(): Promise<void> {
    if (!rec?.ok) return;
    for (const f of rec.fits) if (f.ok) cached.set(f.id, await isModelCached(f.id));
    render();
  }

  async function runTest(): Promise<void> {
    testing = new AbortController();
    render();
    const setAnswer = (t: string) => {
      const el = q('ai-answer');
      if (el) el.textContent = t;
    };
    const setStats = (t: string) => {
      const el = q('ai-stats');
      if (el) el.textContent = t;
    };
    setAnswer('');
    setStats('Pensando…');
    let answer = '';
    let stats = '';
    try {
      const r = await llm.chat(
        // El runtime agrega solo la base (quién es y cómo comenta, `llm/system.ts`).
        [{ role: 'user', content: EXAMPLE_TASK }],
        {
          maxTokens: 300,
          temperature: 0.6,
          signal: testing.signal,
          onToken: (_, text) => setAnswer(text),
        },
      );
      answer = r.text;
      const tps = r.tokens ? ` · ${(r.tokens / (r.ms / 1000)).toFixed(1)} tokens/s` : '';
      stats = `${(r.ms / 1000).toFixed(1)} s${r.tokens ? ` · ${r.tokens} tokens` : ''}${tps}`;
    } catch (err) {
      stats = `No respondió: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      testing = null;
      render();
      if (answer) setAnswer(answer);
      setStats(stats);
    }
  }

  host.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name !== 'ai-model') return;
    chosen = t.value;
    saveModelChoice(chosen);
    confirmDelete = false;
    render();
  });

  host.addEventListener('click', (e) => {
    const what = (e.target as HTMLElement).closest<HTMLElement>('[data-ai]')?.dataset['ai'];
    if (!what || !chosen) return;
    const id = chosen;
    if (what === 'load')
      llm.load(id).then(
        () => cached.set(id, true),
        () => undefined,
      );
    else if (what === 'cancel') llm.cancel();
    else if (what === 'unload') llm.unload();
    else if (what === 'test') void runTest();
    else if (what === 'stop') testing?.abort();
    else if (what === 'delete') {
      confirmDelete = true;
      render();
    } else if (what === 'delete-no') {
      confirmDelete = false;
      render();
    } else if (what === 'delete-yes') {
      confirmDelete = false;
      if (llm.state.kind === 'ready' && llm.state.modelId === id) llm.unload();
      void deleteCachedModel(id).then(refreshCache, refreshCache);
    }
  });

  llm.subscribe(() => render());

  void detectCapabilities().then((c) => {
    caps = c;
    rec = recommend(c);
    const saved = loadModelChoice();
    chosen = fitOf(saved)?.ok ? saved : (rec.pick?.id ?? null);
    render();
    void refreshCache();
  });
}
