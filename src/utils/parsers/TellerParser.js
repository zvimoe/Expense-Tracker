/**
 * Turns the Teller API store (data/<year>/sources/teller/teller.json, written
 * by electron/teller.js) into the app's transaction shape.
 *
 * Teller row: { id, account_id, amount: "string", date: "YYYY-MM-DD",
 *               description, status: "posted"|"pending", type,
 *               details: { category, counterparty: { name, type } },
 *               account: { name, type: "depository"|"credit", subtype, last_four, institution } }
 *
 * Sign: the app uses positive = money spent. Teller's docs call `amount`
 * "signed" without saying which way, so the direction is worked out per
 * account from the data itself (see spendSign) instead of being assumed.
 *
 * Vendor: `description` is the raw statement text — the same text the bank's
 * CSV export carries — so the shared vendor mappings written for the files
 * keep matching. Teller's cleaner counterparty name is kept as `counterparty`.
 */

/** Teller categories → the categories this app already uses. */
const CATEGORY_MAP = {
  accommodation: 'Vacation',
  advertising:   'Other',
  bar:           'Dining',
  charity:       'Donations',
  clothing:      'Clothing',
  dining:        'Dining',
  education:     'Education',
  electronics:   'Merchandise',
  entertainment: 'Entertainment',
  fuel:          'Gas/Automotive',
  general:       'Other',
  groceries:     'Groceries',
  health:        'Health Care',
  home:          'House',
  income:        'Income',
  insurance:     'Insurance',
  investment:    'Investment',
  loan:          'Other',
  office:        'Merchandise',
  phone:         'Phone/Cable',
  service:       'Other',
  shopping:      'Merchandise',
  software:      'Online Shopping',
  sport:         'Entertainment',
  tax:           'Other',
  transport:     'Transportation',
  transportation:'Transportation',
  utilities:     'Utilities',
};

// Paying the card bill. Both sides are Payment/Credit so the purchases on the
// card are the only thing counted (see utils/categories.js).
const CARD_PAYMENT = /(CAPITAL ONE.*(PMT|PYMT|CRCARDPMT|PAYMENT))|AUTOPAY PYMT|MOBILE PYMT|ONLINE PYMT|PAYMENT\s*-?\s*THANK YOU/i;

/** YYYY-MM-DD → MM/DD/YYYY */
function isoToUs(iso) {
  const m = String(iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : '';
}

const titleCase = (s) => String(s).split(/[_\s]+/).filter(Boolean)
  .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

/**
 * +1 if a positive Teller amount means money spent on this account, -1 if a
 * negative one does. Spending is the most common kind of row on any account a
 * household uses, so whichever sign most non-payment rows carry is "spent".
 * Ties and empty accounts fall back to negative = money out.
 */
function spendSign(rows) {
  let pos = 0, neg = 0;
  for (const r of rows) {
    if (CARD_PAYMENT.test(r.description || '')) continue;
    const n = Number(r.amount);
    if (n > 0) pos++; else if (n < 0) neg++;
  }
  return pos > neg ? 1 : -1;
}

export class TellerParser {
  parse(content, source) {
    let store;
    try {
      store = JSON.parse(content);
    } catch (err) {
      return Promise.reject(new Error(`Teller data is not valid JSON: ${err.message}`));
    }
    const rows = Array.isArray(store?.transactions) ? store.transactions : [];

    // Work out the sign once per account.
    const byAccount = new Map();
    for (const r of rows) {
      const k = r.account_id || r.account?.id || '';
      if (!byAccount.has(k)) byAccount.set(k, []);
      byAccount.get(k).push(r);
    }
    const sign = new Map([...byAccount].map(([k, list]) => [k, spendSign(list)]));

    const transactions = rows.map((r) => {
      const acct   = r.account || {};
      const date   = isoToUs(r.date);
      const vendor = String(r.description ?? '').trim()
        || String(r.details?.counterparty?.name ?? '').trim() || 'Bank transaction';
      const spent  = Number(r.amount || 0) * (sign.get(r.account_id || acct.id || '') ?? -1);

      const tellerCat = String(r.details?.category ?? '').toLowerCase();
      const category = CARD_PAYMENT.test(vendor)
        ? 'Payment/Credit'
        : CATEGORY_MAP[tellerCat] || (tellerCat ? titleCase(tellerCat) : 'Uncategorized');

      return {
        id:             `teller-${r.id}`,
        date,
        vendor,
        originalVendor: vendor,
        counterparty:   r.details?.counterparty?.name ?? '',
        amount:         Math.round(spent * 100) / 100,
        category,
        tellerCategory: r.details?.category ?? '',
        pending:        r.status === 'pending',
        account:        [acct.institution, acct.name, acct.last_four ? `··${acct.last_four}` : '']
                          .filter(Boolean).join(' '),
        accountType:    acct.type || '',
        source,
        currency:       'USD',
      };
    }).filter((t) => t.date && (t.vendor || t.amount));

    return Promise.resolve(transactions);
  }
}
