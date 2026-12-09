/**
 * Cómo se ve el análisis del motor: la decisión clave de una mano en una línea, la tabla de
 * todas sus decisiones y los grupos de manos importantes. Solo arma HTML: los datos salen de
 * `analysis.ts` e `important.ts`.
 */
import { esc } from '../ui/dom';
import { gloss } from '../ui/glossary';
import type { DecisionFacts, HandAnalysis, PatternId, Verdict } from './analysis';
import type { GroupKind, HandGroup } from './important';

const STREET = ['Preflop', 'Flop', 'Turn', 'River'] as const;
const VERDICT: Readonly<Record<Verdict, string>> = {
  good: 'Bien',
  doubtful: 'Dudosa',
  mistake: 'Error',
};
export const KIND_LABEL: Readonly<Record<GroupKind, string>> = {
  mistake: 'Error',
  doubtful: 'Dudosa',
  good: 'Acierto',
  big: 'Bote grande',
};

const bb = (x: number) => `${(Math.round(x * 10) / 10).toLocaleString('es-AR')} bb`;
const pct = (x: number) => `${Math.round(x * 100)} %`;

/** "pagaste 12 bb", "apostaste 2,4 bb (38 % del bote)", "subiste a 9 bb"… */
export function actionText(d: DecisionFacts): string {
  const allIn = d.allIn ? ' all-in' : '';
  switch (d.action) {
    case 'fold':
      return 'tiraste';
    case 'check':
      return 'pasaste';
    case 'call':
      return `pagaste ${bb(d.amountBb)}${allIn}`;
    case 'bet':
      return `apostaste ${bb(d.amountBb)}${d.betPct !== null ? ` (${pct(d.betPct)} del bote)` : ''}${allIn}`;
    case 'raise':
      return `subiste a ${bb(d.toBb ?? d.amountBb)}${allIn}`;
  }
}

const verdictTag = (v: Verdict | null) =>
  v ? `<span class="an-v ${v}">${VERDICT[v]}</span>` : '<span class="muted">—</span>';

/** La decisión en una línea, con los números que la juzgan. */
export function decisionLine(d: DecisionFacts): string {
  const parts = [`<b>${STREET[d.street]}</b>`, esc(actionText(d))];
  parts.push(`bote ${bb(d.potBb)}`);
  // El precio importa al pagar o tirar ante una apuesta; al abrir o subir, no.
  if (d.potOdds !== null && (d.action === 'call' || d.action === 'fold'))
    parts.push(`el precio pedía ${pct(d.potOdds)}`);
  if (d.equity !== null) parts.push(`tu equidad ~${pct(d.equity)}`);
  if (d.street === 0 && d.expected) {
    const exp = { fold: 'tirar', call: 'pagar', raise: 'subir' }[d.expected];
    parts.push(`tu rango dice ${exp}`);
  }
  if (d.made) parts.push(esc(d.made) + (d.draws ? ` + ${esc(d.draws)}` : ''));
  return gloss(parts.join(' · '));
}

/** La decisión que da el patrón del grupo (o la más importante de la mano). */
export function keyDecision(a: HandAnalysis, pattern?: PatternId): DecisionFacts | undefined {
  if (pattern) {
    const d = a.decisions.find((x) => x.pattern === pattern);
    if (d) return d;
  }
  return (
    a.decisions.find((x) => x.verdict === 'mistake') ??
    [...a.decisions].reverse().find((x) => x.street > 0) ??
    a.decisions[0]
  );
}

/** Tabla con todas las decisiones de Hero en la mano. */
export function analysisTable(a: HandAnalysis): string {
  if (!a.decisions.length) return '<p class="muted small">Sin decisiones de Hero en esta mano.</p>';
  const villain = a.decisions.find((d) => d.villain)?.villain;
  const rows = a.decisions
    .map((d) => {
      const extra = [
        d.board.length ? `board ${esc(d.texture ?? '')}` : '',
        d.spr !== null ? `SPR ${d.spr.toFixed(1)}` : '',
        d.inPosition === null ? '' : d.inPosition ? 'en posición' : 'fuera de posición',
        d.street > 0 && d.opponents > 1 ? `${d.opponents} rivales (sin equidad: multiway)` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<tr>
        <td class="l">${STREET[d.street]}</td>
        <td class="l">${esc(actionText(d))}</td>
        <td>${bb(d.potBb)}</td>
        <td>${d.potOdds !== null ? pct(d.potOdds) : '—'}</td>
        <td>${d.equity !== null ? pct(d.equity) : '—'}</td>
        <td class="l">${d.made ? esc(d.made) : esc(d.code)}${d.draws ? ` <span class="muted">+ ${esc(d.draws)}</span>` : ''}${extra ? `<div class="muted small">${extra}</div>` : ''}</td>
        <td class="l">${verdictTag(d.verdict)}</td>
      </tr>`;
    })
    .join('');
  return gloss(`<div class="an-box">
    <h4>Análisis del motor</h4>
    ${villain ? `<p class="small">Rival de referencia: <b>${esc(villain.name)}</b>, que ${esc(villain.line)}. Su rango se va estrechando con cada acción después del flop.</p>` : ''}
    <div class="table-scroll"><table class="data-table an-table">
      <thead><tr><th class="l">Calle</th><th class="l">Vos</th><th>Bote</th><th>Precio</th><th>Tu equidad</th><th class="l">Tu mano</th><th class="l">Veredicto</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <p class="muted small">La equidad es contra el rango estimado del rival, no contra sus cartas: así se juzga la decisión y no el resultado. Con más de un rival no se calcula.</p>
  </div>`);
}

/** Cuántas manos se muestran de entrada en cada grupo. */
export const GROUP_PREVIEW = 5;

/** Un grupo: cabecera, qué junta y sus primeras manos (cada una abre su detalle). */
export function groupHtml(
  g: HandGroup,
  analyses: ReadonlyMap<string, HandAnalysis>,
  handRow: (key: string, line: string) => string,
  opened: boolean,
): string {
  const head = `<button type="button" class="an-group-head" data-group="${g.id}" aria-expanded="${opened}">
    <span class="an-kind ${g.kind}">${KIND_LABEL[g.kind]}</span>
    <span class="an-title">${esc(g.title)}</span>
    <span class="muted small">${g.keys.length} mano${g.keys.length === 1 ? '' : 's'}</span>
  </button>`;
  if (!opened) return `<div class="an-group ${g.kind}">${head}</div>`;
  const pattern = g.kind === 'big' ? undefined : (g.id as PatternId);
  const rows = g.keys
    .slice(0, GROUP_PREVIEW)
    .map((k) => {
      const a = analyses.get(k);
      const d = a && keyDecision(a, pattern);
      return handRow(k, d ? decisionLine(d) : '');
    })
    .join('');
  return `<div class="an-group ${g.kind} open">${head}
    <p class="small muted an-about">${gloss(esc(g.about))}</p>
    <div class="an-hands">${rows}</div>
    <div class="an-group-actions"><button type="button" class="btn ghost" data-replay-group="${g.id}">Repasar en la mesa (${g.keys.length})</button>${g.keys.length > GROUP_PREVIEW ? `<button type="button" class="btn ghost" data-group-all="${g.id}">Ver las ${g.keys.length} manos en el historial</button>` : ''}</div>
  </div>`;
}
