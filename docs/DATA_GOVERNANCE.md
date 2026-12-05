# Data governance

Public/private separation is built into the system from day one, not added later. This document is the rulebook; `src/privacy.js` is its enforcement.

## Principles

1. **Allowlist, not blocklist.** The public website can only show fields listed in `PUBLIC_ARTISAN_FIELDS` and `PUBLIC_ARTWORK_FIELDS`. A new column is private until someone deliberately makes it public.
2. **Consent before publicity.** An artisan's name, photo, village and story appear publicly only if `consent_public_profile` is recorded (with its date) **and** their identity is verified. Without consent, their verified artworks remain verifiable but are credited to "a registered Warli artisan of <taluka>".
3. **Collect the minimum.** Only the last four characters of an identity document are stored, never a full Aadhaar number.
4. **Need-to-know inside the team.** Each role sees only the private fields it needs (matrix below).
5. **Everything is logged, private values are not.** Every create, update, verification, status change, sale, payment and export is in the audit log; for private fields only the *field name* is logged, never the value.

## Field classification

### Artisan

| Class | Fields | Where it appears |
|---|---|---|
| **Public** (with consent) | ID, name, village, taluka, district, years practising, story, photo, artworks | Public website, passport |
| **Internal** | gender, birth year, SHG / group, onboarding date, verification status, participation status | Operations portal; aggregated on impact dashboard |
| **Private** | mobile, UPI ID, bank account name/number/IFSC, ID document type and last 4, internal notes | Operations portal, by role (below) |
| **Restricted: income** | sales, earnings, payouts, payments | Coordinator, finance, management, admin. Never public |

### Artwork

| Class | Fields |
|---|---|
| **Public** (once verified) | ID, title, category, theme, size, surface, medium, creation date, story, verification date, provenance, price while available |
| **Internal** | artisan entitlement, registered by, verification notes, rejection reasons, unverified/rejected records |

### Sale

| Class | Fields |
|---|---|
| **Public** | that the artwork was purchased, and the month |
| **Internal** | sale price, channel, split, buyer city |
| **Private** | buyer name and email: finance and admin only |

## Role access to private artisan fields

| Field | Admin | Coordinator | Verifier | Finance | Management |
|---|---|---|---|---|---|
| Mobile | full | full | masked | full | hidden |
| UPI ID | full | masked | hidden | full | hidden |
| Bank account number | full | masked | hidden | full | hidden |
| Bank name / IFSC | full | full | hidden | full | hidden |
| ID document (type, last 4) | full | full | full | hidden | hidden |
| Internal notes | full | full | full | hidden | hidden |
| Birth year | full | full | full | hidden | hidden |
| Income and payouts | yes | yes | no | yes | yes |
| Buyer name / email | yes | no | no | yes | no |

Who may **change** what: coordinators edit profile and contact fields; only finance and admin edit bank and UPI details (so a payment destination cannot be changed by the person who also records sales); only verifiers and admin change verification status.

## Separation of duties

- Registering an artwork and verifying it must be done by different people.
- Recording a sale (coordinator) and paying the artisan (finance) are different roles.
- Bank details are maintained by finance, not by field staff.

## Exports

The impact CSV export contains IDs, names, location, status and income figures. It never includes contact, bank or identity-document fields. Each export is audit-logged.

## To be settled before going live

- A written **consent form** in Marathi explaining what is published, signed or thumb-printed by each artisan, with a way to withdraw (setting consent to "no" removes the public profile immediately).
- **Retention:** how long to keep buyer details and data on artisans who exit the programme.
- **Compliance** with the Digital Personal Data Protection Act, 2023: a privacy notice on the website, a named contact for data requests, and breach procedure.
- **Hosting** in India, encrypted backups, and two-factor sign-in for finance and admin accounts.
