import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  // Rutas relativas: el mismo build sirve en https://<usuario>.github.io/poker-study/
  // y en cualquier otra ruta, sin configurar el nombre del repo.
  base: './',
  // Versión y commit del build: se muestran en el pie para saber qué está publicado.
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(process.env.APP_COMMIT ?? 'local'),
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
