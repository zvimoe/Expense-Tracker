// Moneytor API client — pulls Israeli bank and card transactions straight from
// https://app.moneytor.co.il instead of exported files.
//
// API reference: https://app.moneytor.co.il/docs (OpenAPI at /openapi.json)
//   Auth      Authorization: Bearer <JWT>, created under Settings → API
//   Endpoint  GET /api/v1/transactions?from=YYYY-MM-DD&to=YYYY-MM-DD&limit&offset
//   Paging    newest first; follow nextOffset until it is null
//   Limits    30 requests/hour, 300/day per user; tokens expire after 6 months
//
// The token lives only in the main process, encrypted with the OS keychain
// (Electron safeStorage). The renderer can set or clear it but never read it.
//
// Synced rows are stored raw, one JSON file per year:
//   data/<year>/sources/moneytor/moneytor.json
// so the renderer's parser decides how they map onto the app's model and a
// change there never needs a re-sync.

const { app, safeStorage } = require('electron');
const path = require('path');
const fs   = require('fs');

const BASE_URL   = 'https://app.moneytor.co.il';
const PAGE_LIMIT = 2000;    // the API's maximum page size
const MAX_PAGES  = 50;      // safety stop: 100k rows

const tokenPath = () => path.join(app.getPath('userData'), 'moneytor-token.bin');

// ── Token storage ─────────────────────────────────────────────────────────

function saveToken(token) {
  const clean = String(token ?? '').trim().replace(/^Bearer\s+/i, '');
  if (!clean) throw new Error('The token is empty');
  if (clean.split('.').length !== 3) {
    throw new Error('That does not look like a Moneytor API token (expected a JWT: three parts separated by dots)');
  }
  const bytes = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(clean)
    : Buffer.from('plain:' + clean, 'utf-8');
  fs.writeFileSync(tokenPath(), bytes);
}

function readToken() {
  const p = tokenPath();
  if (!fs.existsSync(p)) return null;
  const bytes = fs.readFileSync(p);
  const asText = bytes.toString('utf-8');
  if (asText.startsWith('plain:')) return asText.slice('plain:'.length);
  try {
    return safeStorage.decryptString(bytes);
  } catch {
    return null;
  }
}

function clearToken() {
  if (fs.existsSync(tokenPath())) fs.unlinkSync(tokenPath());
}

/** Read the token's expiry from its payload (no verification — display only). */
function tokenExpiry(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf-8'));
    return payload.exp ? new Date(payload.exp * 1000).toISOString() : null;
  } catch {
    return null;
  }
}

// ── HTTP ──────────────────────────────────────────────────────────────────

async function apiGet(pathname, params = {}) {
  const token = readToken();
  if (!token) throw new Error('No Moneytor API token saved yet');

  const url = new URL(pathname, BASE_URL);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }

  let res;
  try {
    res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
  } catch (err) {
    throw new Error(`Could not reach Moneytor: ${err.message}`);
  }

  let body = null;
  try { body = await res.json(); } catch {}

  if (!res.ok || body?.ok === false) {
    const msg = body?.message || body?.error || res.statusText;
    if (res.status === 401 && body?.code === 'api_token_expired') {
      throw new Error('Your Moneytor API token has expired. Create a new one under Settings → API in Moneytor.');
    }
    if (res.status === 401) throw new Error('Moneytor rejected the API token. Check that it was copied in full.');
    if (res.status === 403) throw new Error('Moneytor says the API needs a Premium subscription.');
    if (res.status === 429) {
      const when = body?.resets_at ? ` Try again after ${new Date(body.resets_at).toLocaleString()}.` : '';
      throw new Error(`Moneytor API limit reached (${body?.limit || 'rate'} limit).${when}`);
    }
    throw new Error(`Moneytor error ${res.status}: ${msg}`);
  }

  return body;
}

/** Every transaction between two ISO dates (inclusive), following pagination. */
async function fetchTransactions(from, to) {
  const all = [];
  let offset = 0;
  let requests = 0;

  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await apiGet('/api/v1/transactions', { from, to, limit: PAGE_LIMIT, offset });
    requests++;
    all.push(...(Array.isArray(body.transactions) ? body.transactions : []));
    if (body.nextOffset == null || !body.hasMore) break;
    offset = body.nextOffset;
  }

  return { transactions: all, requests };
}

// ── Filing by year ────────────────────────────────────────────────────────

/**
 * The date a row belongs to. The purchase date (transactionDate) comes first,
 * the same choice the file importer makes, so a December purchase charged in
 * January stays in December. Keep in step with src/utils/parsers/MoneytorParser.js
 */
const primaryDate = (t) => t.transactionDate || t.date || t.bookingDate || t.valueDate || '';

const yearOf = (t) => {
  const m = String(primaryDate(t)).match(/^(\d{4})-/);
  return m ? Number(m[1]) : null;
};

function storePath(dataDir, year) {
  return path.join(dataDir, String(year), 'sources', 'moneytor', 'moneytor.json');
}

function readStore(dataDir, year) {
  const p = storePath(dataDir, year);
  try {
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'));
  } catch {}
  return null;
}

/**
 * Merge rows into a year's store by Moneytor id. Rows already stored but not
 * in this batch are kept: the API's history window may be shorter than what
 * was synced before, and losing old months to a later sync would be silent.
 */
function upsertYear(dataDir, year, rows, syncedAt, direct) {
  const existing = readStore(dataDir, year);
  const byId = new Map((existing?.transactions ?? []).map((t) => [t.id, t]));
  let added = 0;
  for (const r of rows) {
    if (!byId.has(r.id)) added++;
    byId.set(r.id, r);
  }

  const transactions = [...byId.values()].sort((a, b) =>
    String(primaryDate(b)).localeCompare(String(primaryDate(a))));

  const p = storePath(dataDir, year);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  // `fullSync` marks a year that was synced on its own. Only such a year takes
  // spill-over rows from a neighbouring year's sync (see syncYear).
  const fullSync = !!(direct || existing?.fullSync);
  fs.writeFileSync(p, JSON.stringify({ syncedAt, fullSync, transactions }, null, 2), 'utf-8');

  return { year, total: transactions.length, added, updated: rows.length - added };
}

/**
 * Pull one calendar year from Moneytor and file every row under its own year.
 * The window runs a month past year end so purchases charged in January are
 * caught even if the API filters on the charge date.
 */
async function syncYear(dataDir, year) {
  const y = Number(year);
  const from = `${y}-01-01`;
  const to   = `${y + 1}-01-31`;

  const { transactions, requests } = await fetchTransactions(from, to);
  const syncedAt = new Date().toISOString();

  const byYear = new Map();
  let undated = 0;
  for (const t of transactions) {
    if (!t || !t.id) continue;
    const ty = yearOf(t);
    if (!ty) { undated++; continue; }
    if (!byYear.has(ty)) byYear.set(ty, []);
    byYear.get(ty).push(t);
  }

  const years = [];
  let skipped = 0;
  for (const [ty, rows] of byYear) {
    // A row dated to a neighbouring year (a Dec 30 purchase charged Jan 1) is
    // only filed there if that year was itself synced from Moneytor. Otherwise
    // a single stray row would make the year look "on Moneytor" and switch
    // off its Israeli files, and it is in those files already anyway.
    if (ty !== y && !readStore(dataDir, ty)?.fullSync) { skipped += rows.length; continue; }
    years.push(upsertYear(dataDir, ty, rows, syncedAt, ty === y));
  }

  const accounts = [...new Set(transactions.map((t) => t.accountNumber).filter(Boolean))];

  return { from, to, fetched: transactions.length, undated, skipped, requests, years, accounts };
}

/** A cheap call to confirm the token works and list the bank accounts. */
async function testConnection() {
  const body = await apiGet('/api/v1/assets');
  const banks = (body.assets ?? [])
    .filter((a) => a.form === 'bank')
    .map((a) => ({ name: a.name || a.bank || 'Bank account', updatedAt: a.updatedAt ?? null }));
  return { ok: true, asOf: body.asOf ?? null, bankAccounts: banks, totalAssets: body.count ?? (body.assets ?? []).length };
}

function status(dataDir) {
  const token = readToken();
  const years = {};
  try {
    for (const y of fs.readdirSync(dataDir).filter((n) => /^\d{4}$/.test(n))) {
      const s = readStore(dataDir, y);
      if (s) years[y] = { syncedAt: s.syncedAt, count: s.transactions?.length ?? 0 };
    }
  } catch {}
  return {
    hasToken: !!token,
    expiresAt: token ? tokenExpiry(token) : null,
    encrypted: safeStorage.isEncryptionAvailable(),
    years,
  };
}

module.exports = {
  saveToken, clearToken, status, testConnection, syncYear, readStore, storePath,
};
