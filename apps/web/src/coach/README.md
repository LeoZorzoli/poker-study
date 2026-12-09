# Coach: tus partidas reales

El módulo Coach trabaja con tus manos reales (el historial de la sala). No toca la práctica ni la plata: la plata se carga a mano en Banca. Ver `src/modules.test.ts`.

## Historiales de manos

Lee los historiales que descargás de la sala (`.txt` sueltos o el `.zip` de GG) y los convierte en
manos con un modelo único (`ParsedHand`), sin importar de qué sala vienen. Todo corre en el
navegador: el historial no sale de tu computadora.

```ts
import { newRegistry, parseHistory, readHistoryFiles, heroNetBb } from './coach';

const files = await readHistoryFiles([{ name: 'GG.zip', bytes }]); // abre zips, lee .txt
const registry = newRegistry(); // sal + tabla de rivales: se guarda por usuario
const { hands, errors, skipped } = await parseHistory(files[0].text, { registry });
```

## Pestaña Coach

`view.ts` es la pestaña que usa todo esto:
- **Importar:** acepta varios `.zip`/`.txt` a la vez, con el botón o arrastrándolos a la pestaña. Al reimportar, las manos repetidas (misma sala e id) no se duplican.
- **Guardado:** `store.ts` guarda las manos ya anonimizadas en IndexedDB (`poker-study` → `hands`) y la tabla de rivales en `meta`. Borrar el historial no borra la tabla, así cada rival conserva su número si volvés a importar.
- **Cuentas:** `summary.ts` (resultado, bb/100, sesiones por día, desglose por stake, posición y mesa, curva de ganancia, filtros) y `describe.ts` (el relato de cada mano). Son funciones puras, con tests.

La pantalla muestra los resultados **en bb**, nunca en plata: la plata de la sala no se trae, la banca se maneja aparte. Con stakes distintos una bb no vale lo mismo, y la tarjeta de resultado lo aclara. (`summary.ts` todavía sabe sumar centavos, para los tests y el relato de cada mano, que cuenta las apuestas como pasaron en la mesa).

## Estadísticas

`stats.ts` calcula, para cada mano, qué estadísticas tuvo Hero la oportunidad de hacer y cuáles hizo. Sumadas, cada una es *aciertos / oportunidades*, y la pantalla muestra las dos cifras (24 % de 310 no es lo mismo que 24 % de 12). Con menos de 30 oportunidades el porcentaje se ve tenue.

| Estadística | Oportunidad | Cuenta |
|---|---|---|
| VPIP | Hero decide algo preflop (un walk en la BB no cuenta) | Paga o sube |
| PFR | Ídem | Sube |
| 3-bet | Hero decide frente a exactamente una subida, sin haber abierto | Resube |
| Fold a 3-bet | Hero abrió y le resubieron | Se retira |
| C-bet | Hero subió último preflop, ve el flop y nadie apostó antes | Apuesta |
| WTSD | Hero ve el flop | Llega al showdown |
| W$SD | Hero llega al showdown | Cobra algo |
| WWSF | Hero ve el flop | Cobra algo |
| AF | Postflop | (apuestas + subidas) / pagadas |

Son las definiciones habituales de los trackers (HM2, PT4). Si Hero va all-in preflop y se reparte el flop, cuenta como flop visto, igual que en ellos.

## Dónde mejorar (leaks)

`leaks.ts` busca errores que se repiten:
- **Preflop, decisión por decisión.** Cada mano trae las cartas de Hero, así que se compara lo que hizo con los rangos del entrenador (`engine/preflop.ts`) en tres spots:
  - `rfi`: nadie entró antes. Abrir o tirar; pagar la ciega (limp) siempre es un desvío.
  - `vso`: exactamente una apertura y nadie pagó entre medio. Tirar, pagar o resubir según quién abrió.
  - `vs3bet`: Hero abrió y le resubieron. Seguir (pagar o 4-bet) o tirar.

  Los spots con más jugadores (alguien pagó antes, squeeze) no se juzgan: los rangos del entrenador no los cubren.
- **Postflop, por estadísticas:** C-bet, WTSD con W$SD y AF, contra rangos de referencia.

Un leak aparece con al menos 15 manos para comparar y 3 desvíos, y si el porcentaje pasa el umbral de su regla; al doble del umbral es "Importante". Cada uno trae el texto con los números de Hero, las manos más repetidas, "Cómo mejorar", el resultado de esas manos (lo que pasó, no EV) y, si el entrenador tiene ese spot, un botón para practicarlo desde la posición donde más pasa.

## Análisis de cada mano y manos importantes

`analysis.ts` es el análisis del **motor**, decisión por decisión. Reproduce la mano acción por acción y, en cada decisión de Hero, calcula:

| Hecho | De dónde sale |
|---|---|
| Bote, lo que había que pagar, pot odds, tamaño de la apuesta en % del bote, SPR | La reproducción de la mano (aritmética) |
| Posición respecto del rival y cuántos quedan | Las posiciones y quién se retiró |
| Mano de Hero, proyectos y textura del board | `engine/evaluator.ts`, `engine/strength.ts`, `engine/texture.ts` |
| Rango estimado del rival | `engine/villain.ts`: antes del flop según su línea (abrió, pagó, resubió…), después estrechado con cada acción |
| Equidad de Hero contra ese rango | `engine/equity.ts` (Monte Carlo, exacta en el river). Solo mano a mano |

Con esos hechos el motor da un **veredicto** (bien, dudosa o error) y un **patrón** cuando la decisión es clara: pagar sin el precio, tirar con el precio a favor, apostar por valor, semi-farol, etc. Los márgenes son amplios (por ejemplo, un pago es error si la equidad queda 8 puntos por debajo del precio), porque el rango del rival es una estimación.

**Se juzga la decisión, no el resultado:** la equidad es contra el rango estimado, nunca contra las cartas que el rival mostró.

`important.ts` agrupa las manos por patrón (errores, dudosas, aciertos) y suma los botes de 50 bb o más, ganados y perdidos. En la pestaña, **Manos importantes** muestra cada grupo con sus botes más grandes y la decisión clave en una línea. Tocando una mano se ve la tabla del análisis y el relato. La lista completa queda en **Todo el historial**.

El análisis se calcula de a tandas de 40 manos, para no congelar la pantalla (~2 s para 1.300 manos), y se guarda en memoria. Lo que el motor no hace es explicar en lenguaje natural ni proponer cómo jugarla: eso lo va a hacer el coach con IA (sección 3), que va a recibir este mismo análisis como datos.

## Replayer

`replay.ts` convierte una mano en cuadros: uno con las ciegas y los antes, uno por cada acción, uno por cada reparto del board y uno final con las cartas que se mostraron y quién cobró. Los montos van en bb. Cada decisión de Hero lleva su índice, que es el mismo orden de `HandAnalysis.decisions`, así el análisis del motor aparece en el cuadro justo. Las cartas de los rivales solo se ven al final, y solo si las mostraron.

`replayer-view.ts` lo muestra en un modal sobre la misma mesa del entrenador (`ui/table.ts`). Tiene paso a paso, reproducción que se frena en cada decisión de Hero y el historial de acciones con el veredicto de cada decisión. Al tocar una línea del historial se salta a ese momento.

Se abre desde tres lugares:

- **Una mano** (en Manos importantes o en Todo el historial): "Ver en la mesa".
- **Un grupo de manos importantes:** "Repasar en la mesa" recorre sus manos y arranca cada una en la decisión del patrón.
- **Un leak de Dónde mejorar:** "Repasar en la mesa" arranca cada mano en el error.

Teclas: ← → paso a paso · espacio reproduce o frena · Inicio / Fin · RePág / AvPág mano anterior o siguiente · D tu próxima decisión.

## Salas

| Sala | Estado | Cómo se probó |
|---|---|---|
| GGPoker (y sus skins) | ✅ | Manos inventadas con el formato de GG (`fixtures/ggpoker.txt`), y en local con 1294 manos reales que no están en el repo |
| PokerStars (también Zoom) | ✅ | Manos escritas a mano con el formato de Stars (`fixtures/pokerstars.txt`) |
| 888poker, Winamax, partypoker, iPoker, Ignition | Se reconocen y se avisa que todavía no se leen | — |

GG, Stars y muchas otras salas escriben el historial con el mismo formato de texto: asientos,
`Nombre: acción`, `*** FLOP ***`, `*** SUMMARY ***`. Solo cambia el encabezado de cada mano. Por eso:

- `sites.ts` tiene un **dialecto** por sala, que reconoce y lee su encabezado (id, fecha, ciegas,
  ante, moneda, o "esta mano es de un torneo / de Omaha: saltear").
- `parse.ts` lee el cuerpo de todas igual.

**Para sumar una sala de esta familia:** agregar su dialecto en `sites.ts` y un fixture en
`fixtures/<sala>.txt`. Las salas con otro formato (888, Winamax, iPoker en XML) necesitan su propio
parser, que devuelva el mismo `ParsedHand`.

Por ahora solo se analiza **Hold'em No Limit de cash**. Los torneos y otros juegos se cuentan en
`skipped`, con el motivo.

## Qué garantiza

- **Ningún nick sale del parser** ([ADR 0004](../../../../docs/adr/0004-anonimizacion-de-rivales.md)):
  - Vos sos `Hero` y cada rival es `Villano-<posición>`, con un número fijo para reconocerlo entre
    manos (`Villano-UTG #12`). El número sale de `SHA-256(sal + nick)` en una tabla local, que no
    guarda el nick.
  - Los errores dicen el número de mano y el motivo, nunca el texto de la línea.
  - En el texto anonimizado (`keepText`), el chat y cualquier línea con un nick suelto se descartan.
- **Una mano rota no frena las demás:** va a `errors` con su motivo y se sigue con la próxima.
- **Montos en centavos**, como en la banca: sin errores de punto flotante en pozos y resultados.
- **Los números cierran:** `verify.ts` chequea en cada mano que lo apostado dé el pozo, que el pozo dé
  lo cobrado más el rake, y que las posiciones coincidan con las que marca la sala en el resumen.

## Posiciones

Se nombran por cuántos jugadores quedan por hablar, que es lo que importa para comparar con los
rangos. Con la mesa llena coinciden con los nombres del motor. Con menos jugadores se usan los
últimos nombres de la lista de la mesa:

| Mesa | Jugadores | Posiciones |
|---|---|---|
| 6-max | 6 | UTG, HJ, CO, BTN, SB, BB |
| 6-max | 5 | HJ, CO, BTN, SB, BB |
| 9-max | 6 | LJ, HJ, CO, BTN, SB, BB |
| cualquiera | 2 | SB (es el botón), BB |

## Resultado de cada mano

`netResult(hand, seat)` = lo que cobró − lo que puso (ante, ciegas y apuestas, menos lo que le
devolvieron) + el EV Cashout de GG (cobrado − pagado). El EV Cashout es plata de afuera del pozo: el
pozo se reparte igual, y el seguro se suma o se resta aparte.

## Historiales reales

Tus historiales **no entran al repo, ni anonimizados**. Dejalos en `.hist/`, en la raíz, que está en
`.gitignore`:

```bash
npm run history -w @poker-study/web -- check ../../.hist   # lee todo y corre los chequeos
npm test                                                   # incluye .hist si existe (en CI se saltea)
```

Los fixtures del repo (`fixtures/`) son manos inventadas con el formato de cada sala, con los montos
cuadrados a mano. El test de CI falla si alguno trae un nombre que no sea `Hero` o
`Villano-<posición>`.
