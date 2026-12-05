process.env.DB_FILE = ':memory:';
process.env.PUBLIC_BASE_URL = 'http://test.local';
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const auth = require('../src/auth');
const artisans = require('../src/services/artisans');
const artworks = require('../src/services/artworks');
const sales = require('../src/services/sales');
const impact = require('../src/services/impact');
const privacy = require('../src/privacy');
const { createApp } = require('../src/server');

db.open();
const users = {};
for (const role of ['admin', 'coordinator', 'verifier', 'finance', 'management']) {
  auth.createUser({ username: role, name: `Test ${role}`, role, password: 'pw' });
  users[role] = db.one('SELECT id, username, name, role FROM users WHERE username = ?', role);
}
const ALL_OK = Object.fromEntries(artworks.VERIFICATION_CRITERIA.map(([k]) => [k, true]));

function newArtisan(extra = {}) {
  const id = artisans.create({ name: 'Savitri Vartha', village: 'Ganjad', taluka: 'Dahanu', years_practicing: '18', mobile: '9876543210', bank_account_no: '123456789012', bank_ifsc: 'SBIN0001234', upi_id: 'savitri@upi', id_doc_type: 'Aadhaar', id_doc_last4: '4321', consent_public_profile: '1', ...extra }, users.coordinator);
  artisans.setVerification(id, 'VERIFIED', users.verifier);
  return id;
}
function newArtwork(artisanId, extra = {}) {
  return artworks.register({ artisan_id: artisanId, title: 'Harvest Celebration', category: 'Large Original', theme: 'Harvest', width_in: '24', height_in: '36', surface: 'Canvas', medium: 'Natural pigment', creation_date: '2026-11-01', selling_price: '12000', artisan_entitlement: '8000', ...extra }, users.coordinator);
}

test('artisan IDs are permanent and sequential; same names stay separate', () => {
  const a = newArtisan({ name: 'Sunita Vartha' });
  const b = newArtisan({ name: 'Sunita Vartha' });
  assert.match(a, /^ART-\d{5}$/);
  assert.notEqual(a, b);
});

test('end-to-end: register → verify → list → sell online → payout → income', () => {
  const artisanId = newArtisan();
  const id = newArtwork(artisanId);
  assert.match(id, /^WAR-\d{4}-\d{5}$/);
  assert.equal(artworks.get(id).status, 'PENDING_VERIFICATION');

  // Cannot be sold or listed before verification.
  assert.throws(() => sales.recordSale({ artwork_id: id, channel: 'Exhibition', sale_price: '12000' }, users.coordinator), /cannot be sold/);
  assert.throws(() => artworks.transition(id, 'LISTED', users.coordinator), /cannot move/);
  // Coordinators cannot verify; verifiers must confirm every criterion.
  assert.throws(() => artworks.approve(id, users.coordinator, { checklist: ALL_OK }), /cannot/);
  assert.throws(() => artworks.approve(id, users.verifier, { checklist: { hand_made: true } }), /criteria/);

  artworks.approve(id, users.verifier, { checklist: ALL_OK });
  const verified = artworks.get(id);
  assert.equal(verified.status, 'VERIFIED');
  assert.ok(artworks.checkSignature(verified));

  artworks.transition(id, 'LISTED', users.coordinator);
  const sale = sales.recordSale({ artwork_id: id, channel: 'Website', sale_price: '12000', buyer_name: 'A Buyer', buyer_email: 'a@example.com' }, null);
  assert.equal(sale.artisan_id, artisanId, 'sale attributed automatically to the artisan');
  assert.deepEqual([sale.artisan_entitlement, sale.taxes_fees, sale.org_margin], [8000, 1500, 2500]);
  assert.equal(artworks.get(id).status, 'SOLD');
  const trail = artworks.events(id).map((e) => e.to_status);
  assert.deepEqual(trail, ['DRAFT', 'REGISTERED', 'PENDING_VERIFICATION', 'VERIFIED', 'LISTED', 'RESERVED', 'SOLD']);

  const payout = db.one('SELECT * FROM payouts WHERE sale_id = ?', sale.sale_id);
  assert.equal(payout.amount_due, 8000);
  assert.equal(payout.artisan_id, artisanId);
  assert.throws(() => sales.recordPayment(payout.payout_id, { amount: '8000', payment_date: '2026-12-01', payment_method: 'UPI' }, users.coordinator), /finance/);
  assert.equal(sales.recordPayment(payout.payout_id, { amount: '5000', payment_date: '2026-12-01', payment_method: 'UPI' }, users.finance), 'PARTIAL');
  assert.equal(sales.recordPayment(payout.payout_id, { amount: '3000', payment_date: '2026-12-02', payment_method: 'UPI' }, users.finance), 'PAID');
  assert.throws(() => sales.recordPayment(payout.payout_id, { amount: '1', payment_date: '2026-12-02', payment_method: 'UPI' }, users.finance), /PAID/);

  const s = artisans.summary(artisanId);
  assert.equal(s.sold, 1);
  assert.equal(s.earned, 8000);
  assert.equal(s.paid, 8000);
  const row = impact.compute().rows.find((r) => r.artisan_id === artisanId);
  assert.equal(row.earned, 8000);
});

test('the registrant cannot verify their own work, and the artisan must be verified first', () => {
  const pending = artisans.create({ name: 'New Artisan', village: 'Kasa', taluka: 'Dahanu' }, users.coordinator);
  const id = newArtwork(pending);
  assert.throws(() => artworks.approve(id, users.verifier, { checklist: ALL_OK }), /must be verified/);
  const a = newArtisan();
  const own = artworks.register({ artisan_id: a, title: 'Own', category: 'Small Original', width_in: '8', height_in: '10', surface: 'Canvas', medium: 'Acrylic', creation_date: '2026-11-01', selling_price: '2000' }, users.admin);
  assert.throws(() => artworks.approve(own, users.admin, { checklist: ALL_OK }), /cannot also verify/);
});

test('rejection needs a reason; resubmission returns to the queue', () => {
  const id = newArtwork(newArtisan());
  assert.throws(() => artworks.reject(id, users.verifier, ' '), /reason/);
  artworks.reject(id, users.verifier, 'Re-photograph');
  assert.equal(artworks.get(id).status, 'REJECTED');
  artworks.transition(id, 'PENDING_VERIFICATION', users.coordinator, 'Fixed');
  assert.equal(artworks.get(id).status, 'PENDING_VERIFICATION');
});

test('verified records are sealed: locked fields cannot be edited, tampering is detected', () => {
  const id = newArtwork(newArtisan());
  artworks.approve(id, users.verifier, { checklist: ALL_OK });
  artworks.update(id, { title: 'Changed', selling_price: '13000' }, users.coordinator);
  const w = artworks.get(id);
  assert.equal(w.title, 'Harvest Celebration', 'title is locked after verification');
  assert.equal(w.selling_price, 13000, 'price remains editable');
  assert.ok(artworks.checkSignature(w));
  db.run("UPDATE artworks SET title = 'Forged' WHERE artwork_id = ?", id);
  assert.equal(artworks.checkSignature(artworks.get(id)), false);
});

test('a discount never reduces the artisan entitlement; returns cancel unpaid payouts', () => {
  const id = newArtwork(newArtisan());
  artworks.approve(id, users.verifier, { checklist: ALL_OK });
  const s = sales.recordSale({ artwork_id: id, channel: 'Exhibition', sale_price: '9000' }, users.coordinator);
  assert.equal(s.artisan_entitlement, 8000);
  assert.ok(s.below_entitlement);
  sales.returnSale(s.sale_id, users.finance, 'Damaged in transit');
  assert.equal(db.one('SELECT status FROM payouts WHERE sale_id = ?', s.sale_id).status, 'CANCELLED');
  assert.equal(artworks.get(id).status, 'RETURNED');
  assert.throws(() => sales.recordSale({ artwork_id: id, channel: 'Exhibition', sale_price: '9000' }, users.coordinator), /cannot be sold/);
});

test('privacy: public projections never include private fields', () => {
  const id = newArtisan();
  const raw = artisans.get(id);
  const pub = privacy.publicArtisan(raw);
  for (const f of ['mobile', 'bank_account_no', 'upi_id', 'id_doc_last4', 'internal_notes', 'gender', 'birth_year']) assert.ok(!(f in pub), `${f} must not be public`);
  assert.equal(privacy.publicArtisan({ ...raw, consent_public_profile: 0 }), null, 'no consent → no public profile');

  const awId = newArtwork(id);
  assert.equal(privacy.publicArtwork(artworks.get(awId), raw), null, 'unverified artwork is not public');
  artworks.approve(awId, users.verifier, { checklist: ALL_OK });
  const anon = privacy.publicArtwork(artworks.get(awId), { ...raw, consent_public_profile: 0 });
  assert.ok(anon.artisan.anonymous, 'non-consenting artisan is credited anonymously');
  assert.ok(!('artisan_entitlement' in anon));

  assert.equal(privacy.staffArtisan(raw, 'management').bank_account_no, undefined);
  assert.equal(privacy.staffArtisan(raw, 'management').mobile, undefined);
  assert.match(privacy.staffArtisan(raw, 'coordinator').bank_account_no, /^•+9012$/);
  assert.equal(privacy.staffArtisan(raw, 'finance').bank_account_no, '123456789012');
});

test('HTTP: public pages and passport, without leaking private data; ops requires login', async () => {
  const artisanId = newArtisan({ mobile: '9123456780', name: 'Meena Dhadve' });
  const id = newArtwork(artisanId);
  artworks.approve(id, users.verifier, { checklist: ALL_OK });
  artworks.transition(id, 'LISTED', users.coordinator);
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const profile = await (await fetch(`${base}/artisans/${artisanId}`)).text();
    assert.match(profile, /Meena Dhadve/);
    assert.doesNotMatch(profile, /9123456780|123456789012|savitri@upi/);
    const passport = await (await fetch(`${base}/verify/${id}`)).text();
    assert.match(passport, /Authenticity verified/);
    assert.match(passport, /Digital record authenticated/);
    assert.match(passport, new RegExp(`http://test.local/verify/${id}`));
    const missing = await fetch(`${base}/verify/WAR-2026-99999`);
    assert.equal(missing.status, 404);
    const ops = await fetch(`${base}/ops/artisans`, { redirect: 'manual' });
    assert.equal(ops.status, 302);
    const imp = await fetch(`${base}/impact`, { redirect: 'manual' });
    assert.equal(imp.status, 302);

    // Website checkout credits the artisan.
    const res = await fetch(`${base}/checkout/${id}`, { method: 'POST', body: new URLSearchParams({ buyer_name: 'B', buyer_email: 'b@example.com', buyer_city: 'Pune' }), redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location'), /^\/orders\/SALE-\d{5}\?t=/);
    assert.equal(artworks.get(id).status, 'SOLD');
    const after = await (await fetch(`${base}/verify/${id}`)).text();
    assert.match(after, /Purchased/);
    assert.doesNotMatch(after, /b@example.com/);
  } finally {
    server.close();
  }
});
