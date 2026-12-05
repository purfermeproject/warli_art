// Artwork lifecycle — the single source of truth for which status changes are allowed
// and which roles may perform them. Every change is written to artwork_events (provenance).

const STATUSES = {
  DRAFT:                { label: 'Draft',                public: false, tone: 'neutral' },
  REGISTERED:           { label: 'Registered',           public: false, tone: 'neutral' },
  PENDING_VERIFICATION: { label: 'Pending verification', public: false, tone: 'warning' },
  VERIFIED:             { label: 'Verified',             public: true,  tone: 'good' },
  LISTED:               { label: 'Listed for sale',      public: true,  tone: 'good' },
  RESERVED:             { label: 'Reserved',             public: true,  tone: 'warning' },
  SOLD:                 { label: 'Sold',                 public: true,  tone: 'info' },
  DELIVERED:            { label: 'Delivered',            public: true,  tone: 'info' },
  REJECTED:             { label: 'Rejected',             public: false, tone: 'critical' },
  WITHDRAWN:            { label: 'Withdrawn',            public: true,  tone: 'neutral' },
  DAMAGED:              { label: 'Damaged',              public: false, tone: 'critical' },
  RETURNED:             { label: 'Returned',             public: true,  tone: 'warning' },
};

// from -> to -> roles allowed ('system' = performed by checkout / sale service)
const STAFF = ['admin', 'coordinator'];
const T = {
  DRAFT:                { REGISTERED: STAFF, WITHDRAWN: STAFF },
  REGISTERED:           { PENDING_VERIFICATION: STAFF, DRAFT: STAFF },
  PENDING_VERIFICATION: { VERIFIED: ['admin', 'verifier'], REJECTED: ['admin', 'verifier'] },
  REJECTED:             { PENDING_VERIFICATION: STAFF },
  VERIFIED:             { LISTED: STAFF, SOLD: ['system'], WITHDRAWN: STAFF, DAMAGED: STAFF },
  LISTED:               { RESERVED: [...STAFF, 'system'], SOLD: ['system'], WITHDRAWN: STAFF, DAMAGED: STAFF },
  RESERVED:             { SOLD: ['system'], LISTED: [...STAFF, 'system'] },
  SOLD:                 { DELIVERED: [...STAFF, 'finance'], RETURNED: ['system'] },
  DELIVERED:            { RETURNED: ['system'] },
  RETURNED:             { LISTED: STAFF, DAMAGED: STAFF, WITHDRAWN: STAFF },
  WITHDRAWN:            { LISTED: STAFF },
  DAMAGED:              {},
};

const SELLABLE = ['VERIFIED', 'LISTED', 'RESERVED'];
// Has this artwork passed authentication at some point (so its passport is valid)?
const AUTHENTICATED = ['VERIFIED', 'LISTED', 'RESERVED', 'SOLD', 'DELIVERED', 'RETURNED', 'WITHDRAWN'];

function canTransition(from, to, role) {
  const roles = T[from]?.[to];
  if (!roles) return false;
  return role === 'system' || roles.includes(role);
}

function assertTransition(from, to, role) {
  if (!T[from]?.[to]) throw Object.assign(new Error(`An artwork cannot move from ${label(from)} to ${label(to)}.`), { status: 409 });
  if (!canTransition(from, to, role)) throw Object.assign(new Error(`Your role (${role}) cannot move an artwork to ${label(to)}.`), { status: 403 });
}

// Manual actions offered in the UI for a given role (system-only moves excluded).
function actionsFor(from, role) {
  return Object.entries(T[from] || {})
    .filter(([, roles]) => roles.includes(role))
    .map(([to]) => to);
}

const label = (s) => STATUSES[s]?.label || s;

// Public provenance wording for events.
const PROVENANCE_LABEL = {
  REGISTERED: 'Registered',
  PENDING_VERIFICATION: 'Submitted for authentication',
  VERIFIED: 'Verified authentic',
  LISTED: 'Listed',
  RESERVED: 'Reserved',
  SOLD: 'Purchased',
  DELIVERED: 'Delivered to owner',
  RETURNED: 'Returned',
  WITHDRAWN: 'Withdrawn from sale',
};

module.exports = { STATUSES, TRANSITIONS: T, SELLABLE, AUTHENTICATED, canTransition, assertTransition, actionsFor, label, PROVENANCE_LABEL };
