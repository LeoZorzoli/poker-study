/**
 * El LLM local del coach (ADR 0001): qué soporta el equipo, qué modelos hay y el runtime que
 * los carga en un Web Worker. Lo usan los módulos de la app como el motor: compartido.
 */
export * from './capabilities';
export * from './models';
export * from './runtime';
export * from './system';
export { isModelCached, modelUrl } from './cache';
export { deleteCachedModel } from './webllm';

import { type LlmRuntime, createLlmRuntime } from './runtime';
import { SYSTEM_PROMPT } from './system';
import { webllmFactory } from './webllm';

let runtime: LlmRuntime | null = null;

/** El runtime de la página: uno solo, así el modelo se carga una vez para todos. */
export const getLlm = (): LlmRuntime =>
  (runtime ??= createLlmRuntime(webllmFactory, { system: SYSTEM_PROMPT }));

const KEY = 'pk_llm';

/** El modelo que eligió el usuario (id de WebLLM), si eligió uno. */
export function loadModelChoice(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { model?: unknown } | null;
    return typeof v?.model === 'string' ? v.model : null;
  } catch {
    return null;
  }
}

export function saveModelChoice(model: string): void {
  localStorage.setItem(KEY, JSON.stringify({ model }));
}
