import { describe, expect, it } from 'vitest';
import {
  type Entry,
  type EntryInput,
  type Kind,
  type Movement,
  type Session,
  blankInput,
  breakdown,
  cumulativeProfit,
  formatDate,
  formatMonth,
  playersLabel,
  groupByDay,
  inPeriod,
  inputOf,
  localToday,
  monthsOf,
  profitOf,
  roi,
  sortEntries,
  summarize,
  validateEntry,
} from './model';

let seq = 0;
/** Sesión de prueba; montos en unidades para que los tests se lean fácil. */
function ses(date: string, buyIn: number, cashOut: number, extra: Partial<Session> = {}): Session {
  seq++;
  return {
    id: `s${seq}`,
    type: 'session',
    date,
    kind: 'cash',
    game: '',
    buyIn: buyIn * 100,
    cashOut: cashOut * 100,
    players: null,
    hours: null,
    hands: null,
    notes: '',
    createdAt: seq,
    updatedAt: seq,
    ...extra,
  };
}
function mov(date: string, type: Movement['type'], amount: number): Movement {
  seq++;
  return {
    id: `m${seq}`,
    type,
    date,
    amount: amount * 100,
    notes: '',
    createdAt: seq,
    updatedAt: seq,
  };
}

const input = (over: Partial<EntryInput> = {}): EntryInput => ({
  ...blankInput('2026-12-01'),
  game: ' GG NL10 ',
  buyIn: '10',
  cashOut: '25,5',
  ...over,
});

describe('validateEntry: sesiones', () => {
  it('resultado = salí − entré, en centavos y con coma decimal', () => {
    const r = validateEntry(input());
    expect(r.ok).toBe(true);
    if (!r.ok || r.entry.type !== 'session') return;
    expect(r.entry).toMatchObject({ kind: 'cash', buyIn: 1000, cashOut: 2550, game: 'GG NL10' });
    expect(profitOf(r.entry)).toBe(1550);
  });

  it('un torneo sin premio: salí con 0', () => {
    const r = validateEntry(input({ kind: 'torneo', buyIn: '10', cashOut: '0' }));
    expect(r.ok && r.entry.type === 'session' && profitOf(r.entry)).toBe(-1000);
  });

  it('acepta "1.234,56" y no pierde centavos con floats', () => {
    const a = validateEntry(input({ buyIn: '1.234,56', cashOut: '1234.56' }));
    expect(a.ok && a.entry.type === 'session' && profitOf(a.entry)).toBe(0);
    const b = validateEntry(input({ buyIn: '0,3', cashOut: '0,1' }));
    expect(b.ok && b.entry.type === 'session' && profitOf(b.entry)).toBe(-20);
  });

  it('marca cada campo con error', () => {
    const r = validateEntry(
      input({ date: '2026-02-30', buyIn: '', cashOut: 'abc', hours: '30', hands: '1,5' }),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(['buyIn', 'cashOut', 'date', 'hands', 'hours']);
  });

  it('jugadores en la mesa: opcional, de 2 a 10', () => {
    const ok = validateEntry(input({ players: '6' }));
    expect(ok.ok && ok.entry.type === 'session' && ok.entry.players).toBe(6);
    const none = validateEntry(input());
    expect(none.ok && none.entry.type === 'session' && none.entry.players).toBeNull();
    for (const bad of ['1', '11', '6,5', 'x']) {
      const r = validateEntry(input({ players: bad }));
      expect(!r.ok && r.errors.players).toBe('Entre 2 y 10 jugadores.');
    }
    expect([2, 6, 9, null].map(playersLabel)).toEqual(['Heads-up', '6-max', '9-max', 'Sin dato']);
  });

  it('horas y manos opcionales', () => {
    const r = validateEntry(input({ hours: '2,5', hands: '480' }));
    expect(r.ok && r.entry.type === 'session' && [r.entry.hours, r.entry.hands]).toEqual([
      2.5, 480,
    ]);
  });
});

describe('validateEntry: depósitos y retiros', () => {
  it('solo piden fecha y monto mayor a cero', () => {
    const r = validateEntry({ ...blankInput('2026-12-01', { type: 'deposit' }), amount: '50' });
    expect(r).toEqual({
      ok: true,
      entry: { type: 'deposit', date: '2026-12-01', amount: 5000, notes: '' },
    });
    const z = validateEntry({ ...blankInput('2026-12-01', { type: 'withdrawal' }), amount: '0' });
    expect(!z.ok && z.errors.amount).toBe('Tiene que ser mayor a cero.');
  });
});

describe('agrupar por día', () => {
  const entries: Entry[] = [
    mov('2026-12-01', 'deposit', 100),
    ses('2026-12-01', 10, 25), // +15
    ses('2026-12-01', 10, 0, { kind: 'torneo' }), // −10
    ses('2026-12-02', 20, 12), // −8
    mov('2026-12-02', 'withdrawal', 30),
  ];

  it('suma las sesiones del día y lleva la banca acumulada al cierre', () => {
    const days = groupByDay([...entries].reverse());
    expect(days.map((d) => [d.date, d.sessions, d.profit, d.balance])).toEqual([
      ['2026-12-01', 2, 500, 10500],
      ['2026-12-02', 1, -800, 6700],
    ]);
    expect(days[0]!.entries.map((e) => e.id)).toEqual(entries.slice(0, 3).map((e) => e.id));
    expect([days[1]!.withdrawals, days[0]!.deposits]).toEqual([3000, 10000]);
  });

  it('ordena por fecha y, en el mismo día, por orden de carga', () => {
    const a = ses('2026-12-02', 1, 1);
    const b = ses('2026-12-01', 1, 1);
    const c = ses('2026-12-02', 1, 1);
    expect(sortEntries([c, a, b]).map((e) => e.id)).toEqual([b.id, a.id, c.id]);
  });

  it('meses con datos y filtro por mes', () => {
    const days = groupByDay([...entries, ses('2026-11-30', 1, 2)]);
    expect(monthsOf(days)).toEqual(['2026-12', '2026-11']);
    expect(inPeriod(days, '2026-11')).toHaveLength(1);
    expect(inPeriod(days, 'all')).toHaveLength(3);
  });
});

describe('summarize', () => {
  it('vacío no rompe', () => {
    expect(summarize([])).toMatchObject({
      days: 0,
      sessions: 0,
      profit: 0,
      best: null,
      perHour: null,
      maxDrawdown: 0,
    });
  });

  it('indicadores por día, por modalidad y por hora', () => {
    const k = (kind: Kind) => ({ kind });
    const days = groupByDay([
      mov('2026-12-01', 'deposit', 200),
      ses('2026-12-01', 10, 60, { hours: 2, hands: 200 }), // +50
      ses('2026-12-02', 30, 0, { hours: 1, ...k('torneo') }), // −30
      ses('2026-12-03', 5, 15, k('sng')), // +10
      ses('2026-12-04', 40, 0), // −40
      mov('2026-12-04', 'withdrawal', 20), // sin sesiones ese día no cuenta como día jugado
      ses('2026-12-05', 10, 30, k('torneo')), // +20
      ses('2026-12-05', 20, 50), // +30
    ]);
    const s = summarize(days);
    expect([s.days, s.sessions, s.profit]).toEqual([5, 6, 4000]);
    expect([s.won, s.lost]).toEqual([3, 2]);
    expect([s.best!.date, s.best!.profit]).toEqual(['2026-12-01', 5000]); // empate con el 05: queda el primero
    expect(s.worst!.date).toBe('2026-12-04');
    expect([s.deposits, s.withdrawals]).toEqual([20000, 2000]);
    expect(s.perHour).toBe(Math.round(2000 / 3)); // solo sesiones con horas
    expect(s.per100).toBe(2500);
    // Acumulado por día: 50, 20, 30, −10, 40 → máximo 50, mínimo posterior −10.
    expect(s.maxDrawdown).toBe(6000);
    expect(s.byKind.torneo).toEqual({ sessions: 2, profit: -1000, buyIns: 4000 });
    expect(roi(s.byKind.torneo)).toBe(-0.25);
    expect(roi(s.byKind.otro)).toBeNull();
  });

  it('ganancia acumulada por día', () => {
    expect(
      cumulativeProfit(groupByDay([ses('2026-12-01', 10, 20), ses('2026-12-02', 10, 5)])),
    ).toEqual([1000, 500]);
  });
});

describe('desglose por modalidad y mesa', () => {
  it('agrupa por modalidad y jugadores, en orden y con "sin dato" al final', () => {
    const rows = breakdown(
      groupByDay([
        ses('2026-12-01', 10, 25, { players: 6, hours: 1 }), // +15
        ses('2026-12-01', 10, 0, { kind: 'torneo', players: 9 }), // −10
        ses('2026-12-02', 20, 12, { players: 6, hours: 2 }), // −8
        ses('2026-12-02', 10, 30, { players: 2 }), // +20
        ses('2026-12-03', 5, 5), // 0, sin dato de mesa
        mov('2026-12-03', 'deposit', 100),
      ]),
    );
    expect(rows.map((r) => [r.kind, r.players, r.sessions, r.profit])).toEqual([
      ['cash', 2, 1, 2000],
      ['cash', 6, 2, 700],
      ['cash', null, 1, 0],
      ['torneo', 9, 1, -1000],
    ]);
    expect(rows[1]).toMatchObject({ hours: 3, profitWithHours: 700, buyIns: 3000 });
  });
});

describe('formulario', () => {
  it('editar y guardar sin cambios da el mismo registro', () => {
    const s = ses('2026-12-01', 10.5, 87.35, {
      kind: 'sng',
      game: 'Spin',
      players: 3,
      hours: 1.5,
      hands: 90,
      notes: 'x',
    });
    const r = validateEntry(inputOf(s));
    const data = { ...s } as Partial<Session>;
    delete data.id;
    delete data.createdAt;
    delete data.updatedAt;
    expect(r.ok && r.entry).toEqual(data);

    const m = mov('2026-12-01', 'withdrawal', 12.34);
    const rm = validateEntry(inputOf(m));
    expect(rm.ok && rm.entry).toEqual({
      type: 'withdrawal',
      date: m.date,
      amount: 1234,
      notes: '',
    });
  });

  it('para la siguiente sesión se conservan fecha, modalidad y juego', () => {
    expect(
      blankInput('2026-12-08', { date: '2026-12-01', kind: 'torneo', players: '9', game: 'GG' }),
    ).toMatchObject({
      type: 'session',
      date: '2026-12-01',
      kind: 'torneo',
      players: '9',
      game: 'GG',
      buyIn: '',
      cashOut: '',
    });
  });
});

describe('fechas', () => {
  it('formatea en es-AR', () => {
    expect(formatDate('2026-12-08')).toBe('08/12/2026');
    expect(formatMonth('2026-03')).toBe('mar 2026');
  });

  it('localToday usa la fecha local, no la de UTC', () => {
    expect(localToday(new Date(2026, 11, 8, 23, 30))).toBe('2026-12-08');
  });
});
