/**
 * ¿Puede este equipo correr el coach con IA, y con qué modelo?
 *
 * `detectCapabilities()` mira lo que expone el navegador: WebGPU, la placa (y si es una
 * emulación por software), `shader-f16`, los límites de buffers que pide WebLLM, la memoria del
 * equipo, si es un celular y el espacio libre para la caché. `recommend()` decide con eso, sin
 * tocar el navegador, así se prueba con tests.
 *
 * La memoria de la placa no la expone ningún navegador: se aproxima con la del equipo
 * (`navigator.deviceMemory`, que Chrome redondea y corta en 8 GB). Por eso el modelo de 9B nunca
 * se recomienda solo: se elige a mano.
 */
import { type LlmModel, MODELS, formatMB, modelId } from './models';

export interface Capabilities {
  /** `navigator.gpu` existe. */
  webgpu: boolean;
  /** Se consiguió una placa. */
  adapter: boolean;
  /** La placa es una emulación por software (lentísima). */
  fallbackAdapter: boolean;
  /** La placa soporta `shader-f16`: modelos más chicos y rápidos. */
  f16: boolean;
  /** Límites de la placa, en MB (null si no hay placa). */
  maxBufferMB: number | null;
  maxStorageBindingMB: number | null;
  /** Memoria del equipo en GB, aproximada (null si el navegador no la da). */
  deviceMemoryGB: number | null;
  mobile: boolean;
  /** Espacio libre para la caché del navegador, en MB (null si no se sabe). */
  storageFreeMB: number | null;
  /** "nvidia · ampere", para mostrar. */
  gpu: string | null;
}

export interface ModelFit {
  model: LlmModel;
  /** El id de WebLLM con la variante que corresponde a esta placa. */
  id: string;
  /** Si se puede usar; si no, por qué. */
  ok: boolean;
  note: string;
}

export interface Recommendation {
  /** Si el coach con IA puede correr. Si no, el coach usa las explicaciones del motor. */
  ok: boolean;
  /** Por qué, en una frase para mostrar. */
  reason: string;
  /** El modelo recomendado (null si no se puede). */
  pick: ModelFit | null;
  /** Todos los modelos, con si entran o no. */
  fits: ModelFit[];
}

/** WebLLM baja a estos mínimos si la placa no llega a 1 GB / 256 MB. */
const MIN_BUFFER_MB = 256;
const MIN_STORAGE_BINDING_MB = 128;
const FULL_STORAGE_BINDING_MB = 1024;
/** Margen de espacio libre sobre la descarga (la caché guarda también el wasm y la config). */
const STORAGE_MARGIN = 1.1;

/** El modelo más grande que se recomienda solo, según la memoria del equipo. */
function autoSize(c: Capabilities): LlmModel['size'] {
  if (c.mobile) return 'tiny';
  const mem = c.deviceMemoryGB;
  if (mem === null) return 'small';
  if (mem <= 4) return 'tiny';
  if (mem < 8) return 'small';
  return 'medium';
}

const SIZE_ORDER: readonly LlmModel['size'][] = ['tiny', 'small', 'medium', 'large'];

export function recommend(c: Capabilities): Recommendation {
  const none = (reason: string): Recommendation => ({
    ok: false,
    reason,
    pick: null,
    fits: MODELS.map((model) => ({ model, id: modelId(model, c.f16), ok: false, note: reason })),
  });
  if (!c.webgpu)
    return none(
      'Tu navegador no tiene WebGPU. Probá con Chrome o Edge actualizados en una computadora.',
    );
  if (!c.adapter)
    return none(
      'WebGPU está, pero no encontró una placa de video que pueda usar. Si antes funcionaba, reiniciá el navegador: después de un error de la placa, Chrome deja WebGPU apagado hasta reiniciar.',
    );
  if (c.fallbackAdapter)
    return none('La placa de video que ofrece el navegador es una emulación: sería muy lento.');
  if ((c.maxBufferMB ?? 0) < MIN_BUFFER_MB || (c.maxStorageBindingMB ?? 0) < MIN_STORAGE_BINDING_MB)
    return none('Tu placa de video no llega a los mínimos de memoria que pide WebLLM.');

  const limited = (c.maxStorageBindingMB ?? 0) < FULL_STORAGE_BINDING_MB;
  const max = SIZE_ORDER.indexOf(autoSize(c));
  const fits: ModelFit[] = MODELS.map((model) => {
    const id = modelId(model, c.f16);
    if (limited && !model.lowResource)
      return { model, id, ok: false, note: 'Tu placa limita los buffers: solo entra el liviano.' };
    if (c.storageFreeMB !== null && c.storageFreeMB < model.downloadMB * STORAGE_MARGIN)
      return {
        model,
        id,
        ok: false,
        note: `No hay espacio: necesita ${formatMB(model.downloadMB)} y quedan ${formatMB(c.storageFreeMB)}.`,
      };
    const vram = c.f16 ? model.vramMB.f16 : model.vramMB.f32;
    const big = SIZE_ORDER.indexOf(model.size) > max;
    return {
      model,
      id,
      ok: true,
      note: big
        ? `Puede no entrar: pide ~${formatMB(vram)} de memoria de video.`
        : `Pide ~${formatMB(vram)} de memoria de video.`,
    };
  });
  const usable = fits.filter((f) => f.ok);
  if (!usable.length) return { ok: false, reason: fits[0]!.note, pick: null, fits };
  const pick =
    [...usable].reverse().find((f) => SIZE_ORDER.indexOf(f.model.size) <= max) ?? usable[0]!;
  const why = c.mobile
    ? 'en un celular conviene el más liviano'
    : c.deviceMemoryGB === null
      ? 'tu navegador no dice cuánta memoria tiene el equipo'
      : `tu equipo tiene ~${c.deviceMemoryGB} GB de memoria`;
  return {
    ok: true,
    reason: `Recomendado: ${pick.model.name} (${formatMB(pick.model.downloadMB)}), porque ${why}.`,
    pick,
    fits,
  };
}

interface GpuAdapterLike {
  features: { has(f: string): boolean };
  limits: { maxBufferSize: number; maxStorageBufferBindingSize: number };
  info?: { vendor?: string; architecture?: string; isFallbackAdapter?: boolean };
  isFallbackAdapter?: boolean;
}
interface NavigatorLike {
  gpu?: { requestAdapter(o?: { powerPreference?: string }): Promise<GpuAdapterLike | null> };
  deviceMemory?: number;
  userAgentData?: { mobile?: boolean };
  userAgent?: string;
  storage?: { estimate?(): Promise<{ quota?: number; usage?: number }> };
}

const MB = 1024 * 1024;

/** Lo que el navegador dice del equipo. Nunca falla: lo que no puede saber queda en null. */
export async function detectCapabilities(
  nav: NavigatorLike = navigator as unknown as NavigatorLike,
): Promise<Capabilities> {
  const mobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad/i.test(nav.userAgent ?? '');
  let storageFreeMB: number | null = null;
  try {
    const e = await nav.storage?.estimate?.();
    if (e?.quota !== undefined) storageFreeMB = Math.round((e.quota - (e.usage ?? 0)) / MB);
  } catch {
    // Sin dato de espacio: no se bloquea por eso.
  }
  const base: Capabilities = {
    webgpu: !!nav.gpu,
    adapter: false,
    fallbackAdapter: false,
    f16: false,
    maxBufferMB: null,
    maxStorageBindingMB: null,
    deviceMemoryGB: nav.deviceMemory ?? null,
    mobile,
    storageFreeMB,
    gpu: null,
  };
  if (!nav.gpu) return base;
  let adapter: GpuAdapterLike | null;
  try {
    adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
  } catch {
    adapter = null;
  }
  if (!adapter) return base;
  const info = adapter.info;
  return {
    ...base,
    adapter: true,
    fallbackAdapter: !!(info?.isFallbackAdapter ?? adapter.isFallbackAdapter),
    f16: adapter.features.has('shader-f16'),
    maxBufferMB: Math.floor(adapter.limits.maxBufferSize / MB),
    maxStorageBindingMB: Math.floor(adapter.limits.maxStorageBufferBindingSize / MB),
    gpu: [info?.vendor, info?.architecture].filter(Boolean).join(' · ') || null,
  };
}
