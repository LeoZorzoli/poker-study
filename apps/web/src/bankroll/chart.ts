/**
 * Gráficos SVG de la banca, sin librería: barras con signo (resultado por día)
 * y línea (saldo o ganancia acumulada). Un solo eje Y por gráfico.
 *
 * Colores: las barras usan azul/rojo y no el verde/rojo del resto de la app,
 * porque verde y rojo se confunden con daltonismo (ΔE 5,2 en deuteranopía;
 * azul/rojo da 19,6). Igual el signo también lo dice la posición respecto del cero.
 */
import { hideTip, showTip } from '../ui/tooltip';

export interface Point {
  label: string;
  value: number;
  tip: string;
}

/** Marcas "redondas" del eje: 0, 50, 100… que cubren [min, max] con unas `count` divisiones. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const raw = (max - min) / count;
  let step = 10 ** Math.floor(Math.log10(raw));
  const err = raw / step;
  if (err >= 7.5) step *= 10;
  else if (err >= 3.5) step *= 5;
  else if (err >= 1.5) step *= 2;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/** 1500 → "1,5k", −2.000.000 → "−2M". Para las etiquetas del eje. */
export function shortNumber(v: number): string {
  const a = Math.abs(v);
  const f = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 1 });
  const s = a >= 1e6 ? `${f(a / 1e6)}M` : a >= 1e3 ? `${f(a / 1e3)}k` : f(a);
  return (v < 0 ? '−' : '') + s;
}

const NS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

interface Frame {
  root: SVGSVGElement;
  W: number;
  H: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  x: (i: number) => number;
  y: (v: number) => number;
}

/** Ejes, grilla y etiquetas. `scale` pasa de la unidad de los datos a la del eje (centavos → unidades). */
function frame(box: HTMLElement, points: readonly Point[], scale: number): Frame | null {
  box.replaceChildren();
  if (!points.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Sin datos en este período';
    box.append(empty);
    return null;
  }
  const W = box.clientWidth || 600;
  const H = box.clientHeight || 220;
  const m = { l: 52, r: 12, t: 10, b: 26 };
  const vals = points.map((p) => p.value / scale);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals));
  const y0 = ticks[0]!;
  const y1 = ticks.at(-1)!;
  const y = (v: number) => m.t + (H - m.t - m.b) * (1 - (v / scale - y0) / (y1 - y0));
  const n = points.length;
  const x = (i: number) => m.l + (W - m.l - m.r) * (n === 1 ? 0.5 : (i + 0.5) / n);

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img' });
  for (const t of ticks) {
    const yy = y(t * scale);
    root.append(
      svg('line', {
        x1: m.l,
        x2: W - m.r,
        y1: yy,
        y2: yy,
        class: t === 0 ? 'axis-zero' : 'grid-line',
      }),
    );
    const label = svg('text', { x: m.l - 8, y: yy + 4, 'text-anchor': 'end', class: 'tick' });
    label.textContent = shortNumber(t);
    root.append(label);
  }
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((W - m.l - m.r) / 70))));
  points.forEach((p, i) => {
    if (i % every) return;
    const label = svg('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'tick' });
    label.textContent = p.label;
    root.append(label);
  });
  box.append(root);
  return { root, W, H, left: m.l, right: W - m.r, top: m.t, bottom: H - m.b, x, y };
}

/** Barra con las esquinas redondeadas solo en la punta, lejos del cero. */
function barPath(x0: number, w: number, yBase: number, yTip: number): string {
  const up = yTip < yBase;
  const h = Math.abs(yBase - yTip);
  const r = Math.min(4, w / 2, h);
  const x1 = x0 + w;
  const yR = up ? yTip + r : yTip - r;
  return (
    `M${x0},${yBase}V${yR}Q${x0},${yTip} ${x0 + r},${yTip}` +
    `H${x1 - r}Q${x1},${yTip} ${x1},${yR}V${yBase}Z`
  );
}

export function drawBars(box: HTMLElement, points: readonly Point[], scale = 100): void {
  const f = frame(box, points, scale);
  if (!f) return;
  const slot = (f.right - f.left) / points.length;
  // 2px de separación entre barras; ni hilos ni bloques.
  const bw = Math.max(2, Math.min(28, slot - 2));
  const base = f.y(0);
  points.forEach((p, i) => {
    const tip = f.y(p.value);
    const h = Math.max(1, Math.abs(base - tip));
    const yTip = p.value >= 0 ? base - h : base + h;
    f.root.append(
      svg('path', {
        d: barPath(f.x(i) - bw / 2, bw, base, yTip),
        class: p.value >= 0 ? 'bar-up' : 'bar-down',
      }),
    );
    // Zona de hover más ancha que la barra: toda la columna.
    const hit = svg('rect', {
      x: f.x(i) - slot / 2,
      y: f.top,
      width: slot,
      height: f.bottom - f.top,
      fill: 'transparent',
    });
    hit.addEventListener('mousemove', (e) => showTip(p.tip, e.clientX, e.clientY));
    hit.addEventListener('mouseleave', hideTip);
    f.root.append(hit);
  });
}

export function drawLine(box: HTMLElement, points: readonly Point[], scale = 100): void {
  const f = frame(box, points, scale);
  if (!f) return;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${f.x(i)},${f.y(p.value)}`).join('');
  f.root.append(svg('path', { d, class: 'line' }));
  if (points.length <= 40)
    points.forEach((p, i) =>
      f.root.append(svg('circle', { cx: f.x(i), cy: f.y(p.value), r: 3, class: 'line-dot' })),
    );

  const cross = svg('line', { y1: f.top, y2: f.bottom, class: 'crosshair', visibility: 'hidden' });
  const dot = svg('circle', { r: 5, class: 'line-hover', visibility: 'hidden' });
  f.root.append(cross, dot);

  const hit = svg('rect', {
    x: f.left,
    y: f.top,
    width: f.right - f.left,
    height: f.bottom - f.top,
    fill: 'transparent',
  });
  hit.addEventListener('mousemove', (e) => {
    const ctm = f.root.getScreenCTM();
    if (!ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    let best = 0;
    for (let i = 1; i < points.length; i++)
      if (Math.abs(f.x(i) - pt.x) < Math.abs(f.x(best) - pt.x)) best = i;
    const p = points[best]!;
    for (const [k, v] of [
      ['x1', f.x(best)],
      ['x2', f.x(best)],
    ] as const)
      cross.setAttribute(k, String(v));
    dot.setAttribute('cx', String(f.x(best)));
    dot.setAttribute('cy', String(f.y(p.value)));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('visibility', 'visible');
    showTip(p.tip, e.clientX, e.clientY);
  });
  hit.addEventListener('mouseleave', () => {
    hideTip();
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
  });
  f.root.append(hit);
}
