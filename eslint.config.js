import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/.venv/**',
      // App de estudio previa: se migra a apps/web en la sección 1.
      'css/**',
      'js/**',
      'data/**',
      'tools/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['apps/web/**/*.ts'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['*.js', '**/*.config.{js,ts}', 'apps/web/scripts/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
);
