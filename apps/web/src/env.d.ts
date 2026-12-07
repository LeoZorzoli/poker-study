/// <reference types="vite/client" />

/** Versión de apps/web/package.json, inyectada por Vite al construir. */
declare const __APP_VERSION__: string;
/** SHA del commit construido (GITHUB_SHA en CI) o "local". */
declare const __APP_COMMIT__: string;
