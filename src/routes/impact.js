// LIVELIHOOD & IMPACT DASHBOARD — management, NABARD / programme reporting.
const express = require('express');
const config = require('../config');
const auth = require('../auth');
const impact = require('../services/impact');
const artisansSvc = require('../services/artisans');
const salesSvc = require('../services/sales');
const { opsPage } = require('../views/layout');
const { kpi, pct, hbars, columns, badge } = require('../views/components');
const { h, inr, inrShort, fmtDate, monthLabel, HttpError } = require('../util');

const router = express.Router();
router.use(auth.requireRole('management', 'finance', 'coordinator'));
const page = (req, res, opts) => res.send(opsPage({ user: req.user, msg: req.query.msg, ...opts }));
const D = config.impact.recentDays;

router.get('/', (req, res) => {
  const r = impact.compute();
  const k = r.kpis;
  r.monthly.forEach((m, i) => { m.label = i === 0 || m.month.endsWith('-01') ? monthLabel(m.month) : monthLabel(m.month).slice(0, 3); });
  const maxFunnel = r.funnel[0].count || 1;
  page(req, res, {
    title: 'Livelihood & impact', active: 'impact',
    body: `<div class="page-head"><div><h1>Livelihood & impact</h1><p>Not just how many artisans were onboarded, but whether they are earning. As of ${fmtDate(r.asOf)}; “recent” = last ${D} days.</p></div><div class="actions"><a class="btn ghost small" href="/impact/artisans">Artisan income table</a><a class="btn ghost small" href="/impact/export/artisans.csv">Export CSV</a><button class="btn ghost small no-print" onclick="print()">Print</button></div></div>
  <div class="kpis">
    ${kpi(k.totalArtisans, 'Registered artisans', `${k.activeArtisans} active · ${pct(k.femaleShare)} women`)}
    ${kpi(inrShort(k.totalSales), 'Total art sales', `${k.salesCount} artworks sold, all channels`)}
    ${kpi(inrShort(k.earnedTotal), 'Income earned by artisans', `${pct(k.artisanShareOfSales)} of sales value`)}
    ${kpi(inrShort(k.paidTotal), 'Paid to artisans', `${inrShort(k.outstanding)} still owed`)}
    ${kpi(inr(k.avgMonthlyEarning), 'Avg monthly income, earning artisans', `Across all active artisans: ${inr(k.avgMonthlyAllActive)}`)}
    ${kpi(pct(k.earningRecentShare), `Active artisans earning in last ${D} days`, `${k.earningRecentCount} of ${k.activeArtisans}`)}
  </div>
  <div class="split">
    <div class="panel"><h2>Livelihood funnel <small>each stage is a subset of the one above</small></h2>
      ${hbars(r.funnel, { label: (f) => f.label, value: (f) => f.count, display: (f) => `${f.count} <span class="pct">${pct(f.count / maxFunnel)}</span>` })}
      <p class="def">Income levels use each artisan's average monthly earnings over the last ${D} days. Earnings = artisan entitlement on completed sales.</p></div>
    <div class="panel"><h2>Attention required <small>click to see who</small></h2><div class="segment-grid" style="grid-template-columns:1fr 1fr">
      ${r.segments.map((s) => `<a class="segment${s.count ? '' : ' zero'}" href="/impact/segment/${s.key}"><div class="v">${s.count}</div><div class="t">${h(s.title)}</div><div class="w">${h(s.why)}</div></a>`).join('')}</div></div>
  </div>
  <div class="split even">
    <div class="panel"><h2>Artisan income by month <small>last 12 months · current month to date</small></h2>${columns(r.monthly, { value: (m) => m.earned, label: (m) => m.label, display: (v) => inrShort(v), title: 'Artisan income earned per month', caption: 'Month' })}</div>
    <div class="panel"><h2>Artisans earning each month <small>with at least one sale</small></h2>${columns(r.monthly, { value: (m) => m.earners, label: (m) => m.label, display: (v) => String(v), title: 'Number of artisans with a sale each month', caption: 'Month' })}</div>
  </div>
  <div class="panel"><h2>By taluka <small>where to intervene</small></h2><div class="table-scroll"><table class="data"><thead><tr><th>Taluka</th><th class="num">Artisans</th><th class="num">Active</th><th class="num">Earning (${D}d)</th><th class="num">Share</th><th class="num">Avg / month, earners</th><th class="num">Income, all time</th><th style="width:22%">Income, last ${D} days</th></tr></thead><tbody>
    ${(() => { const max = Math.max(1, ...r.talukas.map((t) => t.recentEarned)); return r.talukas.sort((a, b) => b.recentEarned - a.recentEarned).map((t) => `<tr><td><a href="/impact/artisans?taluka=${encodeURIComponent(t.taluka)}">${h(t.taluka)}</a></td><td class="num">${t.artisans}</td><td class="num">${t.active}</td><td class="num">${t.earningRecent}</td><td class="num">${t.earningShare < 0.5 ? `<span class="badge critical">${pct(t.earningShare)}</span>` : pct(t.earningShare)}</td><td class="num">${t.avgMonthlyEarning < 2000 ? `<span class="badge critical">${inr(t.avgMonthlyEarning)}</span>` : inr(t.avgMonthlyEarning)}</td><td class="num">${inrShort(t.earned)}</td><td><div class="hbar" style="grid-template-columns:minmax(40px,1fr) 64px"><span class="track"><span class="fill" style="display:block;width:${((t.recentEarned / max) * 100).toFixed(1)}%"></span></span><span class="n">${inrShort(t.recentEarned)}</span></div></td></tr>`).join(''); })()}
    </tbody></table></div><p class="def">Flagged: fewer than half of active artisans earned in the last ${D} days, or earning artisans average under ₹2,000 a month.</p></div>
  <div class="split even">
    <div class="panel"><h2>Monthly income bands <small>active artisans, last ${D} days</small></h2>${hbars(r.bands, { label: (b) => b.label, value: (b) => b.count, display: (b) => String(b.count) })}</div>
    <div class="panel"><h2>Sales by channel <small>last 12 months</small></h2>${hbars(r.channels, { label: (c) => c.channel, sub: (c) => `${c.count} sold`, value: (c) => c.gross, display: (c) => inrShort(c.gross) })}<p class="def">Offline sales are recorded in the same ledger, so artisan income is complete across channels.</p></div>
  </div>`,
  });
});

const SORTS = { recent: (a, b) => b.recentEarned - a.recentEarned, earned: (a, b) => b.earned - a.earned, sales: (a, b) => b.sales - a.sales, name: (a, b) => a.name.localeCompare(b.name), last: (a, b) => String(a.lastSale || '').localeCompare(String(b.lastSale || '')) };

function artisanTable(rows, { sort = 'recent', base = '/impact/artisans', extraQs = '' } = {}) {
  const sorted = [...rows].sort(SORTS[sort] || SORTS.recent);
  const th = (key, label, num = true) => `<th class="${num ? 'num' : ''}"><a href="${base}?sort=${key}${extraQs}" style="color:inherit">${label}${sort === key ? ' ↓' : ''}</a></th>`;
  return `<div class="table-scroll"><table class="data"><thead><tr><th>ID</th>${th('name', 'Artisan', false)}<th>Taluka</th><th>Status</th><th class="num">Artworks</th>${th('sales', 'Sold')}${th('earned', 'Income, all time')}${th('recent', `Avg / month (${D}d)`)}<th class="num">Paid</th>${th('last', 'Last sale', false)}</tr></thead><tbody>
  ${sorted.map((a) => `<tr><td class="mono small">${h(a.artisan_id)}</td><td><a href="/impact/artisans/${h(a.artisan_id)}">${h(a.name)}</a><div class="tiny">${h(a.village)}</div></td><td>${h(a.taluka)}</td><td>${badge(a.status)}</td><td class="num">${a.artworks}</td><td class="num">${a.sales}</td><td class="num">${inr(a.earned)}</td><td class="num">${inr(a.monthlyRecent)}</td><td class="num">${inr(a.paid)}</td><td>${a.lastSale ? fmtDate(a.lastSale) : '<span class="tiny">never</span>'}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">No artisans.</td></tr>'}
  </tbody></table></div>`;
}

router.get('/segment/:key', (req, res, next) => {
  const meta = impact.SEGMENTS[req.params.key];
  if (!meta) return next(new HttpError(404, 'Unknown segment.'));
  const r = impact.compute();
  const rows = r.segmentMembers[req.params.key];
  page(req, res, {
    title: meta.title, active: 'impact', crumbs: '<a href="/impact">Livelihood & impact</a> /',
    body: `<div class="page-head"><div><h1>${h(meta.title)}</h1><p>${rows.length} artisans · ${h(meta.why)}</p></div><a class="btn ghost small" href="/impact/export/artisans.csv?segment=${h(req.params.key)}">Export CSV</a></div>
  <div class="panel"><h2>Possible interventions</h2><ul style="margin:0;padding-left:20px">${meta.actions.map((a) => `<li>${h(a)}</li>`).join('')}</ul></div>
  <div class="panel">${artisanTable(rows, { sort: req.query.sort, base: `/impact/segment/${h(req.params.key)}` })}</div>`,
  });
});

router.get('/artisans', (req, res) => {
  const r = impact.compute();
  const taluka = config.talukas.includes(req.query.taluka) ? req.query.taluka : null;
  const rows = r.rows.filter((a) => !taluka || a.taluka === taluka);
  page(req, res, {
    title: 'Artisan income', active: 'impact-artisans', crumbs: '<a href="/impact">Livelihood & impact</a> /',
    body: `<div class="page-head"><div><h1>Artisan income${taluka ? ` · ${h(taluka)}` : ''}</h1><p>${rows.length} artisans. Income is credited automatically from every sale through the artwork → artisan link.</p></div><a class="btn ghost small" href="/impact/export/artisans.csv${taluka ? `?taluka=${encodeURIComponent(taluka)}` : ''}">Export CSV</a></div>
  <div class="filters"><a class="chip${!taluka ? ' on' : ''}" href="/impact/artisans">All talukas</a>${config.talukas.map((t) => `<a class="chip${taluka === t ? ' on' : ''}" href="/impact/artisans?taluka=${encodeURIComponent(t)}">${t}</a>`).join('')}</div>
  <div class="panel">${artisanTable(rows, { sort: req.query.sort, extraQs: taluka ? `&taluka=${encodeURIComponent(taluka)}` : '' })}</div>`,
  });
});

router.get('/artisans/:id', (req, res, next) => {
  const a = artisansSvc.get(req.params.id);
  if (!a) return next(new HttpError(404, 'Artisan not found.'));
  const s = artisansSvc.summary(a.artisan_id);
  const months = impact.artisanMonthly(a.artisan_id, 12);
  const last12 = months.reduce((t, m) => t + m.earned, 0);
  const cur = months[months.length - 1];
  const sales = salesSvc.listSales({ artisan_id: a.artisan_id, limit: 50 });
  const r = impact.compute();
  const inSegments = Object.entries(r.segmentMembers).filter(([, m]) => m.some((x) => x.artisan_id === a.artisan_id)).map(([k]) => impact.SEGMENTS[k]);
  page(req, res, {
    title: `${a.name} — income`, active: 'impact-artisans', crumbs: '<a href="/impact">Livelihood & impact</a> / <a href="/impact/artisans">Artisan income</a> /',
    body: `<div class="page-head"><div><h1>${h(a.name)} <span class="mono muted" style="font-weight:400;font-size:1rem">${h(a.artisan_id)}</span></h1><p>${h(a.village)}, ${h(a.taluka)} · onboarded ${fmtDate(a.onboarded_at)} · ${badge(a.status)}</p></div><a class="btn ghost small" href="/ops/artisans/${h(a.artisan_id)}">Registry record</a></div>
  ${inSegments.length ? `<div class="alert warn"><strong>Attention:</strong> ${inSegments.map((x) => h(x.title)).join(' · ')}. Suggested: ${h(inSegments[0].actions.slice(0, 2).join('; '))}.</div>` : ''}
  <div class="kpis">${kpi(s.created, 'Total artworks created')}${kpi(s.verified, 'Verified')}${kpi(s.available, 'Currently available')}${kpi(s.sold, 'Sold')}
    ${kpi(inr(s.gross), 'Gross sales generated')}${kpi(inr(s.earned), 'Income earned by artisan', `${inr(s.paid)} paid · ${inr(s.outstanding)} outstanding`)}
    ${kpi(inr(s.avg_per_artwork), 'Average income per artwork sold')}${kpi(inr(cur.earned), 'Current month income')}${kpi(inr(last12), 'Last 12 months income')}</div>
  <div class="split even"><div class="panel"><h2>Income earned by month <small>by sale date</small></h2>${columns(months, { value: (m) => m.earned, label: (m) => monthLabel(m.month).slice(0, 3), display: (v) => inr(v), title: `Monthly income earned by ${a.name}`, caption: 'Month' })}</div>
  <div class="panel"><h2>Paid out by month <small>by payment date</small></h2>${columns(months, { value: (m) => m.paid, label: (m) => monthLabel(m.month).slice(0, 3), display: (v) => inr(v), title: `Monthly payments to ${a.name}`, caption: 'Month' })}</div></div>
  <div class="panel"><h2>Sales <small>most recent 50</small></h2><div class="table-scroll"><table class="data"><thead><tr><th>Sale</th><th>Date</th><th>Artwork</th><th>Channel</th><th class="num">Price</th><th class="num">Artisan income</th><th>Payout</th></tr></thead><tbody>
  ${sales.map((x) => `<tr><td class="mono small"><a href="/ops/sales/${h(x.sale_id)}">${h(x.sale_id)}</a></td><td>${fmtDate(x.sale_date)}</td><td>${h(x.title)} <span class="tiny mono">${h(x.artwork_id)}</span></td><td>${h(x.channel)}</td><td class="num">${inr(x.sale_price)}</td><td class="num">${inr(x.artisan_entitlement)}</td><td>${badge(x.payout_status)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No sales yet.</td></tr>'}</tbody></table></div></div>`,
  });
});

router.get('/export/artisans.csv', (req, res) => {
  const r = impact.compute();
  let rows = r.rows;
  if (req.query.segment && r.segmentMembers[req.query.segment]) rows = r.segmentMembers[req.query.segment];
  if (config.talukas.includes(req.query.taluka)) rows = rows.filter((a) => a.taluka === req.query.taluka);
  // No private contact or bank data in exports.
  const cols = ['artisan_id', 'name', 'gender', 'village', 'taluka', 'status', 'verification_status', 'onboarded_at', 'artworks', 'verifiedArtworks', 'sales', 'gross', 'earned', 'paid', 'recentEarned', 'monthlyRecent', 'lastSale'];
  const esc = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
  auth.audit(req.user.id, 'export.artisans', 'report', req.query.segment || req.query.taluka || 'all', { rows: rows.length });
  res.type('text/csv').attachment(`artisan-income-${r.asOf}.csv`).send([cols.join(','), ...rows.map((a) => cols.map((c) => esc(a[c])).join(','))].join('\n'));
});

module.exports = router;
