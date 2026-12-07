import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Rutas relativas: el sitio funciona en https://<usuario>.github.io/poker-study/
  // y también abriendo dist/index.html desde el disco.
  base: './',
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
