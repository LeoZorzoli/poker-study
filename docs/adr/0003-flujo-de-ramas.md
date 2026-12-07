# ADR 0003 — Flujo de ramas y PRs

- **Estado:** aceptada
- **Fecha:** 2026-12-07

## Decisión

```mermaid
gitGraph
    commit id: "inicial"
    branch develop
    checkout develop
    branch "docs/arquitectura"
    commit id: "arquitectura"
    checkout develop
    merge "docs/arquitectura"
    branch "chore/estructura-monorepo"
    commit id: "monorepo"
    checkout develop
    merge "chore/estructura-monorepo"
    checkout main
    merge develop tag: "v0.1.0"
    checkout develop
    branch "feat/motor-poker"
    commit id: "motor"
    checkout develop
    merge "feat/motor-poker"
```

- `main`: producción. Cada merge despliega. Solo recibe PRs de release desde `develop`.
- `develop`: integración. Recibe un PR por hito.
- **Ramas de hito:** salen de `develop` y se nombran `tipo/descripcion` (`feat/`, `fix/`, `docs/`, `chore/`, `ci/`, `test/`, `perf/`).
- **PR de hito:** el título sigue *Conventional Commits* (en español). La descripción explica **cómo se hizo** lo que dice el título: decisiones, alternativas descartadas, cómo probarlo.
- **PR de release:** `develop → main` al cerrar cada sección del roadmap. Lista los hitos incluidos y se taggea `vX.Y.0`.
