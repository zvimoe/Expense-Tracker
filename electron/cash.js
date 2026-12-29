// Cash donations and income typed in by hand. Filed under the year of their
// date, next to the imported sources, so they load like any other transaction:
//   data/<year>/sources/cash/cash.json
//   { transactions: [{ id, date: 'YYYY-MM-DD', kind: 'donation'|'income', name, amount, currency: 'USD'|'ILS' }] }

const path = require('path');
const fs   = require('fs');
const { randomUUID } = require('crypto');

const storePath = (dataDir, year) => path.join(dataDir, String(year), 'sources', 'cash', 'cash.json');

/** Throws on an unreadable file: treating it as empty would let a save erase it. */
function readEntries(dataDir, year) {
  const p = storePath(dataDir, year);
  if (!fs.existsSync(p)) return [];
  const { transactions } = JSON.parse(fs.readFileSync(p, 'utf-8'));
  if (!Array.isArray(transactions)) throw new Error('cash.json does not hold a list');
  return transactions;
}

function writeEntries(dataDir, year, transactions) {
  const p = storePath(dataDir, year);
  if (!transactions.length) { fs.rmSync(p, { force: true }); return; }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  // Temporary file first, so a crash never leaves half a list
  fs.writeFileSync(`${p}.tmp`, JSON.stringify({ transactions }, null, 2), 'utf-8');
  fs.renameSync(`${p}.tmp`, p);
}

function add(dataDir, { date, kind, name, amount, currency }) {
  const [, y, m, d] = String(date).match(/^(\d{4})-(\d{2})-(\d{2})$/) ?? [];
  const parsed = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (!y || Number(y) < 2000 || Number(y) > 2100 || parsed.toISOString().slice(0, 10) !== date) throw new Error('Enter a valid date');
  if (!['donation', 'income'].includes(kind)) throw new Error('Choose donation or income');
  if (!String(name ?? '').trim()) throw new Error('Enter a name');
  if (!(Number(amount) > 0) || !Number.isFinite(Number(amount))) throw new Error('Enter an amount above zero');
  if (!['USD', 'ILS'].includes(currency)) throw new Error('Choose $ or ₪');

  const entry = { id: randomUUID(), date, kind, name: String(name).trim(), amount: Number(amount), currency };
  writeEntries(dataDir, y, [...readEntries(dataDir, y), entry]);
  return { id: entry.id, year: y };
}

function remove(dataDir, year, id) {
  if (!/^\d{4}$/.test(String(year))) throw new Error('Invalid year');
  writeEntries(dataDir, year, readEntries(dataDir, year).filter((e) => e.id !== id));
}

module.exports = { add, remove, readEntries, storePath };
