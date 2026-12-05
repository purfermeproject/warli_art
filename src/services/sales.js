// Sales & artisan payouts. Online and offline sales use the same function, so every
// channel lands in one table and attribution to the artisan is automatic.
const db = require('../db');
const ids = require('../ids');
const config = require('../config');
const { audit } = require('../auth');
const { clean } = require('./validate');
const artworks = require('./artworks');
const lifecycle = require('../lifecycle');
const { nowIso, HttpError } = require('../util');

const SPEC = {
  artwork_id:  { label: 'Artwork ID', required: true, pattern: /^WAR-\d{4}-\d{5}$/, patternMsg: 'Artwork ID must look like WAR-2026-00456.' },
  channel:     { label: 'Channel', required: true, oneOf: config.channels },
  sale_price:  { label: 'Sale price', type: 'money', required: true, min: 1 },
  sale_date:   { label: 'Sale date', type: 'date' },
  buyer_name:  { label: 'Buyer name', max: 120 },
  buyer_email: { label: 'Buyer email', max: 160, pattern: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, patternMsg: 'Buyer email looks invalid.' },
  buyer_city:  { label: 'Buyer city', max: 80 },
};

// The split for a sale. The artisan entitlement agreed at registration is protected:
// a discount reduces the organisation's margin, never the artisan's share.
function split(salePrice, entitlement) {
  const taxes_fees = Math.round(salePrice * config.commercial.taxesFeesRate);
  const org_margin = salePrice - entitlement - taxes_fees;
  return { artisan_entitlement: entitlement, taxes_fees, org_margin };
}

// actor: staff user for offline sales; null for website checkout.
function recordSale(input, actor, at = nowIso()) {
  const v = clean(input, SPEC);
  if (v.channel !== 'Website' && !actor) throw new HttpError(403, 'Offline sales must be recorded by staff.');
  if (actor && !['admin', 'coordinator', 'finance'].includes(actor.role)) throw new HttpError(403, 'Your role cannot record sales.');
  const saleDate = v.sale_date || at.slice(0, 10);
  if (saleDate > at.slice(0, 10)) throw new HttpError(400, 'Sale date cannot be in the future.');
  return db.tx(() => {
    const w = artworks.get(v.artwork_id);
    if (!w) throw new HttpError(404, `No artwork with ID ${v.artwork_id}.`);
    if (!lifecycle.SELLABLE.includes(w.status)) throw new HttpError(409, `${w.artwork_id} is ${lifecycle.label(w.status)} and cannot be sold. Only verified artworks can be sold.`);
    const s = split(v.sale_price, w.artisan_entitlement);
    const saleId = ids.saleId();
    db.run(`INSERT INTO sales (sale_id, artwork_id, artisan_id, channel, sale_price, artisan_entitlement, taxes_fees, org_margin, buyer_name, buyer_email, buyer_city, sale_date, recorded_by, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      saleId, w.artwork_id, w.artisan_id, v.channel, v.sale_price, s.artisan_entitlement, s.taxes_fees, s.org_margin,
      v.buyer_name ?? null, v.buyer_email ?? null, v.buyer_city ?? null, saleDate, actor?.id ?? null, at);
    db.run('INSERT INTO payouts (payout_id, sale_id, artisan_id, amount_due, recorded_by, created_at) VALUES (?,?,?,?,?,?)',
      ids.payoutForSale(saleId), saleId, w.artisan_id, s.artisan_entitlement, actor?.id ?? null, at);
    if (w.status === 'LISTED' && v.channel === 'Website') artworks.move(w.artwork_id, 'RESERVED', actor, 'Checkout started', at, { asSystem: true });
    artworks.move(w.artwork_id, 'SOLD', actor, `${saleId} · ${v.channel}`, at, { asSystem: true });
    audit(actor?.id, 'sale.create', 'sale', saleId, { artwork_id: w.artwork_id, artisan_id: w.artisan_id, channel: v.channel, sale_price: v.sale_price }, at);
    return { sale_id: saleId, artisan_id: w.artisan_id, ...s, below_entitlement: s.org_margin < 0 };
  });
}

function returnSale(saleId, user, note, at = nowIso()) {
  if (!['admin', 'finance', 'coordinator'].includes(user.role)) throw new HttpError(403, 'Your role cannot process returns.');
  return db.tx(() => {
    const s = db.one('SELECT * FROM sales WHERE sale_id = ?', saleId);
    if (!s) throw new HttpError(404, 'Sale not found.');
    if (s.status === 'RETURNED') throw new HttpError(409, 'This sale has already been returned.');
    db.run("UPDATE sales SET status = 'RETURNED' WHERE sale_id = ?", saleId);
    // Unpaid entitlement is cancelled; money already paid to the artisan is not clawed back.
    db.run("UPDATE payouts SET status = 'CANCELLED' WHERE sale_id = ? AND status = 'DUE'", saleId);
    artworks.move(s.artwork_id, 'RETURNED', user, note || `${saleId} returned`, at, { asSystem: true });
    audit(user.id, 'sale.return', 'sale', saleId, { note }, at);
  });
}

function recordPayment(payoutId, input, user, at = nowIso()) {
  if (!['admin', 'finance'].includes(user.role)) throw new HttpError(403, 'Only finance can record artisan payments.');
  const v = clean(input, {
    amount: { label: 'Amount', type: 'money', required: true, min: 1 },
    payment_date: { label: 'Payment date', type: 'date', required: true },
    payment_method: { label: 'Method', required: true, oneOf: ['UPI', 'Bank transfer', 'Cheque', 'Cash'] },
    payment_ref: { label: 'Reference', max: 80 },
  });
  return db.tx(() => {
    const p = db.one('SELECT * FROM payouts WHERE payout_id = ?', payoutId);
    if (!p) throw new HttpError(404, 'Payout not found.');
    if (!['DUE', 'PARTIAL'].includes(p.status)) throw new HttpError(409, `Payout is ${p.status}.`);
    const paid = p.amount_paid + v.amount;
    if (paid > p.amount_due) throw new HttpError(400, `This would pay ₹${paid - p.amount_due} more than is due.`);
    const status = paid === p.amount_due ? 'PAID' : 'PARTIAL';
    db.run('UPDATE payouts SET amount_paid = ?, status = ?, payment_date = ?, payment_method = ?, payment_ref = ? WHERE payout_id = ?',
      paid, status, v.payment_date, v.payment_method, v.payment_ref ?? null, payoutId);
    audit(user.id, 'payout.payment', 'payout', payoutId, { amount: v.amount, method: v.payment_method, status }, at);
    return status;
  });
}

function getSale(id) {
  return db.one(`SELECT s.*, w.title, a.name AS artisan_name, a.village, a.taluka, p.payout_id, p.amount_paid, p.status AS payout_status, p.payment_date, u.name AS recorded_by_name
    FROM sales s JOIN artworks w ON w.artwork_id = s.artwork_id JOIN artisans a ON a.artisan_id = s.artisan_id
    LEFT JOIN payouts p ON p.sale_id = s.sale_id LEFT JOIN users u ON u.id = s.recorded_by WHERE s.sale_id = ?`, id);
}

function listSales({ artisan_id, channel, limit = 300 } = {}) {
  const where = [];
  const p = [];
  if (artisan_id) { where.push('s.artisan_id = ?'); p.push(artisan_id); }
  if (channel) { where.push('s.channel = ?'); p.push(channel); }
  return db.all(`SELECT s.*, w.title, a.name AS artisan_name, a.taluka, p.status AS payout_status
    FROM sales s JOIN artworks w ON w.artwork_id = s.artwork_id JOIN artisans a ON a.artisan_id = s.artisan_id LEFT JOIN payouts p ON p.sale_id = s.sale_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.sale_date DESC, s.sale_id DESC LIMIT ?`, ...p, limit);
}

function listPayouts({ status, artisan_id } = {}) {
  const where = [];
  const p = [];
  if (status) { const s = [].concat(status); where.push(`p.status IN (${s.map(() => '?').join(',')})`); p.push(...s); }
  if (artisan_id) { where.push('p.artisan_id = ?'); p.push(artisan_id); }
  return db.all(`SELECT p.*, s.sale_date, s.artwork_id, s.channel, a.name AS artisan_name, a.taluka, a.upi_id, a.bank_account_no
    FROM payouts p JOIN sales s ON s.sale_id = p.sale_id JOIN artisans a ON a.artisan_id = p.artisan_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY s.sale_date ${status && [].concat(status).includes('PAID') ? 'DESC' : 'ASC'} LIMIT 500`, ...p);
}

module.exports = { recordSale, returnSale, recordPayment, getSale, listSales, listPayouts, split, SPEC };
