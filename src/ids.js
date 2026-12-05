// Permanent, human-readable identifiers. Allocated from a counter table inside the
// same transaction as the insert, so they are never reused even after deletions.
const db = require('./db');

function next(name) {
  const d = db.get();
  d.prepare('INSERT INTO counters(name, value) VALUES (?, 0) ON CONFLICT(name) DO NOTHING').run(name);
  d.prepare('UPDATE counters SET value = value + 1 WHERE name = ?').run(name);
  return d.prepare('SELECT value FROM counters WHERE name = ?').get(name).value;
}

const pad = (n, w = 5) => String(n).padStart(w, '0');

module.exports = {
  artisanId: () => `ART-${pad(next('artisan'))}`,
  // Year = year of registration; sequence runs across years so IDs stay globally unique.
  artworkId: (year) => `WAR-${year}-${pad(next('artwork'))}`,
  saleId: () => `SALE-${pad(next('sale'))}`,
  payoutForSale: (saleId) => saleId.replace('SALE-', 'PAY-'),
  isArtworkId: (s) => /^WAR-\d{4}-\d{5}$/.test(s),
  isArtisanId: (s) => /^ART-\d{5}$/.test(s),
};
