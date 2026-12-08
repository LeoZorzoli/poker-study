/** Acciones de un jugador, con sus etiquetas y estilos. Las usan el entrenador y los rangos. */

export type PlayerAction = 'fold' | 'call' | 'raise' | '3bet' | 'check' | 'bet';

export const ACT_LABEL: Readonly<Record<PlayerAction, string>> = {
  fold: 'Fold',
  call: 'Call',
  raise: 'Raise',
  '3bet': '3-Bet',
  check: 'Check',
  bet: 'Bet',
};

/** Clase CSS del botón o de la celda de la grilla. */
export const ACT_CLASS: Readonly<Record<PlayerAction, string>> = {
  fold: 'fold',
  call: 'call',
  raise: 'raise',
  '3bet': 'threebet',
  check: 'check',
  bet: 'bet',
};

/** Qué significa cada acción, en español llano (tooltips). */
export const ACT_ES: Readonly<Record<PlayerAction, string>> = {
  fold: 'tirar la mano',
  call: 'pagar',
  raise: 'subir',
  '3bet': 'resubir (3-bet)',
  check: 'pasar',
  bet: 'apostar',
};
