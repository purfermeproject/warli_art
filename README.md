# Warli Artisan Traceability & Marketplace Platform — prototype

A working prototype of the digital system for the Warli artisan enterprise. It connects **artisan identity, artwork identity, authentication, sales and artisan income** in one data model, so the platform can always answer:

> This painting was made by whom, when was it registered, was it verified, where was it sold, for how much, and how much income did that artisan actually receive?

It has three connected parts on one database:

| Part | URL | For | What it does |
|---|---|---|---|
| **Public website** | `/` | Buyers | Shop original art, meet the artisans, scan a QR code to see an artwork's digital passport |
| **Operations portal** | `/ops` | Field coordinators, verifiers, finance | Artisan registry, artwork registry, verification queue, QR tags, offline sales, artisan payouts, audit log |
| **Impact dashboard** | `/impact` | Management, NABARD / programme reporting | Artisan income, livelihood funnel, geography, "attention required" segments, CSV export |

All people and records in the demo data are **fictional**, and the artwork images are generated illustrations standing in for real photographs.

## Run it

Requires Node.js 22.5 or later (it uses the built-in SQLite module).

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000. On first start the database (`data/warli.db`) is filled with about two years of simulated activity: 84 artisans in 6 talukas, ~900 artworks, ~400 sales.

Staff sign in at http://localhost:3000/ops with the password `warli-demo`:

| Username | Role | Can |
|---|---|---|
| `coordinator` | Field coordinator | Add artisans, register artworks, list, record offline sales |
| `verifier` | Verifier | Verify artisan identities, approve or reject artworks |
| `finance` | Finance | Record payments to artisans, see bank details |
| `management` | Management | Impact dashboard, read-only registry (no private data) |
| `admin` | Administrator | Everything, plus the audit log |

Other commands:

```bash
npm test
```

```bash
npm run reset
```

(`reset` rebuilds the demo data from scratch.) Settings are environment variables: `PORT`, `PUBLIC_BASE_URL` (the address printed in QR codes), `RECORD_SECRET` (signs verified records; **set this in any real deployment**), `DB_FILE`, `DEMO_MODE=0` (hides demo hints).

## A five-minute walkthrough

1. **Public site** — open `/`, click an artist (e.g. Savitri Vartha, `ART-00034`), open an artwork, then *View its digital passport*. That page is what a buyer sees after scanning the QR tag.
2. **Register** — sign in as `coordinator`, *Add artisan* (an `ART-#####` ID is allocated), then *Register artwork*: "Created by" is picked from the registry, never typed. The artwork gets its `WAR-YYYY-#####` ID and goes to the verification queue.
3. **Verify** — sign in as `verifier`, verify the new artisan's identity, open the *Verification queue*, tick every criterion and approve. Only now does the artwork get its sealed digital record, QR code and printable tag.
4. **Sell** — as `coordinator`, *List for sale*. Buy it on the public site (payment is simulated), or record an exhibition sale under *Sales → Record offline sale* by pasting or scanning the QR.
5. **Pay** — as `finance`, open *Artisan payouts*: the payout was created automatically from the sale with the artisan's agreed share.
6. **Measure** — as `management`, open `/impact`: the sale already shows in the artisan's income, the funnel, the taluka table and the segments.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — the three parts, data model, artwork lifecycle, end-to-end flows, and decisions still open.
- [docs/DATA_GOVERNANCE.md](docs/DATA_GOVERNANCE.md) — public / internal / private field classification, role access matrix, consent, audit.
- [docs/IMPACT_METRICS.md](docs/IMPACT_METRICS.md) — exact definitions of every number on the impact dashboard.

## Code map

```
src/schema.sql          the data model (artisans → artworks → sales → payouts, plus provenance events)
src/lifecycle.js        artwork statuses, allowed transitions and who may perform them
src/privacy.js          the only route by which data reaches the public site; per-role masking
src/services/           artisans, artworks (registration, verification, record seal), sales & payouts, impact metrics
src/routes/public.js    public website, digital passport, QR, checkout
src/routes/ops.js       operations portal
src/routes/impact.js    livelihood & impact dashboard, CSV export
src/seed.js             fictional demo data, generated through the same services
test/                   end-to-end, lifecycle, privacy and HTTP tests
```

Stack: Node.js, Express, SQLite (`node:sqlite`), server-rendered HTML, no front-end build. It is deliberately small so it can be read in an afternoon and moved to a production stack later; see *Path to production* in the architecture document.
