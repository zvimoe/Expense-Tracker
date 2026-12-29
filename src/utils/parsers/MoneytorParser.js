import { ilsToUsd } from '../exchangeRates.js';

/**
 * Turns the Moneytor API store (data/<year>/sources/moneytor/moneytor.json,
 * written by electron/moneytor.js) into the app's transaction shape.
 *
 * Moneytor row:  { id, date, bookingDate, transactionDate, valueDate, amount,
 *                  currency, description, extra_info, category, accountId,
 *                  accountNumber, type }
 *
 * Differences from the file parsers that matter:
 *   - Moneytor's amount is negative for money out. The app uses positive =
 *     spent, so the sign is flipped.
 *   - The vendor is `description`, the same text the bank shows, so the shared
 *     vendor mappings apply to it exactly as they do to imported files.
 *   - Moneytor's own category is kept as the starting category (tidied up), so
 *     anything the mappings don't cover still lands somewhere meaningful.
 */

/** Moneytor categories that mean "paying the card bill" — see utils/categories.js */
const CARD_PAYMENT_CATEGORIES = ['CREDIT_CARD_CHECKING', 'CREDIT_CARD_PAYMENT'];

/**
 * Moneytor's categories translated to the ones this app already uses, so a
 * row no vendor mapping covers still lands in a familiar bucket. A vendor
 * mapping always wins over this. Anything not listed is tidied up as-is.
 */
const CATEGORY_MAP = {
  GROCERIES:                 'Groceries',
  RESTAURANT:                'Dining',
  'COFFEE_&_SNACKS':         'Dining',
  CHARITY:                   'Donations',
  'CLOTHES_&_ACCESSORIES':   'Clothing',
  ELECTRONICS:               'Merchandise',
  SHOPPING_OTHER:            'Merchandise',
  'FURNITURE_&_INTERIOR':    'House',
  HOME:                      'House',
  MORTGAGE:                  'House',
  HEALTHCARE:                'Health Care',
  PHARMACY:                  'Health Care',
  EYECARE:                   'Health Care',
  COMMUNICATIONS:            'Phone/Cable',
  'CAR_&_FUEL':              'Gas/Automotive',
  TAXI:                      'Transportation',
  TRANSPORT_OTHER:           'Transportation',
  SALARY:                    'Income',
  GIFTS:                     'Gifts',
  EDUCATION:                 'Education',
  INSURANCE:                 'Insurance',
  'INSURANCE_&_FEES':        'Insurance',
  FEES:                      'Bank Fees',
  'CULTURE_&_EVENTS':        'Entertainment',
  'BOOKS_&_GAMES':           'Entertainment',
  LEISURE_OTHER:             'Entertainment',
  'SPORTS_&_FITNESS':        'Memberships',
  OTHER:                     'Other',
};

/** "BANK_TRANSFER" → "Bank Transfer", "COFFEE_&_SNACKS" → "Coffee & Snacks" */
function tidyCategory(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return 'IL Uncategorized';
  const key = s.toUpperCase();
  if (CARD_PAYMENT_CATEGORIES.includes(key)) return 'Payment/Credit';
  if (CATEGORY_MAP[key]) return CATEGORY_MAP[key];
  if (!/^[A-Z0-9_&\s-]+$/.test(s)) return s;
  return s.toLowerCase().split(/[_\s]+/).filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

// Generic transfer descriptions that say nothing about who was paid. For these
// the note Moneytor carries in extra_info names the person or the purpose.
// Keep in step with TRANSFER_DESC in ILBankParser.js
const TRANSFER_DESC = /^(העברה(?! לבנק אחר)|bit\b|paybox\b)/i;

const transferLabel = (desc) =>
  /bit/i.test(desc) ? 'Bit' : /paybox/i.test(desc) ? 'PayBox' : 'Transfer';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/^[\s.:;,-]+|[\s.:;,-]+$/g, '').trim();

/**
 * Who or what a transfer was for, from Moneytor's extra_info:
 *   "שם המוטב: ישראל ישראלי"                         → recipient
 *   "שם המוטב: פלונית אלמונית, סיבת העברה: תשלום לדוגמה"   → recipient – reason
 *   ". סוג עסקה: חיוב. שם משלם: ישראל ישראלי. ..."   → payer
 *   "עבור מתנה (הערת לקוח)"                         → the customer's own note
 * Returns '' when the note holds nothing useful ("סוג עסקה: רגילה").
 */
export function transferParty(extra) {
  const s = String(extra ?? '');
  const payee  = s.match(/שם המוטב:\s*([^,;.]+)/);
  const reason = s.match(/סיבת העברה:\s*([^,;.]+)/);
  const payer  = s.match(/שם משלם:\s*([^,;.]+)/);
  const note   = s.match(/^(.*?)\s*\(הערת לקוח\)/);

  const who = clean(payee?.[1] || payer?.[1] || '');
  const why = clean(reason?.[1] || '');
  if (who) return why ? `${who} – ${why}` : who;
  if (note && clean(note[1])) return clean(note[1]);
  return '';
}

/**
 * The vendor to show. A generic transfer becomes "Bit · <name>" or
 * "Transfer · <note>" when the note says who it was; otherwise the bank's
 * own description is kept.
 */
function vendorFor(r) {
  const desc = String(r.description ?? '').trim() || String(r.extra_info ?? '').trim() || 'Bank transaction';
  if (!TRANSFER_DESC.test(desc)) return desc;
  const party = transferParty(r.extra_info);
  return party ? `${transferLabel(desc)} · ${party}` : desc;
}

/** YYYY-MM-DD → MM/DD/YYYY, the app's date format. */
function isoToUs(iso) {
  const m = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}

/** Same choice as electron/moneytor.js: purchase date first. */
const primaryDate = (t) => t.transactionDate || t.date || t.bookingDate || t.valueDate || '';

/**
 * Drop pending card charges whose final copy has arrived. Moneytor sends a
 * card purchase first without a valueDate, then again under a new id once it
 * is final, and the store keeps both. Each final row replaces one pending row
 * at most, so real repeat purchases stay. The shop name is compared by its
 * start because the pending copy can be cut short.
 */
export function dropSettledPending(rows) {
  const name = (r) => String(r.description ?? '').replace(/\s+/g, ' ').trim();
  const keyOf = (r) => [r.accountId, primaryDate(r), Number(r.amount), r.currency].join('|');

  const settled = new Map();
  for (const r of rows) {
    if (r.type !== 'CARD' || !r.valueDate) continue;
    if (!settled.has(keyOf(r))) settled.set(keyOf(r), []);
    settled.get(keyOf(r)).push(r);
  }

  return rows.filter((r) => {
    if (r.type !== 'CARD' || r.valueDate) return true;
    const pending = name(r);
    if (!pending) return true;
    const matches = settled.get(keyOf(r)) ?? [];
    // An exact name first, so a shortened one cannot take another row's match
    let i = matches.findIndex((m) => name(m) === pending);
    if (i < 0) i = matches.findIndex((m) => name(m).startsWith(pending));
    if (i < 0) return true;
    matches.splice(i, 1);
    return false;
  });
}

export class MoneytorParser {
  parse(content, source) {
    let store;
    try {
      store = JSON.parse(content);
    } catch (err) {
      return Promise.reject(new Error(`Moneytor data is not valid JSON: ${err.message}`));
    }

    const rows = dropSettledPending(Array.isArray(store?.transactions) ? store.transactions : []);

    const transactions = rows.map((r) => {
      const date     = isoToUs(primaryDate(r));
      const vendor   = vendorFor(r);
      const rawVendor = String(r.description ?? '').trim();
      const currency = String(r.currency || 'ILS').toUpperCase();
      const spent    = -Number(r.amount || 0);   // Moneytor: negative = money out

      const amountUsd = currency === 'USD' ? spent : ilsToUsd(spent, date);
      const last4     = String(r.accountNumber ?? '').replace(/\D/g, '').slice(-4);

      return {
        id:             `moneytor-${r.id}`,
        date,
        vendor,
        originalVendor: vendor,
        // The bank's own text. A mapping written for it ("העברה מהחשבון",
        // "BIT") still applies when no mapping names the person.
        rawVendor,
        amount:         amountUsd,
        amountLocal:    spent,
        localCurrency:  currency,
        // Transfers get one name in every source and year (see ILBankParser),
        // so hiding "Bank Transfer" hides them all. Mappings still override.
        category:       TRANSFER_DESC.test(rawVendor) ? 'Bank Transfer' : tidyCategory(r.category),
        moneytorCategory: r.category ?? '',
        account:        last4 ? `${r.type || 'Account'} ··${last4}` : (r.type || ''),
        details:        r.extra_info ?? '',
        source,
        currency:       'USD',
      };
    }).filter((t) => t.date && (t.vendor || t.amount));

    return Promise.resolve(transactions);
  }
}
