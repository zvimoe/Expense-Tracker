import Papa from 'papaparse';

export function makeTransactionKey(transaction) {
  if (!transaction) return '';
  const parts = [
    transaction.id ?? '',
    transaction.transactionKey ?? '',
    transaction.source ?? '',
    transaction.date ?? '',
    transaction.originalVendor ?? transaction.vendor ?? '',
    // The shekel amount when there is one: the USD figure moves whenever the
    // exchange-rate table is updated, which would detach the override.
    transaction.amountLocal ?? transaction.amount ?? '',
    transaction.category ?? '',
    transaction.currency ?? '',
  ];
  return parts.filter((part) => part !== '' && part != null).join('::');
}

/**
 * The key an override for this row is (or would be) stored under. A row that
 * already has an override carries that override's key, because its displayed
 * category may no longer be the one the key was built from. Otherwise the
 * source's own category is used, so later rule changes don't detach it.
 */
export function overrideKeyOf(transaction) {
  if (!transaction) return '';
  return transaction.overrideKey ?? makeTransactionKey({
    ...transaction,
    category: transaction.sourceCategory ?? transaction.category,
  });
}

/**
 * The override list after giving one row this name and category. A blank value,
 * or the one the row has without an override, means "no override for that
 * field"; when neither field is left, the row's override is removed.
 */
export function upsertOverride(overrides, transaction, { vendor, category }) {
  const key = overrideKeyOf(transaction);
  const changed = (value, base) => {
    const v = String(value ?? '').trim();
    return v === String(base ?? '').trim() ? '' : v;
  };
  const entry = {
    transactionKey:   key,
    vendorOverride:   changed(vendor, transaction.baseVendor ?? transaction.vendor),
    categoryOverride: changed(category, transaction.baseCategory ?? transaction.category),
  };

  if (!entry.vendorOverride && !entry.categoryOverride) {
    return overrides.filter((o) => o.transactionKey !== key);
  }
  return overrides.some((o) => o.transactionKey === key)
    ? overrides.map((o) => (o.transactionKey === key ? entry : o))
    : [...overrides, entry];
}

/** A rule that matches any vendor text CONTAINING its `vendor` (a keyword). */
export const isKeywordRule = (m) => m?.match === 'contains';

/**
 * Parse a vendor-mapping-override CSV.
 *
 * Expected columns (case-insensitive, spaces/underscores interchangeable):
 *   vendor            – the original vendor name to match (required)
 *   mapped_vendor     – canonical name to use instead   (optional, blank = keep original)
 *   category_override – category to use instead         (optional, blank = keep original)
 *   match             – "contains" for a keyword rule   (optional, blank = exact name)
 */
export function parseMappingCSV(content) {
  const result = Papa.parse(content, {
    header: true,
    skipEmptyLines: 'greedy',
    // Normalise header: lowercase, collapse spaces/underscores
    transformHeader: (h) => h.trim().toLowerCase().replace(/[\s_]+/g, '_'),
  });

  return (result.data || [])
    .map((row) => {
      const m = {
        vendor:           (row.vendor           || '').trim(),
        mappedVendor:     (row.mapped_vendor     || '').trim(),
        categoryOverride: (row.category_override || '').trim(),
      };
      if (String(row.match || '').trim().toLowerCase() === 'contains') m.match = 'contains';
      return m;
    })
    .filter((m) => m.vendor); // must have at least the source vendor name
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const INFLOW_RULE  = /^(deposit from|zelle money received|mobile deposit)/i;
const OUTFLOW_RULE = /^(withdrawal from|zelle money sent|debit card purchase)/i;

/**
 * For rows from sources that shorten the bank's text (SimpleFIN): find the
 * rules whose vendor CONTAINS this vendor as whole words, e.g. "ACME
 * PAYROLL" inside "Deposit from ACME PAYROLL SENDER". Rules for the
 * same direction (money in / out) are preferred. Only used when those rules
 * agree on one category — an ambiguous match is left alone.
 */
function containedRule(t, exactRules) {
  const v = String(t.vendor ?? '').trim();
  if (v.length < 6) return null;
  const re = new RegExp(`(^|[^a-z0-9])${escapeRe(v.toLowerCase())}([^a-z0-9]|$)`);
  const hits = exactRules.filter((m) => m.categoryOverride && re.test(String(m.vendor).toLowerCase()));
  if (!hits.length) return null;

  const inflow = Number(t.amount) < 0;          // app convention: negative = money in
  const sameWay = hits.filter((m) => (inflow ? INFLOW_RULE : OUTFLOW_RULE).test(m.vendor));
  const pool = sameWay.length ? sameWay : hits;

  const cats = new Set(pool.map((m) => m.categoryOverride));
  if (cats.size !== 1) return null;
  const names = new Set(pool.map((m) => m.mappedVendor || ''));
  return { vendor: v, categoryOverride: [...cats][0], mappedVendor: names.size === 1 ? [...names][0] : '', contained: true };
}

/**
 * Index a rule list once for many lookups.
 *  - exact:    lowercase vendor → rule
 *  - keywords: keyword rules, longest first, so "SUPER PHARM EILAT" beats "SUPER PHARM"
 *  - category: lowercase category → the spelling most rules use, so "house"
 *              and "House" end up as one category
 */
export function buildRuleIndex(mappings = []) {
  const exact = new Map();
  const exactRules = [];
  const keywords = [];
  const spellings = new Map();

  for (const m of mappings) {
    const key = String(m?.vendor ?? '').trim().toLowerCase();
    if (!key) continue;
    if (isKeywordRule(m)) keywords.push({ ...m, needle: key });
    else { exact.set(key, m); exactRules.push(m); }

    const cat = String(m.categoryOverride ?? '').trim();
    if (cat) {
      const lc = cat.toLowerCase();
      if (!spellings.has(lc)) spellings.set(lc, new Map());
      const counts = spellings.get(lc);
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
  }
  keywords.sort((a, b) => b.needle.length - a.needle.length);

  const category = new Map();
  for (const [lc, counts] of spellings) {
    category.set(lc, [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  }
  return { exact, exactRules, keywords, category };
}

/**
 * The rule for one transaction, or null. In order:
 *   1. an exact rule for its vendor text
 *   2. an exact rule for the bank's generic text behind it (rawVendor)
 *   3. a keyword rule whose keyword appears in any of those texts
 *   4. for shortened-text sources, a longer exact rule containing it
 * Returns { rule, rename } — rename is false where renaming would merge
 * specific rows back into a generic name.
 */
export function findRule(t, index) {
  // Cash entries were typed in as a donation or income; a rule must not change that.
  if (t.source === 'cash') return null;
  const texts = [t.originalVendor, t.vendor, t.rawVendor]
    .map((x) => String(x ?? '').trim().toLowerCase())
    .filter(Boolean);

  const direct = index.exact.get(texts[0]) || index.exact.get(String(t.vendor ?? '').toLowerCase());
  if (direct) return { rule: direct, rename: true };

  const raw = t.rawVendor ? index.exact.get(String(t.rawVendor).toLowerCase()) : undefined;
  if (raw) return { rule: raw, rename: false };

  const kw = index.keywords.find((k) => texts.some((x) => x.includes(k.needle)));
  if (kw) return { rule: kw, rename: true };

  const fuzzy = t.fuzzyRules ? containedRule(t, index.exactRules) : null;
  if (fuzzy) return { rule: fuzzy, rename: true };

  return null;
}

/**
 * Apply a mapping list to a transaction array.
 * Matching is case-insensitive on the vendor name.
 *
 * - mappedVendor set     → replace t.vendor
 * - categoryOverride set → replace t.category
 * Missing / blank values leave the original field unchanged. Rows a rule
 * matched carry `ruleVendor` (the rule's vendor/keyword); others don't.
 */
export function applyMappings(transactions, mappings) {
  if (!mappings || mappings.length === 0) return transactions;
  const index = buildRuleIndex(mappings);
  const spell = (c) => (c ? index.category.get(String(c).trim().toLowerCase()) || c : c);

  return transactions.map((t) => {
    const hit = findRule(t, index);
    if (!hit) {
      const category = spell(t.category);
      return category === t.category ? t : { ...t, category };
    }
    const { rule: m, rename } = hit;
    const renamedVendor = (rename && m.mappedVendor) || t.vendor;
    return {
      ...t,
      vendor:         renamedVendor,
      originalVendor: renamedVendor !== t.vendor ? (t.originalVendor || t.vendor) : t.originalVendor,
      category:       spell(m.categoryOverride || t.category),
      sourceCategory: t.sourceCategory ?? t.category,
      ruleVendor:     m.vendor,
    };
  });
}

export function applyTransactionOverrides(transactions, overrides = []) {
  if (!overrides || overrides.length === 0) return transactions;

  const byKey = new Map(overrides.map((entry) => [entry.transactionKey, entry]));

  return transactions.map((transaction) => {
    // One-off overrides are keyed on the category the row had when they were
    // made. Try the source's own category too, so adding a rule for the same
    // vendor later doesn't silently detach the override.
    const override = byKey.get(makeTransactionKey(transaction))
      || (transaction.sourceCategory != null && transaction.sourceCategory !== transaction.category
        ? byKey.get(makeTransactionKey({ ...transaction, category: transaction.sourceCategory }))
        : undefined);
    if (!override) return transaction;

    const vendorOverride = (override.vendorOverride || '').trim();
    const categoryOverride = (override.categoryOverride || '').trim();

    return {
      ...transaction,
      vendor: vendorOverride || transaction.vendor,
      category: categoryOverride || transaction.category,
      // What the editor needs to change or undo this override later
      overrideKey:  override.transactionKey,
      baseVendor:   transaction.vendor,
      baseCategory: transaction.category,
    };
  });
}

/**
 * Serialise a mappings array back to a CSV string ready to be saved.
 */
export function exportMappingCSV(mappings) {
  return Papa.unparse({
    fields: ['vendor', 'mapped_vendor', 'category_override', 'match'],
    data: mappings.map((m) => [
      m.vendor,
      m.mappedVendor,
      m.categoryOverride,
      isKeywordRule(m) ? 'contains' : '',
    ]),
  });
}

/**
 * Collect unique vendor names from a transaction list (sorted A-Z).
 */
export function uniqueVendors(transactions) {
  const s = new Set(transactions.map((t) => t.vendor));
  return Array.from(s).sort((a, b) => a.localeCompare(b));
}

/**
 * Collect unique category names from a transaction list + any extra categories
 * already defined in the current mapping set (sorted A-Z).
 */
export function uniqueCategories(transactions, mappings = []) {
  const s = new Set(transactions.map((t) => t.category));
  for (const m of mappings) {
    if (m.categoryOverride) s.add(m.categoryOverride);
  }
  return Array.from(s).sort((a, b) => a.localeCompare(b));
}
