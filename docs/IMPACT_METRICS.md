# Impact metrics — definitions

Every number on the impact dashboard is computed live from the registry by `src/services/impact.js`. Thresholds are in `src/config.js` (`impact`).

## Core terms

| Term | Definition |
|---|---|
| **Income / earned** | The artisan entitlement on **completed** sales (returns excluded), dated by **sale date**. This is what the artisan has earned. |
| **Paid** | Money actually transferred to the artisan, dated by **payment date**. |
| **Outstanding** | Entitlement on open payouts (due or part-paid) not yet paid. |
| **Active artisan** | Participation status is `ACTIVE` (not marked inactive or exited). |
| **Recent** | The last 90 days up to and including today. |
| **Average monthly income (artisan)** | The artisan's earnings in the last 90 days ÷ 3. |

## Headline figures

| Figure | Definition |
|---|---|
| Registered artisans | All artisans in the registry. |
| Total art sales | Sum of sale prices of completed sales, all channels. |
| Income earned by artisans | Sum of artisan entitlements on completed sales; also shown as a share of sales value. |
| Paid to artisans | Sum of payments recorded by finance. |
| Avg monthly income, earning artisans | Total recent earnings of active artisans with at least one recent sale ÷ number of such artisans ÷ 3. The sub-line gives the same figure spread across **all** active artisans, so the headline is not flattered by excluding non-earners. |
| Active artisans earning in last 90 days | Active artisans with at least one completed sale in the last 90 days ÷ active artisans. |

## Livelihood funnel

Each stage is a subset of the stage above it, so drop-off between stages is meaningful:

1. Registered artisans
2. Active
3. Created artwork — at least one artwork registered (any status)
4. Had artwork listed — at least one artwork reached Listed or was sold
5. Made ≥ 1 sale (ever)
6. Made ≥ 3 sales (ever)
7. Earning > ₹5,000 / month (average over the last 90 days)
8. Earning > ₹10,000 / month (average over the last 90 days)

## Attention required

| Segment | Who is in it |
|---|---|
| No artwork registered | Active, zero artworks. |
| Verified artwork, but no sale yet | Active, at least one verified artwork, never sold. |
| Sold before, but no sale in last 90 days | Active, at least one sale ever, none recent. |
| Earning, but below ₹3,000/month | Active, at least one recent sale, average monthly income below ₹3,000. |
| Awaiting identity verification | Active, identity verification pending. |
| Artwork waiting > 14 days for verification | Has an artwork submitted for verification more than 14 days ago. |
| Payouts due > 30 days | Has a payout still due or part-paid more than 30 days after the sale. |

Each segment opens a list of the artisans in it, with suggested interventions and a CSV export.

## Geography

Per taluka: artisans, active, earning in last 90 days, share earning, average monthly income of earning artisans, income all time and in the last 90 days. A taluka is flagged when fewer than half of its active artisans earned in the last 90 days, or when its earning artisans average under ₹2,000 a month.

## Caveats

- The platform only sees income from sales recorded in it. Artisans' income from other work or other buyers is not captured; reports should say "income through the platform".
- Average monthly income over 90 days is sensitive to one large sale. The per-artisan page shows the 12-month series for context.
