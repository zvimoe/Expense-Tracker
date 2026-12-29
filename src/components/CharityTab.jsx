import React, { useState, useMemo, useEffect } from 'react';
import AddCashButton from './CashDialog.jsx';
import { hebrewYearRange, hebrewYearOf, charitySummary, pledgeUsd, isYearPledge, withYearPledge } from '../utils/charity.js';

const usd = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const ils = (n) => `₪${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const longDate = (d) => d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

const cleanError = (e) =>
  String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** Today as YYYY-MM-DD in local time. */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function Card({ label, value, sub, accent = 'text-gray-900' }) {
  return (
    <div className="flex-1 min-w-[170px] bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-3">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className={`text-xl font-bold tabular-nums leading-tight mt-0.5 ${accent}`}>{value}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>}
    </div>
  );
}

function Panel({ title, total, children }) {
  return (
    <section className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      <div className="flex items-baseline justify-between px-4 py-3 border-b border-gray-200 bg-gray-50">
        <h2 className="text-sm font-semibold text-gray-700">{title}</h2>
        <span className="text-sm font-semibold tabular-nums text-gray-700">{total}</span>
      </div>
      {children}
    </section>
  );
}

/** The one amount pledged for the year, and how much of it has been given. */
function YearlyPledge({ pledge, given, hebrewYear, onSave, disabled }) {
  const [amount,   setAmount]   = useState(pledge ? String(pledge.amount) : '');
  const [currency, setCurrency] = useState(pledge?.currency ?? 'USD');

  const value = Number(amount);
  const unchanged = pledge && value === pledge.amount && currency === pledge.currency;
  const canSave = !disabled && value > 0 && !unchanged;

  const pledged = pledge ? pledgeUsd(pledge) : 0;
  const left    = pledged - given;
  const percent = pledged ? (given / pledged) * 100 : 0;
  const field = 'px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white';

  return (
    <Panel title={`Pledge for ${hebrewYear}`} total={pledge ? usd(pledged) : 'Not set'}>
      <form
        onSubmit={(e) => { e.preventDefault(); if (canSave) onSave({ amount: value, currency, date: today() }); }}
        className="flex items-center gap-2 p-4"
      >
        <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0.01" step="0.01" disabled={disabled}
          placeholder={`Amount to give in ${hebrewYear}`} aria-label="Yearly pledge" className={`${field} flex-1 min-w-0`} />
        <select value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={disabled} aria-label="Currency" className={field}>
          <option value="USD">$</option>
          <option value="ILS">₪</option>
        </select>
        <button type="submit" disabled={!canSave}
          className="px-3 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors disabled:opacity-40">
          {pledge ? 'Update' : 'Save'}
        </button>
        {pledge && (
          <button type="button" onClick={() => onSave(null)} disabled={disabled}
            className="px-2 py-2 text-sm text-gray-500 hover:text-red-600">
            Remove
          </button>
        )}
      </form>

      {pledge && (
        <div className="px-4 pb-4 space-y-1.5">
          <div role="progressbar" aria-label="Pledge given" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={Math.round(Math.min(100, Math.max(0, percent)))} className="h-2 rounded-full bg-gray-100 overflow-hidden">
            <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
          </div>
          <div className="flex justify-between text-xs text-gray-500">
            <span>{usd(given)} given ({percent.toFixed(0)}%)</span>
            <span>{left > 0 ? `${usd(left)} left` : left < 0 ? `Met, ${usd(-left)} above` : 'Met'}</span>
          </div>
        </div>
      )}
      <p className="px-4 py-2.5 text-[11px] text-gray-400 border-t border-gray-100">
        All your donations in {hebrewYear} count toward this pledge.
      </p>
    </Panel>
  );
}

/**
 * Charity for one Jewish year: a tenth of the income, what was given, what is
 * left, and the pledge for the year. The open calendar year comes in live; the other
 * half of the Jewish year is read from disk through `loadYear`.
 */
export default function CharityTab({ year, transactions, loadYear, onAddCash, onRemoveCash }) {
  const [available,  setAvailable]  = useState(null);   // calendar years on disk
  const [cashOnly,   setCashOnly]   = useState([]);     // of those, the ones with nothing imported
  const [hebrewYear, setHebrewYear] = useState(() =>
    (String(year) === today().slice(0, 4) ? hebrewYearOf(today()) : Number(year) + 3761));
  const [loaded,  setLoaded]  = useState(null);         // { hebrewYear, others }
  const [pledges, setPledges] = useState(null);         // null until read, so nothing can overwrite the file
  const [excluded, setExcluded] = useState(null);       // income sources left out; null until read
  const [error,   setError]   = useState(null);

  const range = useMemo(() => hebrewYearRange(hebrewYear), [hebrewYear]);

  useEffect(() => {
    window.electronAPI.loadPledges().then(setPledges).catch((e) => setError(`Could not read your pledges: ${cleanError(e)}`));
    window.electronAPI.loadExcludedIncome().then(setExcluded).catch((e) => setError(`Could not read which income counts: ${cleanError(e)}`));
  }, []);

  // Again after every change: a cash entry can start a new year
  useEffect(() => {
    window.electronAPI.listYears().then((list) => {
      setAvailable(list.map((y) => String(y.year)));
      setCashOnly(list
        .filter((y) => !Object.entries(y.files ?? {}).some(([type, files]) => type !== 'cash' && files.length > 0))
        .map((y) => String(y.year)));
    }).catch((e) => setError(cleanError(e)));
  }, [transactions]);

  useEffect(() => {
    if (!available) return undefined;
    let current = true;
    const wanted = range.calendarYears.filter((y) => y !== String(year) && available.includes(y));
    Promise.all(wanted.map(async (y) => [y, await loadYear(y)]))
      .then((entries) => { if (current) setLoaded({ hebrewYear, others: Object.fromEntries(entries) }); })
      .catch((e) => { if (current) setError(cleanError(e)); });
    return () => { current = false; };
    // `transactions` too: a sync or a new rule can change the other year as well
  }, [available, range, hebrewYear, year, transactions]);

  // Waits for the income choices too, so a wrong 10% is never shown
  const ready = loaded?.hebrewYear === hebrewYear && excluded != null;
  const summary = useMemo(
    () => (ready ? charitySummary({ ...loaded.others, [String(year)]: transactions }, range, excluded) : null),
    [ready, loaded, transactions, year, range, excluded]
  );

  // Every Jewish year the data touches that has already begun
  const choices = useMemo(() => {
    const years = [...(available || []), String(year)].map(Number);
    const last = Math.min(Math.max(...years) + 3761, hebrewYearOf(today()));
    const out = [];
    for (let h = last; h >= Math.min(...years) + 3760; h--) out.push(h);
    return out.includes(hebrewYear) ? out : [hebrewYear, ...out];
  }, [available, year, hebrewYear]);

  const savePledges = async (next) => {
    const before = pledges;
    setPledges(next);
    try {
      await window.electronAPI.savePledges(next);
      setError(null);
    } catch (e) {
      setPledges(before);
      setError(`Could not save your pledge: ${cleanError(e)}`);
    }
  };

  const saveExcluded = async (next) => {
    const before = excluded;
    setExcluded(next);
    try {
      await window.electronAPI.saveExcludedIncome(next);
      setError(null);
    } catch (e) {
      setExcluded(before);
      setError(`Could not save which income counts: ${cleanError(e)}`);
    }
  };
  const toggleIncome = (vendor, counted) =>
    saveExcluded(counted ? excluded.filter((v) => v !== vendor) : [...excluded, vendor]);

  const pledge = (pledges || []).find((p) => isYearPledge(p, hebrewYear)) ?? null;
  const missing = available
    ? range.calendarYears.filter((y) => (!available.includes(y) || cashOnly.includes(y)) && y <= today().slice(0, 4))
    : [];

  const left       = summary ? summary.tithe - summary.given : 0;
  const pledgeLeft = summary && pledge ? pledgeUsd(pledge) - summary.given : 0;
  const inProgress = hebrewYearOf(today()) === hebrewYear;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm font-medium text-gray-600" htmlFor="hebrew-year">Jewish year</label>
        <select id="hebrew-year" value={hebrewYear} onChange={(e) => setHebrewYear(Number(e.target.value))}
          className="px-3 py-2 text-sm font-semibold border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white">
          {choices.map((h) => <option key={h} value={h}>{h}</option>)}
        </select>
        <span className="text-sm text-gray-500">
          Rosh Hashana to Rosh Hashana: {longDate(range.start)} – {longDate(range.lastDay)}
          {inProgress && ' (so far)'}
        </span>
        <div className="ml-auto">
          <AddCashButton onAdd={async (entry) => { await onAddCash(entry); setHebrewYear(hebrewYearOf(entry.date)); }} />
        </div>
      </div>

      {error && <div role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>}
      {missing.length > 0 && (
        <div className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          There is no {missing.join(' or ')} bank or card data, so that part of {hebrewYear} is not included.
        </div>
      )}

      {!summary ? (
        !error && <p className="py-12 text-center text-sm text-gray-400">Loading {hebrewYear}…</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <Card label="Income counted" value={usd(summary.incomeTotal)}
              sub={summary.leftOutTotal ? `${usd(summary.leftOutTotal)} left out` : undefined} />
            <Card label="10% of income" value={usd(summary.tithe)} accent="text-blue-700" />
            <Card label="Given" value={usd(summary.given)} accent="text-emerald-600"
              sub={summary.incomeTotal > 0 ? `${((summary.given / summary.incomeTotal) * 100).toFixed(1)}% of income` : undefined} />
            <Card label={left >= 0 ? 'Left to give' : 'Given above 10%'} value={usd(Math.abs(left))}
              accent={left > 0 ? 'text-gray-900' : 'text-emerald-600'} />
            <Card label={`Pledged for ${hebrewYear}`} value={pledge ? usd(pledgeUsd(pledge)) : '—'}
              sub={!pledge ? 'Not set' : pledgeLeft > 0 ? `${usd(pledgeLeft)} left to give` : 'Pledge met'} />
          </div>

          <div className="grid grid-cols-2 gap-4 items-start">
            <div className="space-y-4 min-w-0">
              <YearlyPledge key={`${hebrewYear}-${pledge ? `${pledge.amount}${pledge.currency}` : 'none'}`}
                pledge={pledge} given={summary.given} hebrewYear={hebrewYear} disabled={!pledges}
                onSave={(p) => savePledges(withYearPledge(pledges, hebrewYear, p))} />
              <Panel title="Income that counts toward the 10%" total={usd(summary.incomeTotal)}>
                {summary.incomeSources.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-gray-400">No income in {hebrewYear}.</p>
                ) : (
                  <ul className="divide-y divide-gray-100 max-h-80 overflow-y-auto">
                    {summary.incomeSources.map((s) => (
                      <li key={s.vendor}>
                        <label className="flex items-center gap-3 px-4 py-2 text-sm cursor-pointer hover:bg-gray-50">
                          <input type="checkbox" checked={s.counted} onChange={(e) => toggleIncome(s.vendor, e.target.checked)}
                            className="w-4 h-4 accent-blue-600 flex-shrink-0" />
                          <span className={`flex-1 min-w-0 truncate ${s.counted ? 'text-gray-700' : 'text-gray-400 line-through'}`} title={s.vendor}>
                            <bdi>{s.vendor}</bdi>
                          </span>
                          <span className="text-xs text-gray-400">{s.count}×</span>
                          <span className={`tabular-nums ${s.counted ? 'text-gray-900' : 'text-gray-400'}`}>
                            {s.total < 0 ? '−' : ''}{usd(Math.abs(s.total))}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="px-4 py-2.5 text-[11px] text-gray-400 border-t border-gray-100">
                  Untick a source to leave it out. The choice applies to that name in every Jewish year.
                </p>
              </Panel>
            </div>

            <Panel title={`Donations given (${summary.donations.length})`} total={usd(summary.given)}>
              {summary.donations.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-gray-400">No donations in {hebrewYear}.</p>
              ) : (
                <ul className="divide-y divide-gray-100 max-h-[640px] overflow-y-auto">
                  {summary.donations.map((t, i) => (
                    <li key={`${t.id}-${i}`} className="flex items-center gap-3 px-4 py-2 text-sm">
                      <span className="text-xs text-gray-400 tabular-nums whitespace-nowrap">{t.date}</span>
                      <span className="flex-1 min-w-0 truncate text-gray-700" title={t.vendor}>
                        <bdi>{t.vendor}</bdi>
                        {t.cashId && <span className="ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-lime-100 text-lime-700">Cash</span>}
                      </span>
                      <span className={`tabular-nums whitespace-nowrap ${t.amount < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                        {t.amount < 0 ? '−' : ''}{usd(Math.abs(t.amount))}
                        {t.amountLocal != null && t.localCurrency !== 'USD' && (
                          <span className="ml-1 text-xs text-gray-400">({ils(t.amountLocal)})</span>
                        )}
                      </span>
                      {t.cashId && (
                        <button type="button" onClick={() => onRemoveCash(t)} title="Delete this cash entry"
                          className="text-gray-300 hover:text-red-500">✕</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
