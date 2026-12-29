// Charity pledges — typed by hand, so they live in their own file:
//   data/charity-pledges.json
//   [{ id, hebrewYear, to, amount, currency: 'USD'|'ILS', date: 'YYYY-MM-DD', paid }]
// One list for every year, because a Jewish year spans two calendar years.

const path = require('path');
const fs   = require('fs');

const pledgesPath = (dataDir) => path.join(dataDir, 'charity-pledges.json');

/** Throws on an unreadable file: treating it as empty would let a save erase it. */
function readPledges(dataDir) {
  const p = pledgesPath(dataDir);
  if (!fs.existsSync(p)) return [];
  const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
  if (!Array.isArray(parsed)) throw new Error('charity-pledges.json is not a list');
  return parsed;
}

/** Write to a temporary file first, so a crash never leaves half a list. */
function writePledges(dataDir, pledges) {
  if (!Array.isArray(pledges)) throw new Error('Expected a list of pledges');
  fs.mkdirSync(dataDir, { recursive: true });
  const p = pledgesPath(dataDir);
  fs.writeFileSync(`${p}.tmp`, JSON.stringify(pledges, null, 2), 'utf-8');
  fs.renameSync(`${p}.tmp`, p);
}

module.exports = { readPledges, writePledges };
