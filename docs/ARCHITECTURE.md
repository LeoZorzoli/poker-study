# Arquitectura de Poker Study

> Documento vivo. Las decisiones importantes se registran como ADR en [`docs/adr/`](adr/).

## 1. Principios

1. **Las cuentas las hace el código y el LLM explica.** Equidad, pot odds, rangos y estadísticas salen de un motor determinístico y testeado. El modelo nunca calcula nada: llama a herramientas (tools) del motor y redacta a partir de sus resultados.
2. **Las manos no salen de tu computadora.** El parseo del historial, el análisis y el LLM corren en el navegador. El servidor nunca recibe tus historiales.
3. **Costo de inferencia cero.** El LLM corre en la GPU del usuario (WebLLM + WebGPU). Que haya más usuarios no aumenta la factura.
4. **Funciona siempre, aunque peor.** Si el LLM no puede correr (sin WebGPU, poca memoria, error), el coach usa explicaciones de plantilla generadas por el motor. Nunca queda sin respuesta.
5. **El backend es opcional.** La app es 100% usable sin cuenta. El backend agrega cuenta, sincronización entre dispositivos y telemetría anónima.
6. **Los nicks de los rivales se tapan siempre.** El parser reemplaza cada rival por `Villano-` + su posición en la mano, más un número local fijo para reconocerlo cuando se repite (`Villano-UTG #12`) antes de que el dato llegue a cualquier otra parte del sistema. Ver [ADR 0004](adr/0004-anonimizacion-de-rivales.md).

## 2. Vista general

```mermaid
flowchart LR
    U([Jugador]) -->|usa| WEB

    subgraph WEB["Navegador · app estática en GitHub Pages"]
        direction TB
        UI["UI<br/>Práctica · Coach · Banca"]
        subgraph CORE["Núcleo determinístico (JS)"]
            PARSER["Parser de historiales<br/>(GG, Stars · .txt / .zip)"]
            ENGINE["Motor<br/>evaluador · equidad · rangos"]
            STATS["Estadísticas<br/>VPIP · PFR · 3bet · bb/100"]
            LEAKS["Detector de leaks<br/>(reglas)"]
        end
        subgraph AGENT["Coach (Web Worker)"]
            LOOP["Loop del agente<br/>tools + salida JSON"]
            LLM["LLM local<br/>WebLLM · WebGPU"]
            TPL["Plantillas<br/>(fallback sin LLM)"]
            RAG["RAG de teoría<br/>embeddings locales"]
        end
        IDB[("IndexedDB · localStorage<br/>manos · perfil de leaks · banca · progreso")]
    end

    UI --> PARSER --> ENGINE --> STATS --> LEAKS --> LOOP
    LOOP <--> LLM
    LOOP --> TPL
    LOOP <--> RAG
    LOOP <--> IDB
    UI <--> IDB

    CDN[("CDN de modelos<br/>Hugging Face")] -.->|descarga y cachea pesos<br/>la primera vez| LLM

    WEB <-->|"HTTPS + JWT<br/>(opcional)"| API

    subgraph SERVER["Backend · FastAPI (Python)"]
        API["API REST"]
        AUTH["Auth"]
        SYNC["Sync"]
        TEL["Telemetría"]
        API --- AUTH & SYNC & TEL
    end
    SERVER --> DB[("PostgreSQL")]
    TEL --> DASH["Dashboard<br/>latencia · errores · fallbacks"]
```

| Pieza | Dónde corre | Tecnología | Qué hace |
|---|---|---|---|
| UI | Navegador | Vite + TypeScript, sin framework pesado | Práctica (entrenador, progreso, rangos), Coach y Banca |
| Núcleo determinístico | Navegador (Web Worker) | TypeScript | Parsear historiales, calcular equidad y estadísticas, detectar leaks |
| Coach | Navegador (Web Worker) | WebLLM (`@mlc-ai/web-llm`) | Explicar los errores y responder preguntas usando las tools |
| RAG | Navegador | Embeddings con `transformers.js` + índice precalculado | Buscar teoría relevante para cada explicación |
| Persistencia local | Navegador | IndexedDB · localStorage | IndexedDB: manos importadas y perfil de leaks. localStorage (datos chicos, con versión): banca y progreso ([ADR 0005](adr/0005-banca-en-centavos-y-localstorage.md)) |
| API | Servidor | FastAPI (Python 3.12) | Auth, sincronización, telemetría |
| Base de datos | Servidor | PostgreSQL | Usuarios, datos sincronizados, eventos de telemetría |
| Evals | Local / CI | Python + `llama.cpp` | Medir la calidad del coach con los mismos modelos |

## 3. Flujo principal: analizar una sesión (GGPoker u otra sala)

```mermaid
sequenceDiagram
    autonumber
    actor J as Jugador
    participant UI as UI (pestaña Coach)
    participant W as Worker del núcleo
    participant A as Worker del coach
    participant M as LLM local (WebGPU)
    participant DB as IndexedDB
    participant API as API (opcional)

    J->>UI: Sube el .zip exportado desde PokerCraft
    UI->>W: parse(archivo)
    W->>W: Parsea manos y reemplaza nicks rivales por alias
    W->>W: Calcula estadísticas y detecta leaks (reglas)
    W-->>UI: Reporte: stats + lista de spots con error
    UI->>DB: Guarda manos y reporte
    UI-->>J: Muestra el reporte (sin LLM, instantáneo)

    J->>UI: "Explicame este spot"
    UI->>A: explain(spotId)
    loop Loop del agente (máx. N pasos)
        A->>M: prompt + definición de tools + esquema JSON
        M-->>A: pide la tool equity(mano, board, rango)
        A->>W: Ejecuta la tool en el motor
        W-->>A: Resultado (equidad 31%, necesita 25%)
    end
    M-->>A: respuesta final: error, gravedad, concepto, corrección
    A->>A: Valida contra el esquema (si falla: reparar o reintentar)
    A->>DB: Actualiza el perfil de leaks (memoria)
    A-->>UI: Explicación estructurada
    UI-->>J: Muestra la explicación
    A--)API: Evento de telemetría (latencia, tokens/s, fallback)<br/>sin contenido de manos
```

Puntos clave:
- **Los pasos 1 a 6 no usan LLM.** El reporte básico es instantáneo y funciona en cualquier dispositivo.
- El LLM solo se usa cuando el jugador pide una explicación o hace una pregunta.
- La telemetría manda **métricas**, nunca manos, cartas ni nicks.

## 4. El agente

### 4.1 Protocolo de tools

Los modelos chicos no siempre soportan bien el *function calling* nativo. Por eso usamos un protocolo propio con **generación restringida a un esquema JSON** (WebLLM soporta `response_format` con JSON Schema). En cada paso el modelo responde obligatoriamente con una de estas dos formas:

```json
{ "tool": "equity", "args": { "hand": "AhKd", "board": "Ks7d2c", "villainRange": "BB_vs_BTN" } }
```

```json
{ "final": { "error": "...", "severity": "alta", "concept": "pot odds", "fix": "...", "sources": ["teoria/pot-odds#2"] } }
```

| Tool | Implementación | Devuelve |
|---|---|---|
| `get_hand(id)` | Núcleo | Acción completa de la mano, posiciones y stacks |
| `equity(hand, board, range)` | Motor (Monte Carlo) | Equidad estimada |
| `pot_odds(pot, toCall)` | Motor | Equidad necesaria |
| `lookup_range(table, pos, situation)` | Tablas de rangos | Acción recomendada y rango |
| `player_stats(filter)` | Estadísticas | VPIP, PFR, 3bet, bb/100 por posición |
| `search_theory(query)` | RAG | Fragmentos de teoría con su id |
| `recall_leaks()` | IndexedDB | Errores recurrentes del jugador |

### 4.2 Ciclo de vida de una respuesta

```mermaid
stateDiagram-v2
    [*] --> Preparar: pedido del jugador
    Preparar --> Generar: prompt + tools + esquema
    Generar --> EjecutarTool: salida = tool
    EjecutarTool --> Generar: resultado de la tool
    Generar --> Validar: salida = final
    Validar --> Listo: JSON válido
    Validar --> Reparar: JSON inválido
    Reparar --> Validar: reintento (máx. 2)
    Reparar --> Fallback: sigue inválido
    Generar --> Fallback: timeout · error · demasiados pasos
    Fallback --> Listo: explicación de plantilla
    Listo --> [*]
```

### 4.3 Cadena de fallbacks

```mermaid
flowchart LR
    REQ[Pedido] --> CAP{"¿WebGPU y<br/>memoria suficiente?"}
    CAP -->|"sí, equipo potente"| M7["Modelo ~7B"]
    CAP -->|"sí, equipo modesto"| M3["Modelo ~1-3B"]
    CAP -->|no| TPL["Plantillas del motor"]
    M7 -->|error / timeout| M3
    M3 -->|error / timeout| TPL
    M7 --> OK([Respuesta])
    M3 --> OK
    TPL --> OK
```

Los modelos concretos (familias Qwen, Llama, Phi) se eligen **con evals**, no a ojo (ver sección 8).

### 4.4 Memoria

- **Corto plazo:** la conversación actual, recortada a una ventana fija.
- **Largo plazo:** el *perfil de leaks* en IndexedDB. Ejemplo: `{concept: "river call sin pot odds", count: 7, lastSeen, examples: [handIds]}`. Se actualiza con cada explicación y se inyecta resumido en el prompt.

### 4.5 RAG de teoría

```mermaid
flowchart LR
    subgraph BUILD["En el build (CI)"]
        MD["docs/teoria/*.md<br/>escritos por nosotros"] --> CH["Chunking"] --> EMB["Embeddings<br/>(modelo multilingüe chico)"] --> IDX["indice.json<br/>vectores + texto"]
    end
    subgraph RUN["En el navegador"]
        Q["Consulta del agente"] --> QE["Embedding de la consulta<br/>(mismo modelo)"] --> COS["Similitud coseno<br/>top-k"] --> CTX["Fragmentos al prompt"]
    end
    IDX -->|se publica con la app| COS
```

El corpus es chico (decenas de documentos). Una búsqueda lineal en memoria alcanza: no hace falta una base vectorial.

## 5. Backend (opcional)

### 5.1 Endpoints

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| `GET` | `/health` | No | Estado del servicio |
| `POST` | `/auth/login` | No | Inicia sesión con OAuth (Google / GitHub) |
| `POST` | `/auth/refresh` | Refresh token | Renueva el access token |
| `GET` | `/me` | JWT | Datos del usuario |
| `GET`/`PUT` | `/sync/bankroll` | JWT | Registro de banca |
| `GET`/`PUT` | `/sync/leaks` | JWT | Perfil de leaks (resumen, sin manos) |
| `GET`/`PUT` | `/sync/progress` | JWT | Progreso del entrenador |
| `POST` | `/telemetry` | No (rate limit) | Lote de eventos anónimos |
| `GET` | `/config` | No | Modelos recomendados y feature flags |

### 5.2 Comunicación front ↔ API

```mermaid
sequenceDiagram
    participant F as Front (github.io)
    participant P as Proveedor OAuth
    participant A as API (FastAPI)
    participant D as PostgreSQL

    F->>P: Login (redirect)
    P-->>F: code
    F->>A: POST /auth/login {code}
    A->>P: Intercambia el code por la identidad
    A->>D: upsert usuario
    A-->>F: access token (15 min) + refresh token
    F->>A: PUT /sync/bankroll (Authorization: Bearer ...)
    A->>A: Valida el JWT, el esquema (Pydantic) y el rate limit
    A->>D: Guarda (versión + updated_at)
    A-->>F: 200 {version}
    Note over F,A: Conflictos: gana la última escritura por registro,<br/>con versión para detectar pisadas
```

- **CORS:** se permite solo el dominio de la app.
- **Tokens:** van en el header `Authorization`, no en cookies, porque front y API viven en dominios distintos.
- **Validación:** todas las entradas pasan por modelos de Pydantic. Los errores siguen un formato único `{error: {code, message}}`.

### 5.3 Modelo de datos

```mermaid
erDiagram
    USER ||--o{ BANKROLL_DAY : registra
    USER ||--o| LEAK_PROFILE : tiene
    USER ||--o| TRAINER_PROGRESS : tiene
    USER {
        uuid id PK
        text email
        text provider
        timestamptz created_at
    }
    BANKROLL_DAY {
        uuid id PK
        uuid user_id FK
        date day
        numeric start_balance
        numeric deposits
        numeric withdrawals
        numeric end_balance
        numeric hours
        int hands
        text room
        text notes
        int version
    }
    LEAK_PROFILE {
        uuid user_id PK
        jsonb leaks
        int version
    }
    TRAINER_PROGRESS {
        uuid user_id PK
        jsonb stats
        int version
    }
    TELEMETRY_EVENT {
        bigint id PK
        text session_id
        text event
        text model
        text device_class
        int latency_ms
        real tokens_per_s
        text fallback
        timestamptz at
    }
```

`TELEMETRY_EVENT` no está ligada al usuario a propósito: es anónima.

## 6. Observabilidad

| Señal | Origen | Destino |
|---|---|---|
| Métricas del coach (latencia, tokens/s, pasos, reparaciones de JSON, fallback usado, modelo, clase de dispositivo) | Front | `/telemetry` → Postgres → dashboard |
| Errores del front | Front | `/telemetry` (evento `error`, con stack y sin datos personales) |
| Logs de la API | API | JSON estructurado (`structlog`) con `request_id` |
| Salud | API | `/health` + monitor externo |

## 7. Despliegue

```mermaid
flowchart LR
    DEV[Rama de feature] -->|PR| DEVELOP[develop]
    DEVELOP -->|PR de release| MAIN[main]
    MAIN -->|GitHub Actions| PAGES[GitHub Pages<br/>app web]
    MAIN -->|GitHub Actions| HOST[Hosting de la API<br/>contenedor Docker]
    HOST --> PG[(Postgres administrado)]
    DEVELOP -->|CI| CHECKS[lint · tests · build · evals rápidos]
```

**Web.** El workflow `.github/workflows/deploy-pages.yml` tiene dos jobs:

```mermaid
flowchart LR
    T1["push a main"] --> B
    T2["workflow_dispatch<br/>(re-publicar a mano)"] --> B
    T3["PR que toca apps/web"] --> B
    subgraph B["Job build"]
        direction TB
        B1[npm ci] --> B2["npm run build<br/>(versión + commit en el pie)"] --> B3["upload-pages-artifact<br/>apps/web/dist"]
    end
    B -->|"solo push / dispatch"| D["Job deploy<br/>entorno github-pages<br/>deploy-pages (OIDC)"]
    D --> SITE["https://leozorzoli.github.io/poker-study/"]
```

- **Build:** construye `apps/web` y sube `dist/` como artefacto. También corre en los PRs, para detectar un build roto antes del release.
- **Deploy:** publica el artefacto. Solo corre después de un push a `main` o de un dispatch manual, con permisos `pages: write` e `id-token: write` limitados a ese job.
- **Rollback:** se revierte el merge en `main`, y ese push vuelve a publicar la versión anterior.
- **Versión publicada:** el pie de la página muestra la versión y el commit (`v0.1.0 · 9731cc7`), así se sabe qué está en producción.

**API.** Los proveedores de hosting de la API y de Postgres se eligen en la sección 4 del roadmap, priorizando que tengan plan gratuito.

## 8. Calidad: evals

```mermaid
flowchart LR
    GS["Set dorado<br/>3000 manos generadas<br/>+ manos inventadas de historial"] --> RUN["Runner de evals (Python)<br/>mismo modelo cuantizado vía llama.cpp"]
    RUN --> M1["Exactitud de la acción<br/>vs. el motor"]
    RUN --> M2["JSON válido al primer intento"]
    RUN --> M3["Alucinaciones numéricas<br/>(números que no vinieron de una tool)"]
    RUN --> M4["Calidad de la explicación<br/>rúbrica + revisión humana"]
    M1 & M2 & M3 & M4 --> REP["Reporte por modelo y versión de prompt"]
    REP --> GATE{"¿Empeoró?"}
    GATE -->|sí| FAIL[CI falla]
    GATE -->|no| PASS[OK]
```

## 9. Estructura del repositorio

### 9.1 Hoy: tres módulos en `apps/web/src`

| Carpeta | Módulo | Sus datos |
|---|---|---|
| `practice/` (`trainer/`, `progress/`, `ranges/`) | Práctica: entrenador, progreso (con su diagnóstico) y rangos | Tus respuestas al entrenador, con lo que elegiste en cada decisión (`localStorage`) |
| `coach/` | Coach: historial importado, estadísticas, dónde mejorar | Tus manos reales, anonimizadas (IndexedDB), sin plata |
| `bankroll/` | Banca | Tu plata, cargada a mano (`localStorage`) |
| `engine/`, `ui/`, `lib/` | Compartido | — |

El modelo de lenguaje local también es compartido: `llm/` detecta qué soporta el equipo, recomienda un modelo y lo corre con WebLLM en un Web Worker (ver `apps/web/src/llm/README.md`). Ningún módulo importa a otro (lo verifica `src/modules.test.ts`). Solo `main.ts` los conecta: por ejemplo, "Practicar" desde Coach llama al entrenador por una función que le pasa `main.ts`.

Coach y Práctica tienen cada uno su diagnóstico ("Dónde mejorar"), con modelos distintos: Coach juzga tus manos reales contra los rangos (`coach/leaks.ts`) y Práctica juzga tus respuestas al entrenador (`practice/progress/diagnosis.ts`). Coach además analiza cada mano con el motor (`coach/analysis.ts`): el rango estimado del rival (`engine/villain.ts`), la textura del board (`engine/texture.ts`) y la equidad contra ese rango. Ese análisis es lo que va a recibir el coach con IA para comentar cada mano: el motor calcula y la IA explica (ADR 0002). La mesa (asientos, fichas, dealer y board) también es compartida: `ui/table.ts` y `styles/table.css` la dibujan para el entrenador y para el replayer de Coach. Las palabras de póker de los análisis y diagnósticos (gutshot, SPR, equidad…) se marcan con `ui/glossary.ts`, y `ui/tips.ts` muestra su explicación en una burbuja al pasar el mouse, en toda la página. Lo que comparten los dos diagnósticos es cómo se ve: el resumen, el detalle en un modal y sus estilos están en `ui/diagnosis.ts` y `styles/diagnosis.css`.

### 9.2 Objetivo

```
apps/web/            front (Vite + TS): UI, núcleo, workers del coach
  src/core/          motor, parser, estadísticas, detector de leaks
  src/coach/         loop del agente, tools, prompts, esquemas, fallbacks
  src/features/      entrenador, rangos, banca, coach (UI)
services/api/        backend FastAPI
evals/               runner de evals y set dorado
docs/                arquitectura, ADRs, roadmap, teoría para el RAG
tools/               generadores (base de manos, índice del RAG)
.github/workflows/   CI y deploy
```
