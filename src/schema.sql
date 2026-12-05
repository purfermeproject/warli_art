-- Warli Artisan Traceability & Marketplace Platform — core schema
-- The spine: ARTISAN 1─* ARTWORK 1─* SALE 1─1 PAYOUT, with ARTWORK_EVENTS as the provenance log.
-- Field classification (PUBLIC / PRIVATE / RESTRICTED) is documented in docs/DATA_GOVERNANCE.md
-- and enforced in src/privacy.js. Nothing reaches the public site except through that file.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','coordinator','verifier','finance','management')),
  password_hash TEXT NOT NULL,
  active        INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);

-- ── ARTISAN REGISTRY ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS artisans (
  artisan_id        TEXT PRIMARY KEY,              -- ART-00034, permanent, never reused
  -- PUBLIC (only when consent_public_profile = 1 and verification_status = 'VERIFIED')
  name              TEXT NOT NULL,
  village           TEXT NOT NULL,
  taluka            TEXT NOT NULL,
  district          TEXT NOT NULL DEFAULT 'Palghar',
  years_practicing  INTEGER,
  story             TEXT,
  photo_url         TEXT,
  -- INTERNAL (staff only, used for reporting)
  gender            TEXT CHECK (gender IN ('Female','Male','Other','Not stated')),
  birth_year        INTEGER,
  shg_group         TEXT,
  -- PRIVATE (role-restricted, never public)
  mobile            TEXT,
  upi_id            TEXT,
  bank_account_name TEXT,
  bank_account_no   TEXT,
  bank_ifsc         TEXT,
  id_doc_type       TEXT,                          -- e.g. 'Aadhaar', 'Voter ID'
  id_doc_last4      TEXT,                          -- only the last 4 digits are ever stored
  internal_notes    TEXT,
  -- GOVERNANCE
  consent_public_profile INTEGER NOT NULL DEFAULT 0,
  consent_recorded_at    TEXT,
  verification_status    TEXT NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('PENDING','VERIFIED','REJECTED')),
  status                 TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE','EXITED')),
  onboarded_at      TEXT NOT NULL,
  onboarded_by      INTEGER REFERENCES users(id),
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_artisans_taluka ON artisans(taluka);

-- ── PRODUCT (ARTWORK) REGISTRY ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS artworks (
  artwork_id          TEXT PRIMARY KEY,            -- WAR-2026-00456, one per physical object
  artisan_id          TEXT NOT NULL REFERENCES artisans(artisan_id),  -- "Created by": selected from registry, never free text
  title               TEXT NOT NULL,
  category            TEXT NOT NULL,
  theme               TEXT,
  width_in            REAL NOT NULL,
  height_in           REAL NOT NULL,
  surface             TEXT NOT NULL,
  medium              TEXT NOT NULL,
  creation_date       TEXT NOT NULL,
  story               TEXT,
  selling_price       INTEGER NOT NULL,            -- ₹, list price
  artisan_entitlement INTEGER NOT NULL,            -- ₹, artisan base price agreed at registration
  status              TEXT NOT NULL,               -- see src/lifecycle.js
  verified_at         TEXT,
  verified_by         INTEGER REFERENCES users(id),
  verification_notes  TEXT,
  record_signature    TEXT,                        -- HMAC of the locked fields, issued on verification
  registered_by       INTEGER REFERENCES users(id),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  CHECK (artisan_entitlement >= 0 AND selling_price > 0)
);
CREATE INDEX IF NOT EXISTS idx_artworks_artisan ON artworks(artisan_id);
CREATE INDEX IF NOT EXISTS idx_artworks_status ON artworks(status);

-- Provenance: every status change is an immutable event.
CREATE TABLE IF NOT EXISTS artwork_events (
  id          INTEGER PRIMARY KEY,
  artwork_id  TEXT NOT NULL REFERENCES artworks(artwork_id),
  from_status TEXT,
  to_status   TEXT NOT NULL,
  note        TEXT,
  actor_id    INTEGER REFERENCES users(id),
  at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_artwork ON artwork_events(artwork_id);

-- ── SALES (online and offline, one table) ──────────────────────────
CREATE TABLE IF NOT EXISTS sales (
  sale_id             TEXT PRIMARY KEY,            -- SALE-00982
  artwork_id          TEXT NOT NULL REFERENCES artworks(artwork_id),
  artisan_id          TEXT NOT NULL REFERENCES artisans(artisan_id),  -- attributed automatically from the artwork
  channel             TEXT NOT NULL CHECK (channel IN ('Website','Exhibition','Gallery','Direct','Corporate','Retail','Export')),
  sale_price          INTEGER NOT NULL,
  artisan_entitlement INTEGER NOT NULL,
  taxes_fees          INTEGER NOT NULL,
  org_margin          INTEGER NOT NULL,            -- marketing / logistics / operations
  buyer_name          TEXT,                        -- PRIVATE
  buyer_email         TEXT,                        -- PRIVATE
  buyer_city          TEXT,
  sale_date           TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED','RETURNED')),
  recorded_by         INTEGER REFERENCES users(id),
  created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sales_artisan ON sales(artisan_id, sale_date);
CREATE INDEX IF NOT EXISTS idx_sales_artwork ON sales(artwork_id);

-- ── ARTISAN PAYOUTS ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS payouts (
  payout_id      TEXT PRIMARY KEY,                 -- PAY-00982
  sale_id        TEXT NOT NULL UNIQUE REFERENCES sales(sale_id),
  artisan_id     TEXT NOT NULL REFERENCES artisans(artisan_id),
  amount_due     INTEGER NOT NULL,
  amount_paid    INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL DEFAULT 'DUE' CHECK (status IN ('DUE','PARTIAL','PAID','CANCELLED')),
  payment_date   TEXT,
  payment_method TEXT,
  payment_ref    TEXT,
  recorded_by    INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payouts_artisan ON payouts(artisan_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id),
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  detail      TEXT,
  at          TEXT NOT NULL
);
