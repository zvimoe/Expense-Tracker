// What the user enters on the Charity tab. Typed by hand, so each list has its
// own file in the data folder:
//   charity-pledges.json          [{ hebrewYear, amount, currency: 'USD'|'ILS', date: 'YYYY-MM-DD' }] — one per Jewish year
//   charity-excluded-income.json  ["source name", …] — income left out of the 10%
// Both cover every year, because a Jewish year spans two calendar years.

const path = require('path');
const fs   = require('fs');

const PLEDGES         = 'charity-pledges.json';
const EXCLUDED_INCOME = 'charity-excluded-income.json';

/** Throws on an unreadable file: treating it as empty would let a save erase it. */
function readList(dataDir, name) {
  const p = path.join(dataDir, name);
  if (!fs.existsSync(p)) return [];
  const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
  if (!Array.isArray(parsed)) throw new Error(`${name} is not a list`);
  return parsed;
}

/** Write to a temporary file first, so a crash never leaves half a list. */
function writeList(dataDir, name, list) {
  if (!Array.isArray(list)) throw new Error('Expected a list');
  fs.mkdirSync(dataDir, { recursive: true });
  const p = path.join(dataDir, name);
  fs.writeFileSync(`${p}.tmp`, JSON.stringify(list, null, 2), 'utf-8');
  fs.renameSync(`${p}.tmp`, p);
}

module.exports = {
  readPledges:         (dataDir)       => readList(dataDir, PLEDGES),
  writePledges:        (dataDir, list) => writeList(dataDir, PLEDGES, list),
  readExcludedIncome:  (dataDir)       => readList(dataDir, EXCLUDED_INCOME),
  writeExcludedIncome: (dataDir, list) => writeList(dataDir, EXCLUDED_INCOME, list),
};
