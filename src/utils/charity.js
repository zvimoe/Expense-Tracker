/**
 * Charity (maaser) figures for a Jewish year, Rosh Hashana to Rosh Hashana.
 *
 * Transactions are stored by calendar year, so one Jewish year is put together
 * from two of them. A year's files can also carry a few rows dated in the other
 * year (a December purchase on a January statement); see rowsOf.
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

const MATCH_DAYS = 5;   // two sources can date the same charge a few days apart

const utcDay = (t) => {
  const key = toDayKey(t.date);
  return Date.UTC(Math.floor(key / 10000), (Math.floor(key / 100) % 100) - 1, key % 100) / DAY_MS;
};
const amountKey = (t) => Number(t.amountLocal ?? t.amount ?? 0).toFixed(2);

/**
 * Every dated row of the two calendar years, each counted once. A row stored
 * under one year but dated in the other is kept only when the other year has no
 * row of the same amount within MATCH_DAYS — that one is the same transaction.
 */
function rowsOf(byYear, calendarYears) {
  const own = [];
  const strays = [];
  for (const y of calendarYears) {
    for (const t of byYear[y] || []) {
      if (toDayKey(t.date) == null) continue;
      (yearOf(t.date) === Number(y) ? own : strays).push(t);
    }
  }

  const unmatched = new Map();
  for (const t of own) {
    const k = amountKey(t);
    if (!unmatched.has(k)) unmatched.set(k, []);
    unmatched.get(k).push({ day: utcDay(t), year: yearOf(t.date) });
  }
  const extra = strays.filter((t) => {
    const same = unmatched.get(amountKey(t)) || [];
    const i = same.findIndex((o) => o.year === yearOf(t.date) && Math.abs(o.day - utcDay(t)) <= MATCH_DAYS);
    if (i === -1) return true;
    same.splice(i, 1);                     // each row can account for one copy
    return false;
  });
  return [...own, ...extra];
}

/**
 * Income, the tenth of it, and donations within a Jewish year.
 * @param {Object}   byYear    { [calendarYear]: resolved transactions }
 * @param {string[]} excluded  income sources (by name) left out of the tenth
 */
export function charitySummary(byYear, range, excluded = []) {
  const leftOut = new Set(excluded);
  const income = [];
  const donations = [];
  for (const t of rowsOf(byYear, range.calendarYears)) {
    const key = toDayKey(t.date);
    if (key < range.fromKey || key >= range.untilKey) continue;
    if (isIncome(t)) income.push(t);
    else if (isDonation(t)) donations.push(t);
  }
  const newestFirst = (a, b) => toDayKey(b.date) - toDayKey(a.date);
  donations.sort(newestFirst);

  const sources = new Map();
  for (const t of income) {
    const row = sources.get(t.vendor) || { vendor: t.vendor, count: 0, total: 0, counted: !leftOut.has(t.vendor) };
    row.count++;
    row.total -= t.amount || 0;            // money in is negative in the app
    sources.set(t.vendor, row);
  }

  const sumOf = (rows) => rows.reduce((sum, row) => sum + row.total, 0);
  const rows = [...sources.values()].sort((a, b) => b.total - a.total);
  const incomeTotal = sumOf(rows.filter((row) => row.counted));
  return {
    incomeTotal,
    leftOutTotal: sumOf(rows.filter((row) => !row.counted)),
    incomeSources: rows,
    tithe: Math.max(0, incomeTotal * TITHE_RATE),
    donations,
    given: donations.reduce((sum, t) => sum + (t.amount || 0), 0),   // refunds offset
  };
}

/**
 * The pledge list with one year's pledge set, or removed when `pledge` is null.
 * Entries naming a recipient come from an older version and are left alone.
 */
export const isYearPledge = (p, hebrewYear) => p.hebrewYear === hebrewYear && !p.to;
export function withYearPledge(pledges, hebrewYear, pledge) {
  const rest = pledges.filter((p) => !isYearPledge(p, hebrewYear));
  return pledge ? [...rest, { hebrewYear, ...pledge }] : rest;
}

/** A pledge in USD; shekel pledges use the rate of the day they were made. */
export function pledgeUsd(pledge) {
  const amount = Number(pledge.amount) || 0;
  if (pledge.currency !== 'ILS') return amount;
  const [y, m, d] = String(pledge.date).split('-');
  return ilsToUsd(amount, `${m}/${d}/${y}`);
}
