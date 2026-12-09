/**
 * Modelos que se pueden bajar para el coach: la familia Qwen3.5 de WebLLM, que entiende y
 * escribe bien en español. Cuál conviene se decide con evals (sección 8 de la arquitectura); por
 * ahora se recomienda según el equipo (`capabilities.ts`).
 *
 * Cada modelo tiene dos variantes: `q4f16_1` (más chica y rápida) si la placa soporta
 * `shader-f16`, y `q4f32_1` si no. Los pesos son los mismos, así que la descarga pesa igual.
 * Los números salen de `prebuiltAppConfig` de WebLLM 0.2.89 (memoria de video) y de los
 * `tensor-cache.json` de cada modelo en Hugging Face (descarga); un test verifica los ids y la
 * memoria contra WebLLM.
 */

export type ModelSize = 'tiny' | 'small' | 'medium' | 'large';

export interface LlmModel {
  /** Base del id de WebLLM, sin la cuantización: `Qwen3.5-2B`. */
  base: string;
  size: ModelSize;
  /** Para mostrar: "Qwen3.5 2B". */
  name: string;
  /** Descarga de los pesos, en MB (una sola vez; después queda en caché). */
  downloadMB: number;
  /** Memoria de video que pide, en MB, con y sin `shader-f16`. */
  vramMB: { f16: number; f32: number };
  /** Si anda con placas que limitan los buffers a 128 MB (WebLLM `low_resource_required`). */
  lowResource: boolean;
  /** Para qué sirve, en una línea. */
  about: string;
}

export const MODELS: readonly LlmModel[] = [
  {
    base: 'Qwen3.5-0.8B',
    size: 'tiny',
    name: 'Qwen3.5 0.8B',
    downloadMB: 424,
    vramMB: { f16: 1629.49, f32: 1894.19 },
    lowResource: true,
    about: 'El más liviano: para equipos con poca memoria o celulares. Explica poco.',
  },
  {
    base: 'Qwen3.5-2B',
    size: 'small',
    name: 'Qwen3.5 2B',
    downloadMB: 1059,
    vramMB: { f16: 2245.44, f32: 2591.55 },
    lowResource: false,
    about: 'Chico y rápido: anda en la mayoría de las notebooks.',
  },
  {
    base: 'Qwen3.5-4B',
    size: 'medium',
    name: 'Qwen3.5 4B',
    downloadMB: 2367,
    vramMB: { f16: 3867.82, f32: 4680.36 },
    lowResource: false,
    about: 'Explica mejor; para equipos con una placa de video dedicada.',
  },
  {
    base: 'Qwen3.5-9B',
    size: 'large',
    name: 'Qwen3.5 9B',
    downloadMB: 5038,
    vramMB: { f16: 6433.01, f32: 7544.74 },
    lowResource: false,
    about: 'El que mejor explica, pero pesado: para placas de video de 8 GB o más.',
  },
];

/** El id de WebLLM de un modelo, según si la placa soporta `shader-f16`. */
export const modelId = (m: LlmModel, f16: boolean): string =>
  `${m.base}-${f16 ? 'q4f16_1' : 'q4f32_1'}-MLC`;

/** El modelo de un id de WebLLM (cualquiera de las dos variantes). */
export const modelOf = (id: string): LlmModel | undefined =>
  MODELS.find((m) => id === modelId(m, true) || id === modelId(m, false));

/** 424 → "424 MB" · 2367 → "2,4 GB". */
export function formatMB(mb: number): string {
  if (mb < 1000) return `${Math.round(mb)} MB`;
  return `${(mb / 1000).toLocaleString('es-AR', { maximumFractionDigits: 1 })} GB`;
}
