import { describe, expect, it } from 'vitest';
import { buildLabel } from './build-info';

describe('buildLabel', () => {
  it('acorta el SHA del commit a 7 caracteres', () => {
    expect(buildLabel('0.1.0', '9731cc7d2e0b4f5a6c8e1f2a3b4c5d6e7f8a9b0c')).toBe(
      'v0.1.0 · 9731cc7',
    );
  });

  it('deja tal cual un valor que no es un SHA', () => {
    expect(buildLabel('0.1.0', 'local')).toBe('v0.1.0 · local');
  });
});
