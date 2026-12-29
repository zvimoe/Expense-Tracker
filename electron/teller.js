// Teller API client — pulls US bank and card transactions (Capital One etc.).
//
// Docs: https://teller.io/docs/api
//   Base       https://api.teller.io
//   Auth       mTLS with the client certificate Teller issues at sign-up, plus
//              HTTP Basic with the enrollment's access token as the username
//   Accounts   GET /accounts
//   Txns       GET /accounts/:id/transactions?start_date&end_date&count&from_id
//              newest first; page backward with from_id = last id seen
//   Errors     {"error":{"code","message"}}; 404 enrollment.disconnected.* means
//              the bank login needs repairing through Teller Connect
//
// Everything secret (App ID, certificate, private key, access tokens) is kept
// in one file encrypted with the OS keychain (Electron safeStorage) and stays
// in the main process. The renderer only ever sees names and dates.
//
// Synced rows are stored raw, one JSON file per year:
//   data/<year>/sources/teller/teller.json

const { app, safeStorage } = require('electron');
const https = require('https');
const path  = require('path');
const fs    = require('fs');

const API_HOST   = 'api.teller.io';
const PAGE_COUNT = 500;
const MAX_PAGES  = 40;
const ENVIRONMENT = 'development';   // free tier, real bank data, 100 enrollments

const configPath = () => path.join(app.getPath('userData'), 'teller.bin');

// ── Encrypted config ──────────────────────────────────────────────────────

function readConfig() {
  const p = configPath();
  if (!fs.existsSync(p)) return { appId: '', cert: '', key: '', enrollments: [] };
  const bytes = fs.readFileSync(p);
  const text  = bytes.toString('utf-8');
  try {
    const json = text.startsWith('plain:') ? text.slice(6) : safeStorage.decryptString(bytes);
    const c = JSON.parse(json);
    return { appId: '', cert: '', key: '', enrollments: [], ...c };
  } catch {
    return { appId: '', cert: '', key: '', enrollments: [] };
  }
}

function writeConfig(c) {
  const json = JSON.stringify(c);
  const bytes = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(json)
    : Buffer.from('plain:' + json, 'utf-8');
  fs.writeFileSync(configPath(), bytes);
}

function setAppId(appId) {
  const id = String(appId ?? '').trim();
  if (!/^app_[A-Za-z0-9]+$/.test(id)) throw new Error('A Teller App ID looks like "app_" followed by letters and numbers');
  writeConfig({ ...readConfig(), appId: id });
}

/**
 * Take the certificate and private key from the files in teller.zip.
 * Which file is which is decided by content, not name.
 */
function setCertificateFiles(filePaths) {
  let cert = '', key = '';
  for (const f of filePaths) {
    const text = fs.readFileSync(f, 'utf-8');
    if (/-----BEGIN CERTIFICATE-----/.test(text)) cert = text;
    else if (/-----BEGIN (RSA |EC )?PRIVATE KEY-----/.test(text)) key = text;
  }
  if (!cert && !key) throw new Error('Those files hold neither a certificate nor a private key. Pick certificate.pem and private_key.pem from teller.zip.');
  const c = readConfig();
  writeConfig({ ...c, cert: cert || c.cert, key: key || c.key });
  const now = readConfig();
  if (!now.cert) throw new Error('Got the private key; now also pick certificate.pem');
  if (!now.key)  throw new Error('Got the certificate; now also pick private_key.pem');
}

function addEnrollment(e) {
  const accessToken = e?.accessToken;
  const id = e?.enrollment?.id;
  if (!accessToken || !id) throw new Error('Teller did not return an enrollment');
  const c = readConfig();
  const others = c.enrollments.filter((x) => x.id !== id);
  writeConfig({
    ...c,
    enrollments: [...others, {
      id,
      accessToken,
      institution: e.enrollment.institution?.name || 'Bank',
      connectedAt: new Date().toISOString(),
    }],
  });
}

async function removeEnrollment(id) {
  const c = readConfig();
  const e = c.enrollments.find((x) => x.id === id);
  // Revoke at Teller too, best effort: the local copy goes either way.
  if (e) { try { await request(e.accessToken, 'DELETE', '/accounts'); } catch {} }
  writeConfig({ ...c, enrollments: c.enrollments.filter((x) => x.id !== id) });
}

function forget() {
  if (fs.existsSync(configPath())) fs.unlinkSync(configPath());
}

// ── HTTP (mTLS + Basic) ───────────────────────────────────────────────────

class TellerError extends Error {
  constructor(message, { status, code, enrollmentId } = {}) {
    super(message);
    this.status = status; this.code = code; this.enrollmentId = enrollmentId;
  }
}

function request(accessToken, method, pathname, params = {}) {
  const c = readConfig();
  if (!c.cert || !c.key) return Promise.reject(new TellerError('Add your Teller certificate files first'));

  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
  ).toString();

  return new Promise((resolve, reject) => {
    const req = https.request({
      host: API_HOST,
      method,
      path: pathname + (qs ? `?${qs}` : ''),
      cert: c.cert,
      key: c.key,
      headers: {
        Accept: 'application/json',
        ...(accessToken ? { Authorization: 'Basic ' + Buffer.from(`${accessToken}:`).toString('base64') } : {}),
      },
      timeout: 60000,
    }, (res) => {
      let body = '';
      res.setEncoding('utf-8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => {
        let json = null;
        try { json = body ? JSON.parse(body) : null; } catch {}
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(json);
        const code = json?.error?.code || '';
        const msg  = json?.error?.message || `HTTP ${res.statusCode}`;
        reject(new TellerError(explain(res.statusCode, code, msg), { status: res.statusCode, code }));
      });
    });
    req.on('timeout', () => req.destroy(new Error('Teller took too long to answer — try again in a minute')));
    req.on('error', (err) => reject(new TellerError(`Could not reach Teller: ${err.message}`)));
    req.end();
  });
}

function explain(status, code, msg) {
  if (code.startsWith('enrollment.disconnected')) {
    if (code.endsWith('mfa_required'))        return 'The bank wants a new verification code. Click Reconnect and sign in again.';
    if (code.endsWith('credentials_invalid')) return 'The bank password changed. Click Reconnect and sign in again.';
    return 'The bank connection needs to be renewed. Click Reconnect and sign in again.';
  }
  if (status === 400 && /certificate/i.test(msg)) return 'Teller did not accept the certificate. Re-add certificate.pem and private_key.pem from teller.zip.';
  if (status === 401 || status === 403) return 'Teller rejected this connection. Remove it and connect the bank again.';
  if (status === 429) return 'Teller rate limit reached. Wait a while and try again.';
  if (status === 502) return 'The bank is not answering Teller right now. Try again later.';
  return `Teller error ${status}: ${msg}`;
}

// ── Sync ──────────────────────────────────────────────────────────────────

async function fetchAccountTransactions(token, accountId, start, end) {
  const all = [];
  let fromId;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await request(token, 'GET', `/accounts/${accountId}/transactions`, {
      start_date: start, end_date: end, count: PAGE_COUNT, from_id: fromId,
    });
    const rows = Array.isArray(page) ? page : [];
    all.push(...rows);
    if (rows.length < PAGE_COUNT) break;
    fromId = rows[rows.length - 1].id;
  }
  return all;
}

const storePath = (dataDir, year) => path.join(dataDir, String(year), 'sources', 'teller', 'teller.json');

function readStore(dataDir, year) {
  try {
    const p = storePath(dataDir, year);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'));
  } catch {}
  return null;
}

const yearOf = (t) => { const m = String(t.date ?? '').match(/^(\d{4})-/); return m ? Number(m[1]) : null; };

/**
 * Pull one calendar year for every connected bank and account.
 *
 * Rows merge into the year's store by Teller id. Pending rows from an earlier
 * sync are dropped first for the accounts just fetched: when a pending charge
 * posts it can come back with a new id and a new date, and keeping the old
 * pending copy would count it twice.
 */
async function syncYear(dataDir, year) {
  const c = readConfig();
  if (!c.enrollments.length) throw new TellerError('Connect a bank first');

  const y = Number(year);
  const start = `${y}-01-01`;
  const end   = `${y}-12-31`;

  const accounts = [];
  const rows = [];
  const problems = [];
  let requests = 0;

  for (const e of c.enrollments) {
    try {
      const list = await request(e.accessToken, 'GET', '/accounts'); requests++;
      for (const a of (list || []).filter((a) => a.status !== 'closed')) {
        const info = {
          id: a.id, name: a.name, type: a.type, subtype: a.subtype,
          last_four: a.last_four, institution: a.institution?.name || e.institution,
        };
        accounts.push(info);
        const txns = await fetchAccountTransactions(e.accessToken, a.id, start, end);
        requests += Math.max(1, Math.ceil(txns.length / PAGE_COUNT));
        for (const t of txns) rows.push({ ...t, account: info });
      }
    } catch (err) {
      problems.push({ enrollmentId: e.id, institution: e.institution, message: err.message, code: err.code || '' });
    }
  }

  if (!rows.length && problems.length) {
    throw new TellerError(problems.map((p) => `${p.institution}: ${p.message}`).join('\n'));
  }

  const fetchedAccounts = new Set(accounts.map((a) => a.id));
  const existing = readStore(dataDir, y);
  const byId = new Map(
    (existing?.transactions ?? [])
      .filter((t) => !(t.status === 'pending' && fetchedAccounts.has(t.account_id)))
      .map((t) => [t.id, t])
  );
  let added = 0;
  for (const r of rows.filter((r) => yearOf(r) === y)) {
    if (!byId.has(r.id)) added++;
    byId.set(r.id, r);
  }

  const transactions = [...byId.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const accountMap = new Map((existing?.accounts ?? []).map((a) => [a.id, a]));
  for (const a of accounts) accountMap.set(a.id, a);

  const p = storePath(dataDir, y);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify({
    syncedAt: new Date().toISOString(),
    fullSync: true,
    accounts: [...accountMap.values()],
    transactions,
  }, null, 2), 'utf-8');

  return {
    fetched: rows.length, requests, added, total: transactions.length,
    accounts: accounts.map((a) => `${a.institution} ${a.name} ··${a.last_four}`),
    problems,
  };
}

/** Is Capital One (or another bank) on Teller's list? No auth needed. */
async function institutions() {
  const list = await request(null, 'GET', '/institutions');
  return (list || []).map((i) => ({ id: i.id, name: i.name, products: i.products }));
}

function status(dataDir) {
  const c = readConfig();
  const years = {};
  try {
    for (const y of fs.readdirSync(dataDir).filter((n) => /^\d{4}$/.test(n))) {
      const s = readStore(dataDir, y);
      if (s) years[y] = { syncedAt: s.syncedAt, count: s.transactions?.length ?? 0 };
    }
  } catch {}
  return {
    hasAppId: !!c.appId,
    hasCertificate: !!(c.cert && c.key),
    encrypted: safeStorage.isEncryptionAvailable(),
    environment: ENVIRONMENT,
    enrollments: c.enrollments.map((e) => ({ id: e.id, institution: e.institution, connectedAt: e.connectedAt })),
    years,
  };
}

const connectSettings = () => {
  const c = readConfig();
  if (!c.appId) throw new TellerError('Enter your Teller App ID first');
  return { applicationId: c.appId, environment: ENVIRONMENT };
};

module.exports = {
  setAppId, setCertificateFiles, addEnrollment, removeEnrollment, forget,
  syncYear, institutions, status, readStore, connectSettings,
};
