import { describe, expect, it } from 'vitest';
import { type Entry, type Movement, type Session, groupByDay, isSession } from './model';
import { loadBank, parseBackup, saveBank, toBackup, toCsv } from './storage';

/** Storage en memoria con la misma interfaz que localStorage. */
function memStorage(init: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

let n = 0;
const ids = () => `id-${++n}`;

const session: Session = {
  id: 'a',
  type: 'session',
  date: '2026-12-01',
  kind: 'cash',
  game: 'GG "NL10"',
  buyIn: 1000,
  cashOut: 2550,
  players: 6,
  hours: 2,
  hands: null,
  notes: '=SUM(A1)',
  createdAt: 1,
  updatedAt: 1,
};
const deposit: Entry = {
  id: 'b',
  type: 'deposit',
  date: '2026-12-01',
  amount: 5000,
  notes: '',
  createdAt: 0,
  updatedAt: 0,
};

/** Lo que guardaba el prototipo en localStorage y en su backup JSON (un registro por día, con saldos). */
const LEGACY_BANK = [
  {
    id: 1733000000003,
    date: '2026-12-03',
    room: 'GG',
    start: 140,
    dep: 0,
    wd: 0,
    end: 135,
    hours: null,
    hands: null,
    notes: '',
  },
  {
    id: 1733000000002,
    date: '2026-12-02',
    room: 'GG',
    start: 112.5,
    dep: 0,
    wd: 10,
    end: 100.1,
    hours: null,
    hands: 300,
    notes: '',
  },
  {
    id: 1733000000001,
    date: '2026-12-01',
    room: 'GG',
    start: 100,
    dep: 20,
    wd: 0,
    end: 112.5,
    hours: 1.5,
    hands: null,
    notes: 'ok',
  },
];

describe('guardar y cargar', () => {
  it('ida y vuelta', () => {
    const s = memStorage();
    saveBank({ currency: 'EUR', entries: [deposit, session] }, s);
    expect(loadBank(s, ids)).toEqual({ currency: 'EUR', entries: [deposit, session] });
  });

  it('sin datos o con datos corruptos arranca vacío', () => {
    expect(loadBank(memStorage(), ids)).toEqual({ currency: 'USD', entries: [] });
    expect(loadBank(memStorage({ pk_bankroll: '{roto' }), ids)).toEqual({
      currency: 'USD',
      entries: [],
    });
  });
});

describe('migración del prototipo', () => {
  const s = memStorage({ pk_bank: JSON.stringify(LEGACY_BANK), pk_cur: JSON.stringify('€') });
  const st = loadBank(s, ids);
  const days = groupByDay(st.entries);

  it('la banca y el resultado de cada día quedan iguales', () => {
    expect(st.currency).toBe('EUR');
    // Cierre de cada día = el "end" del prototipo; resultado = end − start − dep + wd.
    expect(days.map((d) => [d.date, d.balance, d.profit])).toEqual([
      ['2026-12-01', 11250, -750],
      ['2026-12-02', 10010, -240],
      ['2026-12-03', 13500, -500],
    ]);
  });

  it('el saldo inicial, los depósitos, los retiros y los descuadres pasan a ser movimientos', () => {
    const movs = st.entries.filter((e): e is Movement => !isSession(e));
    expect(movs.map((e) => [e.date, e.type, e.amount])).toEqual([
      ['2026-12-01', 'deposit', 10000], // saldo inicial
      ['2026-12-01', 'deposit', 2000],
      ['2026-12-02', 'withdrawal', 1000],
      ['2026-12-03', 'deposit', 3990], // arrancó con 140 pero el 02 cerró con 100,10
    ]);
    const sessions = st.entries.filter(isSession);
    expect(sessions.map((e) => [e.kind, e.game, e.hours, e.hands])).toEqual([
      ['otro', 'GG', 1.5, null],
      ['otro', 'GG', null, 300],
      ['otro', 'GG', null, null],
    ]);
  });

  it('se guarda en el formato nuevo y el dato viejo queda', () => {
    expect(s.getItem('pk_bankroll')).not.toBeNull();
    expect(s.getItem('pk_bank')).not.toBeNull();
  });
});

describe('backup', () => {
  it('el backup se vuelve a importar igual', () => {
    const b = toBackup(
      { currency: 'ARS', entries: [session, deposit] },
      new Date('2026-12-08T12:00:00Z'),
    );
    expect(b).toMatchObject({
      app: 'poker-study',
      kind: 'bankroll',
      v: 2,
      exportedAt: '2026-12-08T12:00:00.000Z',
    });
    expect(parseBackup(JSON.stringify(b), ids)).toEqual({
      currency: 'ARS',
      entries: [deposit, session],
    });
  });

  it('importa el backup del prototipo', () => {
    const st = parseBackup(
      JSON.stringify({ version: 1, currency: 'US$', bank: LEGACY_BANK, stats: {} }),
      ids,
    );
    expect(st.currency).toBe('USD');
    expect(st.entries.filter(isSession)).toHaveLength(3);
  });

  it('descarta registros inválidos y sanea montos', () => {
    const st = parseBackup(
      JSON.stringify({
        v: 2,
        currency: 'XXX',
        entries: [
          { type: 'session', date: 'ayer' },
          { type: 'deposit', date: '2026-12-01', amount: 0 },
          { type: 'raro', date: '2026-12-01' },
          {
            type: 'session',
            date: '2026-12-01',
            kind: 'bingo',
            players: 15,
            buyIn: -5,
            cashOut: 'x',
          },
        ],
      }),
      ids,
    );
    expect(st.currency).toBe('USD');
    expect(st.entries).toHaveLength(1);
    expect(st.entries[0]).toMatchObject({
      kind: 'otro',
      players: null,
      buyIn: 0,
      cashOut: 0,
      id: expect.stringMatching(/^id-/) as string,
    });
  });

  it('errores con mensaje para mostrar', () => {
    expect(() => parseBackup('no es json')).toThrow('no es un JSON válido');
    expect(() => parseBackup('{"foo":1}')).toThrow('no es un backup');
    expect(() => parseBackup('{"v":3,"entries":[]}')).toThrow('versión más nueva');
  });
});

describe('CSV', () => {
  it('una fila por registro, comillas escapadas y fórmulas neutralizadas', () => {
    const withdrawal: Entry = {
      ...deposit,
      id: 'c',
      type: 'withdrawal',
      amount: 1234,
      createdAt: 2,
    };
    const [head, dep, ses, wd] = toCsv([withdrawal, session, deposit]).split('\n');
    expect(head).toBe(
      'fecha,registro,modalidad,jugadores,juego,entre_con,sali_con,resultado,monto,horas,manos,notas',
    );
    expect(dep).toBe('2026-12-01,depósito,,,,,,,50.00,,,""');
    expect(ses).toBe(`2026-12-01,sesión,"Cash",6,"GG ""NL10""",10.00,25.50,15.50,,2,,"'=SUM(A1)"`);
    expect(wd).toBe('2026-12-01,retiro,,,,,,,-12.34,,,""');
  });
});
