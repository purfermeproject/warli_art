// DATA GOVERNANCE ENFORCEMENT
// Every record that leaves the server is shaped here. Public pages may only use
// publicArtisan / publicArtwork; staff pages use staffArtisan, which applies the
// per-role rules from docs/DATA_GOVERNANCE.md. Adding a column to the database does
// NOT expose it anywhere until it is added to one of these allowlists.
const { maskTail } = require('./util');
const { STATUSES, AUTHENTICATED } = require('./lifecycle');

const PUBLIC_ARTISAN_FIELDS = ['artisan_id', 'name', 'village', 'taluka', 'district', 'years_practicing', 'story', 'photo_url'];
const PUBLIC_ARTWORK_FIELDS = ['artwork_id', 'artisan_id', 'title', 'category', 'theme', 'width_in', 'height_in', 'surface', 'medium', 'creation_date', 'story', 'selling_price', 'status', 'verified_at'];

const pick = (obj, fields) => Object.fromEntries(fields.filter((f) => f in obj).map((f) => [f, obj[f]]));

// An artisan appears publicly only with recorded consent and a verified identity.
const isArtisanPublic = (a) => !!a && a.consent_public_profile === 1 && a.verification_status === 'VERIFIED' && a.status !== 'EXITED';

function publicArtisan(a) {
  if (!isArtisanPublic(a)) return null;
  return pick(a, PUBLIC_ARTISAN_FIELDS);
}

// Artworks are public once authenticated. Price is only shown while it is for sale.
function isArtworkPublic(w) {
  return !!w && AUTHENTICATED.includes(w.status) && STATUSES[w.status].public;
}

function publicArtwork(w, artisan) {
  if (!isArtworkPublic(w)) return null;
  const out = pick(w, PUBLIC_ARTWORK_FIELDS);
  out.available = w.status === 'LISTED';
  if (!out.available) delete out.selling_price;
  // If the creator has not consented to a public profile, the work is still verifiable
  // but the creator is shown only as "A registered Warli artisan of <taluka>".
  const pa = artisan ? publicArtisan(artisan) : null;
  out.artisan = pa || (artisan ? { anonymous: true, taluka: artisan.taluka, district: artisan.district } : null);
  return out;
}

// Role matrix for private artisan fields. 'full' | 'masked' | 'hidden'
const PRIVATE_RULES = {
  mobile:          { admin: 'full', coordinator: 'full', finance: 'full', verifier: 'masked', management: 'hidden' },
  upi_id:          { admin: 'full', coordinator: 'masked', finance: 'full', verifier: 'hidden', management: 'hidden' },
  bank_account_no: { admin: 'full', coordinator: 'masked', finance: 'full', verifier: 'hidden', management: 'hidden' },
  bank_ifsc:       { admin: 'full', coordinator: 'full', finance: 'full', verifier: 'hidden', management: 'hidden' },
  bank_account_name: { admin: 'full', coordinator: 'full', finance: 'full', verifier: 'hidden', management: 'hidden' },
  id_doc_last4:    { admin: 'full', coordinator: 'full', finance: 'hidden', verifier: 'full', management: 'hidden' },
  id_doc_type:     { admin: 'full', coordinator: 'full', finance: 'hidden', verifier: 'full', management: 'hidden' },
  internal_notes:  { admin: 'full', coordinator: 'full', finance: 'hidden', verifier: 'full', management: 'hidden' },
  birth_year:      { admin: 'full', coordinator: 'full', finance: 'hidden', verifier: 'full', management: 'hidden' },
};

function fieldAccess(field, role) {
  return PRIVATE_RULES[field]?.[role] || 'full';
}

function staffArtisan(a, role) {
  if (!a) return null;
  const out = { ...a };
  for (const field of Object.keys(PRIVATE_RULES)) {
    const access = fieldAccess(field, role);
    if (access === 'hidden') out[field] = undefined;
    else if (access === 'masked') out[field] = maskTail(a[field], field === 'mobile' ? 3 : 4);
  }
  return out;
}

// Income and payment information about an individual artisan.
const canSeeIncome = (role) => ['admin', 'finance', 'management', 'coordinator'].includes(role);
// Buyer personal data.
const canSeeBuyer = (role) => ['admin', 'finance'].includes(role);

module.exports = { publicArtisan, publicArtwork, isArtisanPublic, isArtworkPublic, staffArtisan, fieldAccess, canSeeIncome, canSeeBuyer, PRIVATE_RULES, PUBLIC_ARTISAN_FIELDS, PUBLIC_ARTWORK_FIELDS };
