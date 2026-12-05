const db = require('../db');
const ids = require('../ids');
const config = require('../config');
const { audit } = require('../auth');
const { clean } = require('./validate');
const { nowIso, HttpError } = require('../util');

const SPEC = {
  name:             { label: 'Artisan name', required: true, max: 120 },
  village:          { label: 'Village', required: true, max: 80 },
  taluka:           { label: 'Taluka', required: true, oneOf: config.talukas },
  district:         { label: 'District', default: 'Palghar', max: 80 },
  gender:           { label: 'Gender', oneOf: ['Female', 'Male', 'Other', 'Not stated'], default: 'Not stated' },
  birth_year:       { label: 'Birth year', type: 'int', min: 1920, max: 2015 },
  years_practicing: { label: 'Years practising', type: 'int', min: 0, max: 90 },
  shg_group:        { label: 'Artisan group / SHG', max: 120 },
  story:            { label: 'Artisan story', max: 4000 },
  photo_url:        { label: 'Photo URL', max: 500 },
  mobile:           { label: 'Mobile number', pattern: /^[6-9]\d{9}$/, patternMsg: 'Mobile number must be a 10-digit Indian mobile number.' },
  upi_id:           { label: 'UPI ID', max: 80, pattern: /^[\w.\-]+@[\w]+$/, patternMsg: 'UPI ID looks invalid (example: name@bank).' },
  bank_account_name:{ label: 'Account holder name', max: 120 },
  bank_account_no:  { label: 'Bank account number', pattern: /^\d{9,18}$/, patternMsg: 'Bank account number must be 9–18 digits.' },
  bank_ifsc:        { label: 'IFSC', pattern: /^[A-Z]{4}0[A-Z0-9]{6}$/, patternMsg: 'IFSC must look like SBIN0001234.' },
  id_doc_type:      { label: 'ID document type', oneOf: ['Aadhaar', 'Voter ID', 'Ration card', 'PAN', 'Artisan card', 'Other'] },
  id_doc_last4:     { label: 'ID last 4 digits', pattern: /^[0-9A-Za-z]{4}$/, patternMsg: 'Only the last 4 characters of the ID are stored.' },
  internal_notes:   { label: 'Internal notes', max: 4000 },
  consent_public_profile: { label: 'Public profile consent', type: 'bool', default: 0 },
};

function create(input, user, at = nowIso()) {
  const v = clean(input, SPEC);
  return db.tx(() => {
    const id = ids.artisanId();
    const consentAt = v.consent_public_profile ? at : null;
    db.run(`INSERT INTO artisans (artisan_id, name, village, taluka, district, gender, birth_year, years_practicing, shg_group, story, photo_url,
              mobile, upi_id, bank_account_name, bank_account_no, bank_ifsc, id_doc_type, id_doc_last4, internal_notes,
              consent_public_profile, consent_recorded_at, verification_status, status, onboarded_at, onboarded_by, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'PENDING','ACTIVE',?,?,?)`,
      id, v.name, v.village, v.taluka, v.district || 'Palghar', v.gender || 'Not stated', v.birth_year ?? null, v.years_practicing ?? null, v.shg_group ?? null, v.story ?? null, v.photo_url ?? null,
      v.mobile ?? null, v.upi_id ?? null, v.bank_account_name ?? null, v.bank_account_no ?? null, v.bank_ifsc ?? null, v.id_doc_type ?? null, v.id_doc_last4 ?? null, v.internal_notes ?? null,
      v.consent_public_profile, consentAt, at, user?.id ?? null, at);
    audit(user?.id, 'artisan.create', 'artisan', id, { name: v.name, taluka: v.taluka }, at);
    return id;
  });
}

// Fields the given role may change. Bank details only by finance/admin after onboarding.
function editableFields(role) {
  const base = ['name', 'village', 'taluka', 'district', 'gender', 'birth_year', 'years_practicing', 'shg_group', 'story', 'photo_url', 'mobile', 'id_doc_type', 'id_doc_last4', 'internal_notes', 'consent_public_profile'];
  if (role === 'admin') return [...base, 'upi_id', 'bank_account_name', 'bank_account_no', 'bank_ifsc'];
  if (role === 'coordinator') return base;
  if (role === 'finance') return ['upi_id', 'bank_account_name', 'bank_account_no', 'bank_ifsc'];
  return [];
}

function update(id, input, user, at = nowIso()) {
  const current = get(id);
  if (!current) throw new HttpError(404, 'Artisan not found.');
  const allowed = editableFields(user.role);
  if (!allowed.length) throw new HttpError(403, 'Your role cannot edit artisan records.');
  const spec = Object.fromEntries(Object.entries(SPEC).filter(([k]) => allowed.includes(k)).map(([k, r]) => [k, { ...r, required: false }]));
  const submitted = Object.fromEntries(Object.entries(input).filter(([k]) => k in spec));
  // Unchecked checkbox is absent from the form body.
  if ('consent_public_profile' in spec && !('consent_public_profile' in input)) submitted.consent_public_profile = '0';
  // Masked or blank values in private fields mean "unchanged".
  for (const k of Object.keys(submitted)) if (typeof submitted[k] === 'string' && (submitted[k].includes('•') || (submitted[k] === '' && ['mobile', 'upi_id', 'bank_account_no'].includes(k)))) delete submitted[k];
  const v = clean(submitted, spec);
  for (const k of ['name', 'village', 'taluka']) if (k in v && !v[k]) throw new HttpError(400, `${SPEC[k].label} cannot be empty.`);
  const changed = Object.keys(v).filter((k) => (v[k] ?? null) !== (current[k] ?? null));
  if (!changed.length) return [];
  if (changed.includes('consent_public_profile')) { v.consent_recorded_at = at; changed.push('consent_recorded_at'); }
  const sets = changed.map((k) => `${k} = ?`).join(', ');
  db.tx(() => {
    db.run(`UPDATE artisans SET ${sets}, updated_at = ? WHERE artisan_id = ?`, ...changed.map((k) => v[k] ?? null), at, id);
    // Private values are never copied into the audit log, only the field names.
    audit(user.id, 'artisan.update', 'artisan', id, { fields: changed }, at);
  });
  return changed;
}

function setVerification(id, status, user, note, at = nowIso()) {
  if (!['VERIFIED', 'REJECTED', 'PENDING'].includes(status)) throw new HttpError(400, 'Invalid status');
  if (!['admin', 'verifier', 'coordinator'].includes(user.role)) throw new HttpError(403, 'Only verifiers can verify artisans.');
  if (user.role === 'coordinator' && status !== 'PENDING') throw new HttpError(403, 'Only verifiers can verify artisans.');
  db.run('UPDATE artisans SET verification_status = ?, updated_at = ? WHERE artisan_id = ?', status, at, id);
  audit(user.id, 'artisan.verification', 'artisan', id, { status, note }, at);
}

function setStatus(id, status, user, at = nowIso()) {
  if (!['ACTIVE', 'INACTIVE', 'EXITED'].includes(status)) throw new HttpError(400, 'Invalid status');
  db.run('UPDATE artisans SET status = ?, updated_at = ? WHERE artisan_id = ?', status, at, id);
  audit(user.id, 'artisan.status', 'artisan', id, { status }, at);
}

const get = (id) => db.one('SELECT * FROM artisans WHERE artisan_id = ?', id);

function list({ q, taluka, verification, status, ids: only } = {}) {
  const where = [];
  const p = [];
  if (q) { where.push('(name LIKE ? OR artisan_id LIKE ? OR village LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (taluka) { where.push('taluka = ?'); p.push(taluka); }
  if (verification) { where.push('verification_status = ?'); p.push(verification); }
  if (status) { where.push('status = ?'); p.push(status); }
  if (only) { where.push(`artisan_id IN (${only.map(() => '?').join(',') || "''"})`); p.push(...only); }
  return db.all(`SELECT a.*,
      (SELECT COUNT(*) FROM artworks w WHERE w.artisan_id = a.artisan_id) AS artworks,
      (SELECT COUNT(*) FROM sales s WHERE s.artisan_id = a.artisan_id AND s.status = 'COMPLETED') AS sales,
      (SELECT COALESCE(SUM(artisan_entitlement),0) FROM sales s WHERE s.artisan_id = a.artisan_id AND s.status = 'COMPLETED') AS earned
    FROM artisans a ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.artisan_id`, ...p);
}

// One-row summary used by the ops profile and the impact artisan page.
function summary(id) {
  const w = db.one(`SELECT COUNT(*) AS created,
      SUM(status IN ('VERIFIED','LISTED','RESERVED','SOLD','DELIVERED','RETURNED','WITHDRAWN')) AS verified,
      SUM(status = 'LISTED') AS available,
      SUM(status IN ('PENDING_VERIFICATION','REGISTERED','DRAFT')) AS pending,
      SUM(status = 'REJECTED') AS rejected
    FROM artworks WHERE artisan_id = ?`, id);
  const s = db.one(`SELECT COUNT(*) AS sold, COALESCE(SUM(sale_price),0) AS gross, COALESCE(SUM(artisan_entitlement),0) AS earned, MAX(sale_date) AS last_sale
    FROM sales WHERE artisan_id = ? AND status = 'COMPLETED'`, id);
  const p = db.one(`SELECT COALESCE(SUM(amount_paid),0) AS paid, COALESCE(SUM(CASE WHEN status IN ('DUE','PARTIAL') THEN amount_due - amount_paid END),0) AS outstanding
    FROM payouts WHERE artisan_id = ?`, id);
  return { created: w.created || 0, verified: w.verified || 0, available: w.available || 0, pending: w.pending || 0, rejected: w.rejected || 0, sold: s.sold, gross: s.gross, earned: s.earned, last_sale: s.last_sale, paid: p.paid, outstanding: p.outstanding, avg_per_artwork: s.sold ? Math.round(s.earned / s.sold) : 0 };
}

module.exports = { create, update, setVerification, setStatus, get, list, summary, editableFields, SPEC };
