/**
 * La fábrica real de motores: WebLLM en un Web Worker (`worker.ts`). La librería (varios MB)
 * se importa recién cuando hace falta, así no pesa en la carga de la página.
 *
 * Los pesos se bajan de Hugging Face la primera vez y quedan en la caché del navegador (Cache
 * API): las siguientes cargas no bajan nada. Cancelar termina el worker; lo ya bajado queda.
 */
import {
  CancelledError,
  type Engine,
  type EngineFactory,
  progressText,
  stripThinking,
} from './runtime';

const lib = () => import('@mlc-ai/web-llm');

export const webllmFactory: EngineFactory = async (modelId, onProgress, signal) => {
  if (signal.aborted) throw new CancelledError();
  const worker = new Worker(new URL('./worker.ts', import.meta.url), {
    type: 'module',
    name: 'llm',
  });
  const cancelled = new Promise<never>((_, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        worker.terminate();
        reject(new CancelledError());
      },
      { once: true },
    );
  });
  try {
    const { CreateWebWorkerMLCEngine } = await Promise.race([lib(), cancelled]);
    const engine = await Promise.race([
      CreateWebWorkerMLCEngine(worker, modelId, {
        initProgressCallback: (r) =>
          onProgress({ progress: r.progress, text: progressText(r.text, r.progress) }),
      }),
      cancelled,
    ]);
    const result: Engine = {
      async chat(messages, opts) {
        const t0 = performance.now();
        const stop = () => void engine.interruptGenerate();
        opts.signal?.addEventListener('abort', stop, { once: true });
        try {
          const stream = await engine.chat.completions.create({
            messages: messages.map((m) => ({ role: m.role, content: m.content })),
            stream: true,
            stream_options: { include_usage: true },
            ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
            ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
            // Qwen3.5 "piensa" en voz alta antes de responder: para el coach no hace falta.
            extra_body: { enable_thinking: false },
          });
          let raw = '';
          let text = '';
          let tokens: number | null = null;
          for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta.content ?? '';
            if (delta) {
              raw += delta;
              const shown = stripThinking(raw);
              if (shown !== text) {
                opts.onToken?.(shown.slice(text.length), shown);
                text = shown;
              }
            }
            if (chunk.usage) tokens = chunk.usage.completion_tokens;
          }
          return { text, tokens, ms: performance.now() - t0 };
        } finally {
          opts.signal?.removeEventListener('abort', stop);
        }
      },
      async dispose() {
        // Se espera a que libere la placa (con un tope, por si el worker no contesta).
        try {
          await Promise.race([engine.unload(), new Promise((r) => setTimeout(r, 5000))]);
        } catch {
          // Si la placa ya se había perdido, no hay nada que liberar.
        } finally {
          worker.terminate();
        }
      },
    };
    // La primera generación compila los programas de la placa (~30 s con un modelo chico):
    // se hace acá, con un token, para que la primera pregunta de verdad salga rápida.
    onProgress({ progress: 1, text: 'Calentando el modelo…' });
    await Promise.race([
      engine.chat.completions.create({
        messages: [{ role: 'user', content: 'Hola' }],
        max_tokens: 1,
        extra_body: { enable_thinking: false },
      }),
      cancelled,
    ]);
    return result;
  } catch (err) {
    worker.terminate();
    throw err;
  }
};

/**
 * Borra el modelo de la caché del navegador (pesos, wasm y config). WebLLM deja el índice
 * (`tensor-cache.json`) suelto: se borra también todo lo que quede con el id del modelo.
 */
export async function deleteCachedModel(modelId: string): Promise<void> {
  await (await lib()).deleteModelAllInfoInCache(modelId);
  for (const name of ['webllm/model', 'webllm/config', 'webllm/wasm']) {
    if (!(await caches.has(name))) continue;
    const cache = await caches.open(name);
    for (const req of await cache.keys()) if (req.url.includes(modelId)) await cache.delete(req);
  }
}
