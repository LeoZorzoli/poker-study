# ADR 0004 — Los nicks de los rivales se tapan siempre

- **Estado:** aceptada
- **Fecha:** 2026-12-07

## Contexto
Los historiales de GGPoker traen los nombres de los otros jugadores de la mesa. Esos jugadores no aceptaron que sus datos se guarden, se muestren en un reporte, se manden a un LLM o terminen en un repositorio público (fixtures, capturas, demo del CV). Además, la política de GG prohíbe compartir o comercializar datos de otros jugadores.

GG ya oculta los nicks en algunas exportaciones, pero no dependemos de eso: el formato puede cambiar y el usuario puede pegar manos de otras fuentes.

## Decisión
1. **La anonimización es el primer paso del parser.** Ningún nick original sale de la función de parseo: ni a IndexedDB, ni a la UI, ni al agente, ni al LLM, ni a la API, ni a los logs.
2. **El jugador propio se llama `Hero`.** Se detecta por el nick que el usuario indica (o por `Hero`, si GG ya lo marcó así).
3. **Cada rival se llama `Villano-` + la posición que ocupa en esa mano**, con los mismos nombres que usa el motor: `Villano-UTG`, `Villano-UTG+1`, `Villano-UTG+2`, `Villano-LJ`, `Villano-HJ`, `Villano-CO`, `Villano-BTN`, `Villano-SB`, `Villano-BB`.
   - Es único dentro de la mano, porque hay un solo jugador por posición.
   - Se lee como se habla de poker ("el villano de UTG abre, Hero paga en el BTN"), y le da al LLM el dato de la posición sin otra tool.
   - Como la posición cambia en cada mano, el mismo rival tiene alias distintos en manos distintas, y eso no permite reconstruir su identidad.
4. **Estadísticas contra un mismo rival (opcional, solo local).** Para eso se guarda aparte un id interno `SHA-256(sal + nick)`, con una sal aleatoria que se genera una vez por usuario y queda solo en su navegador. Ese id nunca se muestra ni sale del navegador: no va a la UI, al LLM, a la API, a los logs ni a los fixtures.
5. **También se limpia el texto libre**: el chat de la mesa y cualquier línea que contenga un nick se reescribe con el alias o se descarta.
6. **Los fixtures del repo se anonimizan antes del commit.** Un test de CI recorre los fixtures y falla si encuentra un nombre de jugador que no sea `Hero` o `Villano-<posición válida>`.

## Consecuencias
- ✅ Se pueden publicar el repo, los fixtures y la demo sin exponer a nadie.
- ✅ El LLM nunca ve datos personales de terceros, y recibe la posición de cada rival en el propio nombre.
- ✅ Los reportes y replayers se leen con vocabulario de poker.
- ⚠️ El alias no identifica a un rival entre manos. Las estadísticas por rival dependen del id interno, y si el usuario borra los datos del navegador se pierde la sal. Por eso el export de datos la incluye.
