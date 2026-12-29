/**
 * Charity (maaser) figures for a Jewish year, Rosh Hashana to Rosh Hashana.
 *
 * Transactions are stored by calendar year, so one Jewish year is put together
 * from two of them. Each calendar year contributes only rows dated in it: its
 * files can carry a few rows from the year before, which that year already has.
 */
import { toDayKey, yearOf } from './dates.js';
import { isIncome, isDonation } from './categories.js';
import { ilsToUsd } from './exchangeRates.js';

export const TITHE_RATE = 0.1;

const DAY_MS = 86400000;
const hebrewDate = new Intl.DateTimeFormat('en-u-ca-hebrew', { timeZone: 'UTC', day: 'numeric', month: 'long' });

/** First day of Rosh Hashana (1 Tishrei) in a calendar year, as a UTC Date. */
export function roshHashana(calendarYear) {
  // It always falls between early September and early October.
  for (let ts = Date.UTC(calendarYear, 8, 1); ts < Date.UTC(calendarYear, 9, 15); ts += DAY_MS) {
    const parts = Object.fromEntries(hebrewDate.formatToParts(ts).map((p) => [p.type, p.value]));
    if (parts.day === '1' && parts.month.startsWith('Tish')) return new Date(ts);
  }
  throw new Error(`Could not find Rosh Hashana ${calendarYear}`);
}

const dayKey = (date) => toDayKey(date.toISOString().slice(0, 10));

/** { hebrewYear, start, lastDay, fromKey, untilKey, calendarYears } — untilKey is exclusive. */
export function hebrewYearRange(hebrewYear) {
  const startsIn = Number(hebrewYear) - 3761;
  const start = roshHashana(startsIn);
  const next  = roshHashana(startsIn + 1);
  return {
    hebrewYear: Number(hebrewYear),
    start,
    lastDay:  new Date(next.getTime() - DAY_MS),
    fromKey:  dayKey(start),
    untilKey: dayKey(next),
    calendarYears: [String(startsIn), String(startsIn + 1)],
  };
}

/** The Jewish year a day (YYYY-MM-DD or MM/DD/YYYY) falls in. */
export function hebrewYearOf(dateStr) {
  const y = yearOf(dateStr);
  return toDayKey(dateStr) >= dayKey(roshHashana(y)) ? y + 3761 : y + 3760;
}

/**
 * Income, the tenth of it, and donations within a Jewish year.
 * @param {Object} byYear  { [calendarYear]: resolved transactions }
 */
export function charitySummary(byYear, range) {
  const income = [];
  const donations = [];
  for (const y of range.calendarYears) {
    for (const t of byYear[y] || []) {
      const key = toDayKey(t.date);
      if (key == null || yearOf(t.date) !== Number(y)) continue;
      if (key < range.fromKey || key >= range.untilKey) continue;
      if (isIncome(t)) income.push(t);
      else if (isDonation(t)) donations.push(t);
    }
  }
  const newestFirst = (a, b) => toDayKey(b.date) - toDayKey(a.date);
  donations.sort(newestFirst);

  const sources = new Map();
  for (const t of income) {
    const row = sources.get(t.vendor) || { vendor: t.vendor, count: 0, total: 0 };
    row.count++;
    row.total -= t.amount || 0;            // money in is negative in the app
    sources.set(t.vendor, row);
  }

  const incomeTotal = income.reduce((sum, t) => sum - (t.amount || 0), 0);
  return {
    incomeTotal,
    incomeSources: [...sources.values()].sort((a, b) => b.total - a.total),
    tithe: Math.max(0, incomeTotal * TITHE_RATE),
    donations,
    given: donations.reduce((sum, t) => sum + (t.amount || 0), 0),   // refunds offset
  };
}

/** A pledge in USD; shekel pledges use the rate of the day they were made. */
export function pledgeUsd(pledge) {
  const amount = Number(pledge.amount) || 0;
  if (pledge.currency !== 'ILS') return amount;
  const [y, m, d] = String(pledge.date).split('-');
  return ilsToUsd(amount, `${m}/${d}/${y}`);
}
