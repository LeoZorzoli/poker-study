/** Error de una mano puntual: el parser la descarta y sigue con las demás. */
export class HandError extends Error {}

const AMOUNT = /^[$€£]?([\d,]+)(?:\.(\d+))?$/;

/** `$1,234.5` → 123450 centavos. Sin punto flotante: `$0.1 + $0.2` da 30 y no 30.000000000000004. */
export function parseAmount(token: string): number {
  const m = AMOUNT.exec(token.trim());
  if (!m?.[1]) throw new HandError('monto inválido');
  const whole = Number(m[1].replace(/,/g, ''));
  const frac = m[2] ?? '';
  let cents = Number(frac.slice(0, 2).padEnd(2, '0'));
  // Algunas salas usan tres decimales en micro stakes: se redondea al centavo.
  if ((frac[2] ?? '0') >= '5') cents += 1;
  return whole * 100 + cents;
}

/** Moneda de un monto según su símbolo. Sin símbolo son fichas (play money o torneos). */
export function currencyOf(token: string): string {
  if (token.includes('$')) return 'USD';
  if (token.includes('€')) return 'EUR';
  if (token.includes('£')) return 'GBP';
  return 'chips';
}
