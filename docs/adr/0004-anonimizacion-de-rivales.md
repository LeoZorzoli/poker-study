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
4. **Cada rival tiene además un número fijo, para reconocerlo cuando se repite.** Se muestra junto al alias: `Villano-UTG #12`. En otra mano ese mismo jugador puede ser `Villano-BTN #12`.
   - Internamente, el parser calcula `SHA-256(sal + nick)`. La sal es aleatoria, se genera una vez por usuario y queda solo en su navegador.
   - Una tabla local asocia cada hash a un número correlativo (`#1`, `#2`...) en el orden en que aparecen los rivales. El nick no se guarda: solo el hash y el número.
   - El número permite ver cuántas manos jugaste contra ese rival, sus estadísticas (VPIP, PFR, 3-bet...) y sus spots. El LLM también lo recibe, para poder decir "#12 ya te pagó tres 3-bets en esta sesión".
   - Fuera del navegador el número no significa nada: otro usuario tiene otra sal y otra numeración. Aun así **no se manda a la API ni a la telemetría**.
5. **También se limpia el texto libre**: el chat de la mesa y cualquier línea que contenga un nick se reescribe con el alias o se descarta.
6. **Las manos reales no entran al repo, ni anonimizadas** (decisión del 2026-12-08). Los fixtures son manos inventadas con el formato de cada sala, y los historiales del usuario se prueban solo en local, desde `.hist/`, que está en `.gitignore`. Igual, un test de CI recorre los fixtures y falla si encuentra un nombre de jugador que no sea `Hero` o `Villano-<posición válida>`, con o sin `#n`.

## Consecuencias
- ✅ Se pueden publicar el repo, los fixtures y la demo sin exponer a nadie.
- ✅ El LLM nunca ve datos personales de terceros, y recibe la posición de cada rival en el propio nombre.
- ✅ Se reconoce a un rival que se repite (`#12`) y se pueden sacar estadísticas contra él, sin guardar su nick.
- ✅ Los reportes y replayers se leen con vocabulario de poker.
- ⚠️ Si el usuario borra los datos del navegador, pierde la sal y la tabla de números, y los rivales vuelven a numerarse desde `#1`. Por eso el export de datos incluye las dos.
