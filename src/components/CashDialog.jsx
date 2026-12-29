import React, { useState } from 'react';
import { yearOf } from '../utils/dates.js';

const cleanError = (e) =>
  String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const KINDS = {
  donation: { label: 'Donation', name: 'Given to', hint: 'If you took this cash out of the bank, that withdrawal is already in your spending, so the spending totals will include both.' },
  income:   { label: 'Income',   name: 'Received from', hint: 'If you deposit this cash and the deposit is also marked Income, it will be counted twice.' },
};

/** "Add cash" button and the form behind it. onAdd(entry) saves; it may reject. */
export default function AddCashButton({ openYear, onAdd }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap">
        + Add cash
      </button>
      {open && <CashDialog openYear={openYear} onAdd={onAdd} onClose={() => setOpen(false)} />}
    </>
  );
}

function CashDialog({ openYear, onAdd, onClose }) {
  const [kind,     setKind]     = useState('donation');
  const [name,     setName]     = useState('');
  const [amount,   setAmount]   = useState('');
  const [currency, setCurrency] = useState('ILS');
  const [date,     setDate]     = useState(localToday);
  const [saving,   setSaving]   = useState(false);
  const [error,    setError]    = useState(null);

  const valid = name.trim() && Number(amount) > 0 && date && date <= localToday();
  const otherYear = date && openYear && yearOf(date) !== Number(openYear) ? yearOf(date) : null;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onAdd({ kind, name: name.trim(), amount: Number(amount), currency, date });
      onClose();
    } catch (err) {
      setError(`Could not save: ${cleanError(err)}`);
      setSaving(false);
    }
  };

  const field = 'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white text-gray-900';
  const label = 'block text-xs font-semibold text-gray-600 mb-1';

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 px-4" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add cash"
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl border border-gray-200 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-900">Add cash</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600">✕</button>
        </div>

        <div className="flex rounded-lg border border-gray-300 overflow-hidden text-sm">
          {Object.entries(KINDS).map(([value, k]) => (
            <button key={value} type="button" onClick={() => setKind(value)} aria-pressed={kind === value}
              className={`flex-1 px-3 py-2 transition-colors ${kind === value ? 'bg-blue-600 text-white font-medium' : 'bg-white text-gray-600 hover:bg-gray-50'}`}>
              {k.label}
            </button>
          ))}
        </div>

        <label className="block">
          <span className={label}>{KINDS[kind].name}</span>
          <input autoFocus dir="auto" value={name} onChange={(e) => setName(e.target.value)} className={field} />
        </label>

        <div className="flex gap-3">
          <label className="flex-1 min-w-0">
            <span className={label}>Amount</span>
            <input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={field} />
          </label>
          <label className="w-20">
            <span className={label}>Currency</span>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={field}>
              <option value="ILS">₪</option>
              <option value="USD">$</option>
            </select>
          </label>
          <label className="flex-1 min-w-0">
            <span className={label}>Date</span>
            <input type="date" max={localToday()} value={date} onChange={(e) => setDate(e.target.value)} className={field} />
          </label>
        </div>

        <p className="text-[11px] text-gray-500">{KINDS[kind].hint}</p>
        {otherYear && <p className="text-xs text-amber-700">This will be saved under {otherYear}, not {openYear}.</p>}
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">Cancel</button>
          <button type="submit" disabled={!valid || saving}
            className="px-3 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors disabled:opacity-40">
            {saving ? 'Saving…' : 'Add'}
          </button>
        </div>
      </form>
    </div>
  );
}
