import { describe, expect, it } from 'vitest';
import { type Capabilities, detectCapabilities, recommend } from './capabilities';

const GOOD: Capabilities = {
  webgpu: true,
  adapter: true,
  fallbackAdapter: false,
  f16: true,
  maxBufferMB: 4096,
  maxStorageBindingMB: 2048,
  deviceMemoryGB: 8,
  mobile: false,
  storageFreeMB: 50_000,
  gpu: 'nvidia · ampere',
};

describe('qué modelo recomendar', () => {
  it('según la memoria del equipo, sin pasar nunca del 4B solo', () => {
    expect(recommend(GOOD).pick?.id).toBe('Qwen3.5-4B-q4f16_1-MLC');
    expect(recommend({ ...GOOD, deviceMemoryGB: 4 }).pick?.id).toBe('Qwen3.5-0.8B-q4f16_1-MLC');
    expect(recommend({ ...GOOD, deviceMemoryGB: 6 }).pick?.id).toBe('Qwen3.5-2B-q4f16_1-MLC');
    expect(recommend({ ...GOOD, deviceMemoryGB: null }).pick?.id).toBe('Qwen3.5-2B-q4f16_1-MLC');
    expect(recommend({ ...GOOD, mobile: true }).pick?.model.size).toBe('tiny');
    // El 9B se puede elegir, pero avisa.
    const big = recommend(GOOD).fits.find((f) => f.model.size === 'large')!;
    expect(big.ok).toBe(true);
    expect(big.note).toMatch(/Puede no entrar/);
  });

  it('sin shader-f16 usa la variante f32', () => {
    expect(recommend({ ...GOOD, f16: false }).pick?.id).toBe('Qwen3.5-4B-q4f32_1-MLC');
  });

  it('sin WebGPU, sin placa o con emulación: no se puede', () => {
    for (const c of [
      { ...GOOD, webgpu: false },
      { ...GOOD, adapter: false },
      { ...GOOD, fallbackAdapter: true },
      { ...GOOD, maxStorageBindingMB: 64 },
    ]) {
      const r = recommend(c);
      expect(r.ok).toBe(false);
      expect(r.pick).toBeNull();
      expect(r.reason).not.toBe('');
    }
  });

  it('placa con buffers chicos: solo el liviano', () => {
    const r = recommend({ ...GOOD, maxStorageBindingMB: 256 });
    expect(r.pick?.model.size).toBe('tiny');
    expect(r.fits.filter((f) => f.ok)).toHaveLength(1);
  });

  it('sin espacio para la descarga', () => {
    const r = recommend({ ...GOOD, storageFreeMB: 1500 });
    expect(r.fits.map((f) => f.ok)).toEqual([true, true, false, false]);
    expect(r.pick?.model.size).toBe('small');
    expect(recommend({ ...GOOD, storageFreeMB: 100 }).ok).toBe(false);
  });
});

describe('lo que dice el navegador', () => {
  it('sin WebGPU', async () => {
    const c = await detectCapabilities({ userAgent: 'Mozilla/5.0 (iPhone)' });
    expect(c).toMatchObject({ webgpu: false, adapter: false, mobile: true, storageFreeMB: null });
  });

  it('con placa', async () => {
    const MB = 1024 * 1024;
    const c = await detectCapabilities({
      gpu: {
        requestAdapter: async () => ({
          features: new Set(['shader-f16']),
          limits: { maxBufferSize: 2048 * MB, maxStorageBufferBindingSize: 1024 * MB },
          info: { vendor: 'nvidia', architecture: 'ampere', isFallbackAdapter: false },
        }),
      },
      deviceMemory: 8,
      userAgentData: { mobile: false },
      storage: { estimate: async () => ({ quota: 10_000 * MB, usage: 1000 * MB }) },
    });
    expect(c).toEqual({
      ...GOOD,
      maxBufferMB: 2048,
      maxStorageBindingMB: 1024,
      storageFreeMB: 9000,
    });
  });

  it('si pedir la placa falla, sigue sin placa', async () => {
    const c = await detectCapabilities({
      gpu: {
        requestAdapter: () => Promise.reject(new Error('x')),
      },
    });
    expect(c).toMatchObject({ webgpu: true, adapter: false });
  });
});
