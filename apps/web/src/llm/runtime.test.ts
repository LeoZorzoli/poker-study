import { describe, expect, it } from 'vitest';
import {
  CancelledError,
  type Engine,
  type EngineFactory,
  type LlmState,
  createLlmRuntime,
  errorMessage,
  progressText,
} from './runtime';

/** Una fábrica falsa que se controla desde el test. */
function fake() {
  const loads: {
    id: string;
    progress: (p: number) => void;
    resolve: () => void;
    reject: (e: Error) => void;
    signal: AbortSignal;
  }[] = [];
  const disposed: string[] = [];
  const factory: EngineFactory = (id, onProgress, signal) =>
    new Promise<Engine>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new CancelledError()));
      loads.push({
        id,
        signal,
        progress: (p) => onProgress({ progress: p, text: `${p}` }),
        reject,
        resolve: () =>
          resolve({
            chat: async (msgs, o) => {
              const text = `eco: ${msgs.at(-1)!.content}`;
              for (const ch of text) o.onToken?.(ch, '');
              await new Promise((r) => setTimeout(r, 5));
              return { text, tokens: text.length, ms: 1 };
            },
            dispose: () => disposed.push(id),
          }),
      });
    });
  return { factory, loads, disposed };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('runtime del LLM', () => {
  it('carga con progreso y después responde', async () => {
    const f = fake();
    const rt = createLlmRuntime(f.factory);
    const seen: LlmState['kind'][] = [];
    rt.subscribe((s) => seen.push(s.kind));
    const p = rt.load('m1');
    f.loads[0]!.progress(0.5);
    expect(rt.state).toEqual({ kind: 'loading', modelId: 'm1', progress: 0.5, text: '0.5' });
    f.loads[0]!.resolve();
    await p;
    expect(rt.state).toEqual({ kind: 'ready', modelId: 'm1' });
    expect(seen).toEqual(['idle', 'loading', 'loading', 'ready']);
    const r = await rt.chat([{ role: 'user', content: 'hola' }]);
    expect(r.text).toBe('eco: hola');
    // Cargar el mismo modelo de nuevo no hace nada.
    await rt.load('m1');
    expect(f.loads).toHaveLength(1);
  });

  it('cancelar vuelve a idle sin error', async () => {
    const f = fake();
    const rt = createLlmRuntime(f.factory);
    const p = rt.load('m1');
    rt.cancel();
    await expect(p).rejects.toBeInstanceOf(CancelledError);
    expect(rt.state).toEqual({ kind: 'idle' });
    expect(f.loads[0]!.signal.aborted).toBe(true);
  });

  it('cargar otro modelo corta la carga anterior y libera el que estaba', async () => {
    const f = fake();
    const rt = createLlmRuntime(f.factory);
    const p1 = rt.load('m1');
    const p2 = rt.load('m2');
    await expect(p1).rejects.toBeInstanceOf(CancelledError);
    expect(rt.state).toMatchObject({ kind: 'loading', modelId: 'm2' });
    f.loads[1]!.resolve();
    await p2;
    const p3 = rt.load('m3');
    expect(f.disposed).toEqual(['m2']);
    f.loads[2]!.resolve();
    await p3;
    rt.unload();
    expect(f.disposed).toEqual(['m2', 'm3']);
    expect(rt.state).toEqual({ kind: 'idle' });
  });

  it('un error queda en el estado, en castellano', async () => {
    const f = fake();
    const rt = createLlmRuntime(f.factory);
    const p = rt.load('m1');
    f.loads[0]!.reject(new Error('Device was lost'));
    await expect(p).rejects.toThrow();
    expect(rt.state).toMatchObject({ kind: 'error', modelId: 'm1' });
    expect((rt.state as { message: string }).message).toMatch(/placa de video se reinició/);
  });

  it('sin modelo no responde, y las respuestas van de a una', async () => {
    const f = fake();
    const rt = createLlmRuntime(f.factory);
    await expect(rt.chat([{ role: 'user', content: 'x' }])).rejects.toThrow(/No hay un modelo/);
    const p = rt.load('m1');
    f.loads[0]!.resolve();
    await p;
    const order: string[] = [];
    const a = rt.chat([{ role: 'user', content: 'a' }]).then(() => order.push('a'));
    const b = rt.chat([{ role: 'user', content: 'b' }]).then(() => order.push('b'));
    await Promise.all([a, b]);
    await tick();
    expect(order).toEqual(['a', 'b']);
  });
});

describe('textos de WebLLM en castellano', () => {
  it('progreso', () => {
    expect(
      progressText(
        'Fetching param cache[3/31]: 120MB fetched. 10% completed, 5 secs elapsed. It can take a while…',
        0.1,
      ),
    ).toBe('Bajando el modelo: 120 MB (10 %)');
    expect(progressText('Loading model from cache[3/31]: 120MB loaded. 42% completed', 0.42)).toBe(
      'Cargando desde la caché: 42 %',
    );
    expect(progressText('Loading GPU shader modules[3/40]: 7% completed', 0.07)).toBe(
      'Preparando la placa de video: 7 %',
    );
    expect(progressText('Finish loading on WebGPU - nvidia', 1)).toBe('Listo');
  });

  it('errores', () => {
    expect(errorMessage(new Error('This model requires WebGPU extension shader-f16'))).toMatch(
      /f32/,
    );
    expect(errorMessage(new TypeError('Failed to fetch'))).toMatch(/sigue desde donde quedó/);
    expect(errorMessage(new Error('QuotaExceededError'))).toMatch(/espacio/);
    expect(errorMessage('raro')).toBe('raro');
  });
});
