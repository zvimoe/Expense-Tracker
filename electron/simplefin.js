// SimpleFIN Bridge client — pulls US bank and card transactions (Capital One).
//
// Protocol: https://www.simplefin.org/protocol.html
// Guide:    https://beta-bridge.simplefin.org/info/developers
//
//   1. The user makes a Setup Token on the Bridge ("New app connection").
//      It is base64 of a claim URL: https://…/simplefin/claim/<token>
//   2. POST to the claim URL once → the body is the Access URL,
//      https://<user>:<password>@<host>/simplefin
//   3. GET <access>/accounts?version=2&start-date&end-date&pending=1
//      with HTTP Basic auth taken from the Access URL.
//
//   Limits  start-date → end-date may span at most 90 days per request;
//           about 24 requests a day (going far over gets the token disabled).
//   Amounts numeric strings, positive = money in.
//
// The Access URL is a credential. It is kept encrypted with the OS keychain
// (Electron safeStorage) in the main process and never reaches the renderer.
//
// Synced rows are stored raw, one JSON file per year:
//   data/<year>/sources/simplefin/simplefin.json

const { app, safeStorage } = require('electron');
const path = require('path');
const fs   = require('fs');

const WINDOW_DAYS  = 90;   // the Bridge's maximum span per request
const OVERLAP_DAYS = 5;    // re-read the edge of the previous window
const RECENT_DAYS  = 30;   // how far before the last sync a quick sync re-reads
const DAY = 86400;

const credPath = () => path.join(app.getPath('userData'), 'simplefin.bin');

// ── Encrypted Access URL ──────────────────────────────────────────────────

function readAccess() {
  const p = credPath();
  if (!fs.existsSync(p)) return null;
  const bytes = fs.readFileSync(p);
  const text = bytes.toString('utf-8');
  try {
    return text.startsWith('plain:') ? text.slice(6) : safeStorage.decryptString(bytes);
  } catch {
    return null;
  }
}

function writeAccess(url) {
  const bytes = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(url)
    : Buffer.from('plain:' + url, 'utf-8');
  fs.writeFileSync(credPath(), bytes);
}

function forget() {
  if (fs.existsSync(credPath())) fs.unlinkSync(credPath());
}

/** Split an Access URL into a base URL and a Basic auth header. */
function splitAccess(access) {
  const u = new URL(access);
  const auth = 'Basic ' + Buffer.from(
    `${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`
  ).toString('base64');
  u.username = ''; u.password = '';
  return { base: u.toString().replace(/\/$/, ''), auth };
}

// ── Claiming a Setup Token ────────────────────────────────────────────────

/**
 * Exchange a Setup Token for an Access URL and store it. A Setup Token works
 * once: claiming it twice returns 403, which usually means it was already used.
 */
async function claim(setupToken) {
  const raw = String(setupToken ?? '').trim();
  if (!raw) throw new Error('The setup token is empty');

  let claimUrl;
  try {
    claimUrl = Buffer.from(raw, 'base64').toString('utf-8').trim();
    new URL(claimUrl);
  } catch {
    throw new Error('That does not look like a SimpleFIN setup token');
  }
  const u = new URL(claimUrl);
  if (u.protocol !== 'https:' || !/(^|\.)simplefin\.org$/i.test(u.hostname) || !u.pathname.includes('/claim/')) {
    throw new Error('That setup token does not point at SimpleFIN Bridge — make a new one under "New app connection"');
  }

  let res;
  try {
    res = await fetch(claimUrl, { method: 'POST', headers: { 'Content-Length': '0' } });
  } catch (err) {
    throw new Error(`Could not reach SimpleFIN: ${err.message}`);
  }
  const body = (await res.text()).trim();
  if (res.status === 403) {
    throw new Error('SimpleFIN says this setup token was already used. Make a new one under "New app connection" — and if you did not use it yourself, disable the old one there.');
  }
  if (!res.ok) throw new Error(`SimpleFIN error ${res.status}: ${body.slice(0, 200)}`);

  let access;
  try { access = new URL(body); } catch { throw new Error('SimpleFIN returned something other than an access URL'); }
  if (access.protocol !== 'https:' || !access.username) throw new Error('SimpleFIN returned an unexpected access URL');

  writeAccess(body);
}

// ── Fetching ──────────────────────────────────────────────────────────────

async function getAccounts(params) {
  const access = readAccess();
  if (!access) throw new Error('Connect SimpleFIN first (paste a setup token)');
  const { base, auth } = splitAccess(access);

  const qs = new URLSearchParams({ version: '2', ...params }).toString();
  let res;
  try {
    res = await fetch(`${base}/accounts?${qs}`, { headers: { Authorization: auth, Accept: 'application/json' } });
  } catch (err) {
    throw new Error(`Could not reach SimpleFIN: ${err.message}`);
  }
  if (res.status === 403) {
    throw new Error('SimpleFIN refused access — the app connection may have been disabled. Make a new setup token and connect again.');
  }
  if (res.status === 402) throw new Error('SimpleFIN says the subscription needs paying (Billing on the Bridge site).');
  const text = await res.text();
  if (!res.ok) throw new Error(`SimpleFIN error ${res.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

/** Messages the server sends alongside data (bank needs re-login, rate warnings…). */
function serverMessages(set) {
  const out = [];
  for (const e of set?.errlist ?? []) out.push(e?.msg || e?.message || e?.code || JSON.stringify(e));
  for (const e of set?.errors ?? []) out.push(typeof e === 'string' ? e : JSON.stringify(e));
  return [...new Set(out)];
}

/** Connections and accounts, without transactions — one cheap request. */
async function testConnection() {
  const set = await getAccounts({ 'balances-only': '1' });
  const conns = new Map((set.connections ?? []).map((c) => [c.conn_id, c.name || c.org_name || '']));
  return {
    accounts: (set.accounts ?? []).map((a) => ({
      name: a.name,
      institution: conns.get(a.conn_id) || a.org?.name || '',
      balance: a.balance,
      currency: a.currency,
    })),
    messages: serverMessages(set),
  };
}

// ── Sync ──────────────────────────────────────────────────────────────────

const storePath = (dataDir, year) => path.join(dataDir, String(year), 'sources', 'simplefin', 'simplefin.json');

function readStore(dataDir, year) {
  try {
    const p = storePath(dataDir, year);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'));
  } catch {}
  return null;
}

/** When the transaction happened: transacted_at, else posted (0 for pending). */
const whenOf = (t) => Number(t.transacted_at || t.posted || 0);

const yearOf = (t) => {
  const s = whenOf(t);
  return s ? new Date(s * 1000).getUTCFullYear() : null;
};

/**
 * Pull one calendar year, in 90-day windows (the Bridge's limit), and merge
 * it into that year's store.
 *
 * Rows are keyed by account + transaction id. Pending rows from an earlier
 * sync are dropped for the accounts just fetched before merging: once a charge
 * posts it may come back under a new id, and the old pending copy would count
 * the same purchase twice.
 *
 * `recentOnly` reads just the time since the last sync (plus RECENT_DAYS for
 * late-posting charges). A full year costs about five of the ~24 requests
 * allowed per day; this usually costs one, so it is safe to press often.
 */
async function syncYear(dataDir, year, { recentOnly = false } = {}) {
  const y = Number(year);
  const yearStart = Date.UTC(y, 0, 1) / 1000;
  const yearEnd   = Date.UTC(y + 1, 0, 1) / 1000;          // end-date is exclusive
  const now       = Math.floor(Date.now() / 1000) + DAY;
  const stop      = Math.min(yearEnd, now);
  if (stop <= yearStart) throw new Error(`${y} has not started yet`);

  const existing = readStore(dataDir, y);
  const lastSync = Math.floor(Date.parse(existing?.syncedAt) / 1000);
  const readFrom = recentOnly && existing?.fullSync && lastSync
    ? Math.max(yearStart, Math.min(lastSync, stop) - RECENT_DAYS * DAY)
    : yearStart;

  const accounts = new Map();
  const conns    = new Map();
  const rows     = new Map();
  const messages = [];
  let requests = 0;

  // Windows overlap by a few days, as the guide suggests; rows that land
  // twice are de-duplicated by id below. Each request stays within 90 days.
  const step = (WINDOW_DAYS - OVERLAP_DAYS) * DAY;
  for (let from = readFrom; from < stop; from += step) {
    const start = Math.max(readFrom, from - OVERLAP_DAYS * DAY);
    const end   = Math.min(from + step, stop);
    const set = await getAccounts({
      'start-date': String(start),
      'end-date':   String(end),
      pending:      '1',
    });
    requests++;
    messages.push(...serverMessages(set));
    for (const c of set.connections ?? []) conns.set(c.conn_id, c.name || c.org_name || '');

    for (const a of set.accounts ?? []) {
      const info = {
        id: a.id, name: a.name, currency: a.currency, conn_id: a.conn_id,
        institution: conns.get(a.conn_id) || a.org?.name || '',
      };
      accounts.set(a.id, info);
      for (const t of a.transactions ?? []) {
        rows.set(`${a.id}:${t.id}`, { ...t, account_id: a.id, account: info });
      }
    }
  }

  const fetched = [...rows.values()].filter((t) => yearOf(t) === y);
  const fetchedAccounts = new Set(accounts.keys());

  const merged = new Map(
    (existing?.transactions ?? [])
      .filter((t) => !(t.pending && fetchedAccounts.has(t.account_id)))
      .map((t) => [`${t.account_id}:${t.id}`, t])
  );
  let added = 0;
  for (const t of fetched) {
    const k = `${t.account_id}:${t.id}`;
    if (!merged.has(k)) added++;
    merged.set(k, t);
  }

  const transactions = [...merged.values()].sort((a, b) => whenOf(b) - whenOf(a));
  const accountList = new Map((existing?.accounts ?? []).map((a) => [a.id, a]));
  for (const a of accounts.values()) accountList.set(a.id, a);

  const p = storePath(dataDir, y);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify({
    syncedAt: new Date().toISOString(),
    fullSync: true,
    accounts: [...accountList.values()],
    transactions,
  }, null, 2), 'utf-8');

  const first = fetched.length ? new Date(Math.min(...fetched.map(whenOf)) * 1000).toISOString().slice(0, 10) : null;

  return {
    fetched: fetched.length, added, total: transactions.length, requests,
    earliest: first,
    accounts: [...accounts.values()].map((a) => [a.institution, a.name].filter(Boolean).join(' ')),
    messages: [...new Set(messages)],
  };
}

function status(dataDir) {
  const years = {};
  try {
    for (const y of fs.readdirSync(dataDir).filter((n) => /^\d{4}$/.test(n))) {
      const s = readStore(dataDir, y);
      if (s) years[y] = { syncedAt: s.syncedAt, count: s.transactions?.length ?? 0 };
    }
  } catch {}
  return { connected: !!readAccess(), encrypted: safeStorage.isEncryptionAvailable(), years };
}

module.exports = { claim, forget, testConnection, syncYear, status, readStore };
