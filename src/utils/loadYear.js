/**
 * Turning one year's stored sources into a single transaction list: parse
 * every file and API store, fill SimpleFIN categories from card history, hand
 * off between files and API sources by date, and drop cross-file duplicates.
 * Kept out of App.jsx so it can be exercised without the UI.
 */
import { parseCSV, mergeSourceFiles } from './parseCSV.js';
import { SOURCE_TYPES, API_REPLACES } from './sources.js';
import { UNCATEGORIZED } from './parsers/SimpleFINParser.js';

/**
 * SimpleFIN rows arrive without categories. Give each the category the same
 * vendor had in the old Capital One card exports, when there is one. Vendor
 * mappings are applied later and still win.
 */
function fillFromCardHistory(transactions, cardCategories) {
  if (!cardCategories) return transactions;
  return transactions.map((t) => {
    if (t.source !== 'simplefin' || t.category !== UNCATEGORIZED) return t;
    const cat = cardCategories[String(t.vendor).trim().toLowerCase()];
    return cat ? { ...t, category: cat } : t;
  });
}

const DAY_MS = 86400000;
const HANDOFF_DAYS = 10;   // overlap where both sources are checked against each other
const MATCH_DAYS   = 5;    // a statement date and a posted date can differ this much

/**
 * Hand off from exported files to an API source by date, so each day is
 * counted from one place only.
 *
 * An API source's history starts where its sync could reach (Moneytor: all of
 * 2026; SimpleFIN: only the last ~90 days). Its file sources (Israeli files
 * for Moneytor, US files for SimpleFIN) are used BEFORE that point and the API
 * from then on. Around the switch there are HANDOFF_DAYS where both are kept,
 * but an API row is dropped when a file row with the same amount lies within
 * MATCH_DAYS of it — files carry the purchase date, APIs often the posted
 * date, so the same charge can sit a day or two apart.
 *
 * Mutates the `transactions` of the given files; returns [{api, from}] for display.
 */
export function applyHandoff(files) {
  const when = (t) => Date.parse(t.date);
  const amountKey = (t) => Math.abs(Number(t.amountLocal ?? t.amount ?? 0)).toFixed(2);
  const handoffs = [];

  for (const [api, replaced] of Object.entries(API_REPLACES)) {
    const apiFiles  = files.filter((f) => f.type === api);
    const fileFiles = files.filter((f) => replaced.includes(f.type));
    const apiDates  = apiFiles.flatMap((f) => f.transactions.map(when)).filter(Number.isFinite);
    if (!apiDates.length || !fileFiles.length) continue;

    const start   = Math.min(...apiDates);
    const handoff = start + HANDOFF_DAYS * DAY_MS;

    // Files: everything before the handoff point.
    const byAmount = new Map();
    for (const f of fileFiles) {
      f.transactions = f.transactions.filter((t) => !(when(t) >= handoff));
      for (const t of f.transactions) {
        const ts = when(t);
        if (!Number.isFinite(ts) || ts < start - MATCH_DAYS * DAY_MS) continue;
        const k = amountKey(t);
        if (!byAmount.has(k)) byAmount.set(k, []);
        byAmount.get(k).push(ts);
      }
    }

    // API: everything from the handoff point, plus overlap rows no file has.
    for (const f of apiFiles) {
      f.transactions = f.transactions.filter((t) => {
        const ts = when(t);
        if (!(ts < handoff)) return true;
        return !(byAmount.get(amountKey(t)) ?? []).some((x) => Math.abs(x - ts) <= MATCH_DAYS * DAY_MS);
      });
    }

    handoffs.push({ api, from: new Date(start).toLocaleDateString() });
  }

  return handoffs;
}

/**
 * Parse every imported file of every source and merge them into one list.
 * A source can hold many files — one per account, or one per month — so each
 * is parsed on its own and duplicates between overlapping exports are dropped.
 */
export async function parseYearFiles(sourceFiles, enabledSources, cardCategories) {
  const files = [];
  // A source switched off for this year (e.g. Israeli files once Moneytor has
  // the same accounts) is skipped entirely. No list at all means "everything".
  const enabled = Array.isArray(enabledSources) ? new Set(enabledSources) : null;

  for (const type of SOURCE_TYPES) {
    if (enabled && !enabled.has(type)) continue;
    for (const file of sourceFiles?.[type] ?? []) {
      if (!file.content) continue;
      files.push({
        type,
        name:         `${type}/${file.name}`,
        transactions: fillFromCardHistory(await parseCSV(file.content, type), cardCategories),
      });
    }
  }

  const handoffs = applyHandoff(files);
  return { ...mergeSourceFiles(files), handoffs };
}
