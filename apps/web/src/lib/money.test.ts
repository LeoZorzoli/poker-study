import { describe, expect, it } from 'vitest';
import { formatMoney, formatSignedMoney } from './money';

// Intl usa espacios especiales (NBSP) entre el símbolo y el número.
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('formatMoney', () => {
  it('usa dos decimales y el formato es-AR', () => {
    expect(plain(formatMoney(1234.5))).toBe('US$ 1.234,50');
  });

  it('acepta otra moneda', () => {
    // El símbolo depende de los datos ICU del entorno (€ o EUR): solo fijamos el número.
    const out = plain(formatMoney(10, 'EUR'));
    expect(out).toMatch(/(€|EUR) 10,00/);
  });
});

describe('formatSignedMoney', () => {
  it('agrega + a las ganancias', () => {
    expect(plain(formatSignedMoney(12.5))).toBe('+US$ 12,50');
  });

  it('agrega − a las pérdidas', () => {
    expect(plain(formatSignedMoney(-3))).toBe('−US$ 3,00');
  });

  it('deja el cero sin signo', () => {
    expect(plain(formatSignedMoney(0))).toBe('US$ 0,00');
  });
});
