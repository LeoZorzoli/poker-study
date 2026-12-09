import { prebuiltAppConfig } from '@mlc-ai/web-llm';
import { describe, expect, it } from 'vitest';
import { isModelCached, modelUrl } from './cache';
import { MODELS, modelId } from './models';

const ID = 'Qwen3.5-2B-q4f16_1-MLC';

function storage(files: Record<string, unknown>) {
  return {
    has: async (n: string) => n === 'webllm/model' && Object.keys(files).length > 0,
    open: async () => ({
      keys: async () => Object.keys(files).map((url) => ({ url })),
      match: async (url: string) => (url in files ? { json: async () => files[url] } : undefined),
    }),
  };
}

describe('modelo en caché', () => {
  it('la URL coincide con la de WebLLM', () => {
    for (const m of MODELS) {
      const id = modelId(m, true);
      const rec = prebuiltAppConfig.model_list.find((r) => r.model_id === id)!;
      expect(modelUrl(id)).toBe(`${rec.model}/resolve/main/`);
    }
  });

  it('está si están el índice y todos los pedazos', async () => {
    const base = modelUrl(ID);
    const index = {
      records: [{ dataPath: 'params_shard_0.bin' }, { dataPath: 'params_shard_1.bin' }],
    };
    const full = {
      [`${base}tensor-cache.json`]: index,
      [`${base}params_shard_0.bin`]: null,
      [`${base}params_shard_1.bin`]: null,
    };
    expect(await isModelCached(ID, storage(full))).toBe(true);
    const half = { ...full };
    delete half[`${base}params_shard_1.bin`];
    expect(await isModelCached(ID, storage(half))).toBe(false);
    expect(await isModelCached(ID, storage({}))).toBe(false);
    expect(await isModelCached('Qwen3.5-4B-q4f16_1-MLC', storage(full))).toBe(false);
    expect(await isModelCached(ID, undefined)).toBe(false);
  });
});
