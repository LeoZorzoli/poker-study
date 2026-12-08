/**
 * Pestaña Banca: formulario de registros (sesiones, depósitos y retiros),
 * indicadores del período, gráficos por día, historial agrupado por día y backup.
 */
import { formatMoney, formatSignedMoney } from '../lib/money';
import { byId, esc } from '../ui/dom';
import { type Point, drawBars, drawLine } from './chart';
import {
  CURRENCIES,
  type Currency,
  type Day,
  type Entry,
  type EntryField,
  type EntryInput,
  type EntryType,
  KINDS,
  KIND_LABEL,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type Kind,
  type Period,
  blankInput,
  cumulativeProfit,
  flowOf,
  formatDate,
  formatMonth,
  groupByDay,
  inPeriod,
  inputOf,
  isSession,
  localToday,
  monthsOf,
  profitOf,
  playersLabel,
  roi,
  breakdown,
  summarize,
  validateEntry,
} from './model';
import { type BankState, loadBank, parseBackup, saveBank, toBackup, toCsv } from './storage';

type For = 'all' | 'session' | 'movement';
interface FieldDef {
  id: EntryField;
  label: string;
  for: For;
  placeholder?: string;
  full?: boolean;
  /** Obligatorio: se marca con un asterisco. */
  required?: boolean;
}
const FIELDS: FieldDef[] = [
  { id: 'date', label: 'Fecha', for: 'all', required: true },
  { id: 'kind', label: 'Modalidad', for: 'session', required: true },
  { id: 'players', label: 'Jugadores en la mesa', for: 'session' },
  {
    id: 'game',
    label: 'Sala / juego',
    for: 'session',
    placeholder: 'GG NL10, Bounty $5…',
  },
  { id: 'buyIn', label: 'Entré con', for: 'session', placeholder: '0,00', required: true },
  { id: 'cashOut', label: 'Salí con', for: 'session', placeholder: '0,00', required: true },
  {
    id: 'amount',
    label: 'Monto',
    for: 'movement',
    placeholder: '0,00',
    full: true,
    required: true,
  },
  { id: 'hours', label: 'Horas jugadas', for: 'session', placeholder: 'Ej: 1,5' },
  { id: 'hands', label: 'Manos jugadas', for: 'session', placeholder: 'Ej: 300' },
  {
    id: 'notes',
    label: 'Notas',
    for: 'all',
    placeholder: 'Cómo jugué, tilt, spots a revisar…',
    full: true,
  },
];

/** Etiquetas de los montos según la modalidad: en torneos se habla de buy-in y premio. */
const MONEY_LABELS: Record<Kind, [string, string]> = {
  cash: ['Entré con', 'Salí con'],
  torneo: ['Buy-in (con recompras)', 'Premio'],
  sng: ['Buy-in', 'Premio'],
  otro: ['Entré con', 'Salí con'],
};

/** De heads-up a 10 jugadores. */
const PLAYER_OPTIONS = Array.from(
  { length: MAX_PLAYERS - MIN_PLAYERS + 1 },
  (_, i) => MIN_PLAYERS + i,
);

function fieldHtml(f: FieldDef): string {
  const attrs = `id="bk-${f.id}" name="${f.id}"${f.required ? ' aria-required="true"' : ''}`;
  let control: string;
  if (f.id === 'players')
    control = `<select ${attrs}><option value="">—</option>${PLAYER_OPTIONS.map((n) => `<option value="${n}">${playersLabel(n)}${n === 9 ? ' (full ring)' : ''}</option>`).join('')}</select>`;
  else if (f.id === 'kind')
    control = `<select ${attrs}>${KINDS.map((k) => `<option value="${k}">${KIND_LABEL[k]}</option>`).join('')}</select>`;
  else if (f.id === 'notes')
    control = `<textarea ${attrs} rows="2" maxlength="1000" placeholder="${esc(f.placeholder)}"></textarea>`;
  else {
    const type = f.id === 'date' ? 'date' : 'text';
    const mode =
      f.id === 'hands'
        ? ' inputmode="numeric"'
        : f.id === 'game' || f.id === 'date'
          ? ''
          : ' inputmode="decimal"';
    const max = f.id === 'game' ? ' maxlength="80"' : '';
    control = `<input ${attrs} type="${type}"${mode}${max} placeholder="${esc(f.placeholder ?? '')}">`;
  }
  return `<label class="${f.full ? 'full' : ''}" data-for="${f.for}"><span><span id="bk-label-${f.id}">${f.label}</span>${f.required ? '<span class="req" aria-hidden="true"> *</span>' : ''}</span> ${control}<span class="field-err" id="bk-err-${f.id}"></span></label>`;
}

const TEMPLATE = `
  <div class="bk-grid">
    <form class="card-box bk-form" id="bk-form" autocomplete="off" novalidate>
      <h3 id="bk-form-title" class="full">Nuevo registro</h3>
      <div class="seg full bk-type" id="bk-type" role="group" aria-label="Tipo de registro">
        <button type="button" data-v="session" class="active">Sesión</button><button type="button" data-v="deposit">Depósito</button><button type="button" data-v="withdrawal">Retiro</button>
      </div>
      ${FIELDS.map(fieldHtml).join('')}
      <div class="bk-result full" id="bk-result" aria-live="polite"></div>
      <div class="full row">
        <button type="submit" class="btn primary" id="bk-save">Guardar</button>
        <button type="button" class="btn ghost hidden" id="bk-cancel">Cancelar edición</button>
      </div>
      <p class="muted small full">Cada mesa, torneo o Sit &amp; Go es una sesión: resultado = salí con − entré con. Podés cargar varias por día; el día suma todas. Depósitos y retiros cambian la banca pero no son ganancia ni pérdida.</p>
    </form>
    <div>
      <div class="filters">
        <label>Período <select id="bk-period"></select></label>
        <label>Moneda <select id="bk-currency">${CURRENCIES.map((c) => `<option>${c}</option>`).join('')}</select></label>
        <button class="btn ghost" id="bk-csv" type="button">Exportar CSV</button>
        <button class="btn ghost" id="bk-json" type="button">Backup JSON</button>
        <label class="btn ghost file-btn">Importar backup <input type="file" id="bk-import" accept=".json,application/json"></label>
      </div>
      <div class="bk-notice hidden" id="bk-notice" role="status"></div>
      <div class="kpis" id="bk-kpis"></div>
      <div class="card-box hidden" id="bk-breakdown-box">
        <h3>Por modalidad y mesa</h3>
        <div class="table-scroll"><table class="bk-table breakdown" id="bk-breakdown"></table></div>
      </div>
      <div class="card-box chart-box">
        <h3>Resultado por día</h3>
        <div class="chart" id="bk-chart-days"></div>
      </div>
      <div class="card-box chart-box">
        <div class="chart-head">
          <h3 id="bk-line-title"></h3>
          <div class="seg" id="bk-line" role="group" aria-label="Qué muestra la línea">
            <button type="button" data-v="balance" class="active">Banca</button><button type="button" data-v="profit">Ganancia acumulada</button>
          </div>
        </div>
        <div class="chart" id="bk-chart-line"></div>
      </div>
      <div class="card-box">
        <h3>Historial por día</h3>
        <div class="table-scroll"><table class="bk-table" id="bk-table"></table></div>
      </div>
    </div>
  </div>`;

function download(name: string, text: string, type: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const kpi = (k: string, v: string, s = '', cls = '') =>
  `<div class="kpi"><div class="k">${k}</div><div class="v ${cls}">${v}</div><div class="s">${s}</div></div>`;
const signCls = (cents: number) => (cents > 0 ? 'pos-num' : cents < 0 ? 'neg-num' : '');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const pct = (x: number) =>
  `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%`;

export function mountBankroll(root: HTMLElement, storage: Storage = localStorage): void {
  root.innerHTML = TEMPLATE;
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => byId<T>(id, root);
  const form = $<HTMLFormElement>('bk-form');
  const input = (f: EntryField) =>
    $<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(`bk-${f}`);

  let state: BankState = loadBank(storage);
  let type: EntryType = 'session';
  let editing: string | null = null;
  let confirmDelete: string | null = null;
  let pendingImport: BankState | null = null;
  let period: Period = 'all';
  let line: 'balance' | 'profit' = 'balance';
  /** Días desplegados en el historial. Arranca con el más reciente. */
  const open = new Set<string>();
  let openedLatest = false;

  const money = (cents: number) => formatMoney(cents / 100, state.currency);
  const signed = (cents: number) => formatSignedMoney(cents / 100, state.currency);
  const persist = () => saveBank(state, storage);

  // ---------- formulario ----------
  const readForm = (): EntryInput =>
    ({ type, ...Object.fromEntries(FIELDS.map((f) => [f.id, input(f.id).value])) }) as EntryInput;

  function setType(t: EntryType): void {
    type = t;
    for (const b of $('bk-type').querySelectorAll<HTMLButtonElement>('button'))
      b.classList.toggle('active', b.dataset['v'] === t);
    const group = t === 'session' ? 'session' : 'movement';
    for (const l of form.querySelectorAll<HTMLElement>('label[data-for]'))
      l.classList.toggle('hidden', l.dataset['for'] !== 'all' && l.dataset['for'] !== group);
    if (t !== 'session')
      $('bk-label-amount').textContent = t === 'deposit' ? 'Depositaste' : 'Retiraste';
    syncLabels();
  }
  function syncLabels(): void {
    const [a, b] = MONEY_LABELS[input('kind').value as Kind] ?? MONEY_LABELS.cash;
    $('bk-label-buyIn').textContent = a;
    $('bk-label-cashOut').textContent = b;
  }
  function fillForm(v: EntryInput): void {
    for (const f of FIELDS) input(f.id).value = v[f.id];
    setType(v.type);
  }
  function showErrors(errors: Partial<Record<EntryField, string>>): void {
    for (const f of FIELDS) {
      const msg = errors[f.id] ?? '';
      $(`bk-err-${f.id}`).textContent = msg;
      input(f.id).toggleAttribute('aria-invalid', Boolean(msg));
    }
  }

  function preview(): void {
    const r = validateEntry(readForm());
    const out = $('bk-result');
    if (type !== 'session') {
      const bank = groupByDay(state.entries).at(-1)?.balance ?? 0;
      out.innerHTML = r.ok
        ? `Banca después: <span>${esc(money(bank + flowOf(r.entry)))}</span>`
        : 'Banca después: —';
      return;
    }
    if (!r.ok || r.entry.type !== 'session') {
      out.textContent = 'Resultado de la sesión: —';
      return;
    }
    const p = profitOf(r.entry);
    out.innerHTML = `Resultado de la sesión: <span class="${signCls(p)}">${esc(signed(p))}</span>`;
  }

  /** Formulario vacío. `keep` conserva fecha, modalidad y juego para cargar otra sesión del mismo día. */
  function resetForm(keep?: Partial<EntryInput>): void {
    editing = null;
    $('bk-form-title').textContent = 'Nuevo registro';
    $('bk-save').textContent = 'Guardar';
    $('bk-cancel').classList.add('hidden');
    fillForm(blankInput(localToday(), keep));
    showErrors({});
    preview();
  }

  function edit(id: string): void {
    const e = state.entries.find((x) => x.id === id);
    if (!e) return;
    editing = id;
    const what = isSession(e) ? 'sesión' : e.type === 'deposit' ? 'depósito' : 'retiro';
    $('bk-form-title').textContent = `Editar ${what} del ${formatDate(e.date)}`;
    $('bk-save').textContent = 'Guardar cambios';
    $('bk-cancel').classList.remove('hidden');
    fillForm(inputOf(e));
    showErrors({});
    preview();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  for (const b of $('bk-type').querySelectorAll<HTMLButtonElement>('button'))
    b.addEventListener('click', () => {
      setType(b.dataset['v'] as EntryType);
      showErrors({});
      preview();
    });
  input('kind').addEventListener('change', syncLabels);
  form.addEventListener('input', (e) => {
    // Al corregir un campo se borra su error; los demás quedan hasta el próximo Guardar.
    const t = e.target as HTMLInputElement;
    const err = root.querySelector(`#bk-err-${t.name}`);
    if (err) err.textContent = '';
    t.removeAttribute('aria-invalid');
    preview();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = readForm();
    const r = validateEntry(v);
    if (!r.ok) {
      showErrors(r.errors);
      const first = FIELDS.find((f) => r.errors[f.id]);
      if (first) input(first.id).focus();
      return;
    }
    const now = Date.now();
    const what =
      r.entry.type === 'session'
        ? 'la sesión'
        : r.entry.type === 'deposit'
          ? 'el depósito'
          : 'el retiro';
    if (editing) {
      const id = editing;
      state.entries = state.entries.map((x) =>
        x.id === id ? ({ ...r.entry, id, createdAt: x.createdAt, updatedAt: now } as Entry) : x,
      );
      notice(`Guardaste los cambios en ${what} del ${formatDate(r.entry.date)}.`);
    } else {
      state.entries.push({
        ...r.entry,
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      } as Entry);
      notice(
        r.entry.type === 'session'
          ? `Registraste ${what} del ${formatDate(r.entry.date)}: ${signed(profitOf(r.entry))}.`
          : `Registraste ${what} del ${formatDate(r.entry.date)}: ${money(r.entry.amount)}.`,
      );
    }
    open.add(r.entry.date);
    persist();
    resetForm(
      r.entry.type === 'session'
        ? { type: 'session', date: v.date, kind: v.kind, players: v.players, game: v.game }
        : { date: v.date },
    );
    render();
    input(r.entry.type === 'session' ? 'buyIn' : 'amount').focus({ preventScroll: true });
  });
  $('bk-cancel').addEventListener('click', () => resetForm());

  // ---------- avisos (en vez de alert/confirm) ----------
  function notice(text: string, kind: 'ok' | 'error' | 'ask' = 'ok', html = false): void {
    const n = $('bk-notice');
    n.className = `bk-notice ${kind}`;
    n.innerHTML = html ? text : esc(text);
  }
  const clearNotice = () => $('bk-notice').classList.add('hidden');

  // ---------- filtros ----------
  const periodSel = $<HTMLSelectElement>('bk-period');
  periodSel.addEventListener('change', () => {
    period = periodSel.value;
    render();
  });
  const cur = $<HTMLSelectElement>('bk-currency');
  cur.addEventListener('change', () => {
    state.currency = cur.value as Currency;
    persist();
    render();
    preview();
  });
  for (const b of $('bk-line').querySelectorAll<HTMLButtonElement>('button')) {
    b.addEventListener('click', () => {
      line = b.dataset['v'] as typeof line;
      for (const x of $('bk-line').querySelectorAll('button'))
        x.classList.toggle('active', x === b);
      drawCharts();
    });
  }

  // ---------- export / import ----------
  $('bk-csv').addEventListener('click', () => {
    // BOM para que Excel abra el UTF-8 con tildes bien.
    download(
      `banca-${localToday()}.csv`,
      String.fromCharCode(0xfeff) + toCsv(state.entries),
      'text/csv',
    );
  });
  $('bk-json').addEventListener('click', () => {
    download(
      `poker-study-banca-${localToday()}.json`,
      JSON.stringify(toBackup(state), null, 1),
      'application/json',
    );
  });
  const file = $<HTMLInputElement>('bk-import');
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    f.text()
      .then((text) => {
        pendingImport = parseBackup(text);
        const n = pendingImport.entries.length;
        notice(
          `El backup tiene <b>${plural(n, 'registro', 'registros')}</b> en ${esc(pendingImport.currency)}. ` +
            `Importarlo <b>reemplaza</b> tus ${plural(state.entries.length, 'registro actual', 'registros actuales')}. ` +
            `<button type="button" class="btn danger" data-import="yes">Reemplazar</button> ` +
            `<button type="button" class="btn ghost" data-import="no">Cancelar</button>`,
          'ask',
          true,
        );
      })
      .catch((err: unknown) => {
        pendingImport = null;
        notice(`No se pudo importar: ${err instanceof Error ? err.message : String(err)}`, 'error');
      });
  });
  $('bk-notice').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-import]');
    if (!b) return;
    if (b.dataset['import'] === 'yes' && pendingImport) {
      state = pendingImport;
      persist();
      period = 'all';
      open.clear();
      openedLatest = false;
      resetForm();
      render();
      notice(`Importaste ${plural(state.entries.length, 'registro', 'registros')}.`);
    } else clearNotice();
    pendingImport = null;
  });

  // ---------- historial ----------
  $('bk-table').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]');
    if (!b) return;
    const id = b.dataset['id']!;
    switch (b.dataset['act']) {
      case 'toggle':
        if (open.has(id)) open.delete(id);
        else open.add(id);
        break;
      case 'add':
        resetForm({ date: id });
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
        input('buyIn').focus({ preventScroll: true });
        return;
      case 'edit':
        edit(id);
        break;
      case 'del':
        confirmDelete = id;
        break;
      case 'cancel':
        confirmDelete = null;
        break;
      case 'confirm': {
        const x = state.entries.find((y) => y.id === id);
        state.entries = state.entries.filter((y) => y.id !== id);
        confirmDelete = null;
        if (editing === id) resetForm();
        persist();
        if (x) notice(`Borraste un registro del ${formatDate(x.date)}.`);
        break;
      }
    }
    render();
  });

  // ---------- render ----------
  let days: Day[] = [];

  function renderPeriods(all: readonly Day[]): void {
    const months = monthsOf(all);
    if (period !== 'all' && !months.includes(period)) period = 'all';
    periodSel.innerHTML =
      `<option value="all">Todo</option>` +
      months.map((m) => `<option value="${m}">${formatMonth(m)}</option>`).join('');
    periodSel.value = period;
    cur.value = state.currency;
  }

  function renderBreakdown(): void {
    const rows = breakdown(days);
    $('bk-breakdown-box').classList.toggle('hidden', !rows.length);
    if (!rows.length) return;
    const withHours = rows.some((r) => r.hours);
    const withRoi = rows.some((r) => r.kind === 'torneo' || r.kind === 'sng');
    const head =
      '<thead><tr><th class="l">Modalidad</th><th class="l">Mesa</th><th>Sesiones</th><th>Resultado</th>' +
      '<th>Promedio por sesión</th>' +
      (withHours ? '<th>Por hora</th>' : '') +
      (withRoi ? '<th>ROI</th>' : '') +
      '</tr></thead>';
    const body = rows
      .map((r) => {
        const perHour = r.hours ? Math.round(r.profitWithHours / r.hours) : null;
        const avg = Math.round(r.profit / r.sessions);
        // El ROI tiene sentido en torneos y Sit & Go, donde "entré con" es un buy-in.
        const rr = r.kind === 'torneo' || r.kind === 'sng' ? roi(r) : null;
        return (
          `<tr><td class="l">${KIND_LABEL[r.kind]}</td><td class="l${r.players === null ? ' muted' : ''}">${playersLabel(r.players)}</td>` +
          `<td>${r.sessions}</td><td class="${signCls(r.profit)}"><b>${signed(r.profit)}</b></td>` +
          `<td class="${signCls(avg)}">${signed(avg)}</td>` +
          (withHours
            ? `<td class="${signCls(perHour ?? 0)}">${perHour !== null ? signed(perHour) : ''}</td>`
            : '') +
          (withRoi ? `<td class="${signCls(rr ?? 0)}">${rr !== null ? pct(rr) : ''}</td>` : '') +
          '</tr>'
        );
      })
      .join('');
    $('bk-breakdown').innerHTML = `${head}<tbody>${body}</tbody>`;
  }

  function renderKpis(all: readonly Day[]): void {
    const s = summarize(days);
    const bank = all.at(-1);
    if (!all.length) {
      $('bk-kpis').innerHTML = '';
      return;
    }
    let html = kpi(
      'Banca actual',
      money(bank?.balance ?? 0),
      bank ? `al ${formatDate(bank.date)}` : '',
    );
    if (s.sessions) {
      html +=
        kpi(
          'Resultado del período',
          signed(s.profit),
          `${plural(s.sessions, 'sesión', 'sesiones')} en ${plural(s.days, 'día', 'días')}`,
          signCls(s.profit),
        ) +
        kpi(
          'Días ganados / perdidos',
          `${s.won} / ${s.lost}`,
          `${Math.round((s.won / s.days) * 100)}% ganadores`,
        ) +
        kpi('Promedio por día', signed(Math.round(s.profit / s.days)), '', signCls(s.profit)) +
        kpi(
          'Mejor día',
          s.best ? signed(s.best.profit) : '—',
          s.best ? formatDate(s.best.date) : '',
          signCls(s.best?.profit ?? 0),
        ) +
        kpi(
          'Peor día',
          s.worst ? signed(s.worst.profit) : '—',
          s.worst ? formatDate(s.worst.date) : '',
          signCls(s.worst?.profit ?? 0),
        ) +
        kpi(
          'Peor caída',
          s.maxDrawdown ? `−${money(s.maxDrawdown)}` : money(0),
          'desde un máximo de ganancia',
          s.maxDrawdown ? 'neg-num' : '',
        );
      for (const k of KINDS) {
        const st = s.byKind[k];
        if (!st.sessions) continue;
        const r = k === 'torneo' || k === 'sng' ? roi(st) : null;
        html += kpi(
          KIND_LABEL[k],
          signed(st.profit),
          plural(st.sessions, 'sesión', 'sesiones') + (r !== null ? ` · ROI ${pct(r)}` : ''),
          signCls(st.profit),
        );
      }
      if (s.perHour !== null)
        html += kpi(
          'Por hora',
          signed(s.perHour),
          `${s.hours.toLocaleString('es-AR')} h cargadas`,
          signCls(s.perHour),
        );
      if (s.per100 !== null)
        html += kpi(
          'Cada 100 manos',
          signed(s.per100),
          `${s.hands.toLocaleString('es-AR')} manos cargadas`,
          signCls(s.per100),
        );
    }
    if (s.deposits || s.withdrawals)
      html += kpi('Depositado', money(s.deposits), `retirado ${money(s.withdrawals)}`);
    $('bk-kpis').innerHTML = html;
  }

  /** Columnas opcionales: solo aparecen si algún registro del período tiene el dato. */
  let cols = { hours: false, hands: false, notes: false };
  const num = (n: number | null) => (n ? n.toLocaleString('es-AR') : '');
  const optCells = (hours: string, hands: string, notes: string) =>
    (cols.hours ? `<td>${hours}</td>` : '') +
    (cols.hands ? `<td>${hands}</td>` : '') +
    (cols.notes ? notes || '<td></td>' : '');

  function entryRow(e: Entry): string {
    const date = formatDate(e.date);
    const actions =
      confirmDelete === e.id
        ? `<button type="button" class="btn danger small-btn" data-act="confirm" data-id="${e.id}" aria-label="Confirmar: borrar el registro del ${date}">Borrar</button><button type="button" class="btn ghost small-btn" data-act="cancel" data-id="${e.id}" aria-label="No borrar">No</button>`
        : `<button type="button" class="icon-btn" data-act="edit" data-id="${e.id}" title="Editar" aria-label="Editar registro del ${date}">✎</button><button type="button" class="icon-btn" data-act="del" data-id="${e.id}" title="Borrar" aria-label="Borrar registro del ${date}">🗑</button>`;
    const cls = `entry-row${editing === e.id ? ' editing' : ''}`;
    const notes = e.notes ? `<td class="notes" title="${esc(e.notes)}">${esc(e.notes)}</td>` : '';
    if (!isSession(e)) {
      const label = e.type === 'deposit' ? 'Depósito' : 'Retiro';
      return (
        `<tr class="${cls}"><td></td><td class="l"><span class="tag mov">${label}</span> ${e.type === 'deposit' ? '+' : '−'}${esc(money(e.amount))}</td>` +
        `<td></td><td></td><td></td><td></td>${optCells('', '', notes)}<td><div class="actions">${actions}</div></td></tr>`
      );
    }
    const p = profitOf(e);
    return (
      `<tr class="${cls}"><td></td><td class="l"><span class="tag">${KIND_LABEL[e.kind]}</span>${e.players !== null ? `<span class="tag">${playersLabel(e.players)}</span>` : ''} ${e.game ? esc(e.game) : ''}</td>` +
      `<td>${money(e.buyIn)}</td><td>${money(e.cashOut)}</td><td class="${signCls(p)}">${signed(p)}</td><td></td>` +
      optCells(num(e.hours), num(e.hands), notes) +
      `<td><div class="actions">${actions}</div></td></tr>`
    );
  }

  function dayRow(d: Day): string {
    const isOpen = open.has(d.date);
    const parts = [
      d.sessions ? plural(d.sessions, 'sesión', 'sesiones') : '',
      d.deposits ? `depósito ${money(d.deposits)}` : '',
      d.withdrawals ? `retiro ${money(d.withdrawals)}` : '',
    ].filter(Boolean);
    return (
      `<tr class="day-row"><td class="l"><button type="button" class="day-toggle" data-act="toggle" data-id="${d.date}" aria-expanded="${isOpen}">` +
      `<span class="caret">${isOpen ? '▾' : '▸'}</span> ${formatDate(d.date)}</button></td>` +
      `<td class="l muted">${parts.join(' · ')}</td>` +
      `<td>${d.sessions ? money(d.buyIns) : ''}</td><td>${d.sessions ? money(d.cashOuts) : ''}</td>` +
      `<td class="${signCls(d.profit)}"><b>${d.sessions ? signed(d.profit) : '—'}</b></td><td>${money(d.balance)}</td>` +
      optCells(num(d.hours), num(d.hands), '') +
      `<td><div class="actions"><button type="button" class="icon-btn" data-act="add" data-id="${d.date}" title="Agregar un registro a este día" aria-label="Agregar un registro al ${formatDate(d.date)}">＋</button></div></td></tr>` +
      (isOpen ? d.entries.map(entryRow).join('') : '')
    );
  }

  function renderTable(): void {
    const sessions = days.flatMap((d) => d.entries);
    cols = {
      hours: sessions.some((e) => isSession(e) && e.hours),
      hands: sessions.some((e) => isSession(e) && e.hands),
      notes: sessions.some((e) => e.notes),
    };
    const head =
      '<thead><tr><th class="l">Fecha</th><th class="l">Detalle</th><th>Entré con</th><th>Salí con</th><th>Resultado</th><th>Banca</th>' +
      (cols.hours ? '<th>Horas</th>' : '') +
      (cols.hands ? '<th>Manos</th>' : '') +
      (cols.notes ? '<th class="l">Notas</th>' : '') +
      '<th><span class="sr-only">Acciones</span></th></tr></thead>';
    const body = days.length
      ? [...days].reverse().map(dayRow).join('')
      : `<tr><td colspan="${7 + Number(cols.hours) + Number(cols.hands) + Number(cols.notes)}" class="muted l">${state.entries.length ? 'No hay registros en este período.' : 'Todavía no hay registros. Empezá con un depósito por tu saldo actual y después cargá cada sesión.'}</td></tr>`;
    $('bk-table').innerHTML = `${head}<tbody>${body}</tbody>`;
  }

  function drawCharts(): void {
    const daysBox = $('bk-chart-days');
    if (!daysBox.clientWidth) return; // pestaña oculta: se dibuja al mostrarse (ResizeObserver)
    const label = (d: Day) => formatDate(d.date).slice(0, 5);
    const withSessions = days.filter((d) => d.sessions);
    drawBars(
      daysBox,
      withSessions.map<Point>((d) => ({
        label: label(d),
        value: d.profit,
        tip: `<b>${formatDate(d.date)}</b><br>Resultado: ${signed(d.profit)}<br><span class="muted">${plural(d.sessions, 'sesión', 'sesiones')}</span>`,
      })),
    );
    const cum = cumulativeProfit(days);
    $('bk-line-title').textContent =
      line === 'balance'
        ? 'Evolución de la banca (al cierre de cada día)'
        : 'Ganancia acumulada (sin depósitos ni retiros)';
    drawLine(
      $('bk-chart-line'),
      days.map<Point>((d, i) => ({
        label: label(d),
        value: line === 'balance' ? d.balance : cum[i]!,
        tip:
          `<b>${formatDate(d.date)}</b><br>Banca al cierre: ${money(d.balance)}` +
          (d.sessions ? `<br>Resultado del día: ${signed(d.profit)}` : '') +
          `<br>Acumulado del período: ${signed(cum[i]!)}` +
          (d.deposits ? `<br>Depositaste: ${money(d.deposits)}` : '') +
          (d.withdrawals ? `<br>Retiraste: ${money(d.withdrawals)}` : ''),
      })),
    );
  }

  function render(): void {
    const all = groupByDay(state.entries);
    if (!openedLatest && all.length) {
      open.add(all.at(-1)!.date);
      openedLatest = true;
    }
    renderPeriods(all);
    days = inPeriod(all, period);
    renderKpis(all);
    renderBreakdown();
    renderTable();
    drawCharts();
  }

  // Redibuja al cambiar el ancho y cuando la pestaña se hace visible (de 0 a su ancho real).
  let lastWidth = 0;
  new ResizeObserver(([entry]) => {
    const w = Math.round(entry?.contentRect.width ?? 0);
    if (w && w !== lastWidth) {
      lastWidth = w;
      drawCharts();
    }
  }).observe($('bk-chart-days'));

  resetForm();
  render();
}
