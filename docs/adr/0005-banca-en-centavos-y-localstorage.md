# ADR 0005 — La banca se arma con sesiones y movimientos, en centavos y en localStorage

- **Estado:** aceptada
- **Fecha:** 2026-12-08

## Contexto
El registro de banca (hito 1.4) tiene que responder: cuánto tengo, cuánto gané o perdí cada día y en el período, y en qué modalidad gano o pierdo. El prototipo guardaba **un registro por día** con saldo inicial, depósitos, retiros y saldo final. Así no se puede anotar el día como se juega de verdad: "entré a una mesa con 10 y salí con 25, después pagué 10 por un torneo y no cobré".

Además había que decidir:

1. **Cómo representar los montos.** Con `number` de JavaScript, `0.1 + 0.2` da `0.30000000000000004`. Después de cientos de sesiones, el total ya no coincide con la suma que hace el usuario a mano.
2. **Dónde guardarla.** La arquitectura proponía IndexedDB para todo lo local. Pero la banca son pocos KB: aunque juegues varias sesiones por día, son unos miles de registros por año.
3. **Cómo prepararla para la sincronización del hito 4.3** (`PUT /sync/bankroll`, con versión por registro) y no perder los datos que ya hay del prototipo.

## Decisión
1. **Hay dos tipos de registro, y un día puede tener varios de cada uno.**
   - **Sesión**: una modalidad (cash, torneo, Sit & Go u otro), los jugadores en la mesa (de 2 a 10: heads-up, 6-max, 9-max…), la sala o el juego, *entré con* y *salí con*, y si querés horas, manos y notas. En torneos, *entré con* es el buy-in con las recompras y *salí con* es el premio. Resultado = salí − entré.
   - **Movimiento**: un depósito o un retiro. Cambia la banca pero no es ganancia ni pérdida.
   - **Los días se calculan, no se guardan.** Cada día suma sus sesiones, y la banca al cierre es la suma acumulada de depósitos − retiros + resultados. Así no hay saldos que cargar a mano ni descuadres entre un día y el siguiente.
2. **Los montos son centavos enteros.** El formulario acepta `112,50` o `112.50` (también `1.234,56`). Se pasa a centavos una sola vez, al validar. Para mostrar los montos se usa `Intl.NumberFormat`.
3. **Todo en dólares, sin selector de moneda.** En GGPoker se juega en USD, aunque se deposite en pesos (por ejemplo, con Mercado Pago). La app no convierte monedas, así que elegir otra solo cambiaría el símbolo. Si un backup trae moneda, se ignora.
4. **localStorage, clave `pk_bankroll`, con la versión dentro del dato:** `{ v: 2, entries }`. Es síncrono, alcanza para este volumen y es lo mismo que ya usa el progreso del entrenador (`pk_stats`). IndexedDB queda para lo que sí es grande: las manos importadas de GGPoker (sección 2).
5. **Cada registro tiene un `id` UUID, `createdAt` y `updatedAt`.** El UUID es estable entre dispositivos. `createdAt` ordena los registros dentro del día, y editar uno no lo cambia de lugar. `updatedAt` le va a servir a la sincronización para que gane la última escritura.
6. **Migración del prototipo.** Si no existe `pk_bankroll` pero sí `pk_bank`, cada día viejo se convierte así: una sesión "Otro" con el mismo resultado, más sus depósitos y retiros como movimientos. El saldo inicial y los descuadres entre días también pasan a ser movimientos, así que la banca de cada día queda igual que antes. El dato viejo no se borra. El import de backups también acepta el JSON del prototipo.
7. **Sin `alert`/`confirm`.** Borrar un registro e importar un backup se confirman en la misma página. Así es más claro y se puede probar de punta a punta en el navegador.

## Alternativas descartadas
- **Mantener un registro por día con saldos.** Es más simple, pero obliga a sumar las sesiones a mano y no permite separar cash de torneos.
- **Guardar los saldos de inicio y cierre en cada sesión.** Es redundante (se deduce de la suma) y vuelve a traer los descuadres.

## Consecuencias
- ✅ El día se anota como se juega, y los indicadores salen por modalidad y por tamaño de mesa: resultado, promedio por sesión, ganancia por hora y ROI de torneos y Sit & Go.
- ✅ Los totales cuadran al centavo, y eso está cubierto por tests.
- ✅ El formato ya tiene lo que necesita la sincronización: un id estable, las marcas de tiempo y la versión del esquema.
- ✅ Nadie pierde datos del prototipo.
- ⚠️ Para que *Banca actual* sea real, el primer registro tiene que ser un depósito con el saldo que ya tenías. La pantalla vacía lo indica.
- ⚠️ localStorage tiene un límite de ~5 MB por origen. La banca no se acerca a eso, pero las manos importadas no pueden ir ahí.
- ⚠️ El backup JSON es solo de la banca. El del progreso del entrenador es aparte y se exporta desde la pestaña Progreso (hito 1.5).
