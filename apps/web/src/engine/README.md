# Motor de poker

Fuente de verdad de todas las cuentas de la app ([ADR 0002](../../../../docs/adr/0002-motor-deterministico-y-plantillas.md)). Es TypeScript puro, sin DOM: corre en la página, en un Web Worker y en Node (tests y generador de manos).

| Módulo | Qué hace |
|---|---|
| `cards.ts` | Cartas como enteros 0..51 (`rango << 2 \| palo`), parseo y formato |
| `evaluator.ts` | Puntaje de la mejor mano de 5 a 7 cartas, categoría y nombre en español |
| `strength.ts` | Fuerza de la mano respecto del board (aire → monstruo) y proyectos |
| `ranges.ts` | Notación de rangos (`77+, A9s+, KQo`), los 169 códigos, combos y porcentaje |
| `positions.ts` | Posiciones de mesas de 6, 8 y 9 |
| `preflop.ts` | Rangos de apertura por posición y defensa ante aperturas |
| `equity.ts` | Equidad contra un rango ponderado (exacta en el river, Monte Carlo antes) y pot odds |
| `villain.ts` | Rango estimado del rival: antes del flop según su línea (abrió, pagó, resubió…) y estrechado con cada acción después |
| `texture.ts` | Textura del board: pareado, color o escalera posibles, proyectos, seco |
| `rng.ts` | Aleatorio con semilla, para resultados reproducibles |

## Uso

```ts
import { parseCards, evaluate, handName, equityVsRange, potOdds, rangeCombos, rangeOf, RFI } from './engine';

handName(evaluate(parseCards('As Ad Kh Kc 7d'))); // "Doble pareja, ases y reyes"

const hero = parseCards('Ah Kh') as [number, number];
const board = parseCards('Th 7h 2c');
const villain = rangeCombos(rangeOf(RFI.CO), [...hero, ...board]).map((cards) => ({ cards, weight: 1 }));
equityVsRange(hero, board, villain); // ≈ 0.70: AK con proyecto de color al as contra el rango de apertura del CO
potOdds(5, 15); // 0.25: necesito 25% de equidad para pagar
```

## Cómo se prueba

- **Evaluador:** recorre las 2.598.960 manos de 5 cartas y compara los conteos de cada categoría con los valores conocidos de la combinatoria.
- **Equidad:** compara contra resultados conocidos (AA vs KK ≈ 82%) y contra un cálculo exacto en el flop (los 990 turn + river).
- **Rangos:** cada apertura contiene a la de la posición anterior y las listas de defensa no se pisan.
