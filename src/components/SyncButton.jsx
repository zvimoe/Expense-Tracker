import React, { useState, useEffect } from 'react';

const cleanError = (e) =>
  String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

/** The connected API sources, each with how to pull one year from it. */
async function connectedApis() {
  const api = window.electronAPI;
  const [moneytor, simplefin] = await Promise.all([api.moneytorStatus(), api.simplefinStatus()]);
  const list = [];
  if (moneytor.hasToken) {
    list.push({
      name: 'Moneytor',
      sync: async (year) => {
        const r = await api.moneytorSyncYear(year);
        return { added: r.years.find((y) => String(y.year) === String(year))?.added ?? 0, warnings: [] };
      },
    });
  }
  if (simplefin.connected) {
    list.push({
      name: 'SimpleFIN',
      sync: async (year) => {
        const r = await api.simplefinSyncYear(year, { recentOnly: true });
        return { added: r.added, warnings: r.messages };
      },
    });
  }
  return list;
}

/**
 * One click pulls the year from every connected API. Each source is tried even
 * when another fails, and its result or error is shown by name.
 */
export default function SyncButton({ year, onSynced, onConnect }) {
  const [busy,    setBusy]    = useState(false);
  const [results, setResults] = useState(null);   // [{name, added?, warnings?, error?}]

  const failed = !!results?.some((r) => r.error || r.warnings?.length);

  // A clean result clears itself; problems stay until dismissed.
  useEffect(() => {
    if (!results || failed) return undefined;
    const timer = setTimeout(() => setResults(null), 8000);
    return () => clearTimeout(timer);
  }, [results, failed]);

  const sync = async () => {
    setBusy(true);
    setResults(null);
    try {
      const apis = await connectedApis();
      if (!apis.length) { onConnect(); return; }

      const out = await Promise.all(apis.map(async ({ name, sync: pull }) => {
        try { return { name, ...(await pull(year)) }; }
        catch (e) { return { name, error: cleanError(e) }; }
      }));
      if (out.some((r) => !r.error)) await onSynced(year);
      setResults(out);
    } catch (e) {
      setResults([{ name: 'Sync', error: cleanError(e) }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        onClick={sync}
        disabled={busy}
        title={`Get the latest ${year} transactions from Moneytor and SimpleFIN`}
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 transition-colors text-white disabled:opacity-60"
      >
        <svg className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M4 4v5h5M20 20v-5h-5M5.1 15a7.5 7.5 0 0012.9 2.5L20 15M4 9l2-2.5A7.5 7.5 0 0118.9 9"/>
        </svg>
        {busy ? 'Syncing…' : 'Sync'}
      </button>

      {results && (
        <div role="status" className="absolute right-0 top-full mt-2 z-50 w-80 rounded-xl border border-gray-200 bg-white shadow-lg p-3 text-xs space-y-1.5">
          <button onClick={() => setResults(null)} aria-label="Dismiss" className="float-right text-gray-400 hover:text-gray-600">✕</button>
          {results.map((r) => (
            <div key={r.name}>
              <span className="font-semibold text-gray-700">{r.name}: </span>
              {r.error
                ? <span className="text-red-600">{r.error}</span>
                : <span className="text-emerald-600">{r.added ? `${r.added.toLocaleString()} new transaction${r.added === 1 ? '' : 's'}` : 'up to date'}</span>}
              {r.warnings?.map((w) => <div key={w} className="text-amber-700">{w}</div>)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
