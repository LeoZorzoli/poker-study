/**
 * Formatea un monto en la moneda de la banca.
 * Se usa en el registro de banca y en los reportes de sesión.
 */
export function formatMoney(amount: number, currency = 'USD', locale = 'es-AR'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** Igual que formatMoney, pero siempre con signo: +$ 12,50 / −$ 3,00. */
export function formatSignedMoney(amount: number, currency = 'USD', locale = 'es-AR'): string {
  if (amount === 0) return formatMoney(0, currency, locale);
  const sign = amount > 0 ? '+' : '−';
  return sign + formatMoney(Math.abs(amount), currency, locale);
}
