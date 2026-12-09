/**
 * ¿El modelo ya está bajado? WebLLM guarda los pesos con la Cache API, en la caché
 * `webllm/model`, con la URL de Hugging Face de cada archivo como clave. Esto hace el mismo
 * chequeo que su `hasModelInCache` (están `tensor-cache.json` y todos los pedazos que lista),
 * pero sin importar la librería, que pesa 6 MB: así la tarjeta del coach lo sabe al abrir.
 */

const SCOPE = 'webllm/model';

/** La carpeta de un modelo en Hugging Face, como la arma WebLLM. */
export const modelUrl = (modelId: string): string =>
  `https://huggingface.co/mlc-ai/${modelId}/resolve/main/`;

interface CacheLike {
  keys(): Promise<readonly { url: string }[]>;
  match(url: string): Promise<{ json(): Promise<unknown> } | undefined>;
}
interface CacheStorageLike {
  has(name: string): Promise<boolean>;
  open(name: string): Promise<CacheLike>;
}

export async function isModelCached(
  modelId: string,
  storage: CacheStorageLike | undefined = globalThis.caches as unknown as CacheStorageLike,
): Promise<boolean> {
  try {
    if (!storage || !(await storage.has(SCOPE))) return false;
    const cache = await storage.open(SCOPE);
    const base = modelUrl(modelId);
    const json = new URL('tensor-cache.json', base).href;
    const res = await cache.match(json);
    if (!res) return false;
    const { records } = (await res.json()) as { records?: { dataPath: string }[] };
    if (!records?.length) return false;
    const keys = new Set((await cache.keys()).map((r) => r.url));
    return records.every((r) => keys.has(new URL(r.dataPath, base).href));
  } catch {
    return false;
  }
}
