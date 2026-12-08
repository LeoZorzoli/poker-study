/**
 * Persistencia de la banca en localStorage, backup JSON, export CSV y migración
 * del formato del prototipo (antes de pasar al monorepo).
 *
 * Formato guardado (clave `pk_bankroll`):
 *   { v: 2, currency: "USD", entries: Entry[] }
 * El número de versión va adentro del dato para poder migrarlo sin adivinar.
 */
import {
  CURRENCIES,
  type Currency,
  type Entry,
  KINDS,
  type Kind,
  KIND_LABEL,
  type Movement,
  isPlayers,
  isRealDate,
  profitOf,
  sortEntries,
  toCents,
} from './model';

export interface BankState {
  currency: Currency;
  entries: Entry[];
}

export interface Backup {
  app: 'poker-study';
  kind: 'bankroll';
  v: 2;
  exportedAt: string;
  currency: Currency;
  entries: Entry[];
}

const KEY = 'pk_bankroll';
/** Claves del prototipo: un array de días con saldos en decimales, y la moneda como símbolo. */
const LEGACY_KEY = 'pk_bank';
const LEGACY_CUR_KEY = 'pk_cur';

export type IdFactory = () => string;
const uuid: IdFactory = () => crypto.randomUUID();

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isCurrency = (v: unknown): v is Currency => CURRENCIES.includes(v as Currency);
const num = (v: unknown, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const optNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const str = (v: unknown, max = 1000) => (typeof v === 'string' ? v.slice(0, max) : '');
const cents = (v: unknown) => Math.max(0, Math.round(num(v)));

/** Moneda del prototipo ("$", "US$", "€", "ARS") a código ISO. "$" se asume dólar. */
function legacyCurrency(v: unknown): Currency {
  if (v === '€') return 'EUR';
  if (v === 'ARS') return 'ARS';
  return 'USD';
}

/** Un registro del formato actual, o null si no se puede reconstruir. */
function parseEntry(v: unknown, newId: IdFactory): Entry | null {
  if (!isObj(v) || typeof v['date'] !== 'string' || !isRealDate(v['date'])) return null;
  const base = {
    id: typeof v['id'] === 'string' && v['id'] ? v['id'] : newId(),
    date: v['date'],
    notes: str(v['notes']),
    createdAt: num(v['createdAt']),
    updatedAt: num(v['updatedAt']),
  };
  if (v['type'] === 'deposit' || v['type'] === 'withdrawal') {
    const amount = cents(v['amount']);
    return amount ? { ...base, type: v['type'], amount } : null;
  }
  if (v['type'] !== 'session') return null;
  return {
    ...base,
    type: 'session',
    kind: KINDS.includes(v['kind'] as Kind) ? (v['kind'] as Kind) : 'otro',
    game: str(v['game'], 80),
    buyIn: cents(v['buyIn']),
    cashOut: cents(v['cashOut']),
    players: isPlayers(v['players']) ? v['players'] : null,
    hours: optNum(v['hours']),
    hands: optNum(v['hands']),
  };
}

/**
 * Días del prototipo — {id: Date.now(), date, room, start, dep, wd, end, hours, hands, notes},
 * montos en unidades — a registros: cada día pasa a ser una sesión "Otro" con el mismo
 * resultado, más sus depósitos y retiros. El saldo inicial y los descuadres entre un día
 * y el siguiente se vuelven movimientos, para que la banca termine igual que antes.
 */
function migrateLegacy(rows: unknown[], newId: IdFactory): Entry[] {
  const days = rows
    .filter(
      (r): r is Record<string, unknown> =>
        isObj(r) && typeof r['date'] === 'string' && isRealDate(r['date']),
    )
    .sort((a, b) =>
      a['date'] !== b['date']
        ? String(a['date']) < String(b['date'])
          ? -1
          : 1
        : num(a['id']) - num(b['id']),
    );
  const out: Entry[] = [];
  let order = 0;
  let balance = 0;
  const amt = (x: unknown) => Math.max(0, toCents(num(Number(x))));
  const move = (date: string, signed: number, notes: string) => {
    if (!signed) return;
    const m: Movement = {
      id: newId(),
      date,
      type: signed > 0 ? 'deposit' : 'withdrawal',
      amount: Math.abs(signed),
      notes,
      createdAt: ++order,
      updatedAt: 0,
    };
    out.push(m);
    balance += signed;
  };

  for (const d of days) {
    const date = d['date'] as string;
    const start = amt(d['start']);
    const end = amt(d['end']);
    const dep = amt(d['dep']);
    const wd = amt(d['wd']);
    move(
      date,
      start - balance,
      out.length
        ? 'Ajuste: el día no arrancó con el cierre del anterior (migrado)'
        : 'Saldo inicial (migrado)',
    );
    move(date, dep, '');
    move(date, -wd, '');
    const p = end - start - dep + wd;
    out.push({
      id: newId(),
      date,
      type: 'session',
      kind: 'otro',
      game: str(d['room'], 80),
      buyIn: Math.max(0, -p),
      cashOut: Math.max(0, p),
      players: null,
      hours: optNum(d['hours']),
      hands: optNum(d['hands']),
      notes: [str(d['notes']), '(migrado del registro diario)'].filter(Boolean).join(' '),
      createdAt: ++order,
      updatedAt: 0,
    });
    balance += p;
  }
  return out;
}

/**
 * Lee el contenido de un backup. Acepta el formato actual y el del prototipo
 * (`{version: 1, currency: "$", bank: [...]}`). Tira un Error con un mensaje para mostrar.
 */
export function parseBackup(text: string, newId: IdFactory = uuid): BankState {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
  if (!isObj(data)) throw new Error('El archivo no es un backup de Poker Study.');

  if (data['v'] === 2 && Array.isArray(data['entries'])) {
    return {
      currency: isCurrency(data['currency']) ? data['currency'] : 'USD',
      entries: sortEntries(
        data['entries'].map((e) => parseEntry(e, newId)).filter((e): e is Entry => e !== null),
      ),
    };
  }
  if (Array.isArray(data['bank'])) {
    return {
      currency: legacyCurrency(data['currency']),
      entries: migrateLegacy(data['bank'], newId),
    };
  }
  if (typeof data['v'] === 'number' && data['v'] > 2)
    throw new Error('El backup es de una versión más nueva de la app. Actualizá la página.');
  throw new Error('El archivo no es un backup de banca de Poker Study.');
}

export function toBackup(state: BankState, now = new Date()): Backup {
  return {
    app: 'poker-study',
    kind: 'bankroll',
    v: 2,
    exportedAt: now.toISOString(),
    currency: state.currency,
    entries: sortEntries(state.entries),
  };
}

export function loadBank(storage: Storage = localStorage, newId: IdFactory = uuid): BankState {
  try {
    const raw = storage.getItem(KEY);
    if (raw) return parseBackup(raw, newId);

    // Primera vez con la app nueva: si hay datos del prototipo en este navegador, se migran.
    const legacy = storage.getItem(LEGACY_KEY);
    if (legacy) {
      const cur = storage.getItem(LEGACY_CUR_KEY);
      const migrated = parseBackup(`{"bank":${legacy},"currency":${cur ?? 'null'}}`, newId);
      saveBank(migrated, storage);
      return migrated;
    }
  } catch {
    // Dato corrupto: se empieza de cero. El original queda en storage hasta el próximo guardado.
  }
  return { currency: 'USD', entries: [] };
}

export function saveBank(state: BankState, storage: Storage = localStorage): void {
  storage.setItem(KEY, JSON.stringify({ v: 2, currency: state.currency, entries: state.entries }));
}

const TYPE_LABEL = { session: 'sesión', deposit: 'depósito', withdrawal: 'retiro' } as const;

/** CSV para planillas: un registro por fila, montos en unidades con punto decimal. */
export function toCsv(entries: readonly Entry[]): string {
  // Un texto que empieza con = + - @ lo ejecuta Excel como fórmula: se le antepone un apóstrofo.
  const q = (s: string) => `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  const u = (c: number) => (c / 100).toFixed(2);
  const lines = [
    'fecha,registro,modalidad,jugadores,juego,entre_con,sali_con,resultado,monto,horas,manos,notas',
  ];
  for (const e of sortEntries(entries)) {
    const row =
      e.type === 'session'
        ? [
            e.date,
            TYPE_LABEL[e.type],
            q(KIND_LABEL[e.kind]),
            e.players ?? '',
            q(e.game),
            u(e.buyIn),
            u(e.cashOut),
            u(profitOf(e)),
            '',
            e.hours ?? '',
            e.hands ?? '',
            q(e.notes),
          ]
        : [
            e.date,
            TYPE_LABEL[e.type],
            '',
            '',
            '',
            '',
            '',
            '',
            u(e.type === 'deposit' ? e.amount : -e.amount),
            '',
            '',
            q(e.notes),
          ];
    lines.push(row.join(','));
  }
  return lines.join('\n');
}
