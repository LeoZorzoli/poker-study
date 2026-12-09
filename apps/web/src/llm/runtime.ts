/**
 * El LLM local, visto desde la app: un estado (sin modelo, cargando con su progreso, listo o
 * con error), cargar, cancelar, descargar de la memoria y chatear.
 *
 * No sabe nada de WebLLM: recibe una fábrica de motores (`EngineFactory`). La real está en
 * `webllm.ts` y corre el modelo en un Web Worker; los tests usan una falsa. Así la interfaz queda
 * lista para sumar otro proveedor (por ejemplo Claude, como opción paga; ver ADR 0001).
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  /** Cada pedazo de texto que llega, y el texto hasta ahí. */
  onToken?: (delta: string, text: string) => void;
  /** Para cortar la respuesta a mitad de camino. */
  signal?: AbortSignal;
}

export interface ChatResult {
  text: string;
  /** Tokens generados (si el motor los informa). */
  tokens: number | null;
  ms: number;
}

export interface Progress {
  /** De 0 a 1. */
  progress: number;
  text: string;
}

/** Un modelo cargado y listo para responder. */
export interface Engine {
  chat(messages: readonly ChatMessage[], opts: ChatOptions): Promise<ChatResult>;
  /** Libera el modelo y su memoria de video. */
  dispose(): void;
}

/** Carga un modelo (bajándolo si no está en caché). Si `signal` se aborta, corta y rechaza. */
export type EngineFactory = (
  modelId: string,
  onProgress: (p: Progress) => void,
  signal: AbortSignal,
) => Promise<Engine>;

export type LlmState =
  | { kind: 'idle' }
  | { kind: 'loading'; modelId: string; progress: number; text: string }
  | { kind: 'ready'; modelId: string }
  | { kind: 'error'; modelId: string; message: string };

export interface LlmRuntime {
  readonly state: LlmState;
  /** Avisa cada cambio de estado (y una vez al suscribirse). Devuelve cómo desuscribirse. */
  subscribe(fn: (s: LlmState) => void): () => void;
  /** Carga un modelo. Si había otro, lo descarga antes; si ya está listo, no hace nada. */
  load(modelId: string): Promise<void>;
  /** Corta una carga en curso. Lo ya bajado queda en caché y la próxima vez sigue de ahí. */
  cancel(): void;
  /** Libera el modelo cargado. */
  unload(): void;
  /** Responde con el modelo cargado; las respuestas van de a una. */
  chat(messages: readonly ChatMessage[], opts?: ChatOptions): Promise<ChatResult>;
}

export class CancelledError extends Error {
  constructor() {
    super('Carga cancelada');
    this.name = 'CancelledError';
  }
}

export function createLlmRuntime(factory: EngineFactory): LlmRuntime {
  let state: LlmState = { kind: 'idle' };
  let engine: Engine | null = null;
  let loading: AbortController | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  const subs = new Set<(s: LlmState) => void>();

  const set = (s: LlmState) => {
    state = s;
    for (const fn of subs) fn(s);
  };

  const release = () => {
    engine?.dispose();
    engine = null;
  };

  return {
    get state() {
      return state;
    },
    subscribe(fn) {
      subs.add(fn);
      fn(state);
      return () => subs.delete(fn);
    },
    async load(modelId) {
      if (state.kind === 'ready' && state.modelId === modelId) return;
      if (state.kind === 'loading' && state.modelId === modelId) return;
      loading?.abort();
      release();
      const ctl = new AbortController();
      loading = ctl;
      set({ kind: 'loading', modelId, progress: 0, text: 'Preparando…' });
      try {
        const e = await factory(
          modelId,
          (p) => {
            if (loading === ctl) set({ kind: 'loading', modelId, ...p });
          },
          ctl.signal,
        );
        if (ctl.signal.aborted) {
          e.dispose();
          throw new CancelledError();
        }
        engine = e;
        loading = null;
        set({ kind: 'ready', modelId });
      } catch (err) {
        if (loading === ctl) loading = null;
        if (ctl.signal.aborted) {
          // Cancelada (o reemplazada por otra carga): no es un error para mostrar.
          if (state.kind === 'loading' && state.modelId === modelId) set({ kind: 'idle' });
          throw err instanceof CancelledError ? err : new CancelledError();
        }
        set({ kind: 'error', modelId, message: errorMessage(err) });
        throw err;
      }
    },
    cancel() {
      if (!loading) return;
      loading.abort();
    },
    unload() {
      loading?.abort();
      release();
      set({ kind: 'idle' });
    },
    chat(messages, opts = {}) {
      const run = async () => {
        if (!engine) throw new Error('No hay un modelo cargado');
        return engine.chat(messages, opts);
      };
      const p = queue.then(run, run);
      queue = p.catch(() => undefined);
      return p;
    },
  };
}

/** El error de WebLLM o del navegador, en una frase entendible. */
export function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/shader-f16/i.test(raw)) return 'Tu placa no soporta shader-f16: elegí la variante f32.';
  if (/device.*lost|DeviceLost/i.test(raw))
    return 'La placa de video se reinició (suele ser falta de memoria). Probá con un modelo más chico.';
  if (/QuotaExceeded|quota/i.test(raw))
    return 'No hay espacio en el navegador para guardar el modelo.';
  if (/Failed to fetch|NetworkError|network/i.test(raw))
    return 'Se cortó la descarga. Volvé a intentar: sigue desde donde quedó.';
  if (/out of memory|OOM|allocate/i.test(raw))
    return 'No alcanzó la memoria de video. Probá con un modelo más chico.';
  return raw.length > 200 ? `${raw.slice(0, 200)}…` : raw;
}

/**
 * El texto de progreso de WebLLM, en castellano:
 * - "Fetching param cache[3/31]: 120MB fetched. 10% completed, 5 secs elapsed…"
 *   → "Bajando el modelo: 120 MB (10 %)"
 * - "Loading model from cache[3/31]: 120MB loaded. 10% completed…"
 *   → "Cargando desde la caché: 10 %"
 * - "Loading GPU shader modules[3/40]: 7% completed…" → "Preparando la placa de video: 7 %"
 * - "Finish loading on …" → "Listo"
 */
export function progressText(raw: string, progress: number): string {
  const pct = `${Math.floor(progress * 100)} %`;
  const mb = raw.match(/(\d+)MB (?:fetched|loaded)/)?.[1];
  if (raw.startsWith('Fetching param cache')) return `Bajando el modelo: ${mb ?? '?'} MB (${pct})`;
  if (raw.startsWith('Loading model from cache')) return `Cargando desde la caché: ${pct}`;
  if (raw.startsWith('Loading GPU shader')) return `Preparando la placa de video: ${pct}`;
  if (raw.startsWith('Finish loading')) return 'Listo';
  return raw ? `Iniciando: ${pct}` : 'Preparando…';
}
