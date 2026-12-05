const crypto = require('node:crypto');
const db = require('../db');
const ids = require('../ids');
const config = require('../config');
const { audit } = require('../auth');
const { clean } = require('./validate');
const lifecycle = require('../lifecycle');
const { nowIso, HttpError } = require('../util');

const SPEC = {
  artisan_id:    { label: 'Created by', required: true, pattern: /^ART-\d{5}$/, patternMsg: 'Choose the artisan from the registry.' },
  title:         { label: 'Artwork name', required: true, max: 120 },
  category:      { label: 'Category', required: true, oneOf: config.categories },
  theme:         { label: 'Theme', oneOf: config.themes },
  width_in:      { label: 'Width (inches)', type: 'num', required: true, min: 1, max: 600 },
  height_in:     { label: 'Height (inches)', type: 'num', required: true, min: 1, max: 600 },
  surface:       { label: 'Surface', required: true, oneOf: config.surfaces },
  medium:        { label: 'Medium', required: true, oneOf: config.media },
  creation_date: { label: 'Creation date', type: 'date', required: true },
  story:         { label: 'Story', max: 4000 },
  selling_price: { label: 'Selling price', type: 'money', required: true, min: 1 },
  artisan_entitlement: { label: 'Artisan entitlement', type: 'money', min: 0 },
};

// Fields frozen once an artwork is verified; they are covered by the record signature.
const LOCKED = ['artisan_id', 'title', 'category', 'width_in', 'height_in', 'surface', 'medium', 'creation_date'];

// Checklist a verifier must confirm (all required) before approving.
const VERIFICATION_CRITERIA = [
  ['artisan_identity', 'Artisan identity is verified in the registry and matches the person who made the work'],
  ['hand_made', 'Work is hand-painted (not printed, stencilled or traced)'],
  ['warli_idiom', 'Uses the traditional Warli visual idiom (geometric human, animal and nature forms)'],
  ['materials', 'Surface and medium match what was declared'],
  ['photos', 'Photographs match the physical artwork (front, close-up, artisan with artwork)'],
  ['dimensions', 'Dimensions measured and recorded correctly'],
];

function sign(w) {
  const payload = JSON.stringify([w.artwork_id, ...LOCKED.map((f) => w[f]), w.verified_at, w.verified_by]);
  return crypto.createHmac('sha256', config.recordSecret).update(payload).digest('hex');
}
// True when the locked fields still match what the verifier approved.
function checkSignature(w) {
  if (!w?.record_signature) return false;
  const expected = Buffer.from(sign(w), 'hex');
  const actual = Buffer.from(w.record_signature, 'hex');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
const fingerprint = (w) => (w.record_signature ? w.record_signature.slice(0, 12).toUpperCase().match(/.{4}/g).join('-') : null);

function logEvent(artworkId, from, to, actorId, note, at) {
  db.run('INSERT INTO artwork_events(artwork_id, from_status, to_status, note, actor_id, at) VALUES (?,?,?,?,?,?)', artworkId, from, to, note ?? null, actorId ?? null, at);
}

// Register a new physical artwork. With submit=true it goes straight to the verifier queue.
function register(input, user, { submit = true, at = nowIso() } = {}) {
  const v = clean(input, SPEC);
  const artisan = db.one('SELECT artisan_id, status FROM artisans WHERE artisan_id = ?', v.artisan_id);
  if (!artisan) throw new HttpError(400, `Artisan ${v.artisan_id} is not in the registry.`);
  if (artisan.status !== 'ACTIVE') throw new HttpError(400, `Artisan ${v.artisan_id} is not active.`);
  if (v.artisan_entitlement == null) v.artisan_entitlement = Math.round(v.selling_price * config.commercial.defaultEntitlementRate);
  if (v.artisan_entitlement > v.selling_price) throw new HttpError(400, 'Artisan entitlement cannot exceed the selling price.');
  return db.tx(() => {
    const id = ids.artworkId(at.slice(0, 4));
    db.run(`INSERT INTO artworks (artwork_id, artisan_id, title, category, theme, width_in, height_in, surface, medium, creation_date, story,
              selling_price, artisan_entitlement, status, registered_by, created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'DRAFT',?,?,?)`,
      id, v.artisan_id, v.title, v.category, v.theme ?? null, v.width_in, v.height_in, v.surface, v.medium, v.creation_date, v.story ?? null,
      v.selling_price, v.artisan_entitlement, user?.id ?? null, at, at);
    logEvent(id, null, 'DRAFT', user?.id, 'Record created', at);
    audit(user?.id, 'artwork.create', 'artwork', id, { artisan_id: v.artisan_id, title: v.title }, at);
    if (submit) {
      move(id, 'REGISTERED', user, null, at);
      move(id, 'PENDING_VERIFICATION', user, null, at);
    }
    return id;
  });
}

// Low-level status change: validates against the lifecycle and writes provenance.
function move(id, to, user, note, at = nowIso(), { asSystem = false } = {}) {
  const w = get(id);
  if (!w) throw new HttpError(404, 'Artwork not found.');
  lifecycle.assertTransition(w.status, to, asSystem ? 'system' : user?.role);
  db.run('UPDATE artworks SET status = ?, updated_at = ? WHERE artwork_id = ?', to, at, id);
  logEvent(id, w.status, to, user?.id, note, at);
  audit(user?.id, 'artwork.status', 'artwork', id, { from: w.status, to, note }, at);
  return { ...w, status: to };
}

// Manual status change from the ops portal (wrapped in a transaction).
function transition(id, to, user, note, at = nowIso()) {
  if (to === 'VERIFIED' || to === 'REJECTED') throw new HttpError(400, 'Use the verification screen to approve or reject.');
  return db.tx(() => move(id, to, user, note, at));
}

function approve(id, user, { checklist = {}, notes } = {}, at = nowIso()) {
  const w = get(id);
  if (!w) throw new HttpError(404, 'Artwork not found.');
  const missing = VERIFICATION_CRITERIA.filter(([k]) => !checklist[k]).map(([, l]) => l);
  if (missing.length) throw new HttpError(400, 'All verification criteria must be confirmed before approval. Missing: ' + missing.join('; '));
  const artisan = db.one('SELECT verification_status FROM artisans WHERE artisan_id = ?', w.artisan_id);
  if (artisan.verification_status !== 'VERIFIED') throw new HttpError(400, `The artisan (${w.artisan_id}) must be verified before their artwork can be authenticated.`);
  if (user.id && user.id === w.registered_by) throw new HttpError(403, 'The person who registered an artwork cannot also verify it.');
  return db.tx(() => {
    move(id, 'VERIFIED', user, notes || 'All criteria met', at);
    const fresh = { ...get(id), verified_at: at, verified_by: user.id };
    const sig = sign(fresh);
    db.run('UPDATE artworks SET verified_at = ?, verified_by = ?, verification_notes = ?, record_signature = ? WHERE artwork_id = ?', at, user.id, notes ?? null, sig, id);
    return sig;
  });
}

function reject(id, user, reason, at = nowIso()) {
  if (!reason || !reason.trim()) throw new HttpError(400, 'A reason is required when rejecting an artwork, so the artisan can be told what to change.');
  return db.tx(() => {
    move(id, 'REJECTED', user, reason.trim(), at);
    db.run('UPDATE artworks SET verification_notes = ? WHERE artwork_id = ?', reason.trim(), id);
  });
}

function update(id, input, user, at = nowIso()) {
  const w = get(id);
  if (!w) throw new HttpError(404, 'Artwork not found.');
  if (!['admin', 'coordinator'].includes(user.role)) throw new HttpError(403, 'Only coordinators can edit artworks.');
  if (['SOLD', 'DELIVERED'].includes(w.status)) throw new HttpError(409, 'A sold artwork cannot be edited.');
  const authenticated = !!w.record_signature && lifecycle.AUTHENTICATED.includes(w.status);
  const spec = Object.fromEntries(Object.entries(SPEC).filter(([k]) => !(authenticated && LOCKED.includes(k))).map(([k, r]) => [k, { ...r, required: false }]));
  const v = clean(Object.fromEntries(Object.entries(input).filter(([k]) => k in spec)), spec);
  const price = v.selling_price ?? w.selling_price;
  const ent = v.artisan_entitlement ?? w.artisan_entitlement;
  if (ent > price) throw new HttpError(400, 'Artisan entitlement cannot exceed the selling price.');
  const changed = Object.keys(v).filter((k) => v[k] !== null && v[k] !== w[k]);
  if (!changed.length) return [];
  db.tx(() => {
    db.run(`UPDATE artworks SET ${changed.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE artwork_id = ?`, ...changed.map((k) => v[k]), at, id);
    audit(user.id, 'artwork.update', 'artwork', id, Object.fromEntries(changed.map((k) => [k, { from: w[k], to: v[k] }])), at);
  });
  return changed;
}

const get = (id) => db.one('SELECT * FROM artworks WHERE artwork_id = ?', id);

function getFull(id) {
  return db.one(`SELECT w.*, a.name AS artisan_name, a.village, a.taluka, a.verification_status AS artisan_verification,
      v.name AS verifier_name, r.name AS registered_by_name
    FROM artworks w JOIN artisans a ON a.artisan_id = w.artisan_id
    LEFT JOIN users v ON v.id = w.verified_by LEFT JOIN users r ON r.id = w.registered_by
    WHERE w.artwork_id = ?`, id);
}

function events(id) {
  return db.all('SELECT e.*, u.name AS actor_name, u.role AS actor_role FROM artwork_events e LEFT JOIN users u ON u.id = e.actor_id WHERE artwork_id = ? ORDER BY e.at, e.id', id);
}

function list({ status, artisan_id, taluka, theme, q, limit = 500, order = 'w.created_at DESC' } = {}) {
  const where = [];
  const p = [];
  if (status) { const s = [].concat(status); where.push(`w.status IN (${s.map(() => '?').join(',')})`); p.push(...s); }
  if (artisan_id) { where.push('w.artisan_id = ?'); p.push(artisan_id); }
  if (taluka) { where.push('a.taluka = ?'); p.push(taluka); }
  if (theme) { where.push('w.theme = ?'); p.push(theme); }
  if (q) { where.push('(w.title LIKE ? OR w.artwork_id LIKE ? OR a.name LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  return db.all(`SELECT w.*, a.name AS artisan_name, a.village, a.taluka FROM artworks w JOIN artisans a ON a.artisan_id = w.artisan_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`, ...p, limit);
}

function verificationQueue() {
  return db.all(`SELECT w.*, a.name AS artisan_name, a.village, a.taluka, a.verification_status AS artisan_verification,
      (SELECT MAX(at) FROM artwork_events e WHERE e.artwork_id = w.artwork_id AND e.to_status = 'PENDING_VERIFICATION') AS submitted_at
    FROM artworks w JOIN artisans a ON a.artisan_id = w.artisan_id WHERE w.status = 'PENDING_VERIFICATION' ORDER BY submitted_at`);
}

module.exports = { register, move, transition, approve, reject, update, get, getFull, events, list, verificationQueue, checkSignature, fingerprint, sign, LOCKED, VERIFICATION_CRITERIA, SPEC };
