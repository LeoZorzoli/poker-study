# ADR 0004 — Los nicks de los rivales se tapan siempre

- **Estado:** aceptada
- **Fecha:** 2026-12-07

## Contexto
Los historiales de GGPoker traen los nombres de los otros jugadores de la mesa. Esos jugadores no aceptaron que sus datos se guarden, se muestren en un reporte, se manden a un LLM o terminen en un repositorio público (fixtures, capturas, demo del CV). Además, la política de GG prohíbe compartir o comercializar datos de otros jugadores.

GG ya oculta los nicks en algunas exportaciones, pero no dependemos de eso: el formato puede cambiar y el usuario puede pegar manos de otras fuentes.

## Decisión
1. **La anonimización es el primer paso del parser.** Ningún nick original sale de la función de parseo: ni a IndexedDB, ni a la UI, ni al agente, ni al LLM, ni a la API, ni a los logs.
2. **El jugador propio se llama `Hero`.** Se detecta por el nick que el usuario indica (o por `Hero`, si GG ya lo marcó así).
3. **Cada rival recibe un alias estable**: `Rival-` + los primeros 6 caracteres de `SHA-256(sal + nick)`, por ejemplo `Rival-3f9a1c`. La sal es aleatoria, se genera una vez por usuario y queda solo en su navegador. Así:
   - el mismo rival tiene el mismo alias en todas tus sesiones, y se pueden calcular estadísticas contra él;
   - con el alias no se puede recuperar el nick, ni comparar alias entre usuarios distintos.
4. **También se limpia el texto libre**: el chat de la mesa y cualquier línea que contenga un nick se reescribe o se descarta.
5. **Los fixtures del repo se anonimizan antes del commit.** Un test de CI recorre los fixtures y falla si encuentra un nombre de asiento que no sea `Hero` o `Rival-xxxxxx`.

## Consecuencias
- ✅ Se pueden publicar el repo, los fixtures y la demo sin exponer a nadie.
- ✅ El LLM nunca ve datos personales de terceros.
- ✅ Las estadísticas por rival siguen funcionando dentro del navegador del usuario.
- ⚠️ Si el usuario borra los datos del navegador, pierde la sal y los rivales reciben alias nuevos. Para eso, el export de datos incluye la sal.
