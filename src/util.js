const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const h = (v) => (v === null || v === undefined ? '' : String(v).replace(/[&<>"']/g, (c) => ESC[c]));

// Indian digit grouping: ₹2,74,000
function inr(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return '₹' + Math.round(n).toLocaleString('en-IN');
}
// Compact: ₹32.4L, ₹1.2Cr
function inrShort(n) {
  const a = Math.abs(n);
  if (a >= 1e7) return '₹' + (n / 1e7).toFixed(2).replace(/\.?0+$/, '') + 'Cr';
  if (a >= 1e5) return '₹' + (n / 1e5).toFixed(1).replace(/\.0$/, '') + 'L';
  return inr(n);
}

const nowIso = () => new Date().toISOString();
const today = () => nowIso().slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
function fmtMonth(iso) {
  if (!iso) return '—';
  const [y, m] = iso.slice(0, 7).split('-').map(Number);
  return `${['January','February','March','April','May','June','July','August','September','October','November','December'][m - 1]} ${y}`;
}
function addDays(iso, days) {
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);
}
// Last n month keys ending with the month of `end` (YYYY-MM)
function lastMonths(n, end = today()) {
  const [y, m] = end.slice(0, 7).split('-').map(Number);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}
const monthLabel = (key) => MONTHS[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(2, 4);
const maskTail = (v, keep = 4) => (v ? '•'.repeat(Math.max(0, String(v).length - keep)) + String(v).slice(-keep) : '');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

module.exports = { h, inr, inrShort, nowIso, today, fmtDate, fmtMonth, addDays, daysBetween, lastMonths, monthLabel, maskTail, HttpError, MONTHS };
