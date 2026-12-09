/**
 * La app son tres módulos que no se mezclan:
 * - `practice/`: el entrenador, su progreso y los rangos. Sus datos son tus respuestas al
 *   entrenador, nada de tus partidas reales.
 * - `coach/`: tus partidas reales (el historial importado). Sin plata: eso es de la banca.
 * - `bankroll/`: tu plata, cargada a mano.
 *
 * Pueden usar lo compartido (`engine/`, `llm/`, `ui/`, `lib/`), pero ninguno importa a otro: solo
 * `main.ts` los conecta (por ejemplo, "Practicar" desde Coach llama al entrenador por una
 * función que le pasa main).
 */
import { describe, expect, it } from 'vitest';

const SOURCES = import.meta.glob<string>('./{practice,coach,bankroll}/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const MODULES = ['practice', 'coach', 'bankroll'] as const;

/** Módulos que importa un archivo, según sus imports relativos que salen de su módulo. */
function importedModules(file: string, text: string): string[] {
  const own = file.split('/')[1] ?? '';
  const out = new Set<string>();
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const parts = [...file.split('/').slice(0, -1)];
    for (const seg of (m[1] ?? '').split('/')) {
      if (seg === '..') parts.pop();
      else if (seg !== '.') parts.push(seg);
    }
    const target = parts[1] ?? '';
    if (target !== own && (MODULES as readonly string[]).includes(target)) out.add(target);
  }
  return [...out];
}

describe('tres módulos que no se mezclan', () => {
  it('hay archivos en los tres módulos', () => {
    const files = Object.keys(SOURCES);
    for (const m of MODULES) expect(files.some((f) => f.startsWith(`./${m}/`))).toBe(true);
  });

  it.each(MODULES)('%s no importa a los otros módulos', (mod) => {
    const crossing = Object.entries(SOURCES)
      .filter(([f]) => f.startsWith(`./${mod}/`))
      .flatMap(([f, text]) => importedModules(f, text).map((t) => `${f} → ${t}`));
    expect(crossing).toEqual([]);
  });

  it('el chequeo detecta un import cruzado', () => {
    expect(importedModules('./coach/view.ts', "import { x } from '../bankroll/model';")).toEqual([
      'bankroll',
    ]);
    expect(
      importedModules('./practice/progress/view.ts', "import { x } from '../trainer/view';"),
    ).toEqual([]);
  });
});
