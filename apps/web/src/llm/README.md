# llm/: el modelo de lenguaje local

El coach con IA corre un modelo abierto **en el navegador**, sobre la placa de video, con [WebLLM](https://github.com/mlc-ai/web-llm) ([ADR 0001](../../../../docs/adr/0001-llm-en-el-navegador.md)). Se baja una vez de Hugging Face y queda en la caché del navegador. Las manos nunca salen de la computadora.

Es compartido, como `engine/`: lo puede usar cualquier módulo.

| Archivo           | Qué hace                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `models.ts`       | Catálogo: Qwen3.5 0.8B, 2B, 4B y 9B, con descarga, memoria de video y la variante `q4f16_1` o `q4f32_1` según la placa                                  |
| `capabilities.ts` | `detectCapabilities()` lee lo que dice el navegador. `recommend()` decide si se puede correr y con qué modelo (sin tocar el navegador, así tiene tests) |
| `runtime.ts`      | `createLlmRuntime(factory)`: estado (sin modelo, cargando, listo, error), cargar, cancelar, liberar y chatear de a una respuesta. No conoce WebLLM      |
| `webllm.ts`       | La fábrica real: WebLLM en un Web Worker, con streaming y sin el modo "pensando" de Qwen                                                                |
| `worker.ts`       | El Web Worker donde corre WebLLM                                                                                                                        |
| `cache.ts`        | Si un modelo ya está bajado, mirando la Cache API sin importar WebLLM                                                                                   |
| `index.ts`        | `getLlm()`, el runtime único de la página, y el modelo elegido (`pk_llm` en localStorage)                                                               |

## Cómo se elige el modelo

```mermaid
flowchart TD
    A{"¿WebGPU?"} -->|no| X["No se puede:<br/>explicaciones del motor"]
    A -->|sí| B{"¿Placa real?<br/>(no emulada)"}
    B -->|no| X
    B -->|sí| C{"¿Buffers ≥ 128 MB?"}
    C -->|no| X
    C -->|"sí, pero < 1 GB"| T["Solo Qwen3.5 0.8B"]
    C -->|"≥ 1 GB"| D{"Equipo"}
    D -->|"celular o ≤ 4 GB"| T
    D -->|"< 8 GB o no se sabe"| S["Qwen3.5 2B"]
    D -->|"≥ 8 GB"| M["Qwen3.5 4B"]
    S & M & T --> E{"¿Espacio para la descarga?"}
    E -->|no| F["El más grande que entre"]
```

- **La memoria de la placa no la expone ningún navegador.** Se aproxima con la del equipo (`navigator.deviceMemory`). Por eso el 9B nunca se recomienda solo: se puede elegir a mano, con el aviso de que puede no entrar.
- **Sin `shader-f16`** se usa la variante `q4f32_1`: pesa lo mismo para bajar, pero pide más memoria de video.
- **Cuál es el mejor modelo para el coach** se decide con evals (sección 8 de la arquitectura), no a ojo. Esta es la recomendación inicial.

## Estados del runtime

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> loading: load(id)
    loading --> ready: listo
    loading --> idle: cancel()
    loading --> error: falla
    error --> loading: load(id)
    ready --> loading: load(otro)
    ready --> idle: unload()
```

- **Cancelar** termina el worker. Lo ya bajado queda en la caché, y la próxima carga sigue desde ahí.
- **Las respuestas van de a una:** si se piden dos, la segunda espera.
- **Los errores de WebLLM** se pasan a una frase en castellano (`errorMessage`), lo mismo que el progreso (`progressText`): "Bajando el modelo: 120 MB (10 %)".

## Tamaños

WebLLM pesa ~6 MB y no entra en la carga de la página. Se importa recién al cargar un modelo o al borrarlo, y corre en su propio worker.

| Modelo       | Descarga | Memoria de video (f16 / f32) |
| ------------ | -------- | ---------------------------- |
| Qwen3.5 0.8B | 424 MB   | 1,6 / 1,9 GB                 |
| Qwen3.5 2B   | 1,1 GB   | 2,2 / 2,6 GB                 |
| Qwen3.5 4B   | 2,4 GB   | 3,9 / 4,7 GB                 |
| Qwen3.5 9B   | 5 GB     | 6,4 / 7,5 GB                 |

Un test verifica los ids, la memoria y la URL contra `prebuiltAppConfig` de WebLLM: si se actualiza la librería y cambian, el test avisa.
