# Cómo contribuir

## Ramas
1. Partí siempre de `develop` actualizado: `git checkout develop && git pull`.
2. Creá la rama del hito: `git checkout -b feat/nombre-del-hito`.
3. Abrí el PR contra `develop`.

Tipos de rama: `feat/` funcionalidad · `fix/` arreglo · `docs/` documentación · `chore/` mantenimiento · `ci/` pipelines · `test/` pruebas · `perf/` rendimiento.

## Commits
Formato *Conventional Commits*, en español:
```
feat(coach): agrega el loop del agente con tools
fix(parser): soporta manos con straddle de GGPoker
```

## Descripción de un PR de hito
- **Qué:** una línea.
- **Cómo se hizo:** decisiones de diseño, alternativas descartadas y por qué.
- **Diagramas:** si cambia la arquitectura (Mermaid).
- **Cómo probarlo:** pasos concretos.
- **Checklist:** tests, docs actualizadas, roadmap actualizado.

## Releases
Al completar una sección del [roadmap](docs/ROADMAP.md) se abre un PR `develop → main` titulado `release: vX.Y.0 — <sección>` y se taggea el merge.
