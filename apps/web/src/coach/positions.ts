import { POSITIONS, type Position } from '../engine';
import { HandError } from './money';

/**
 * Posición de cada jugador repartido, a partir del botón.
 *
 * Se nombra por la cantidad de jugadores que quedan por hablar, que es lo que importa para los
 * rangos: con 5 jugadores en una mesa de 6, el primero en hablar es el HJ (tiene detrás a CO,
 * BTN y ciegas), no el UTG. Con la mesa llena los nombres coinciden con los del motor.
 *
 * - Mesas de hasta 6: nombres de 6-max. De 7 u 8: de 8. De 9 o más: de 9.
 * - Heads-up: el botón pone la ciega chica, así que es `SB`.
 * - Si el asiento del botón está vacío (botón muerto), la ciega chica es igual el primer
 *   jugador después del botón.
 */
export function assignPositions(
  seats: readonly number[],
  buttonSeat: number,
  tableMax: number,
): Map<number, Position> {
  const n = seats.length;
  const names = POSITIONS[tableMax <= 6 ? 6 : tableMax <= 8 ? 8 : 9];
  if (n < 2) throw new HandError('mano con menos de 2 jugadores');
  if (n > names.length) throw new HandError(`mesa de ${n} jugadores: el máximo es 9`);

  const sorted = [...seats].sort((a, b) => a - b);
  // Ciega chica: en heads-up es el botón; si no, el primer asiento después del botón.
  let sbIndex: number;
  if (n === 2 && sorted.includes(buttonSeat)) {
    sbIndex = sorted.indexOf(buttonSeat);
  } else {
    const after = sorted.findIndex((s) => s > buttonSeat);
    sbIndex = after === -1 ? 0 : after;
  }
  // Orden de acción preflop: después de la BB, hasta terminar en SB y BB.
  const fromSb = [...sorted.slice(sbIndex), ...sorted.slice(0, sbIndex)];
  const actionOrder = [...fromSb.slice(2), ...fromSb.slice(0, 2)];
  const tail = names.slice(-n);

  const out = new Map<number, Position>();
  actionOrder.forEach((seat, i) => out.set(seat, tail[i] as Position));
  return out;
}
