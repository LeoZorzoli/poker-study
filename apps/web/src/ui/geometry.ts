/**
 * Punto `k` de `n` repartidos en una elipse, en porcentajes del contenedor.
 * k = 0 queda abajo al centro; los siguientes avanzan en sentido horario.
 */
export function seatXY(k: number, n: number, rx: number, ry: number): { x: number; y: number } {
  const a = ((90 + (k * 360) / n) * Math.PI) / 180;
  return { x: 50 + rx * Math.cos(a), y: 50 + ry * Math.sin(a) };
}
