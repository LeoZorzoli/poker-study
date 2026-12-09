# Roadmap

Cada **hito** es una rama que sale de `develop` y vuelve por PR a `develop`. Cada **sección** termina con un PR de release `develop → main` y un tag.

Estado: ⬜ pendiente · 🟨 en curso · ✅ hecho

## Sección 0 — Fundaciones → `v0.1.0`
| # | Rama | Hito | Estado |
|---|---|---|---|
| 0.1 | `docs/arquitectura` | Arquitectura, ADRs, roadmap y flujo de trabajo | ✅ |
| 0.2 | `chore/estructura-monorepo` | Monorepo (`apps/web`, `services/api`, `evals`), Vite + TS, lint, formato, tests, CI | ✅ |
| 0.3 | `ci/deploy-pages` | Deploy automático de la web a GitHub Pages desde `main` | ✅ |

## Sección 1 — App de estudio → `v0.2.0`
| # | Rama | Hito | Estado |
|---|---|---|---|
| 1.1 | `feat/motor-poker` | Motor: evaluador de manos, proyectos, rangos de 6/8/9, equidad y pot odds, con tests | ✅ |
| 1.2 | `feat/entrenador` | Entrenador de manos completas + generador de la base de 3000 manos | ✅ |
| 1.3 | `feat/rangos` | Visor de rangos (apertura y defensa), mini mesa y quiz | ✅ |
| 1.4 | `feat/banca` | Registro de banca (sesiones de cash y torneos, depósitos y retiros, agrupados por día), indicadores, gráficos y export/import | ✅ |
| 1.5 | `feat/progreso` | Estadísticas del entrenador y repaso de errores | ✅ |

## Sección 2 — Historiales de manos (sin LLM) → `v0.3.0`
| # | Rama | Hito | Estado |
|---|---|---|---|
| 2.1 | `feat/parser-historiales` | Parser de historiales multi-sala (GGPoker y PokerStars; .txt y .zip), nicks rivales reemplazados por alias ([ADR 0004](adr/0004-anonimizacion-de-rivales.md)), fixtures inventados con el formato de cada sala y test de CI que verifica la anonimización | ✅ |
| 2.2 | `feat/pestana-historial` | Pestaña Historial: importar .zip/.txt (guardado en IndexedDB, sin duplicar), resultado y bb/100, ganancia acumulada, desglose por stake, posición y mesa, sesiones por día y lista de manos con filtros y el relato de cada una | ✅ |
| 2.3 | `feat/estadisticas-jugador` | VPIP, PFR, 3-bet, fold a 3-bet, C-bet, WTSD, W$SD, WWSF y AF por posición y por stake, en la pestaña Historial | ✅ |
| 2.4 | `feat/detector-leaks` | "Dónde mejorar" en Historial: cada decisión preflop comparada con los rangos del entrenador (abrir, limp, defender, seguir ante 3-bet) y reglas postflop por estadísticas; cada leak con tus números, ejemplos, cómo mejorar, sus manos y un botón para practicarlo en el entrenador | ✅ |
| 2.5 | `feat/tres-pestanas` | Tres secciones con un rol cada una: **Práctica** (Entrenar, Progreso y Rangos), **Coach** (el historial importado, con lo que hacés bien y mal) y **Banca** (la plata, cargada a mano). Coach no trae plata de la sala: los resultados van en bb | ✅ |
| 2.6 | `feat/practica-diagnostico` | "Dónde mejorar" en Práctica → Progreso: cada respuesta guarda lo que elegiste, y los errores que repetís en el entrenador (abrir fuera de rango, pagar sin el precio, pasar con manos de valor…) salen con tus números, una enseñanza por spot, el repaso de esas manos y la práctica del spot; también lo que hacés bien | ✅ |
| 2.7 | `feat/analisis-manos` | El motor analiza cada mano de Coach, decisión por decisión: bote, pot odds, tamaño de apuesta, SPR, posición, textura del board, rango estimado del rival según su línea y tu equidad contra ese rango, con un veredicto. **Manos importantes** agrupadas por patrón (errores, dudosas, aciertos y botes grandes) y **Todo el historial** aparte | ✅ |
| 2.8 | `feat/replayer` | Replayer en Coach: cada mano en la mesa, acción por acción, con el análisis del motor en cada decisión tuya; repaso de las manos de un leak o de un grupo de manos importantes, arrancando cada una donde te desviaste; glosario con burbuja para los términos de póker | ✅ |

## Sección 3 — Coach con LLM en el navegador → `v0.4.0`
| # | Rama | Hito | Estado |
|---|---|---|---|
| 3.1 | `feat/webllm-runtime` | WebLLM en un Web Worker: detección de capacidades, descarga y caché del modelo, progreso. Tarjeta **Coach con IA** en Coach para elegir el modelo (Qwen3.5 0.8B a 9B), bajarlo, cancelarlo, borrarlo y probarlo | 🟨 |
| 3.2 | `feat/agente-tools` | Loop del agente, protocolo de tools y salida estructurada con JSON Schema | ⬜ |
| 3.3 | `feat/fallbacks` | Reintentos, reparación de JSON, timeouts y cadena de fallbacks hasta las plantillas | ⬜ |
| 3.4 | `feat/rag-teoria` | Corpus de teoría, índice de embeddings en el build y búsqueda en el navegador | ⬜ |
| 3.5 | `feat/memoria` | Perfil de leaks persistente y su uso en el prompt | ⬜ |
| 3.6 | `feat/chat-coach` | Chat libre con el coach, con tools y memoria | ⬜ |
| 3.7 | `feat/coach-por-mano` | El coach comenta cada mano importante: qué hiciste mal en esa mano y cómo la hubiera jugado, a partir del análisis del motor (2.7) y pidiéndole las cuentas por tools | ⬜ |

## Sección 4 — Backend → `v0.5.0`
| # | Rama | Hito | Estado |
|---|---|---|---|
| 4.1 | `feat/api-base` | FastAPI: estructura, config, `/health`, logs estructurados, Docker y tests | ⬜ |
| 4.2 | `feat/auth` | OAuth + JWT (access y refresh), CORS y rate limiting | ⬜ |
| 4.3 | `feat/sync` | Sincronización de banca, progreso y perfil de leaks, con versionado | ⬜ |
| 4.4 | `feat/telemetria` | Ingesta de eventos anónimos y dashboard | ⬜ |

## Sección 5 — Calidad → `v0.6.0`
| # | Rama | Hito | Estado |
|---|---|---|---|
| 5.1 | `feat/evals` | Runner de evals en Python con llama.cpp, set dorado, métricas y reporte | ⬜ |
| 5.2 | `test/fallos-reales` | Inyección de fallos: historiales rotos, sin WebGPU, sin memoria, offline, timeouts | ⬜ |
| 5.3 | `ci/evals-gate` | Evals rápidos en CI: si empeora la calidad, el PR no pasa | ⬜ |

## Sección 6 — Producción → `v1.0.0`
| # | Rama | Hito | Estado |
|---|---|---|---|
| 6.1 | `ci/deploy-api` | Deploy de la API y la base de datos | ⬜ |
| 6.2 | `perf/latencia` | Medir y bajar la latencia: tamaño del modelo, prompt, caché y streaming | ⬜ |
| 6.3 | `docs/lanzamiento` | README que se pueda seguir, demo pública, repo abierto | ⬜ |
| 6.4 | `fix/feedback-usuarios` | Lectura de logs y arreglos de lo que rompen los usuarios reales | ⬜ |

## Sección 7 (futuro) — Plan Pro
Coach con Claude como proveedor opcional pago, cupos y pagos. Fuera de alcance hasta validar la beta gratuita.

## Correspondencia con los objetivos de aprendizaje

| Objetivo | Dónde se cubre |
|---|---|
| Python de verdad | 4.x (API), 5.1 (evals) |
| Entender una API antes que un agente | 4.1–4.3 |
| Cómo funciona un LLM | 3.1 (tokens, contexto, cuantización), 6.2 |
| Tool calling | 3.2 |
| RAG, embeddings y búsqueda vectorial | 3.4 |
| Un agente real, uno solo | 3.2–3.7 |
| Memoria | 3.5 |
| Tools de verdad, no mocks | 3.2 (motor real) |
| Reintentos y fallbacks | 3.3 |
| Output estructurado | 3.2 |
| Auth | 4.2 |
| Observabilidad, leer los logs | 4.4, 6.4 |
| Evals | 5.1, 5.3 |
| Romperlo con fallos reales | 5.2 |
| Deploy público | 0.3, 6.1 |
| Costo en producción | 4.4 (costo $0 de inferencia, costo de hosting) |
| Bajar la latencia | 6.2 |
| Arreglar lo que rompen los usuarios | 6.4 |
| Abrir la app, README, demo para el CV | 6.3 |
