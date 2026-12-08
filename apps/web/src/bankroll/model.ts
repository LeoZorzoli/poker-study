/**
 * Registro de banca: varios registros por día.
 *
 * - **Sesión**: una mesa de cash, un torneo, un Sit & Go… Se anota con cuánto
 *   entraste (buy-in, o lo que llevaste a la mesa) y con cuánto saliste.
 *   Resultado = salí − entré.
 * - **Movimiento**: depósito o retiro. Cambia la banca pero no es ganancia ni pérdida.
 *
 * Cada día suma sus registros, y la banca es depósitos − retiros + resultados.
 * Todo lo de acá es puro (sin DOM ni storage).
 *
 * Los montos son **centavos enteros**: con floats, 0.1 + 0.2 = 0.30000000000000004
 * y, después de cientos de sesiones, los totales dejan de cuadrar.
 */

/** Todo se registra en dólares: es la moneda en la que se juega en GGPoker. */
export const CURRENCY = 'USD';

export const KINDS = ['cash', 'torneo', 'sng', 'otro'] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = {
  cash: 'Cash',
  torneo: 'Torneo',
  sng: 'Sit & Go',
  otro: 'Otro',
};

interface EntryBase {
  /** UUID: estable entre dispositivos, para la sincronización del hito 4.3. */
  id: string;
  /** YYYY-MM-DD (fecha local). */
  date: string;
  notes: string;
  /** Epoch ms al crear: ordena los registros de un mismo día. */
  createdAt: number;
  /** Epoch ms de la última edición: para "gana la última escritura" al sincronizar. */
  updatedAt: number;
}

export interface Session extends EntryBase {
  type: 'session';
  kind: Kind;
  /** Sala, stake o nombre del torneo: "GG NL10", "Bounty Hunters $5,40". */
  game: string;
  /** Centavos. En torneos: buy-in más recompras. */
  buyIn: number;
  /** Centavos. En torneos: el premio (0 si no cobraste). */
  cashOut: number;
  /** Jugadores en la mesa (2 = heads-up, 6 = 6-max, 9 = full ring…). null si no se cargó. */
  players: number | null;
  hours: number | null;
  hands: number | null;
}

export interface Movement extends EntryBase {
  type: 'deposit' | 'withdrawal';
  /** Centavos, siempre positivo. */
  amount: number;
}

export type Entry = Session | Movement;
export type EntryType = Entry['type'];

export const isSession = (e: Pick<Entry, 'type'>): e is Session => e.type === 'session';

/** Lo que carga el formulario, tal como viene de los inputs (montos en unidades, no centavos). */
export interface EntryInput {
  type: EntryType;
  date: string;
  kind: Kind;
  game: string;
  buyIn: string;
  cashOut: string;
  players: string;
  amount: string;
  hours: string;
  hands: string;
  notes: string;
}
export type EntryField = Exclude<keyof EntryInput, 'type'>;

type Meta = 'id' | 'createdAt' | 'updatedAt';
/** Un registro validado, todavía sin id ni marcas de tiempo. */
export type EntryData = Omit<Session, Meta> | Omit<Movement, Meta>;

export type ValidationResult =
  { ok: true; entry: EntryData } | { ok: false; errors: Partial<Record<EntryField, string>> };

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const isPlayers = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= MIN_PLAYERS && n <= MAX_PLAYERS;

/** "Heads-up", "6-max", "9-max"… */
export function playersLabel(n: number | null): string {
  if (n === null) return 'Sin dato';
  return n === 2 ? 'Heads-up' : `${n}-max`;
}

export const toCents = (units: number) => Math.round(units * 100);
export const toUnits = (cents: number) => cents / 100;
/** Centavos a texto para un input: 11250 → "112,5" (coma decimal, sin separador de miles). */
export const unitsText = (cents: number) => String(toUnits(cents)).replace('.', ',');

/** Resultado de una sesión. */
export const profitOf = (s: Pick<Session, 'buyIn' | 'cashOut'>) => s.cashOut - s.buyIn;

/** Cuánto cambia la banca con este registro. */
export function flowOf(e: EntryData): number {
  if (e.type === 'session') return profitOf(e);
  return e.type === 'deposit' ? e.amount : -e.amount;
}

/** Acepta "12,50", "12.50" y "1.234,56": en es-AR la coma es el separador decimal. */
function parseAmount(raw: string): number | null {
  const s = raw.trim().replace(/\s/g, '');
  if (s === '') return null;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return Number.NaN;
  return Number(normalized);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Valida lo cargado en el formulario. Devuelve el registro en centavos o un error por campo. */
export function validateEntry(input: EntryInput): ValidationResult {
  const errors: Partial<Record<EntryField, string>> = {};
  if (!isRealDate(input.date)) errors.date = 'Elegí una fecha válida.';

  const money = (field: 'buyIn' | 'cashOut' | 'amount', positive = false) => {
    const v = parseAmount(input[field]);
    if (v === null) errors[field] = 'Falta el monto.';
    else if (Number.isNaN(v)) errors[field] = 'Tiene que ser un número.';
    else if (v < 0 || (positive && v === 0))
      errors[field] = positive ? 'Tiene que ser mayor a cero.' : 'No puede ser negativo.';
    else return toCents(v);
    return 0;
  };
  const notes = input.notes.trim().slice(0, 1000);

  if (input.type !== 'session') {
    const amount = money('amount', true);
    if (Object.keys(errors).length) return { ok: false, errors };
    return { ok: true, entry: { type: input.type, date: input.date, amount, notes } };
  }

  const buyIn = money('buyIn');
  const cashOut = money('cashOut');

  const hoursRaw = parseAmount(input.hours);
  let hours: number | null = null;
  if (hoursRaw !== null) {
    if (Number.isNaN(hoursRaw) || hoursRaw <= 0 || hoursRaw > 24)
      errors.hours = 'Entre 0 y 24 horas.';
    else hours = hoursRaw;
  }

  const handsRaw = parseAmount(input.hands);
  let hands: number | null = null;
  if (handsRaw !== null) {
    if (Number.isNaN(handsRaw) || handsRaw <= 0 || !Number.isInteger(handsRaw))
      errors.hands = 'Un número entero de manos.';
    else hands = handsRaw;
  }

  const playersRaw = parseAmount(input.players);
  let players: number | null = null;
  if (playersRaw !== null) {
    if (!isPlayers(playersRaw)) errors.players = `Entre ${MIN_PLAYERS} y ${MAX_PLAYERS} jugadores.`;
    else players = playersRaw;
  }

  const kind: Kind = KINDS.includes(input.kind) ? input.kind : 'otro';
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    entry: {
      type: 'session',
      date: input.date,
      kind,
      game: input.game.trim().slice(0, 80),
      buyIn,
      cashOut,
      players,
      hours,
      hands,
      notes,
    },
  };
}

/** Orden cronológico; dentro del mismo día, en el orden en que se cargaron. */
export function sortEntries<T extends Entry>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.createdAt - b.createdAt,
  );
}

export interface Day {
  date: string;
  /** En orden de carga. */
  entries: Entry[];
  sessions: number;
  /** Resultado del día: suma de las sesiones (centavos). */
  profit: number;
  deposits: number;
  withdrawals: number;
  buyIns: number;
  cashOuts: number;
  hours: number;
  hands: number;
  /** Banca al cierre del día, contando todos los registros anteriores. */
  balance: number;
}

/** Agrupa por día, en orden cronológico, con la banca acumulada al cierre de cada uno. */
export function groupByDay(entries: readonly Entry[]): Day[] {
  const days: Day[] = [];
  let balance = 0;
  for (const e of sortEntries(entries)) {
    let d = days.at(-1);
    if (!d || d.date !== e.date) {
      d = {
        date: e.date,
        entries: [],
        sessions: 0,
        profit: 0,
        deposits: 0,
        withdrawals: 0,
        buyIns: 0,
        cashOuts: 0,
        hours: 0,
        hands: 0,
        balance,
      };
      days.push(d);
    }
    d.entries.push(e);
    if (isSession(e)) {
      d.sessions++;
      d.profit += profitOf(e);
      d.buyIns += e.buyIn;
      d.cashOuts += e.cashOut;
      d.hours += e.hours ?? 0;
      d.hands += e.hands ?? 0;
    } else if (e.type === 'deposit') d.deposits += e.amount;
    else d.withdrawals += e.amount;
    balance += flowOf(e);
    d.balance = balance;
  }
  return days;
}

/** "2026-12" de cada mes con datos, del más reciente al más viejo. */
export function monthsOf(days: readonly Pick<Day, 'date'>[]): string[] {
  return [...new Set(days.map((d) => d.date.slice(0, 7)))].sort().reverse();
}

export type Period = 'all' | string;
export const inPeriod = <T extends Pick<Day, 'date'>>(days: readonly T[], period: Period) =>
  period === 'all' ? [...days] : days.filter((d) => d.date.startsWith(period));

export interface KindStats {
  sessions: number;
  profit: number;
  buyIns: number;
}

export interface Summary {
  /** Días con al menos una sesión. */
  days: number;
  sessions: number;
  profit: number;
  won: number;
  lost: number;
  best: Day | null;
  worst: Day | null;
  deposits: number;
  withdrawals: number;
  hours: number;
  hands: number;
  /** Ganancia por hora, solo con las sesiones que tienen horas cargadas. Centavos. */
  perHour: number | null;
  /** Ganancia cada 100 manos, solo con las sesiones que tienen manos cargadas. Centavos. */
  per100: number | null;
  /** Mayor caída de la ganancia acumulada desde un máximo (centavos, ≥ 0). */
  maxDrawdown: number;
  byKind: Record<Kind, KindStats>;
}

/** Indicadores de un período. `days` tiene que venir de groupByDay (en orden). */
export function summarize(days: readonly Day[]): Summary {
  const byKind = Object.fromEntries(
    KINDS.map((k) => [k, { sessions: 0, profit: 0, buyIns: 0 }]),
  ) as Record<Kind, KindStats>;
  const s: Summary = {
    days: 0,
    sessions: 0,
    profit: 0,
    won: 0,
    lost: 0,
    best: null,
    worst: null,
    deposits: 0,
    withdrawals: 0,
    hours: 0,
    hands: 0,
    perHour: null,
    per100: null,
    maxDrawdown: 0,
    byKind,
  };
  let profitWithHours = 0;
  let profitWithHands = 0;
  let peak = 0;

  for (const d of days) {
    s.deposits += d.deposits;
    s.withdrawals += d.withdrawals;
    if (!d.sessions) continue;
    s.days++;
    s.sessions += d.sessions;
    s.profit += d.profit;
    if (d.profit > 0) s.won++;
    else if (d.profit < 0) s.lost++;
    if (!s.best || d.profit > s.best.profit) s.best = d;
    if (!s.worst || d.profit < s.worst.profit) s.worst = d;
    for (const e of d.entries) {
      if (!isSession(e)) continue;
      const p = profitOf(e);
      const k = byKind[e.kind];
      k.sessions++;
      k.profit += p;
      k.buyIns += e.buyIn;
      if (e.hours) {
        s.hours += e.hours;
        profitWithHours += p;
      }
      if (e.hands) {
        s.hands += e.hands;
        profitWithHands += p;
      }
    }
    peak = Math.max(peak, s.profit);
    s.maxDrawdown = Math.max(s.maxDrawdown, peak - s.profit);
  }
  s.perHour = s.hours ? Math.round(profitWithHours / s.hours) : null;
  s.per100 = s.hands ? Math.round((profitWithHands / s.hands) * 100) : null;
  return s;
}

export interface BreakdownRow {
  kind: Kind;
  players: number | null;
  sessions: number;
  profit: number;
  buyIns: number;
  /** Horas cargadas en estas sesiones y el resultado de esas sesiones, para la ganancia por hora. */
  hours: number;
  profitWithHours: number;
}

/**
 * Resultado por modalidad y tamaño de mesa (cash 6-max, torneos 9-max…),
 * en el orden de KINDS y de menos a más jugadores; "sin dato" al final.
 */
export function breakdown(days: readonly Day[]): BreakdownRow[] {
  const rows = new Map<string, BreakdownRow>();
  for (const d of days)
    for (const e of d.entries) {
      if (!isSession(e)) continue;
      const key = `${e.kind}:${e.players ?? '-'}`;
      let r = rows.get(key);
      if (!r) {
        r = {
          kind: e.kind,
          players: e.players,
          sessions: 0,
          profit: 0,
          buyIns: 0,
          hours: 0,
          profitWithHours: 0,
        };
        rows.set(key, r);
      }
      const p = profitOf(e);
      r.sessions++;
      r.profit += p;
      r.buyIns += e.buyIn;
      if (e.hours) {
        r.hours += e.hours;
        r.profitWithHours += p;
      }
    }
  return [...rows.values()].sort(
    (a, b) =>
      KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.players ?? 99) - (b.players ?? 99),
  );
}

/** ROI (resultado / buy-ins), para torneos y Sit & Go. null si no hubo buy-ins. */
export function roi(k: Pick<KindStats, 'profit' | 'buyIns'>): number | null {
  return k.buyIns ? k.profit / k.buyIns : null;
}

/** Ganancia acumulada al cierre de cada día (centavos). */
export function cumulativeProfit(days: readonly Day[]): number[] {
  let acc = 0;
  return days.map((d) => (acc += d.profit));
}

/**
 * Valores para precargar el formulario. Después de guardar una sesión se mantienen
 * la fecha, el tipo y el juego, para cargar rápido varias sesiones del mismo día.
 */
export function blankInput(today: string, keep?: Partial<EntryInput>): EntryInput {
  return {
    type: keep?.type ?? 'session',
    date: keep?.date ?? today,
    kind: keep?.kind ?? 'cash',
    game: keep?.game ?? '',
    buyIn: '',
    cashOut: '',
    players: keep?.players ?? '',
    amount: '',
    hours: '',
    hands: '',
    notes: '',
  };
}

export function inputOf(e: Entry): EntryInput {
  const base = { ...blankInput(e.date, { type: e.type }), notes: e.notes };
  if (!isSession(e)) return { ...base, amount: unitsText(e.amount) };
  const opt = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));
  return {
    ...base,
    kind: e.kind,
    game: e.game,
    buyIn: unitsText(e.buyIn),
    cashOut: unitsText(e.cashOut),
    players: e.players === null ? '' : String(e.players),
    hours: opt(e.hours),
    hands: opt(e.hands),
  };
}

/** Fecha local de hoy en YYYY-MM-DD (toISOString daría la de UTC). */
export function localToday(now = new Date()): string {
  const d = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 10);
}

const MONTHS_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

export const formatDate = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
export const formatMonth = (m: string) =>
  `${MONTHS_ES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
