# ♠ Poker Study

Plataforma de estudio de **Texas Hold'em No Limit** en español:

- Entrenador de manos completas.
- Tablas de rangos por posición para mesas de 6, 8 y 9 jugadores.
- Registro de banca.
- **Coach con IA que corre en tu navegador** y analiza tus historiales de GGPoker sin que tus manos salgan de tu computadora.

> 🚧 En construcción. El plan completo está en [`docs/ROADMAP.md`](docs/ROADMAP.md) y la arquitectura en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Flujo de trabajo

- `main`: producción (lo que se publica).
- `develop`: integración.
- Cada hito se desarrolla en su propia rama, que sale de `develop`, y entra por PR a `develop`.
- Al cerrar cada sección del roadmap se abre un PR de release de `develop` a `main`.

Detalle en [`CONTRIBUTING.md`](CONTRIBUTING.md).
