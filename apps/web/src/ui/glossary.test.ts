import { describe, expect, it } from 'vitest';
import { gloss } from './glossary';

const terms = (html: string) =>
  [...html.matchAll(/data-term="([\w-]+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]]);

describe('glosario', () => {
  it('marca cada término una vez, con el texto original', () => {
    const out = gloss('Carta alta 9 + gutshot · SPR 0.4 · otro gutshot · board seco');
    expect(terms(out)).toEqual([
      ['high-card', 'Carta alta'],
      ['gutshot', 'gutshot'],
      ['spr', 'SPR'],
      ['dry', 'seco'],
    ]);
    expect(out).toContain('data-tip="Proyecto de escalera interno');
  });

  it('prefiere el término más largo y respeta los límites de palabra', () => {
    expect(terms(gloss('hay proyecto de color y proyectos de escalera'))).toEqual([
      ['flush-draw', 'proyecto de color'],
      ['straight-draw', 'proyectos de escalera'],
    ]);
    // "rangos" sí, "arrangos" o "rangoX" no; "resubiste" es un 3-bet.
    expect(terms(gloss('arrangos y resubiste'))).toEqual([['3bet', 'resubiste']]);
  });

  it('no toca etiquetas, botones ni lo ya marcado', () => {
    const html = '<p class="equidad" title="SPR">tu equidad</p><button>Ver el rango</button>';
    const once = gloss(html);
    expect(terms(once)).toEqual([['equity', 'tu equidad']]);
    expect(once).toContain('class="equidad" title="SPR"');
    expect(once).toContain('<button>Ver el rango</button>');
    expect(gloss(once)).toBe(once);
  });
});
