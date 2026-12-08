# ♠ Poker Study

Plataforma de estudio de **Texas Hold'em No Limit** en español:

- Entrenador de manos completas, con 3000 manos para mesas de 6, 8 y 9 jugadores.
- Tablas de rangos por posición, con mini mesa y quiz.
- Progreso del entrenador: precisión por calle, mesa y posición, dónde más fallás y repaso de errores.
- Historial de tus manos: importás el .zip de GGPoker (o los .txt de PokerStars) y ves tu resultado, bb/100, sesiones y cada mano jugada, sin que salgan de tu navegador.
- Registro de banca: sesiones de cash y torneos por día, indicadores por modalidad y tamaño de mesa, y gráficos.
- **Coach con IA que corre en tu navegador** y analiza tus historiales (GGPoker, PokerStars) sin que tus manos salgan de tu computadora.

> 🚧 En construcción. El plan completo está en [`docs/ROADMAP.md`](docs/ROADMAP.md) y la arquitectura en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Estructura

```
apps/web/        Front (Vite + TypeScript): entrenador, rangos, progreso, banca y coach
services/api/    API opcional (FastAPI): auth, sincronización y telemetría
evals/           Evals del coach (Python)
docs/            Arquitectura, ADRs y roadmap
```

## Cómo correrlo

Requisitos: Node 22 o superior, y [uv](https://docs.astral.sh/uv/) para la parte de Python (uv instala Python 3.12 solo).

```bash
# Front
npm install
npm run dev          # servidor de desarrollo en http://localhost:5173 (la primera vez genera la base de manos)
npm run generate:hands -w @poker-study/web   # regenera las 3000 manos del entrenador (~5 s)
npm run check        # lint + formato + tipos + tests
npm run build        # genera apps/web/dist

# Python (API y evals)
uv sync --all-packages
uv run ruff check .
uv run --directory services/api pytest
uv run --directory services/api uvicorn poker_api.main:app --reload   # http://localhost:8000/health
uv run --directory evals pytest
```

## Deploy

Cada merge a `main` publica la web en GitHub Pages: https://leozorzoli.github.io/poker-study/. El pie de la página muestra la versión y el commit publicados. Detalle en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#7-despliegue).

## Flujo de trabajo

- `main`: producción (lo que se publica).
- `develop`: integración.
- Cada hito se desarrolla en su propia rama, que sale de `develop`, y entra por PR a `develop`.
- Al cerrar cada sección del roadmap se abre un PR de release de `develop` a `main`.

Detalle en [`CONTRIBUTING.md`](CONTRIBUTING.md).
