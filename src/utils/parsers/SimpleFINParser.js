/**
 * Turns the SimpleFIN store (data/<year>/sources/simplefin/simplefin.json,
 * written by electron/simplefin.js) into the app's transaction shape.
 *
 * SimpleFIN row: { id, posted (unix), transacted_at? (unix), amount: "string",
 *                  description, pending?, extra?, account_id,
 *                  account: { name, institution, currency } }
 *
 * - SimpleFIN amounts are positive for money IN; the app uses positive =
 *   money spent, so the sign is flipped. This holds for cards too: a purchase
 *   lowers the balance, so it arrives negative.
 * - The vendor is `description`, the statement text the CSV exports also
 *   carry, so the shared vendor mappings keep matching.
 * - SimpleFIN has no category field. Rows start as Uncategorized (or with a
 *   category if the server put one in `extra`); App.jsx then fills them in
 *   from the categories the same vendor had in the old card exports, and the
 *   vendor mappings apply on top as usual.
 */

/** Paying the card bill — both sides are Payment/Credit (see utils/categories.js). */
// SimpleFIN shortens checking-side payments to a bare "CAPITAL ONE".
const CARD_PAYMENT = /^CAPITAL ONE$|(CAPITAL ONE.*(PMT|PYMT|CRCARDPMT|PAYMENT))|AUTOPAY PYMT|MOBILE PYMT|ONLINE PYMT|PAYMENT\s*-?\s*THANK YOU/i;

export const UNCATEGORIZED = 'Uncategorized';

/** unix seconds → MM/DD/YYYY, in UTC so the day never shifts */
function unixToUs(sec) {
  const n = Number(sec);
  if (!n) return '';
  const d = new Date(n * 1000);
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

export class SimpleFINParser {
  parse(content, source) {
    let store;
    try {
      store = JSON.parse(content);
    } catch (err) {
      return Promise.reject(new Error(`SimpleFIN data is not valid JSON: ${err.message}`));
    }
    const rows = Array.isArray(store?.transactions) ? store.transactions : [];

    const transactions = rows.map((r) => {
      const acct   = r.account || {};
      const date   = unixToUs(r.transacted_at || r.posted);
      const vendor = String(r.description ?? '').trim()
        || String(r.payee ?? '').trim() || 'Bank transaction';
      const spent  = -Number(r.amount || 0);
      const extraCat = typeof r.extra?.category === 'string' ? r.extra.category.trim() : '';

      return {
        id:             `simplefin-${r.account_id}-${r.id}`,
        date,
        vendor,
        originalVendor: vendor,
        amount:         Math.round(spent * 100) / 100,
        category:       CARD_PAYMENT.test(vendor) ? 'Payment/Credit' : (extraCat || UNCATEGORIZED),
        pending:        !!r.pending,
        // SimpleFIN shortens descriptions ("ACME PAYROLL" for the file's
        // "Deposit from ACME PAYROLL SENDER"); let rules match on that.
        fuzzyRules:     true,
        account:        [acct.institution, acct.name].filter(Boolean).join(' '),
        source,
        currency:       'USD',
      };
    }).filter((t) => t.date && (t.vendor || t.amount));

    return Promise.resolve(transactions);
  }
}
