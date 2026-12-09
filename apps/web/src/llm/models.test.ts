import { prebuiltAppConfig } from '@mlc-ai/web-llm';
import { describe, expect, it } from 'vitest';
import { MODELS, formatMB, modelId, modelOf } from './models';

describe('catálogo de modelos', () => {
  it('cada variante existe en WebLLM con la misma memoria de video', () => {
    const byId = new Map(prebuiltAppConfig.model_list.map((m) => [m.model_id, m]));
    for (const m of MODELS) {
      for (const f16 of [true, false]) {
        const rec = byId.get(modelId(m, f16));
        expect(rec, modelId(m, f16)).toBeDefined();
        expect(rec!.vram_required_MB).toBe(f16 ? m.vramMB.f16 : m.vramMB.f32);
        expect(rec!.low_resource_required ?? false).toBe(m.lowResource);
      }
    }
  });

  it('van de menor a mayor', () => {
    const dl = MODELS.map((m) => m.downloadMB);
    expect([...dl].sort((a, b) => a - b)).toEqual(dl);
  });

  it('ids, búsqueda y tamaños', () => {
    const m = MODELS[1]!;
    expect(modelId(m, true)).toBe('Qwen3.5-2B-q4f16_1-MLC');
    expect(modelId(m, false)).toBe('Qwen3.5-2B-q4f32_1-MLC');
    expect(modelOf('Qwen3.5-2B-q4f32_1-MLC')).toBe(m);
    expect(modelOf('otro')).toBeUndefined();
    expect(formatMB(424)).toBe('424 MB');
    expect(formatMB(2367)).toBe('2,4 GB');
  });
});
