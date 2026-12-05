# Architecture

## Design principle

Traceability is not only "prove this painting is genuine". It is also "prove whether the intervention is improving livelihoods". The system is therefore built around one unbroken chain of identifiers:

```
ARTISAN (ART-00034) ─▶ ARTWORK (WAR-2026-00456) ─▶ SALE (SALE-00982) ─▶ PAYOUT (PAY-00982)
```

Every report on the impact dashboard is a query over that chain. Nothing is calculated by hand later.

## Three parts, one database

```mermaid
flowchart TB
  subgraph Platform["Warli Artisan Traceability & Marketplace Platform"]
    P["Public website<br/>buy art · artisan stories · scan QR"]
    O["Operations portal<br/>registry · verification · sales · payouts"]
    I["Impact dashboard<br/>income · sustainability · geography"]
  end
  DB[("Registry database")]
  P -- "public fields only (privacy.js)" --> DB
  O -- "role-based access" --> DB
  I -- "aggregates, no contact or bank data" --> DB
```

- Buyers never see the operations portal; field teams never work through the shop.
- The public site reads data only through `src/privacy.js` allowlists. A new database column is invisible to the public until someone adds it there deliberately.

## Data model

```mermaid
erDiagram
  ARTISAN ||--o{ ARTWORK : creates
  ARTWORK ||--o{ ARTWORK_EVENT : "provenance log"
  ARTWORK ||--o{ SALE : "sold as"
  ARTISAN ||--o{ SALE : "attributed to"
  SALE ||--|| PAYOUT : generates
  ARTISAN ||--o{ PAYOUT : receives
  USER ||--o{ AUDIT_LOG : performs

  ARTISAN { text artisan_id PK "ART-00034"
            text name
            text village
            text taluka
            int consent_public_profile
            text verification_status
            text mobile "private"
            text bank_account_no "private" }
  ARTWORK { text artwork_id PK "WAR-2026-00456"
            text artisan_id FK
            text title
            text status
            int selling_price
            int artisan_entitlement
            text record_signature "seal set on verification" }
  SALE { text sale_id PK
         text artwork_id FK
         text artisan_id FK
         text channel
         int sale_price
         int artisan_entitlement
         int taxes_fees
         int org_margin
         text sale_date }
  PAYOUT { text payout_id PK
           text sale_id FK
           text artisan_id FK
           int amount_due
           int amount_paid
           text status
           text payment_date }
```

Points worth noting:

- **IDs are permanent.** They come from a counter table inside the same transaction as the insert, so they are never reused. Two artisans called Sunita Vartha are two IDs.
- **"Created by" is a foreign key**, chosen from the registry, never free text.
- **One record per physical artwork.** Ten similar "Harvest Scene" paintings are ten artworks, each with its own QR code, sale, price, buyer and provenance.
- **The sale stores `artisan_id` itself**, copied from the artwork when the sale is recorded, so income attribution is fixed at the time of sale.
- **`artwork_events` is append-only.** Every status change, by whom and when, is the provenance shown on the passport.

## Artwork lifecycle

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> REGISTERED
  REGISTERED --> PENDING_VERIFICATION
  PENDING_VERIFICATION --> VERIFIED: verifier approves (all criteria)
  PENDING_VERIFICATION --> REJECTED: verifier rejects (reason required)
  REJECTED --> PENDING_VERIFICATION: corrected & resubmitted
  VERIFIED --> LISTED
  VERIFIED --> SOLD: offline sale
  LISTED --> RESERVED: checkout
  RESERVED --> SOLD
  RESERVED --> LISTED
  LISTED --> SOLD: offline sale
  SOLD --> DELIVERED
  SOLD --> RETURNED
  DELIVERED --> RETURNED
  RETURNED --> LISTED
  LISTED --> WITHDRAWN
  WITHDRAWN --> LISTED
  VERIFIED --> DAMAGED
  LISTED --> DAMAGED
  RETURNED --> DAMAGED
```

The table of allowed moves, and which role may make each, is in `src/lifecycle.js`. Rules enforced in code:

- Nothing can be listed, sold or given a QR code before it is **verified**.
- An artwork can only be verified if its **artisan's identity is verified**.
- The person who **registered** an artwork cannot **verify** it.
- A verifier must confirm **every** criterion: artisan identity, hand-made, Warli idiom, declared materials, photographs, dimensions.
- On verification the core fields (artisan, title, category, size, surface, medium, creation date) are **locked and sealed** with an HMAC. The passport checks the seal on every view and warns if the record was changed afterwards.

## Digital product passport and QR

Each verified artwork's QR encodes only `PUBLIC_BASE_URL/verify/<artwork ID>`. The passport shows authenticity status, the artwork, its creator (or "a registered Warli artisan of <taluka>" if they have not consented to a public profile), who verified it and when, the record-seal check, and provenance (Registered → Verified → Listed → Purchased → Delivered). It never shows buyer details or prices paid; purchase dates are shown to the month.

Unknown IDs, pending and rejected artworks each get a distinct, clearly worded result, so a tag that is not genuine is visible as such.

## Sales, attribution and payouts

Website checkout and offline sales (exhibition, gallery, direct, corporate, retail, export) call the same `recordSale` function. In one transaction it:

1. checks the artwork is in a sellable state (verified, listed or reserved);
2. attributes the sale to the artwork's artisan;
3. splits the price: the **artisan entitlement agreed at registration**, taxes/fees (configurable rate), and the organisation's margin;
4. creates the payout (`DUE`) for the artisan;
5. moves the artwork to `SOLD` and writes provenance.

A discount reduces the organisation's margin, never the artisan's entitlement; the portal warns when a sale is below cost. Finance records payments (UPI, bank transfer, cheque, cash; partial payments allowed). A return cancels an unpaid payout; money already paid to the artisan is not clawed back.

## End-to-end flow

```mermaid
flowchart TD
  A[Artisan onboarding] --> B[Artisan registry<br/>ART-#####]
  B --> V1{Identity verified?}
  V1 -- yes --> C[Artwork registered<br/>WAR-YYYY-##### linked to ART ID]
  C --> D{Authentication review}
  D -- reject + reason --> C
  D -- approve --> E[Verified artwork<br/>record sealed]
  E --> F[QR + printable tag]
  F --> G[Listed]
  G --> H1[Online sale]
  G --> H2[Offline sale<br/>scan QR]
  H1 --> S[Sale record<br/>auto-linked: artwork · artisan · village · taluka · channel]
  H2 --> S
  S --> P[Artisan payout]
  P --> X[Impact dashboard<br/>sales · income · sustainability]
```

## Decisions still open

These are implemented with a sensible default and need a decision from the enterprise:

1. **Commercial split.** Taxes/fees are 12.5% of the sale price and the suggested artisan entitlement is two thirds of the list price (`src/config.js`), matching the ₹12,000 → ₹8,000 / ₹2,500 / ₹1,500 example. GST treatment of original paintings must be confirmed with an accountant.
2. **Returns after payment.** Currently the artisan keeps money already paid.
3. **Verifier name on the public passport.** Currently shown, for accountability; staff should agree to this, or it can be replaced by a panel name.
4. **Design vs physical artwork.** Phase one has one entity per physical artwork plus a `theme`. If prints, apparel or licensed reproductions are planned, add a `designs` table (artisan → design → physical artwork / product) so royalties can be attributed to the design's creator.
5. **Counterfeit QR copies.** A QR code can be photocopied onto a fake. Mitigations: tamper-evident tags, showing a photo of the specific artwork on the passport (so the buyer can compare), and later an ownership-transfer step after purchase.
6. **Field conditions.** Registration in villages may need offline-capable forms and a Marathi interface.

## Path to production

The prototype proves the model and workflows. A production build would add: photograph upload and storage; a payment gateway and a real cart; email/SMS notifications (verifier queue, payment confirmations to artisans); PostgreSQL in place of SQLite; per-user accounts with password reset and two-factor sign-in for finance and admin; backups; and Marathi and Hindi translations. If the shop moves to Shopify or similar, the registry stays the system of record and the shop calls it to check status and to report sales.
