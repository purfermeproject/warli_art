// Livelihood & impact metrics. Every number here is defined in docs/IMPACT_METRICS.md.
// "Income" = artisan entitlement on completed sales, dated by sale date (what the artisan
// earned). "Paid" = money actually transferred, dated by payment date.
const db = require('../db');
const config = require('../config');
const { today, addDays, lastMonths, daysBetween } = require('../util');

const SEGMENTS = {
  no_artwork: {
    title: 'Active artisans with no artwork registered',
    why: 'Onboarded but not producing through the platform.',
    actions: ['Field visit to understand barriers', 'Supply of materials / surfaces', 'Pair with an experienced artisan from the same village'],
  },
  no_sales: {
    title: 'Verified artwork, but no sale yet',
    why: 'Work is authenticated and available but has not found a buyer.',
    actions: ['Re-photograph artwork', 'Review pricing against similar sold works', 'Feature on home page / exhibitions', 'Try smaller formats'],
  },
  lapsed: {
    title: 'Sold before, but no sale in the last 90 days',
    why: 'Earlier momentum has stalled.',
    actions: ['Check whether new work is being registered', 'Introduce new themes or sizes', 'Allocate exhibition space'],
  },
  low_income: {
    title: `Earning, but below ₹${config.impact.lowIncomeMonthly.toLocaleString('en-IN')}/month`,
    why: 'Selling, but not yet at a meaningful livelihood level (last 90 days).',
    actions: ['Pricing correction', 'Larger / higher-value formats', 'Corporate and gallery channels', 'Skill-upgradation training'],
  },
  unverified: {
    title: 'Artisans awaiting identity verification',
    why: 'Their artwork cannot be authenticated or sold until they are verified.',
    actions: ['Schedule verifier visit', 'Collect missing documents'],
  },
  stale_verification: {
    title: `Artwork waiting more than ${config.impact.staleVerificationDays} days for verification`,
    why: 'Slow verification delays income.',
    actions: ['Assign verifier', 'Batch verification during next field visit'],
  },
  overdue_payouts: {
    title: `Payouts due for more than ${config.impact.overduePayoutDays} days`,
    why: 'Late payment damages artisan trust in the platform.',
    actions: ['Finance to release payment', 'Confirm bank / UPI details'],
  },
};

function load(asOf) {
  const artisans = db.all('SELECT artisan_id, name, village, taluka, gender, status, verification_status, onboarded_at FROM artisans');
  const artworks = db.all('SELECT artwork_id, artisan_id, status, created_at FROM artworks');
  const everListed = new Set(db.all("SELECT DISTINCT w.artisan_id FROM artwork_events e JOIN artworks w ON w.artwork_id = e.artwork_id WHERE e.to_status IN ('LISTED','SOLD')").map((r) => r.artisan_id));
  const sales = db.all("SELECT sale_id, artisan_id, channel, sale_price, artisan_entitlement, sale_date, status FROM sales WHERE status = 'COMPLETED' AND sale_date <= ?", asOf);
  const payouts = db.all('SELECT p.*, s.sale_date FROM payouts p JOIN sales s ON s.sale_id = p.sale_id');
  return { artisans, artworks, everListed, sales, payouts };
}

const sum = (arr, f) => arr.reduce((t, x) => t + (typeof f === 'function' ? f(x) : x[f]), 0);

function compute(asOf = today()) {
  const { artisans, artworks, everListed, sales, payouts } = load(asOf);
  const recentFrom = addDays(asOf, -config.impact.recentDays + 1);
  const months = config.impact.recentDays / 30;

  // Per-artisan rollup
  const by = new Map(artisans.map((a) => [a.artisan_id, { ...a, artworks: 0, verifiedArtworks: 0, pending: 0, sales: 0, gross: 0, earned: 0, recentEarned: 0, recentSales: 0, paid: 0, lastSale: null }]));
  for (const w of artworks) {
    const r = by.get(w.artisan_id);
    r.artworks++;
    if (['VERIFIED', 'LISTED', 'RESERVED', 'SOLD', 'DELIVERED', 'RETURNED', 'WITHDRAWN'].includes(w.status)) r.verifiedArtworks++;
    if (w.status === 'PENDING_VERIFICATION') r.pending++;
  }
  for (const s of sales) {
    const r = by.get(s.artisan_id);
    r.sales++; r.gross += s.sale_price; r.earned += s.artisan_entitlement;
    if (!r.lastSale || s.sale_date > r.lastSale) r.lastSale = s.sale_date;
    if (s.sale_date >= recentFrom) { r.recentEarned += s.artisan_entitlement; r.recentSales++; }
  }
  for (const p of payouts) by.get(p.artisan_id).paid += p.amount_paid;
  const rows = [...by.values()].map((r) => ({ ...r, monthlyRecent: Math.round(r.recentEarned / months), everListed: everListed.has(r.artisan_id) }));
  const active = rows.filter((r) => r.status === 'ACTIVE');
  const earningRecent = active.filter((r) => r.recentSales > 0);

  const [band1, band2] = config.impact.incomeBands;
  const funnel = [];
  let stage = rows;
  const step = (label, pred, note) => { stage = stage.filter(pred); funnel.push({ label, count: stage.length, note }); };
  step('Registered artisans', () => true);
  step('Active artisans', (r) => r.status === 'ACTIVE', 'Not marked inactive or exited');
  step('Created artwork', (r) => r.artworks > 0, 'At least one artwork registered');
  step('Had artwork listed', (r) => r.everListed, 'At least one artwork verified and put on sale');
  step('Made ≥1 sale', (r) => r.sales >= 1);
  step('Made ≥3 sales', (r) => r.sales >= 3);
  step(`Earning >₹${band1.toLocaleString('en-IN')}/month`, (r) => r.monthlyRecent > band1, `Average over the last ${config.impact.recentDays} days`);
  step(`Earning >₹${band2.toLocaleString('en-IN')}/month`, (r) => r.monthlyRecent > band2, `Average over the last ${config.impact.recentDays} days`);

  const kpis = {
    totalArtisans: rows.length,
    activeArtisans: active.length,
    femaleShare: active.length ? active.filter((r) => r.gender === 'Female').length / active.length : 0,
    totalSales: sum(sales, 'sale_price'),
    salesCount: sales.length,
    earnedTotal: sum(sales, 'artisan_entitlement'),
    paidTotal: sum(payouts, 'amount_paid'),
    outstanding: sum(payouts.filter((p) => ['DUE', 'PARTIAL'].includes(p.status)), (p) => p.amount_due - p.amount_paid),
    avgMonthlyEarning: earningRecent.length ? Math.round(sum(earningRecent, 'recentEarned') / earningRecent.length / months) : 0,
    avgMonthlyAllActive: active.length ? Math.round(sum(active, 'recentEarned') / active.length / months) : 0,
    earningRecentCount: earningRecent.length,
    earningRecentShare: active.length ? earningRecent.length / active.length : 0,
    artisanShareOfSales: sales.length ? sum(sales, 'artisan_entitlement') / sum(sales, 'sale_price') : 0,
    verifiedArtworks: artworks.filter((w) => ['VERIFIED', 'LISTED', 'RESERVED', 'SOLD', 'DELIVERED', 'RETURNED', 'WITHDRAWN'].includes(w.status)).length,
    listedNow: artworks.filter((w) => w.status === 'LISTED').length,
  };

  // Geography
  const talukas = config.talukas.map((t) => {
    const rs = rows.filter((r) => r.taluka === t);
    const act = rs.filter((r) => r.status === 'ACTIVE');
    const earn = act.filter((r) => r.recentSales > 0);
    return {
      taluka: t, artisans: rs.length, active: act.length, earningRecent: earn.length,
      earningShare: act.length ? earn.length / act.length : 0,
      gross: sum(rs, 'gross'), earned: sum(rs, 'earned'), recentEarned: sum(rs, 'recentEarned'),
      avgMonthlyEarning: earn.length ? Math.round(sum(earn, 'recentEarned') / earn.length / months) : 0,
    };
  }).filter((t) => t.artisans > 0);

  // Monthly trend (last 12 months)
  const keys = lastMonths(12, asOf);
  const monthly = keys.map((k) => {
    const ms = sales.filter((s) => s.sale_date.startsWith(k));
    return { month: k, earned: sum(ms, 'artisan_entitlement'), gross: sum(ms, 'sale_price'), earners: new Set(ms.map((s) => s.artisan_id)).size, count: ms.length };
  });

  // Channel mix (last 12 months)
  const yearFrom = keys[0] + '-01';
  const channels = config.channels.map((c) => {
    const cs = sales.filter((s) => s.channel === c && s.sale_date >= yearFrom);
    return { channel: c, gross: sum(cs, 'sale_price'), count: cs.length };
  }).filter((c) => c.count > 0).sort((a, b) => b.gross - a.gross);

  // Income bands among active artisans
  const bands = [
    { label: 'No income', test: (r) => r.monthlyRecent === 0 },
    { label: `Below ₹${config.impact.lowIncomeMonthly.toLocaleString('en-IN')}`, test: (r) => r.monthlyRecent > 0 && r.monthlyRecent < config.impact.lowIncomeMonthly },
    { label: `₹${config.impact.lowIncomeMonthly / 1000}k–${band1 / 1000}k`, test: (r) => r.monthlyRecent >= config.impact.lowIncomeMonthly && r.monthlyRecent <= band1 },
    { label: `₹${band1 / 1000}k–${band2 / 1000}k`, test: (r) => r.monthlyRecent > band1 && r.monthlyRecent <= band2 },
    { label: `Above ₹${band2 / 1000}k`, test: (r) => r.monthlyRecent > band2 },
  ].map((b) => ({ label: b.label, count: active.filter(b.test).length }));

  // Attention segments
  const staleCut = addDays(asOf, -config.impact.staleVerificationDays);
  const staleArtisans = new Set(db.all(`SELECT DISTINCT w.artisan_id FROM artworks w WHERE w.status = 'PENDING_VERIFICATION'
      AND (SELECT MAX(at) FROM artwork_events e WHERE e.artwork_id = w.artwork_id AND e.to_status = 'PENDING_VERIFICATION') < ?`, staleCut).map((r) => r.artisan_id));
  const overdueArtisans = new Set(payouts.filter((p) => ['DUE', 'PARTIAL'].includes(p.status) && daysBetween(p.sale_date, asOf) > config.impact.overduePayoutDays).map((p) => p.artisan_id));
  const segmentMembers = {
    no_artwork: active.filter((r) => r.artworks === 0),
    no_sales: active.filter((r) => r.verifiedArtworks > 0 && r.sales === 0),
    lapsed: active.filter((r) => r.sales > 0 && r.recentSales === 0),
    low_income: active.filter((r) => r.recentSales > 0 && r.monthlyRecent < config.impact.lowIncomeMonthly),
    unverified: rows.filter((r) => r.status === 'ACTIVE' && r.verification_status === 'PENDING'),
    stale_verification: rows.filter((r) => staleArtisans.has(r.artisan_id)),
    overdue_payouts: rows.filter((r) => overdueArtisans.has(r.artisan_id)),
  };
  const segments = Object.entries(SEGMENTS).map(([key, meta]) => ({ key, ...meta, count: segmentMembers[key].length }));

  return { asOf, recentFrom, kpis, funnel, talukas, monthly, channels, bands, segments, segmentMembers, rows };
}

// Monthly series for one artisan (earned by sale month, paid by payment month).
function artisanMonthly(artisanId, n = 12, asOf = today()) {
  const keys = lastMonths(n, asOf);
  const sales = db.all("SELECT sale_date, artisan_entitlement FROM sales WHERE artisan_id = ? AND status = 'COMPLETED'", artisanId);
  const pays = db.all('SELECT payment_date, amount_paid FROM payouts WHERE artisan_id = ? AND amount_paid > 0', artisanId);
  return keys.map((k) => ({
    month: k,
    earned: sum(sales.filter((s) => s.sale_date.startsWith(k)), 'artisan_entitlement'),
    paid: sum(pays.filter((p) => (p.payment_date || '').startsWith(k)), 'amount_paid'),
    sales: sales.filter((s) => s.sale_date.startsWith(k)).length,
  }));
}

module.exports = { compute, artisanMonthly, SEGMENTS };
