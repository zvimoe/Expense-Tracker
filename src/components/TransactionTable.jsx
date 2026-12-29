import React, { useState, useMemo, useEffect, useRef } from 'react';
import AddCashButton from './CashDialog.jsx';
import { TransactionEditDialog } from './TransactionOverrideEditor.jsx';
import { upsertOverride } from '../utils/vendorMapping.js';
import { toDayKey } from '../utils/dates.js';
import { sourceInfo, SOURCE_OPTS } from '../utils/sources.js';

function SourceBadge({ source }) {
  const s = sourceInfo(source);
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap ${s.badge}`}>
      {s.label}
    </span>
  );
}

/**
 * A transaction's name, editable in place: click it, type, then Enter or click
 * away to save. Escape cancels; clearing it restores the original name.
 */
function EditableName({ transaction, onRename }) {
  const [draft, setDraft] = useState(null);   // null = not editing

  // Enter and Escape remove the input, which can itself fire a blur.
  const closed = useRef(true);
  const open = () => { closed.current = false; setDraft(transaction.vendor); };
  const close = (save) => {
    if (closed.current) return;
    closed.current = true;
    setDraft(null);
    if (save && draft.trim() !== transaction.vendor) onRename(draft);
  };

  if (draft === null) {
    return (
      <button
        type="button"
        dir="auto"
        onClick={open}
        title={`${transaction.vendor} — click to rename`}
        className="truncate text-left hover:text-blue-600 hover:underline decoration-dotted underline-offset-4 cursor-text"
      >
        {transaction.vendor}
      </button>
    );
  }
  return (
    <input
      autoFocus
      dir="auto"
      aria-label="Transaction name"
      value={draft}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => close(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') close(true);
        if (e.key === 'Escape') close(false);
      }}
      className="peer flex-1 min-w-0 px-2 py-1 -my-1 text-sm border border-blue-400 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
    />
  );
}

const PAGE_SIZE = 50;

const CURRENCY_SYMBOL = { USD: '$', ILS: '₪' };

const fmt = (n, currency = 'USD') => {
  const sym = CURRENCY_SYMBOL[currency] ?? '$';
  return sym + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const EMPTY_FILTERS = {
  vendor:    '',
  dateFrom:  '',
  dateTo:    '',
  category:  '',
  source:    'all',
  minAmount: '',
  maxAmount: '',
};

export default function TransactionTable({ transactions, mappings = [], onMappingsChange, transactionOverrides = [], onTransactionOverridesChange, incomingFilters = null, year, onAddCash, onRemoveCash }) {
  const [page,        setPage]        = useState(1);
  const [filters,     setFilters]     = useState(() => ({ ...EMPTY_FILTERS, ...(incomingFilters || {}) }));
  const [overrideTarget, setOverrideTarget] = useState(null);

  // A drill-down from another tab arrives as a fresh object; apply it once.
  const appliedFilters = useRef(incomingFilters);
  useEffect(() => {
    if (!incomingFilters || incomingFilters === appliedFilters.current) return;
    appliedFilters.current = incomingFilters;
    setFilters({ ...EMPTY_FILTERS, ...incomingFilters });
    setPage(1);
  }, [incomingFilters]);

  const renameTransaction = (transaction, vendor) =>
    onTransactionOverridesChange?.(
      upsertOverride(transactionOverrides, transaction, { vendor, category: transaction.category })
    );

  const setFilter = (key, val) => {
    setFilters((prev) => ({ ...prev, [key]: val }));
    setPage(1);
  };

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setPage(1);
  };

  // Collect unique categories for dropdown
  const categories = useMemo(() => {
    const s = new Set(transactions.map((t) => t.category));
    for (const m of mappings) {
      if (m.categoryOverride) s.add(m.categoryOverride);
    }
    return Array.from(s).sort();
  }, [transactions, mappings]);

  // Apply filters
  const filtered = useMemo(() => {
    // Compare dates as YYYYMMDD integers. Parsing MM/DD/YYYY and YYYY-MM-DD
    // with `new Date` mixes local and UTC midnight, which drops transactions
    // falling on the first day of the range in timezones east of UTC.
    const fromKey = toDayKey(filters.dateFrom);
    const toKey   = toDayKey(filters.dateTo);

    return transactions.filter((t) => {
      if (filters.vendor && !t.vendor.toLowerCase().includes(filters.vendor.toLowerCase())) return false;
      if (fromKey != null || toKey != null) {
        const txKey = toDayKey(t.date);
        if (txKey != null) {
          if (fromKey != null && txKey < fromKey) return false;
          if (toKey   != null && txKey > toKey)   return false;
        }
      }
      if (filters.category && t.category !== filters.category) return false;
      if (filters.source !== 'all' && t.source !== filters.source)  return false;
      if (filters.minAmount !== '') {
        const min = parseFloat(filters.minAmount);
        if (!isNaN(min) && t.amount < min) return false;
      }
      if (filters.maxAmount !== '') {
        const max = parseFloat(filters.maxAmount);
        if (!isNaN(max) && t.amount > max) return false;
      }
      return true;
    });
  }, [transactions, filters]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage   = Math.min(page, totalPages);
  const pageData   = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const isFiltered = JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);

  // Net sum of all filtered transactions (already in USD after conversion)
  const filteredSum = useMemo(
    () => filtered.reduce((s, t) => s + (t.amount || 0), 0),
    [filtered]
  );

  // Only the Israeli parsers keep the pre-conversion shekel figure, so a
  // shekel total is meaningful exactly when every filtered row carries one.
  // A mixed US/Israeli selection has nothing to add up, so it stays hidden.
  const filteredSumIls = useMemo(() => {
    if (filtered.length === 0) return null;
    if (!filtered.every((t) => t.amountLocal != null)) return null;
    return filtered.reduce((s, t) => s + (t.amountLocal || 0), 0);
  }, [filtered]);

  return (
    <div className="space-y-4">
      {/* ── Filter Bar ── */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4">
        <div className="flex flex-wrap gap-4 items-end">
          {/* Vendor search */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Vendor</label>
            <div className="relative">
              <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 pointer-events-none"
                fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z"/>
              </svg>
              <input
                type="text"
                placeholder="Search vendor…"
                value={filters.vendor}
                onChange={(e) => setFilter('vendor', e.target.value)}
                className="pl-8 pr-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white w-48"
              />
            </div>
          </div>

          {/* Date range */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">From</label>
            <input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => setFilter('dateFrom', e.target.value)}
              className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">To</label>
            <input
              type="date"
              value={filters.dateTo}
              onChange={(e) => setFilter('dateTo', e.target.value)}
              className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            />
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Category</label>
            <select
              value={filters.category}
              onChange={(e) => setFilter('category', e.target.value)}
              className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white pr-8"
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Source toggle */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Source</label>
            <div className="flex rounded-lg border border-gray-300 overflow-hidden text-sm">
              {[{ value: 'all', label: 'All' }, ...SOURCE_OPTS].map((s) => (
                <button
                  key={s.value}
                  onClick={() => setFilter('source', s.value)}
                  className={`px-3 py-2 transition-colors whitespace-nowrap ${
                    filters.source === s.value
                      ? 'bg-blue-600 text-white font-medium'
                      : 'bg-white text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Amount range */}
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Min $</label>
            <input
              type="number"
              placeholder="—"
              value={filters.minAmount}
              onChange={(e) => setFilter('minAmount', e.target.value)}
              className="px-3 py-2 text-sm border border-gray-300 rounded-lg w-24 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Max $</label>
            <input
              type="number"
              placeholder="—"
              value={filters.maxAmount}
              onChange={(e) => setFilter('maxAmount', e.target.value)}
              className="px-3 py-2 text-sm border border-gray-300 rounded-lg w-24 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
            />
          </div>

          {isFiltered && (
            <button
              onClick={resetFilters}
              className="py-2 px-3 text-sm text-gray-500 hover:text-red-600 transition-colors flex items-center gap-1"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Row count + sum */}
      <div className="flex items-center justify-between text-xs text-gray-400">
        <span className="flex items-center gap-3">
          <span>
            {filtered.length.toLocaleString()} transaction{filtered.length !== 1 ? 's' : ''}
            {isFiltered && (
              <span className="ml-1 text-blue-500">
                (filtered from {transactions.length.toLocaleString()})
              </span>
            )}
          </span>
          <span className="text-gray-300">|</span>
          <span>
            Net:{' '}
            <span className={`font-semibold ${filteredSum < 0 ? 'text-emerald-600' : 'text-gray-700'}`}>
              {filteredSum < 0 ? '+' : ''}{fmt(Math.abs(filteredSum))}
            </span>
            {filteredSumIls !== null && (
              <span title="Original shekel amounts, before conversion to USD">
                {' / '}
                <span className={`font-semibold ${filteredSumIls < 0 ? 'text-emerald-600' : 'text-gray-700'}`}>
                  {filteredSumIls < 0 ? '+' : ''}{fmt(Math.abs(filteredSumIls), 'ILS')}
                </span>
              </span>
            )}
          </span>
        </span>
        <span className="flex items-center gap-3">
          {totalPages > 1 && <span>Page {safePage} / {totalPages}</span>}
          <AddCashButton openYear={year} onAdd={onAddCash} />
        </span>
      </div>

      {/* ── Table ── */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-4 py-3 text-left font-semibold text-gray-600 whitespace-nowrap">Date</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Vendor</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Description</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Category</th>
                <th className="px-4 py-3 text-right font-semibold text-gray-600">Amount</th>
                <th className="px-4 py-3 text-left font-semibold text-gray-600">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pageData.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-gray-400 text-sm">
                    No transactions match your filters.
                  </td>
                </tr>
              ) : (
                pageData.map((t, i) => (
                  <tr key={i} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{t.date || '—'}</td>
                    <td className="px-4 py-3 font-medium text-gray-900 max-w-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <EditableName key={t.id} transaction={t} onRename={(name) => renameTransaction(t, name)} />
                        {t.originalVendor && t.originalVendor !== t.vendor && (
                          <span className="text-[10px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-full whitespace-nowrap peer-focus:hidden">
                            from {t.originalVendor}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setOverrideTarget(t)}
                          className="ml-1 flex-shrink-0 text-gray-400 hover:text-blue-600 transition-colors"
                          title="Edit name and category"
                        >
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                          </svg>
                        </button>
                        {t.cashId && (
                          <button type="button" onClick={() => onRemoveCash(t)} title="Delete this cash entry"
                            className="flex-shrink-0 text-gray-300 hover:text-red-500">✕</button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-[200px] truncate" title={t.originalVendor}>
                      {t.originalVendor
                        ? <span className="text-gray-500 text-xs">{t.originalVendor}</span>
                        : <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      <span className="inline-block max-w-[140px] truncate" title={t.category}>
                        {t.category}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right tabular-nums font-medium whitespace-nowrap ${
                          t.amount < 0 ? 'text-emerald-600' : 'text-gray-900'
                        }`}
                      title={
                        t.amountLocal != null
                          ? `Original: ₪${Math.abs(t.amountLocal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : undefined
                      }
                      >
                        {t.amount < 0 ? '+' : ''}{fmt(Math.abs(t.amount), 'USD')}
                        {t.amountLocal != null && (
                          <span className="ml-1 text-xs text-gray-400 font-normal">
                            (₪{Math.abs(t.amountLocal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                          </span>
                        )}
                    </td>
                    <td className="px-4 py-3">
                      <SourceBadge source={t.source} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {overrideTarget && (
        <TransactionEditDialog
          transaction={overrideTarget}
          overrides={transactionOverrides}
          onOverridesChange={onTransactionOverridesChange}
          onClose={() => setOverrideTarget(null)}
        />
      )}

      {/* ── Pagination ── */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={safePage === 1}
            className="flex items-center gap-1.5 px-4 py-2 text-sm border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            Previous
          </button>

          {/* Page number pills */}
          <div className="flex items-center gap-1">
            {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
              let p;
              if (totalPages <= 7) {
                p = i + 1;
              } else if (safePage <= 4) {
                p = i < 6 ? i + 1 : totalPages;
              } else if (safePage >= totalPages - 3) {
                p = i === 0 ? 1 : totalPages - 5 + i;
              } else {
                const offset = [-3, -2, -1, 0, 1, 2, 3][i];
                p = i === 0 ? 1 : i === 6 ? totalPages : safePage + offset;
              }
              return (
                <button
                  key={i}
                  onClick={() => setPage(p)}
                  className={`w-8 h-8 rounded-lg text-sm transition-colors ${
                    safePage === p
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={safePage === totalPages}
            className="flex items-center gap-1.5 px-4 py-2 text-sm border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50 transition-colors"
          >
            Next
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
