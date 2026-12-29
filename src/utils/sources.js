/**
 * The transaction sources the app knows about.
 *
 * This is the single place a source is defined: its storage key, how it is
 * labelled in filters and badges, which currency its exports are in, and what
 * the file picker says. Adding another card issuer means adding one entry here
 * (plus a parser in parseCSV.js if its columns differ from the ones we know).
 */
export const SOURCES = [
  {
    type:     'bank',
    label:    'US Bank',
    icon:     '🏦',
    desc:     'US bank account export (CSV)',
    currency: 'USD',
    badge:    'bg-blue-100 text-blue-700',
  },
  {
    type:     'credit',
    label:    'US Credit',
    icon:     '💳',
    desc:     'US credit card export (CSV)',
    currency: 'USD',
    badge:    'bg-violet-100 text-violet-700',
  },
  {
    type:     'il-bank',
    label:    'IL Bank',
    icon:     '🏦',
    desc:     'Israeli bank export — CSV, XLS or XLSX',
    currency: 'ILS',
    badge:    'bg-amber-100 text-amber-700',
  },
  {
    type:     'il-credit',
    label:    'Visa Cal',
    icon:     '💳',
    desc:     'Visa Cal export — CSV, XLS or XLSX',
    currency: 'ILS',
    badge:    'bg-rose-100 text-rose-700',
  },
  {
    type:     'isracard',
    label:    'Isracard',
    icon:     '💳',
    desc:     'Isracard export — one file per month is fine',
    currency: 'ILS',
    badge:    'bg-teal-100 text-teal-700',
  },
  {
    type:     'moneytor',
    label:    'Moneytor (IL)',
    icon:     '🔌',
    desc:     'Israeli bank and card accounts, pulled from the Moneytor API',
    currency: 'ILS',
    badge:    'bg-indigo-100 text-indigo-700',
    // Filled by syncing, not by importing files
    api:      true,
  },
  {
    type:     'simplefin',
    label:    'SimpleFIN (US)',
    icon:     '🔌',
    desc:     'US bank and card accounts (Capital One…), pulled through SimpleFIN Bridge',
    currency: 'USD',
    badge:    'bg-sky-100 text-sky-700',
    api:      true,
  },
  {
    type:     'cash',
    label:    'Cash',
    icon:     '💵',
    desc:     'Cash donations and income typed in by hand',
    currency: 'ILS',
    badge:    'bg-lime-100 text-lime-700',
    // Typed in, so it has no place on the file screens
    manual:   true,
  },
  // Teller (electron/teller.js) is not listed: it no longer takes new sign-ups
  // and its Connect script host is gone. The code stays in case that changes.
];

/** Israeli sources that come from exported files — superseded by Moneytor when it has the year. */
export const IL_FILE_SOURCES = ['il-bank', 'il-credit', 'isracard'];

/** US sources that come from exported files — superseded by Teller when it has the year. */
export const US_FILE_SOURCES = ['bank', 'credit'];

/** Which file sources each API source stands in for. */
export const API_REPLACES = { moneytor: IL_FILE_SOURCES, simplefin: US_FILE_SOURCES };

export const SOURCE_TYPES = SOURCES.map((s) => s.type);

/** Sources filled by importing or syncing — the ones the file screens manage. */
export const IMPORTED_SOURCES = SOURCES.filter((s) => !s.manual);

const BY_TYPE = Object.fromEntries(SOURCES.map((s) => [s.type, s]));

/** Registry entry for a source, with a safe fallback for unknown keys. */
export const sourceInfo = (type) =>
  BY_TYPE[type] ?? { type, label: type, icon: '📄', desc: '', currency: 'USD', badge: 'bg-gray-100 text-gray-600' };

export const sourceLabel = (type) => sourceInfo(type).label;

/** [{value, label}] for the filter controls. */
export const SOURCE_OPTS = SOURCES.map((s) => ({ value: s.type, label: s.label }));
