/**
 * Manos importantes: las decisiones del análisis agrupadas por patrón (errores, dudosas y
 * aciertos), más los botes grandes. Una mano puede estar en más de un grupo. Dentro de cada
 * grupo van primero los botes más grandes: es donde más pesa la decisión.
 */
import type { HandAnalysis, PatternId } from './analysis';

export type GroupKind = 'mistake' | 'doubtful' | 'good' | 'big';
export type GroupId = PatternId | 'big-lost' | 'big-won';

export interface HandGroup {
  id: GroupId;
  kind: GroupKind;
  title: string;
  /** Qué junta el grupo, en una línea. */
  about: string;
  /** Claves de las manos (`sala:id`), de bote más grande a más chico. */
  keys: string[];
}

/** Desde cuántas bb un bote es grande. */
export const BIG_POT_BB = 50;

const INFO: Readonly<Record<GroupId, { kind: GroupKind; title: string; about: string }>> = {
  'call-no-odds': {
    kind: 'mistake',
    title: 'Pagaste sin el precio',
    about: 'Tu equidad contra el rango estimado del rival no llegaba a lo que pedían las pot odds.',
  },
  'fold-with-odds': {
    kind: 'mistake',
    title: 'Tiraste con el precio a favor',
    about: 'Tu equidad superaba con margen lo que pedían las pot odds.',
  },
  'raise-light': {
    kind: 'mistake',
    title: 'Subiste sin mano ni proyecto',
    about: 'Subiste una apuesta con menos de 40 % de equidad contra su rango y sin proyecto.',
  },
  'pf-loose': {
    kind: 'mistake',
    title: 'Entraste con manos fuera de rango',
    about:
      'Antes del flop, jugaste una mano que tu rango tira (abrir, pagar, resubir o seguir ante un 3-bet).',
  },
  'pf-limp': {
    kind: 'mistake',
    title: 'Entraste pagando la ciega',
    about: 'Fuiste el primero en entrar y pagaste la ciega en vez de subir o tirar.',
  },
  'pf-tight': {
    kind: 'mistake',
    title: 'Tiraste manos de tu rango',
    about: 'Antes del flop, tiraste una mano que tu rango juega.',
  },
  'pf-flat': {
    kind: 'mistake',
    title: 'Pagaste manos para resubir',
    about: 'Ante una apertura, pagaste con una mano de tu rango de 3-bet.',
  },
  'bet-weak': {
    kind: 'doubtful',
    title: 'Apostaste con poca equidad',
    about:
      'Apostaste con menos de 35 % contra su rango y sin proyecto: un farol, que tiene que tener sentido.',
  },
  'check-strong': {
    kind: 'doubtful',
    title: 'Pasaste con manos para apostar',
    about: 'Pasaste con más de 70 % de equidad contra su rango, mano a mano.',
  },
  'value-bet': {
    kind: 'good',
    title: 'Apostaste por valor',
    about: 'Apostaste yendo adelante de su rango (60 % o más).',
  },
  'value-raise': {
    kind: 'good',
    title: 'Subiste por valor',
    about: 'Subiste una apuesta con 65 % o más de equidad contra su rango.',
  },
  'semi-bluff': {
    kind: 'good',
    title: 'Semi-faroleaste con proyecto',
    about: 'Apostaste con un proyecto fuerte (color o escalera abierta) antes del river.',
  },
  'good-call': {
    kind: 'good',
    title: 'Pagaste con el precio',
    about: 'Tu equidad superaba lo que pedían las pot odds.',
  },
  'good-fold': {
    kind: 'good',
    title: 'Tiraste bien ante una apuesta',
    about: 'Tiraste ante una apuesta de un tercio del bote o más, sin el precio para seguir.',
  },
  'pf-3bet': {
    kind: 'good',
    title: 'Resubiste lo que tu rango resube',
    about: 'Ante una apertura, resubiste con una mano de tu rango de 3-bet.',
  },
  'big-lost': {
    kind: 'big',
    title: 'Botes grandes perdidos',
    about: `Botes de ${BIG_POT_BB} bb o más que perdiste: revisá cada decisión, más allá del resultado.`,
  },
  'big-won': {
    kind: 'big',
    title: 'Botes grandes ganados',
    about: `Botes de ${BIG_POT_BB} bb o más que ganaste: ¿cobraste todo lo que podías?`,
  },
};

const KIND_ORDER: readonly GroupKind[] = ['mistake', 'doubtful', 'good', 'big'];

export function groupHands(analyses: readonly HandAnalysis[]): HandGroup[] {
  const byKey = new Map(analyses.map((a) => [a.key, a]));
  const members = new Map<GroupId, Set<string>>();
  const add = (id: GroupId, key: string) => {
    let s = members.get(id);
    if (!s) members.set(id, (s = new Set()));
    s.add(key);
  };
  for (const a of analyses) {
    for (const d of a.decisions) if (d.pattern) add(d.pattern, a.key);
    if (a.voluntary && a.potBb >= BIG_POT_BB) add(a.resultBb < 0 ? 'big-lost' : 'big-won', a.key);
  }
  const pot = (k: string) => byKey.get(k)?.potBb ?? 0;
  return [...members.entries()]
    .map(([id, keys]) => ({
      id,
      ...INFO[id],
      keys: [...keys].sort((x, y) => pot(y) - pot(x)),
    }))
    .sort(
      (x, y) =>
        KIND_ORDER.indexOf(x.kind) - KIND_ORDER.indexOf(y.kind) ||
        (x.kind === 'big' ? 0 : y.keys.length - x.keys.length),
    );
}
