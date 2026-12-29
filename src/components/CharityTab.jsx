import React, { useState, useMemo, useEffect } from 'react';
import { hebrewYearRange, hebrewYearOf, charitySummary, pledgeUsd } from '../utils/charity.js';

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

function Pledges({ pledges, hebrewYear, onAdd, onUpdate, onRemove, disabled }) {
  const [to,       setTo]       = useState('');
  const [amount,   setAmount]   = useState('');
  const [currency, setCurrency] = useState('ILS');

  const valid = to.trim() && Number(amount) > 0;
  const add = (e) => {
    e.preventDefault();
    if (!valid) return;
    onAdd({ to: to.trim(), amount: Number(amount), currency });
    setTo('');
    setAmount('');
  };

  const open = pledges.filter((p) => !p.paid).reduce((sum, p) => sum + pledgeUsd(p), 0);
  const field = 'px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white';

  return (
    <Panel title={`Pledges for ${hebrewYear}`} total={`${usd(open)} unpaid`}>
      <form onSubmit={add} className="flex gap-2 p-4 border-b border-gray-100">
        <input value={to} onChange={(e) => setTo(e.target.value)} dir="auto" placeholder="Pledged to…"
          aria-label="Pledged to" className={`${field} flex-1 min-w-0`} />
        <input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min="0.01" step="0.01"
          placeholder="Amount" aria-label="Pledge amount" className={`${field} w-28`} />
        <select value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label="Currency" className={field}>
          <option value="ILS">₪</option>
          <option value="USD">$</option>
        </select>
        <button type="submit" disabled={!valid || disabled}
          className="px-3 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors disabled:opacity-40">
          Add
        </button>
      </form>

      {pledges.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-gray-400">No pledges yet for {hebrewYear}.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {pledges.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <label className="flex items-center gap-1.5 text-xs text-gray-500 cursor-pointer">
                <input type="checkbox" checked={!!p.paid} disabled={disabled}
                  onChange={(e) => onUpdate(p.id, { paid: e.target.checked })} className="w-4 h-4 accent-emerald-600" />
                Paid
              </label>
              <span className={`flex-1 min-w-0 truncate ${p.paid ? 'text-gray-400 line-through' : 'text-gray-900 font-medium'}`} title={p.to}>
                <bdi>{p.to}</bdi>
              </span>
              <span className={`tabular-nums ${p.paid ? 'text-gray-400' : 'text-gray-900'}`}>
                {usd(pledgeUsd(p))}
                {p.currency === 'ILS' && <span className="ml-1 text-xs text-gray-400">({ils(p.amount)})</span>}
              </span>
              <button type="button" onClick={() => onRemove(p)} disabled={disabled} aria-label={`Delete pledge to ${p.to}`}
                className="text-gray-300 hover:text-red-500">✕</button>
            </li>
          ))}
        </ul>
      )}
      <p className="px-4 py-2.5 text-[11px] text-gray-400 border-t border-gray-100">
        Marking a pledge paid only takes it off the unpaid total. The payment counts as given when it appears in your
        transactions under Donations.
      </p>
    </Panel>
  );
}

/**
 * Charity for one Jewish year: a tenth of the income, what was given, what is
 * pledged, and what is left. The open calendar year comes in live; the other
 * half of the Jewish year is read from disk through `loadYear`.
 */
export default function CharityTab({ year, transactions, loadYear }) {
  const [available,  setAvailable]  = useState(null);   // calendar years on disk
  const [hebrewYear, setHebrewYear] = useState(() =>
    (String(year) === today().slice(0, 4) ? hebrewYearOf(today()) : Number(year) + 3761));
  const [loaded,  setLoaded]  = useState(null);         // { hebrewYear, others }
  const [pledges, setPledges] = useState(null);         // null until read, so nothing can overwrite the file
  const [error,   setError]   = useState(null);

  const range = useMemo(() => hebrewYearRange(hebrewYear), [hebrewYear]);

  useEffect(() => {
    window.electronAPI.listYears().then((list) => setAvailable(list.map((y) => String(y.year)))).catch((e) => setError(cleanError(e)));
    window.electronAPI.loadPledges().then(setPledges).catch((e) => setError(`Could not read your pledges: ${cleanError(e)}`));
  }, []);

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

  const ready = loaded?.hebrewYear === hebrewYear;
  const summary = useMemo(
    () => (ready ? charitySummary({ ...loaded.others, [String(year)]: transactions }, range) : null),
    [ready, loaded, transactions, year, range]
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
      setError(`Could not save your pledges: ${cleanError(e)}`);
    }
  };

  const yearPledges = (pledges || []).filter((p) => p.hebrewYear === hebrewYear);
  const missing = available
    ? range.calendarYears.filter((y) => y !== String(year) && !available.includes(y) && y <= today().slice(0, 4))
    : [];

  const unpaid    = yearPledges.filter((p) => !p.paid).reduce((sum, p) => sum + pledgeUsd(p), 0);
  const left      = summary ? summary.tithe - summary.given : 0;
  const afterPledges = left - unpaid;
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
      </div>

      {error && <div role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>}
      {missing.length > 0 && (
        <div className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          There is no {missing.join(' or ')} data, so that part of {hebrewYear} is not included.
        </div>
      )}

      {!summary ? (
        !error && <p className="py-12 text-center text-sm text-gray-400">Loading {hebrewYear}…</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <Card label="Income" value={usd(summary.incomeTotal)} />
            <Card label="10% of income" value={usd(summary.tithe)} accent="text-blue-700" />
            <Card label="Given" value={usd(summary.given)} accent="text-emerald-600"
              sub={summary.incomeTotal > 0 ? `${((summary.given / summary.incomeTotal) * 100).toFixed(1)}% of income` : undefined} />
            <Card label={left >= 0 ? 'Left to give' : 'Given above 10%'} value={usd(Math.abs(left))}
              accent={left > 0 ? 'text-gray-900' : 'text-emerald-600'} />
            <Card label="Unpaid pledges" value={pledges ? usd(unpaid) : '—'}
              sub={!pledges ? undefined : afterPledges >= 0
                ? `${usd(afterPledges)} left after pledges`
                : `${usd(-afterPledges)} above 10% with pledges`} />
          </div>

          <div className="grid grid-cols-2 gap-4 items-start">
            <div className="space-y-4 min-w-0">
              <Pledges key={hebrewYear} pledges={yearPledges} hebrewYear={hebrewYear} disabled={!pledges}
                onAdd={(p) => savePledges([...pledges, { id: crypto.randomUUID(), hebrewYear, date: today(), paid: false, ...p }])}
                onUpdate={(id, change) => savePledges(pledges.map((p) => (p.id === id ? { ...p, ...change } : p)))}
                onRemove={(p) => { if (window.confirm(`Delete the pledge to ${p.to}?`)) savePledges(pledges.filter((x) => x.id !== p.id)); }}
              />
              <Panel title="Income counted" total={usd(summary.incomeTotal)}>
                {summary.incomeSources.length === 0 ? (
                  <p className="px-4 py-8 text-center text-sm text-gray-400">No income in {hebrewYear}.</p>
                ) : (
                  <ul className="divide-y divide-gray-100 max-h-80 overflow-y-auto">
                    {summary.incomeSources.map((s) => (
                      <li key={s.vendor} className="flex items-center gap-3 px-4 py-2 text-sm">
                        <span className="flex-1 min-w-0 truncate text-gray-700" title={s.vendor}><bdi>{s.vendor}</bdi></span>
                        <span className="text-xs text-gray-400">{s.count}×</span>
                        <span className="tabular-nums text-gray-900">{s.total < 0 ? '−' : ''}{usd(Math.abs(s.total))}</span>
                      </li>
                    ))}
                  </ul>
                )}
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
                      <span className="flex-1 min-w-0 truncate text-gray-700" title={t.vendor}><bdi>{t.vendor}</bdi></span>
                      <span className={`tabular-nums whitespace-nowrap ${t.amount < 0 ? 'text-red-600' : 'text-gray-900'}`}>
                        {t.amount < 0 ? '−' : ''}{usd(Math.abs(t.amount))}
                        {t.amountLocal != null && t.localCurrency !== 'USD' && (
                          <span className="ml-1 text-xs text-gray-400">({ils(t.amountLocal)})</span>
                        )}
                      </span>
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
