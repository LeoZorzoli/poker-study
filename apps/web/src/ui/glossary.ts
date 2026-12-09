/**
 * Glosario: las palabras de póker que aparecen en los análisis y diagnósticos, con una
 * explicación corta. `gloss(html)` las marca en negrita con una burbuja (`data-tip`, ver
 * `ui/tips.ts`) la primera vez que aparece cada una.
 *
 * Solo toca el texto, nunca las etiquetas ni lo que va dentro de botones, enlaces o códigos,
 * y se puede aplicar dos veces sin marcar de nuevo lo ya marcado.
 */
import { esc } from './dom';

interface Term {
  id: string;
  /** Sin banderas: se combinan todas en una sola expresión, sin distinguir mayúsculas. */
  re: string;
  tip: string;
}

/** Las más largas primero: "proyecto de color" antes que "proyecto". */
export const GLOSSARY: readonly Term[] = [
  {
    id: 'gutshot',
    re: 'gutshots?',
    tip: 'Proyecto de escalera interno: te falta una carta del medio. Con 9-8 en un board 7-5-2 solo te sirve un 6: 4 cartas, ~9 % por calle.',
  },
  {
    id: 'oesd',
    re: 'escaleras? abiertas?',
    tip: 'Proyecto de escalera abierto: tenés cuatro seguidas y te sirve una carta de cualquiera de las dos puntas. Con 9-8 en 7-6-2, un 10 o un 5: 8 cartas, ~17 % por calle.',
  },
  {
    id: 'flush-draw',
    re: 'proyectos? de color',
    tip: 'Cuatro cartas del mismo palo esperando la quinta: 9 cartas te dan color, ~19 % por calle. En la textura del board quiere decir que hay dos del mismo palo y alguien puede estar en ese proyecto.',
  },
  {
    id: 'straight-draw',
    re: 'proyectos? de escalera',
    tip: 'Te falta una carta para la escalera. En la textura del board quiere decir que hay cartas cercanas (9-7, Q-J) y alguien puede estar esperando la escalera.',
  },
  {
    id: 'draw',
    re: 'proyectos?',
    tip: 'Una mano que todavía no está hecha pero puede completarse con las cartas que faltan: color, escalera abierta o gutshot.',
  },
  {
    id: 'semi-bluff',
    re: 'semi-farol\\w*',
    tip: 'Apostar con un proyecto: si el rival se retira ganás ya, y si paga todavía podés ligar.',
  },
  {
    id: 'bluff',
    re: 'farol\\w*',
    tip: 'Apostar con una mano que pierde si te pagan, para que el rival se retire. Tiene sentido si la historia que contás es creíble y el rival puede retirarse.',
  },
  {
    id: 'value',
    re: 'por valor',
    tip: 'Apostar o subir para que te pague una mano peor que la tuya.',
  },
  {
    id: 'equity',
    re: '(?:tu )?equidad',
    tip: 'Qué parte del bote ganás en promedio si se ven todas las cartas. Acá se calcula contra el rango estimado del rival, no contra sus cartas reales: así se juzga la decisión y no el resultado.',
  },
  {
    id: 'pot-odds',
    re: 'el precio|pot odds',
    tip: 'Lo que pagás sobre el bote que te llevás. Si pagás 10 para ganar un bote de 40 (con lo tuyo), necesitás ganar el 25 % de las veces. Si tu equidad es mayor, pagar gana a la larga.',
  },
  {
    id: 'spr',
    re: 'SPR',
    tip: 'Stack-to-pot ratio: lo que te queda detrás dividido el bote. Con SPR bajo (menos de 2 o 3) ya estás casi comprometido; con SPR alto queda espacio para jugar.',
  },
  {
    id: 'ip',
    re: 'en posición',
    tip: 'Actuás después que el rival en cada calle: ves qué hace antes de decidir. Es una ventaja.',
  },
  {
    id: 'oop',
    re: 'fuera de posición',
    tip: 'Actuás antes que el rival en cada calle: decidís sin saber qué va a hacer.',
  },
  {
    id: 'multiway',
    re: 'multiway',
    tip: 'Bote con más de un rival. La equidad contra varios rangos no se calcula: el análisis solo mira el precio.',
  },
  {
    id: 'range',
    re: 'rangos?',
    tip: 'El conjunto de manos que alguien juega en una situación. El del rival se estima por cómo jugó antes del flop; el tuyo es el que deberías jugar desde esa posición.',
  },
  {
    id: 'limp',
    re: 'limp\\w*|pagando la ciega',
    tip: 'Limp: entrar antes del flop pagando solo la ciega grande en vez de subir. Suele ser débil: no podés ganar el bote ahí y dejás entrar a todos.',
  },
  {
    id: '3bet',
    re: '3-?bet|resub\\w*',
    tip: '3-bet: resubir una apertura antes del flop. La ciega grande es la primera apuesta, la apertura la segunda y la resubida la tercera.',
  },
  {
    id: '4bet',
    re: '4-?bet',
    tip: '4-bet: volver a subir después de un 3-bet.',
  },
  {
    id: 'all-in',
    re: 'all-in',
    tip: 'Apostar todo lo que te queda.',
  },
  {
    id: 'dry',
    re: 'seco',
    tip: 'Board seco: sin color ni escalera posibles y con pocos proyectos. Pocas manos fuertes le pegan.',
  },
  {
    id: 'paired',
    re: 'pareado',
    tip: 'Board pareado: dos cartas del mismo valor. Es más difícil que alguien tenga trío, y full y póker se vuelven posibles.',
  },
  {
    id: 'high-card',
    re: 'carta alta',
    tip: 'No ligaste nada, ni siquiera una pareja: gana la carta más alta.',
  },
  {
    id: 'run-twice',
    re: 'se corrió dos veces',
    tip: 'Con todos all-in, el resto del board se reparte dos veces y cada corrida se lleva la mitad del bote.',
  },
];

const TIP = new Map(GLOSSARY.map((t) => [t.id, t.tip]));
const ANY = new RegExp(
  `(?<![\\p{L}\\d-])(?:${GLOSSARY.map((t) => `(${t.re})`).join('|')})(?![\\p{L}\\d-])`,
  'giu',
);
/** Dentro de estas etiquetas no se marca nada. */
const SKIP = /^<(button|a|code|select|option|summary|textarea|h2)\b/i;
const SKIP_END = /^<\/(button|a|code|select|option|summary|textarea|h2)>/i;
const TERM_OPEN = /^<b class="term"[^>]*data-term="([\w-]+)"/;

/** La negrita con su burbuja. */
export const termHtml = (id: string, text: string): string =>
  `<b class="term" tabindex="0" data-term="${id}" data-tip="${esc(TIP.get(id) ?? '')}">${text}</b>`;

/** Marca la primera aparición de cada término del glosario en un pedazo de HTML. */
export function gloss(html: string): string {
  const used = new Set<string>();
  for (const m of html.matchAll(/data-term="([\w-]+)"/g)) used.add(m[1]!);
  let skip = 0;
  let inTerm = false;
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith('<')) {
        if (TERM_OPEN.test(part)) inTerm = true;
        else if (inTerm && part === '</b>') inTerm = false;
        else if (SKIP.test(part)) skip++;
        else if (SKIP_END.test(part)) skip = Math.max(0, skip - 1);
        return part;
      }
      if (skip || inTerm || !part.trim()) return part;
      return part.replace(ANY, (text, ...groups: unknown[]) => {
        const i = groups.findIndex((g, k) => k < GLOSSARY.length && g !== undefined);
        const id = GLOSSARY[i]?.id;
        if (!id || used.has(id)) return text;
        used.add(id);
        return termHtml(id, text);
      });
    })
    .join('');
}
