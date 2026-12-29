import React, { useEffect, useMemo, useState } from 'react';
import { parseYearFiles } from '../utils/loadYear.js';
import { applyMappings, makeTransactionKey, isKeywordRule } from '../utils/vendorMapping.js';

/**
 * "Needs a rule": every vendor, in every year, that no rule matches yet —
 * biggest amounts first, with the category its source already suggests
 * (Moneytor's or Capital One's). Adding a rule here writes it to the one
 * shared list, so it fixes all years at once.
 */

/** Categories that only say where a row came from — not worth suggesting. */
const GENERIC = new Set(['uncategorized', 'il bank', 'il credit', '']);

const fmt = (n) => `$${Math.round(n).toLocaleString()}`;

export default function NeedsRulePanel({ mappings, onMappingsChange, allCategories, canonicalCategory }) {
  const [rows,    setRows]    = useState(null);   // raw rows of every year, with .year
  const [overrideKeys, setOverrideKeys] = useState(new Set());
  const [error,   setError]   = useState(null);
  const [search,  setSearch]  = useState('');

  // Parse every year once; rules are re-applied live as they change.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const years = await window.electronAPI.listYears();
        const all = [];
        const keys = new Set();
        for (const { year } of years) {
          const d = await window.electronAPI.loadYear(year);
          const { transactions } = await parseYearFiles(d.sourceFiles, d.enabledSources, d.cardCategories);
          for (const t of transactions) all.push({ ...t, year });
          for (const o of d.transactionOverrides || []) keys.add(o.transactionKey);
        }
        if (!cancelled) { setRows(all); setOverrideKeys(keys); }
      } catch (e) {
        if (!cancelled) setError(e.message);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Rows no rule (and no one-off override) handles, grouped by vendor text.
  const vendors = useMemo(() => {
    if (!rows) return [];
    const byVendor = new Map();
    for (const t of applyMappings(rows, mappings)) {
      if (t.source === 'cash' || t.ruleVendor || overrideKeys.has(makeTransactionKey(t))) continue;
      const name = String(t.originalVendor || t.vendor || '').trim();
      if (!name) continue;
      const k = name.toLowerCase();
      if (!byVendor.has(k)) byVendor.set(k, { name, count: 0, total: 0, years: new Set(), sources: new Set(), cats: new Map() });
      const v = byVendor.get(k);
      v.count++;
      v.total += Math.abs(Number(t.amount) || 0);
      v.years.add(t.year);
      v.sources.add(t.source);
      const c = String(t.category || '').trim();
      if (!GENERIC.has(c.toLowerCase())) v.cats.set(c, (v.cats.get(c) || 0) + 1);
    }
    return [...byVendor.values()]
      .map((v) => ({ ...v, suggested: [...v.cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '' }))
      .sort((a, b) => b.total - a.total);
  }, [rows, mappings, overrideKeys]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? vendors.filter((v) => v.name.toLowerCase().includes(q)) : vendors;
  }, [vendors, search]);

  const totalRows = vendors.reduce((n, v) => n + v.count, 0);

  if (error) return <p className="text-sm text-red-600">Couldn't load the years: {error}</p>;
  if (!rows)  return <p className="text-sm text-gray-400 py-12 text-center">Reading every year…</p>;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search vendors…"
          dir="auto"
          className="flex-1 px-3 py-1.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <span className="text-xs text-gray-400 whitespace-nowrap">
          {vendors.length} vendors · {totalRows} transactions without a rule, all years
        </span>
      </div>

      {shown.length === 0 ? (
        <p className="py-12 text-center text-sm text-gray-400">
          {vendors.length ? 'No vendors match.' : 'Every transaction has a rule.'}
        </p>
      ) : (
        <div className="rounded-xl border border-gray-200 divide-y divide-gray-100 bg-white">
          {shown.slice(0, 150).map((v) => (
            <NeedsRuleRow
              key={v.name}
              vendor={v}
              vendors={vendors}
              mappings={mappings}
              allCategories={allCategories}
              onAdd={(rule) => onMappingsChange([...mappings, { ...rule, categoryOverride: canonicalCategory(rule.categoryOverride) }])}
            />
          ))}
          {shown.length > 150 && (
            <p className="px-4 py-2 text-xs text-gray-400">…and {shown.length - 150} more. Search to narrow down.</p>
          )}
        </div>
      )}
    </div>
  );
}

function NeedsRuleRow({ vendor, vendors, mappings, allCategories, onAdd }) {
  const [category, setCategory] = useState(vendor.suggested);
  const [rename,   setRename]   = useState('');
  const [keyword,  setKeyword]  = useState(false);
  const [text,     setText]     = useState(vendor.name);

  const needle = text.trim().toLowerCase();

  // What a keyword would catch, and existing rules it could be confused with.
  const preview = useMemo(() => {
    if (!keyword || needle.length < 2) return null;
    const caught = vendors.filter((v) => v.name.toLowerCase().includes(needle));
    const cat = category.trim().toLowerCase();
    const clashes = mappings.filter((m) =>
      String(m.vendor).toLowerCase().includes(needle) &&
      m.categoryOverride && m.categoryOverride.toLowerCase() !== cat);
    return { caught, clashes };
  }, [keyword, needle, vendors, mappings, category]);

  const valid = needle.length >= (keyword ? 3 : 1) && category.trim();
  const listId = `needs-cat-${vendor.name}`;

  return (
    <div className="px-4 py-3 space-y-2">
      <div className="flex items-center gap-3">
        <div className="flex-1 min-w-0">
          <div className="text-sm font-medium text-gray-900 truncate" dir="auto" title={vendor.name}>{vendor.name}</div>
          <div className="text-[11px] text-gray-400">
            {vendor.count} × · {fmt(vendor.total)} · {[...vendor.years].sort().join(', ')} · {[...vendor.sources].join(', ')}
            {vendor.suggested && <> · suggested from source: <span className="text-gray-600">{vendor.suggested}</span></>}
          </div>
        </div>
        <input
          list={listId}
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Category"
          className="w-40 px-2 py-1 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <datalist id={listId}>{allCategories.map((c) => <option key={c} value={c} />)}</datalist>
        <input
          value={rename}
          onChange={(e) => setRename(e.target.value)}
          placeholder="Rename (optional)"
          dir="auto"
          className="w-36 px-2 py-1 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          disabled={!valid}
          onClick={() => onAdd({
            vendor: keyword ? text.trim() : vendor.name,
            mappedVendor: rename.trim(),
            categoryOverride: category.trim(),
            ...(keyword ? { match: 'contains' } : {}),
          })}
          className="px-3 py-1 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-40"
        >
          Add rule
        </button>
      </div>

      <div className="flex items-center gap-2 text-xs text-gray-600">
        <label className="flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={keyword} onChange={(e) => setKeyword(e.target.checked)} className="accent-blue-600" />
          Match as keyword:
        </label>
        {keyword && (
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            dir="auto"
            className="flex-1 px-2 py-0.5 text-xs border border-amber-300 bg-amber-50 rounded focus:outline-none focus:ring-2 focus:ring-amber-400"
            title="Shorten this to the part every variant shares"
          />
        )}
      </div>

      {preview && (
        <div className="text-[11px] space-y-1 pl-5">
          <div className="text-gray-500">
            Would also catch {preview.caught.length} vendor{preview.caught.length !== 1 ? 's' : ''} without a rule
            {preview.caught.length > 0 && (
              <>: <span dir="auto">{preview.caught.slice(0, 6).map((c) => c.name).join(' · ')}</span>{preview.caught.length > 6 ? ' …' : ''}</>
            )}
          </div>
          {preview.clashes.length > 0 && (
            <div className="text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
              Careful: this text is also in rules with another category —{' '}
              <span dir="auto">
                {preview.clashes.slice(0, 4).map((m) => `${m.vendor} (${m.categoryOverride}${isKeywordRule(m) ? ', keyword' : ''})`).join(' · ')}
              </span>.
              Those exact rules still win, but a new name of theirs you haven't seen yet would get this keyword's category.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
