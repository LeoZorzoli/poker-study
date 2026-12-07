# ADR 0002 — El motor calcula, el LLM explica

- **Estado:** aceptada
- **Fecha:** 2026-12-07

## Contexto
Los LLM, sobre todo los chicos, se equivocan con aritmética y probabilidades. En poker un número incorrecto (equidad, pot odds) arruina la explicación y la confianza del usuario.

## Decisión
1. Toda cuenta sale de un **motor determinístico y testeado**: evaluador de manos, equidad Monte Carlo, pot odds, tablas de rangos y estadísticas.
2. El LLM accede a esos números **solo a través de tools**. Los evals miden cualquier número de la respuesta que no haya salido de una tool y lo tratan como alucinación.
3. El detector de leaks funciona **por reglas** y genera explicaciones de **plantilla**. Esa es la base: el LLM las mejora, pero no las reemplaza.

## Consecuencias
- ✅ La app es útil aunque el LLM no pueda correr.
- ✅ Los evals tienen una verdad calculable con la que comparar.
- ✅ Hasta un modelo de 1–3B puede dar buenas explicaciones, porque solo tiene que redactar.
- ⚠️ Hay que mantener el motor con tests exhaustivos: es la fuente de verdad.
