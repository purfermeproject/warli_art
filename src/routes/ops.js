// OPERATIONS PORTAL — internal team: registry, verification, sales, payouts.
const express = require('express');
const QRCode = require('qrcode');
const db = require('../db');
const config = require('../config');
const auth = require('../auth');
const artisansSvc = require('../services/artisans');
const artworksSvc = require('../services/artworks');
const salesSvc = require('../services/sales');
const lifecycle = require('../lifecycle');
const { staffArtisan, canSeeIncome, canSeeBuyer, fieldAccess, isArtisanPublic } = require('../privacy');
const { opsPage, bare } = require('../views/layout');
const { artworkSvg } = require('../views/art');
const { badge, select, kpi, icon } = require('../views/components');
const { h, inr, fmtDate, today, daysBetween, HttpError } = require('../util');

const router = express.Router();
const verifyUrl = (id) => `${config.publicBaseUrl}/verify/${id}`;
const back = (res, url, msg) => res.redirect(url + (url.includes('?') ? '&' : '?') + 'msg=' + encodeURIComponent(msg));
const isRole = (user, ...roles) => user.role === 'admin' || roles.includes(user.role);

// ── Auth
router.get('/login', (req, res) => {
  if (req.user) return res.redirect(req.query.next || '/ops');
  res.send(bare({
    title: 'Sign in · Operations', body: `<div class="login"><a class="brand" href="/" style="margin-bottom:18px">${require('../views/components').BRAND_MARK}Warli Art Operations</a>
    ${req.query.err ? '<div class="alert error">Incorrect username or password.</div>' : ''}
    <form method="post" action="/ops/login" class="stack"><input type="hidden" name="next" value="${h(req.query.next || '/ops')}">
      <div class="field"><label for="username">Username</label><input type="text" id="username" name="username" required autocomplete="username" autofocus></div>
      <div class="field"><label for="password">Password</label><input type="password" id="password" name="password" required autocomplete="current-password"></div>
      <button class="btn">Sign in</button></form>
    ${config.demoMode ? `<div class="demo"><strong>Demo accounts</strong> (password <code>warli-demo</code>):<br>
      <code>coordinator</code> registers artisans &amp; artworks · <code>verifier</code> authenticates · <code>finance</code> pays artisans · <code>management</code> impact dashboard · <code>admin</code> everything</div>` : ''}</div>`,
  }));
});
router.post('/login', (req, res) => {
  const token = auth.login(String(req.body.username || ''), String(req.body.password || ''));
  const next = String(req.body.next || '/ops');
  const safeNext = /^\/(ops|impact)(\/|$|\?)/.test(next) ? next : '/ops';
  if (!token) return res.redirect('/ops/login?err=1&next=' + encodeURIComponent(safeNext));
  res.set('Set-Cookie', `wsid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${12 * 3600}`);
  res.redirect(safeNext);
});
router.post('/logout', (req, res) => {
  if (req.sessionToken) auth.logout(req.sessionToken);
  res.set('Set-Cookie', 'wsid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.redirect('/ops/login');
});

router.use(auth.requireLogin);
// Page renderer with sidebar counts.
router.use((req, res, next) => {
  res.page = (opts) => {
    const counts = {
      pending: db.one("SELECT COUNT(*) n FROM artworks WHERE status = 'PENDING_VERIFICATION'").n,
      payoutsDue: db.one("SELECT COUNT(*) n FROM payouts WHERE status IN ('DUE','PARTIAL')").n,
    };
    res.send(opsPage({ user: req.user, counts, msg: req.query.msg, ...opts }));
  };
  next();
});

// ── Form helpers
function field(label, name, value, { type = 'text', hint, required, options, blank, attrs = '', full } = {}) {
  const control = options ? select(name, options, value, { blank, attrs: `${required ? 'required' : ''} ${attrs}` })
    : type === 'textarea' ? `<textarea id="${name}" name="${name}" ${required ? 'required' : ''} ${attrs}>${h(value)}</textarea>`
    : `<input type="${type}" id="${name}" name="${name}" value="${h(value)}" ${required ? 'required' : ''} ${attrs}>`;
  return `<div class="field"${full ? ' style="grid-column:1/-1"' : ''}><label for="${name}">${h(label)}${required ? ' *' : ''}</label>${control}${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
}
const errBox = (e) => (e ? `<div class="alert error">${h(e)}</div>` : '');
const artThumb = (w) => `<div class="cell-art"><div class="thumb">${artworkSvg(w)}</div><div><a href="/ops/artworks/${h(w.artwork_id)}">${h(w.title)}</a><div class="tiny mono">${h(w.artwork_id)}</div></div></div>`;
const privateVal = (a, field, val = a[field]) => (val === undefined ? '<span class="redacted">restricted</span>' : val ? h(val) : '—');

// ── Overview
router.get('/', (req, res) => {
  const u = req.user;
  const c = db.one(`SELECT (SELECT COUNT(*) FROM artisans WHERE status='ACTIVE') AS artisans, (SELECT COUNT(*) FROM artisans WHERE verification_status='PENDING') AS artisansPending,
    (SELECT COUNT(*) FROM artworks WHERE status='PENDING_VERIFICATION') AS pending, (SELECT COUNT(*) FROM artworks WHERE status='LISTED') AS listed,
    (SELECT COUNT(*) FROM sales WHERE status='COMPLETED' AND sale_date >= date('now','-30 day')) AS sales30,
    (SELECT COALESCE(SUM(amount_due - amount_paid),0) FROM payouts WHERE status IN ('DUE','PARTIAL')) AS due`);
  const recent = db.all(`SELECT e.*, w.title, u.name AS actor FROM artwork_events e JOIN artworks w ON w.artwork_id = e.artwork_id LEFT JOIN users u ON u.id = e.actor_id
    WHERE e.to_status NOT IN ('DRAFT','REGISTERED') ORDER BY e.at DESC, e.id DESC LIMIT 14`);
  const quick = [
    isRole(u, 'coordinator') && '<a class="btn" href="/ops/artisans/new">Add artisan</a>',
    isRole(u, 'coordinator') && '<a class="btn" href="/ops/artworks/new">Register artwork</a>',
    isRole(u, 'verifier') && `<a class="btn" href="/ops/verification">Review ${c.pending} pending artworks</a>`,
    isRole(u, 'coordinator', 'finance') && '<a class="btn ghost" href="/ops/sales/new">Record offline sale</a>',
    isRole(u, 'finance') && '<a class="btn ghost" href="/ops/payouts">Pay artisans</a>',
    isRole(u, 'management') && '<a class="btn" href="/impact">Open impact dashboard</a>',
  ].filter(Boolean).join('');
  res.page({
    title: 'Overview', active: 'home', body: `<div class="page-head"><div><h1>Good day, ${h(u.name.split(' ')[0])}</h1><p>${h(auth.ROLES[u.role])} · ${fmtDate(today())}</p></div><div class="actions">${quick}</div></div>
  <div class="kpis">${kpi(c.artisans, 'Active artisans', `${c.artisansPending} awaiting identity verification`)}${kpi(c.pending, 'Artworks awaiting verification')}${kpi(c.listed, 'Listed for sale')}${kpi(c.sales30, 'Sales in last 30 days')}${isRole(u, 'finance', 'coordinator', 'management') ? kpi(inr(c.due), 'Owed to artisans', 'Payouts due or part-paid') : ''}</div>
  <div class="panel"><h2>Recent activity</h2><ul class="events">${recent.map((e) => `<li><strong>${h(lifecycle.label(e.to_status))}</strong> · <a href="/ops/artworks/${h(e.artwork_id)}">${h(e.title)}</a> <span class="mono tiny">${h(e.artwork_id)}</span><br><span class="tiny">${fmtDate(e.at)} · ${h(e.actor || 'Website checkout')}${e.note ? ` · ${h(e.note)}` : ''}</span></li>`).join('')}</ul></div>`,
  });
});

// ── Artisan registry
router.get('/artisans', (req, res) => {
  const { q, taluka, verification, status } = req.query;
  const rows = artisansSvc.list({ q, taluka, verification, status });
  const income = canSeeIncome(req.user.role);
  res.page({
    title: 'Artisan registry', active: 'artisans', body: `<div class="page-head"><div><h1>Artisan registry</h1><p>${rows.length} artisans. Every artwork, sale and payment links back to one of these permanent IDs.</p></div>
    ${isRole(req.user, 'coordinator') ? '<a class="btn" href="/ops/artisans/new">+ Add artisan</a>' : ''}</div>
  <form class="toolbar" method="get"><div class="field"><label for="q">Search</label><input type="search" id="q" name="q" value="${h(q)}" placeholder="Name, ID or village"></div>
    ${field('Taluka', 'taluka', taluka, { options: config.talukas, blank: 'All' })}${field('Verification', 'verification', verification, { options: ['PENDING', 'VERIFIED', 'REJECTED'], blank: 'All' })}${field('Status', 'status', status, { options: ['ACTIVE', 'INACTIVE', 'EXITED'], blank: 'All' })}<button class="btn small">Filter</button></form>
  <div class="panel table-scroll"><table class="data"><thead><tr><th>ID</th><th>Name</th><th>Village, taluka</th><th>Identity</th><th>Status</th><th class="num">Artworks</th><th class="num">Sales</th>${income ? '<th class="num">Earned</th>' : ''}<th>Public profile</th></tr></thead><tbody>
  ${rows.map((a) => `<tr><td class="mono">${h(a.artisan_id)}</td><td><a href="/ops/artisans/${h(a.artisan_id)}">${h(a.name)}</a></td><td>${h(a.village)}, ${h(a.taluka)}</td><td>${badge(a.verification_status)}</td><td>${badge(a.status)}</td><td class="num">${a.artworks}</td><td class="num">${a.sales}</td>${income ? `<td class="num">${inr(a.earned)}</td>` : ''}<td>${isArtisanPublic(a) ? 'Yes' : '<span class="tiny">No</span>'}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">No artisans match.</td></tr>'}
  </tbody></table></div>`,
  });
});

function artisanForm(a, role, action, error) {
  const allowed = a.artisan_id ? artisansSvc.editableFields(role) : [...artisansSvc.editableFields('admin')];
  const can = (f) => allowed.includes(f);
  const f = (label, name, opts = {}) => (can(name) ? field(label, name, a[name], opts) : '');
  const priv = ['mobile', 'id_doc_type', 'id_doc_last4', 'internal_notes', 'upi_id', 'bank_account_name', 'bank_account_no', 'bank_ifsc'].some(can);
  return `${errBox(error)}<form method="post" action="${action}" class="stack">
  ${can('name') ? `<fieldset><legend>Public profile</legend><div class="cols">
    ${f('Artisan name', 'name', { required: true })}${f('Village', 'village', { required: true })}${f('Taluka', 'taluka', { required: true, options: config.talukas, blank: 'Choose…' })}${f('District', 'district')}
    ${f('Years practising Warli art', 'years_practicing', { type: 'number', attrs: 'min="0" max="90"' })}${f('Photo URL', 'photo_url', { hint: 'Prototype shows a placeholder portrait.' })}
    ${f('Artisan story', 'story', { type: 'textarea', full: true, hint: 'Written with the artisan, in their words where possible.' })}</div>
    <label class="check" style="margin-top:12px"><input type="checkbox" name="consent_public_profile" value="1" ${a.consent_public_profile ? 'checked' : ''}><span><strong>The artisan has given informed consent</strong> to show their name, photo, village, story and artworks on the public website. Without consent, their verified artworks still show, credited to "a registered Warli artisan of ${h(a.taluka || 'their taluka')}".</span></label></fieldset>
  <fieldset><legend>Internal (staff only)</legend><div class="cols">${f('Gender', 'gender', { options: ['Female', 'Male', 'Other', 'Not stated'] })}${f('Birth year', 'birth_year', { type: 'number' })}${f('Artisan group / SHG', 'shg_group')}</div></fieldset>` : ''}
  ${priv ? `<fieldset class="private"><legend>Private details</legend><div class="cols">
    ${f('Mobile number', 'mobile', { type: 'tel', attrs: 'pattern="[6-9][0-9]{9}" inputmode="numeric"', hint: a.artisan_id ? 'Leave masked value unchanged to keep.' : '10 digits' })}
    ${f('ID document', 'id_doc_type', { options: ['Aadhaar', 'Voter ID', 'Ration card', 'PAN', 'Artisan card', 'Other'], blank: '—' })}
    ${f('ID: last 4 characters only', 'id_doc_last4', { attrs: 'maxlength="4"', hint: 'Never record full Aadhaar or ID numbers.' })}
    ${f('UPI ID', 'upi_id')}${f('Account holder name', 'bank_account_name')}${f('Bank account number', 'bank_account_no', { attrs: 'inputmode="numeric"' })}${f('IFSC', 'bank_ifsc', { attrs: 'style="text-transform:uppercase"' })}
    ${f('Internal notes', 'internal_notes', { type: 'textarea', full: true })}</div></fieldset>` : ''}
  <div class="actions"><button class="btn">${a.artisan_id ? 'Save changes' : 'Create artisan & allocate ID'}</button><a class="btn ghost" href="${a.artisan_id ? `/ops/artisans/${h(a.artisan_id)}` : '/ops/artisans'}">Cancel</a></div></form>`;
}

router.get('/artisans/new', auth.requireRole('coordinator'), (req, res) => {
  res.page({ title: 'Add artisan', active: 'artisans', crumbs: '<a href="/ops/artisans">Artisan registry</a> /', body: `<div class="page-head"><div><h1>Add artisan</h1><p>A permanent artisan ID (ART-#####) is allocated on save. Identity is verified separately by a verifier.</p></div></div>${artisanForm({ district: 'Palghar' }, req.user.role, '/ops/artisans')}` });
});
router.post('/artisans', auth.requireRole('coordinator'), (req, res, next) => {
  try {
    const id = artisansSvc.create(req.body, req.user);
    back(res, `/ops/artisans/${id}`, `ok:Artisan created with ID ${id}. Next: identity verification, then register their artworks.`);
  } catch (e) {
    if (e.status !== 400) return next(e);
    res.status(400);
    res.page({ title: 'Add artisan', active: 'artisans', body: `<div class="page-head"><h1>Add artisan</h1></div>${artisanForm({ ...req.body, consent_public_profile: req.body.consent_public_profile ? 1 : 0 }, req.user.role, '/ops/artisans', e.message)}` });
  }
});

router.get('/artisans/:id', (req, res, next) => {
  const raw = artisansSvc.get(req.params.id);
  if (!raw) return next(new HttpError(404, 'Artisan not found.'));
  const a = staffArtisan(raw, req.user.role);
  const role = req.user.role;
  const s = artisansSvc.summary(a.artisan_id);
  const works = artworksSvc.list({ artisan_id: a.artisan_id });
  const income = canSeeIncome(role);
  const pays = income ? salesSvc.listPayouts({ artisan_id: a.artisan_id }) : [];
  const show = (f) => fieldAccess(f, role) !== 'hidden';
  res.page({
    title: a.name, active: 'artisans', crumbs: '<a href="/ops/artisans">Artisan registry</a> /',
    body: `<div class="page-head"><div><h1>${h(a.name)} <span class="mono muted" style="font-weight:400;font-size:1rem">${h(a.artisan_id)}</span></h1><p>${h(a.village)}, ${h(a.taluka)} · ${badge(a.verification_status, 'Identity ' + a.verification_status.toLowerCase())} ${badge(a.status)}</p></div>
    <div class="actions">${artisansSvc.editableFields(role).length ? `<a class="btn ghost small" href="/ops/artisans/${h(a.artisan_id)}/edit">Edit</a>` : ''}
    ${isRole(req.user, 'coordinator') && a.status === 'ACTIVE' ? `<a class="btn small" href="/ops/artworks/new?artisan=${h(a.artisan_id)}">Register artwork</a>` : ''}
    ${income ? `<a class="btn ghost small" href="/impact/artisans/${h(a.artisan_id)}">Income dashboard</a>` : ''}
    ${isArtisanPublic(raw) ? `<a class="btn ghost small" href="/artisans/${h(a.artisan_id)}" target="_blank" rel="noopener">Public profile ↗</a>` : ''}</div></div>
  ${a.verification_status !== 'VERIFIED' && isRole(req.user, 'verifier') ? `<div class="panel" style="border-color:#ecd8a4;background:#fffaf0"><h2>Identity verification</h2><form method="post" action="/ops/artisans/${h(a.artisan_id)}/verification" class="actions" style="align-items:end">
    <div class="field" style="flex:1"><label for="note">Note</label><input type="text" id="note" name="note" placeholder="e.g. Field visit 12 Nov, documents seen"></div>
    <button class="btn" name="status" value="VERIFIED">Mark identity verified</button><button class="btn danger" name="status" value="REJECTED">Reject</button></form></div>` : ''}
  <div class="kpis">${kpi(s.created, 'Artworks registered', `${s.verified} verified · ${s.pending} pending · ${s.rejected} rejected`)}${kpi(s.available, 'Available now')}${kpi(s.sold, 'Sold')}
    ${income ? kpi(inr(s.earned), 'Income earned', `${inr(s.paid)} paid · ${inr(s.outstanding)} outstanding`) + kpi(inr(s.gross), 'Gross sales generated') : ''}</div>
  <div class="split"><div>
    <div class="panel"><h2>Artworks <small>${works.length}</small></h2><div class="table-scroll"><table class="data"><thead><tr><th>Artwork</th><th>Status</th><th class="num">Price</th><th>Registered</th></tr></thead><tbody>
    ${works.map((w) => `<tr><td>${artThumb(w)}</td><td>${badge(w.status)}</td><td class="num">${inr(w.selling_price)}</td><td>${fmtDate(w.created_at)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No artworks registered yet.</td></tr>'}</tbody></table></div></div>
    ${income ? `<div class="panel"><h2>Payouts <small>${pays.length}</small></h2><div class="table-scroll"><table class="data"><thead><tr><th>Payout</th><th>Sale date</th><th>Artwork</th><th class="num">Due</th><th class="num">Paid</th><th>Status</th></tr></thead><tbody>
    ${pays.slice(0, 40).map((p) => `<tr><td class="mono">${isRole(req.user, 'finance') ? `<a href="/ops/payouts/${h(p.payout_id)}">${h(p.payout_id)}</a>` : h(p.payout_id)}</td><td>${fmtDate(p.sale_date)}</td><td class="mono">${h(p.artwork_id)}</td><td class="num">${inr(p.amount_due)}</td><td class="num">${inr(p.amount_paid)}</td><td>${badge(p.status)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">No sales yet.</td></tr>'}</tbody></table></div></div>` : ''}
  </div><div>
    <div class="panel"><h2>Public profile <small>${isArtisanPublic(raw) ? 'shown on website' : 'not shown'}</small></h2><dl class="kv">
      <dt>Name</dt><dd>${h(a.name)}</dd><dt>Village</dt><dd>${h(a.village)}</dd><dt>Taluka</dt><dd>${h(a.taluka)}, ${h(a.district)}</dd><dt>Experience</dt><dd>${a.years_practicing ?? '—'} years</dd>
      <dt>Consent</dt><dd>${a.consent_public_profile ? `Given${a.consent_recorded_at ? ` · recorded ${fmtDate(a.consent_recorded_at)}` : ''}` : 'Not given'}</dd></dl>
      ${a.story ? `<p class="small muted" style="margin-bottom:0">${h(a.story)}</p>` : ''}</div>
    <div class="panel"><h2>Internal</h2><dl class="kv"><dt>Gender</dt><dd>${h(a.gender)}</dd>${show('birth_year') ? `<dt>Birth year</dt><dd>${h(a.birth_year ?? '—')}</dd>` : ''}<dt>Group / SHG</dt><dd>${h(a.shg_group || '—')}</dd><dt>Onboarded</dt><dd>${fmtDate(a.onboarded_at)}</dd></dl></div>
    <div class="panel" style="border-color:#e6c6bb"><h2>Private <small>visible per your role (${h(auth.ROLES[role])})</small></h2><dl class="kv">
      <dt>Mobile</dt><dd>${privateVal(a, 'mobile')}</dd><dt>ID document</dt><dd>${a.id_doc_type === undefined ? '<span class="redacted">restricted</span>' : a.id_doc_type ? `${h(a.id_doc_type)} ending ${h(a.id_doc_last4)}` : '—'}</dd>
      <dt>UPI</dt><dd>${privateVal(a, 'upi_id')}</dd><dt>Bank account</dt><dd>${a.bank_account_no === undefined ? '<span class="redacted">restricted</span>' : a.bank_account_no ? `${h(a.bank_account_name || '')} · ${h(a.bank_account_no)} · ${h(a.bank_ifsc || '')}` : '—'}</dd>
      <dt>Notes</dt><dd>${privateVal(a, 'internal_notes')}</dd></dl></div>
    ${isRole(req.user) ? `<div class="panel"><h2>Participation status</h2><form method="post" action="/ops/artisans/${h(a.artisan_id)}/status" class="actions">${select('status', ['ACTIVE', 'INACTIVE', 'EXITED'], a.status)}<button class="btn small ghost">Update</button></form></div>` : ''}
  </div></div>`,
  });
});

router.get('/artisans/:id/edit', (req, res, next) => {
  const raw = artisansSvc.get(req.params.id);
  if (!raw) return next(new HttpError(404, 'Artisan not found.'));
  if (!artisansSvc.editableFields(req.user.role).length) return next(new HttpError(403, 'Your role cannot edit artisans.'));
  res.page({ title: `Edit ${raw.name}`, active: 'artisans', crumbs: `<a href="/ops/artisans">Artisan registry</a> / <a href="/ops/artisans/${h(raw.artisan_id)}">${h(raw.name)}</a> /`, body: `<div class="page-head"><h1>Edit ${h(raw.name)}</h1></div>${artisanForm(staffArtisan(raw, req.user.role), req.user.role, `/ops/artisans/${h(raw.artisan_id)}`)}` });
});
router.post('/artisans/:id', (req, res, next) => {
  try {
    const changed = artisansSvc.update(req.params.id, req.body, req.user);
    back(res, `/ops/artisans/${req.params.id}`, changed.length ? `ok:Saved (${changed.length} field${changed.length > 1 ? 's' : ''} changed).` : 'ok:No changes.');
  } catch (e) {
    if (e.status !== 400) return next(e);
    const raw = artisansSvc.get(req.params.id);
    res.status(400);
    res.page({ title: 'Edit artisan', active: 'artisans', body: `<div class="page-head"><h1>Edit ${h(raw.name)}</h1></div>${artisanForm({ ...staffArtisan(raw, req.user.role), ...req.body }, req.user.role, `/ops/artisans/${h(raw.artisan_id)}`, e.message)}` });
  }
});
router.post('/artisans/:id/verification', auth.requireRole('verifier'), (req, res, next) => {
  try { artisansSvc.setVerification(req.params.id, req.body.status, req.user, req.body.note); back(res, `/ops/artisans/${req.params.id}`, `ok:Identity marked ${String(req.body.status).toLowerCase()}.`); } catch (e) { next(e); }
});
router.post('/artisans/:id/status', auth.requireRole(), (req, res, next) => {
  try { artisansSvc.setStatus(req.params.id, req.body.status, req.user); back(res, `/ops/artisans/${req.params.id}`, 'ok:Status updated.'); } catch (e) { next(e); }
});

// ── Artwork registry
router.get('/artworks', (req, res) => {
  const { status, q, taluka } = req.query;
  const rows = artworksSvc.list({ status: status || undefined, q, taluka, limit: 300 });
  const byStatus = db.all('SELECT status, COUNT(*) n FROM artworks GROUP BY status');
  const qs = (s) => '/ops/artworks?' + new URLSearchParams({ ...(q ? { q } : {}), ...(taluka ? { taluka } : {}), ...(s ? { status: s } : {}) });
  res.page({
    title: 'Artwork registry', active: 'artworks', body: `<div class="page-head"><div><h1>Artwork registry</h1><p>One record per physical artwork. Showing ${rows.length}${rows.length === 300 ? ' (first 300)' : ''}.</p></div>${isRole(req.user, 'coordinator') ? '<a class="btn" href="/ops/artworks/new">+ Register artwork</a>' : ''}</div>
  <div class="filters"><a class="chip${!status ? ' on' : ''}" href="${h(qs(''))}">All</a>${Object.keys(lifecycle.STATUSES).map((s) => { const n = byStatus.find((b) => b.status === s)?.n; return n ? `<a class="chip${status === s ? ' on' : ''}" href="${h(qs(s))}">${h(lifecycle.label(s))} · ${n}</a>` : ''; }).join('')}</div>
  <form class="toolbar" method="get">${status ? `<input type="hidden" name="status" value="${h(status)}">` : ''}<div class="field"><label for="q">Search</label><input type="search" id="q" name="q" value="${h(q)}" placeholder="Title, artwork ID or artisan"></div>${field('Taluka', 'taluka', taluka, { options: config.talukas, blank: 'All' })}<button class="btn small">Filter</button></form>
  <div class="panel table-scroll"><table class="data"><thead><tr><th>Artwork</th><th>Created by</th><th>Size</th><th>Status</th><th class="num">Price</th><th class="num">Artisan share</th><th>Registered</th></tr></thead><tbody>
  ${rows.map((w) => `<tr><td>${artThumb(w)}</td><td><a href="/ops/artisans/${h(w.artisan_id)}">${h(w.artisan_name)}</a><div class="tiny mono">${h(w.artisan_id)}</div></td><td>${+w.width_in}×${+w.height_in}</td><td>${badge(w.status)}</td><td class="num">${inr(w.selling_price)}</td><td class="num">${inr(w.artisan_entitlement)}</td><td>${fmtDate(w.created_at)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No artworks match.</td></tr>'}
  </tbody></table></div>`,
  });
});

function artworkForm(w, action, { error, locked = [], isNew } = {}) {
  const artisans = db.all("SELECT artisan_id, name, village, taluka, verification_status FROM artisans WHERE status = 'ACTIVE' ORDER BY name");
  const lock = (f) => locked.includes(f);
  const f = (label, name, opts = {}) => (lock(name) ? `<div class="field"><span class="label">${h(label)}</span><div>${h(w[name])} <span class="lock">🔒 locked after verification</span></div></div>` : field(label, name, w[name], opts));
  return `${errBox(error)}<form method="post" action="${action}" class="stack">
  <fieldset><legend>Created by</legend>
    ${lock('artisan_id') ? `<div>${h(w.artisan_id)} <span class="lock">🔒 locked after verification</span></div>` : field('Artisan (from the registry)', 'artisan_id', w.artisan_id, { required: true, blank: 'Choose the artisan…', options: artisans.map((a) => [a.artisan_id, `${a.name} — ${a.artisan_id} — ${a.village}, ${a.taluka}${a.verification_status !== 'VERIFIED' ? ' (identity not yet verified)' : ''}`]), hint: 'Never typed as free text: every artwork is permanently linked to one registry ID.' })}
  </fieldset>
  <fieldset><legend>Artwork</legend><div class="cols">
    ${f('Artwork name', 'title', { required: true })}${f('Category', 'category', { required: true, options: config.categories, blank: 'Choose…' })}${f('Theme', 'theme', { options: config.themes, blank: '—' })}
    ${f('Width (inches)', 'width_in', { type: 'number', required: true, attrs: 'step="0.5" min="1"' })}${f('Height (inches)', 'height_in', { type: 'number', required: true, attrs: 'step="0.5" min="1"' })}
    ${f('Surface', 'surface', { required: true, options: config.surfaces, blank: 'Choose…' })}${f('Medium', 'medium', { required: true, options: config.media, blank: 'Choose…' })}
    ${f('Creation date', 'creation_date', { type: 'date', required: true, attrs: `max="${today()}"` })}
    ${field('Story', 'story', w.story, { type: 'textarea', full: true, hint: 'What the painting shows and why the artisan made it.' })}
    <div class="field" style="grid-column:1/-1"><span class="label">Photographs</span><div class="hint">Front, close-up, and artisan with artwork. Photo upload is part of the production build; the prototype uses generated illustrations.</div></div>
  </div></fieldset>
  <fieldset><legend>Price & artisan entitlement</legend><div class="cols">
    ${field('Selling price (₹)', 'selling_price', w.selling_price, { type: 'number', required: true, attrs: 'min="1" step="50" oninput="const e=document.getElementById(\'artisan_entitlement\');if(!e.dataset.touched)e.value=Math.round(this.value*' + config.commercial.defaultEntitlementRate.toFixed(4) + '/50)*50"' })}
    ${field('Artisan entitlement (₹)', 'artisan_entitlement', w.artisan_entitlement, { type: 'number', attrs: 'min="0" step="50" oninput="this.dataset.touched=1"', hint: `The artisan's agreed share, credited automatically on sale. Default ${Math.round(config.commercial.defaultEntitlementRate * 100)}% of price. Discounts never reduce it.` })}
  </div></fieldset>
  <div class="actions">${isNew ? '<button class="btn" name="submit" value="1">Register & send for verification</button><button class="btn ghost" name="submit" value="0">Save as draft</button>' : '<button class="btn">Save changes</button>'}<a class="btn ghost" href="/ops/artworks">Cancel</a></div></form>`;
}

router.get('/artworks/new', auth.requireRole('coordinator'), (req, res) => {
  res.page({ title: 'Register artwork', active: 'artworks', crumbs: '<a href="/ops/artworks">Artwork registry</a> /', body: `<div class="page-head"><div><h1>Register artwork</h1><p>Each physical artwork gets its own permanent ID (WAR-YYYY-#####). Ten similar paintings are ten records.</p></div></div>${artworkForm({ artisan_id: req.query.artisan, creation_date: today() }, '/ops/artworks', { isNew: true })}` });
});
router.post('/artworks', auth.requireRole('coordinator'), (req, res, next) => {
  try {
    const submit = req.body.submit !== '0';
    const id = artworksSvc.register(req.body, req.user, { submit });
    back(res, `/ops/artworks/${id}`, `ok:Registered as ${id}.${submit ? ' Sent to the verification queue.' : ' Saved as draft.'}`);
  } catch (e) {
    if (e.status !== 400) return next(e);
    res.status(400);
    res.page({ title: 'Register artwork', active: 'artworks', body: `<div class="page-head"><h1>Register artwork</h1></div>${artworkForm(req.body, '/ops/artworks', { error: e.message, isNew: true })}` });
  }
});

const ACTION_LABEL = { REGISTERED: 'Mark registered', PENDING_VERIFICATION: 'Send for verification', LISTED: 'List for sale', WITHDRAWN: 'Withdraw', DAMAGED: 'Mark damaged', DRAFT: 'Back to draft', RESERVED: 'Reserve', DELIVERED: 'Mark delivered' };

router.get('/artworks/:id', async (req, res, next) => {
  const w = artworksSvc.getFull(req.params.id);
  if (!w) return next(new HttpError(404, 'Artwork not found.'));
  const events = artworksSvc.events(w.artwork_id);
  const signed = !!w.record_signature;
  const intact = signed && artworksSvc.checkSignature(w);
  const sale = db.one("SELECT sale_id FROM sales WHERE artwork_id = ? ORDER BY created_at DESC LIMIT 1", w.artwork_id);
  const actions = lifecycle.actionsFor(w.status, req.user.role);
  const qr = signed ? await QRCode.toString(verifyUrl(w.artwork_id), { type: 'svg', margin: 1 }) : '';
  const canEdit = isRole(req.user, 'coordinator') && !['SOLD', 'DELIVERED'].includes(w.status);
  res.page({
    title: w.title, active: 'artworks', crumbs: '<a href="/ops/artworks">Artwork registry</a> /',
    body: `<div class="page-head"><div><h1>${h(w.title)} <span class="mono muted" style="font-weight:400;font-size:1rem">${h(w.artwork_id)}</span></h1><p>${badge(w.status)} · by <a href="/ops/artisans/${h(w.artisan_id)}">${h(w.artisan_name)}</a> <span class="mono tiny">${h(w.artisan_id)}</span> · ${h(w.village)}, ${h(w.taluka)}</p></div>
    <div class="actions">${canEdit ? `<a class="btn ghost small" href="/ops/artworks/${h(w.artwork_id)}/edit">Edit</a>` : ''}${w.status === 'PENDING_VERIFICATION' && isRole(req.user, 'verifier') ? `<a class="btn small" href="/ops/verification/${h(w.artwork_id)}">Review for verification</a>` : ''}
    ${lifecycle.SELLABLE.includes(w.status) && isRole(req.user, 'coordinator', 'finance') ? `<a class="btn small" href="/ops/sales/new?artwork=${h(w.artwork_id)}">Record sale</a>` : ''}${sale ? `<a class="btn ghost small" href="/ops/sales/${h(sale.sale_id)}">View sale</a>` : ''}
    ${signed ? `<a class="btn ghost small" href="/verify/${h(w.artwork_id)}" target="_blank" rel="noopener">Public passport ↗</a>` : ''}</div></div>
  <div class="split"><div>
    <div class="panel" style="display:grid;grid-template-columns:220px 1fr;gap:20px"><div>${artworkSvg(w)}<p class="tiny">Illustrative image</p></div>
      <dl class="kv"><dt>Category</dt><dd>${h(w.category)}</dd><dt>Theme</dt><dd>${h(w.theme || '—')}</dd><dt>Size</dt><dd>${+w.width_in} × ${+w.height_in} in</dd><dt>Surface</dt><dd>${h(w.surface)}</dd><dt>Medium</dt><dd>${h(w.medium)}</dd><dt>Created</dt><dd>${fmtDate(w.creation_date)}</dd>
      <dt>Selling price</dt><dd>${inr(w.selling_price)}</dd><dt>Artisan entitlement</dt><dd>${inr(w.artisan_entitlement)} <span class="tiny">(${Math.round((w.artisan_entitlement / w.selling_price) * 100)}%)</span></dd>
      <dt>Registered</dt><dd>${fmtDate(w.created_at)} by ${h(w.registered_by_name || '—')}</dd>${w.story ? `<dt>Story</dt><dd class="small">${h(w.story)}</dd>` : ''}</dl></div>
    ${actions.length ? `<div class="panel"><h2>Change status</h2><form method="post" action="/ops/artworks/${h(w.artwork_id)}/transition" class="actions" style="align-items:end"><div class="field" style="flex:1;min-width:200px"><label for="note">Note (optional)</label><input type="text" id="note" name="note"></div>${actions.map((to) => `<button class="btn small ${['WITHDRAWN', 'DAMAGED'].includes(to) ? 'ghost' : ''}" name="to" value="${to}">${h(ACTION_LABEL[to] || lifecycle.label(to))}</button>`).join('')}</form></div>` : ''}
    <div class="panel"><h2>Provenance log <small>immutable</small></h2><ul class="events">${events.map((e) => `<li><strong>${h(lifecycle.label(e.to_status))}</strong>${e.from_status ? ` <span class="tiny">from ${h(lifecycle.label(e.from_status))}</span>` : ''}<br><span class="tiny">${fmtDate(e.at)} · ${h(e.actor_name || 'Website checkout')}${e.note ? ` · ${h(e.note)}` : ''}</span></li>`).join('')}</ul></div>
  </div><div>
    <div class="panel"><h2>Digital identity</h2>${signed ? `<div style="display:flex;gap:16px;align-items:flex-start"><div class="qr-box" style="width:130px">${qr}</div><div class="small"><p style="margin-top:0">Verified ${fmtDate(w.verified_at)} by ${h(w.verifier_name)}.</p><p>${intact ? `<span class="badge good">Record seal intact</span>` : '<span class="badge critical">Record changed since verification</span>'}</p><p class="tiny mono">${h(artworksSvc.fingerprint(w))}</p><a class="btn small" href="/ops/artworks/${h(w.artwork_id)}/tag" target="_blank" rel="noopener">Print QR tag</a></div></div>`
      : `<p class="muted small" style="margin:0">QR code and digital passport are issued only after verification.${w.status === 'REJECTED' && w.verification_notes ? `<br><br><strong>Rejected:</strong> ${h(w.verification_notes)}` : ''}</p>`}</div>
    <div class="panel"><h2>Lifecycle</h2><p class="tiny" style="margin-top:0">Draft → Registered → Pending verification → Verified → Listed → Reserved → Sold → Delivered. Also: Rejected, Withdrawn, Damaged, Returned.</p>
    ${signed ? `<p class="small">Locked since verification: ${artworksSvc.LOCKED.map((f) => f.replace('_in', '').replace('_', ' ')).join(', ')}.</p>` : ''}</div>
  </div></div>`,
  });
});

router.post('/artworks/:id/transition', (req, res, next) => {
  try { const w = artworksSvc.transition(req.params.id, String(req.body.to), req.user, req.body.note); back(res, `/ops/artworks/${req.params.id}`, `ok:Status changed to ${lifecycle.label(w.status)}.`); } catch (e) { next(e); }
});

router.get('/artworks/:id/edit', auth.requireRole('coordinator'), (req, res, next) => {
  const w = artworksSvc.get(req.params.id);
  if (!w) return next(new HttpError(404, 'Artwork not found.'));
  const locked = w.record_signature ? artworksSvc.LOCKED : [];
  res.page({ title: `Edit ${w.title}`, active: 'artworks', crumbs: `<a href="/ops/artworks">Artwork registry</a> / <a href="/ops/artworks/${h(w.artwork_id)}">${h(w.artwork_id)}</a> /`, body: `<div class="page-head"><h1>Edit ${h(w.title)}</h1></div>${artworkForm(w, `/ops/artworks/${h(w.artwork_id)}`, { locked })}` });
});
router.post('/artworks/:id', auth.requireRole('coordinator'), (req, res, next) => {
  try { const c = artworksSvc.update(req.params.id, req.body, req.user); back(res, `/ops/artworks/${req.params.id}`, c.length ? `ok:Saved: ${c.join(', ')}.` : 'ok:No changes.'); } catch (e) { next(e); }
});

router.get('/artworks/:id/tag', async (req, res, next) => {
  const w = artworksSvc.getFull(req.params.id);
  if (!w || !w.record_signature) return next(new HttpError(404, 'Tags are printed only for verified artworks.'));
  const qr = await QRCode.toString(verifyUrl(w.artwork_id), { type: 'svg', margin: 1 });
  res.send(bare({
    title: `Tag ${w.artwork_id}`, body: `<div style="width:90mm;margin:12mm auto;border:1px dashed #999;padding:6mm;background:#fff;font-family:Georgia,serif;text-align:center">
    <div style="font-size:11pt;letter-spacing:.1em;text-transform:uppercase;color:#8c3b26">Authentic Warli Art</div>
    <div style="width:44mm;margin:4mm auto">${qr}</div>
    <div style="font-family:monospace;font-size:12pt;letter-spacing:.05em">${h(w.artwork_id)}</div>
    <div style="font-size:13pt;margin-top:2mm">${h(w.title)}</div><div style="font-size:10pt;color:#555">by ${h(w.artisan_name)} · ${h(w.village)}, ${h(w.taluka)}</div>
    <div style="font-size:8pt;color:#777;margin-top:3mm">Scan to verify authenticity and trace this artwork to its maker</div></div>
    <p class="no-print" style="text-align:center"><button class="btn" onclick="print()">Print</button></p>`,
  }));
});

// ── Verification
router.get('/verification', auth.requireRole('verifier', 'coordinator'), (req, res) => {
  const rows = artworksSvc.verificationQueue();
  res.page({
    title: 'Verification queue', active: 'verification', body: `<div class="page-head"><div><h1>Verification queue</h1><p>${rows.length} artworks waiting. Oldest first. Nothing can be sold, or receive a QR code, until it is verified here.</p></div></div>
  <div class="panel table-scroll"><table class="data"><thead><tr><th>Artwork</th><th>Created by</th><th>Artisan identity</th><th>Submitted</th><th class="num">Waiting</th><th></th></tr></thead><tbody>
  ${rows.map((w) => { const d = daysBetween(w.submitted_at, today()); return `<tr><td>${artThumb(w)}</td><td>${h(w.artisan_name)} <span class="tiny mono">${h(w.artisan_id)}</span><div class="tiny">${h(w.village)}, ${h(w.taluka)}</div></td><td>${badge(w.artisan_verification)}</td><td>${fmtDate(w.submitted_at)}</td><td class="num">${d > config.impact.staleVerificationDays ? `<span class="badge critical">${d} days</span>` : `${d} days`}</td><td>${isRole(req.user, 'verifier') ? `<a class="btn small" href="/ops/verification/${h(w.artwork_id)}">Review</a>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">Queue is empty.</td></tr>'}
  </tbody></table></div>`,
  });
});

router.get('/verification/:id', auth.requireRole('verifier'), (req, res, next) => {
  const w = artworksSvc.getFull(req.params.id);
  if (!w) return next(new HttpError(404, 'Artwork not found.'));
  if (w.status !== 'PENDING_VERIFICATION') return back(res, `/ops/artworks/${w.artwork_id}`, `warn:This artwork is ${lifecycle.label(w.status)}, not pending verification.`);
  const ownWork = w.registered_by === req.user.id;
  const otherWorks = artworksSvc.list({ artisan_id: w.artisan_id, status: ['VERIFIED', 'LISTED', 'SOLD', 'DELIVERED'], limit: 6 });
  res.page({
    title: `Verify ${w.artwork_id}`, active: 'verification', crumbs: '<a href="/ops/verification">Verification queue</a> /',
    body: `<div class="page-head"><div><h1>Verify: ${h(w.title)}</h1><p class="mono">${h(w.artwork_id)}</p></div></div>
  ${ownWork ? '<div class="alert error">You registered this artwork, so you cannot verify it. Another verifier must review it.</div>' : ''}
  ${w.artisan_verification !== 'VERIFIED' ? `<div class="alert warn">The artisan's identity is not yet verified. <a href="/ops/artisans/${h(w.artisan_id)}">Verify the artisan first</a>.</div>` : ''}
  <div class="split"><div class="panel" style="display:grid;grid-template-columns:240px 1fr;gap:20px"><div>${artworkSvg(w)}</div><dl class="kv">
    <dt>Created by</dt><dd><a href="/ops/artisans/${h(w.artisan_id)}">${h(w.artisan_name)}</a> ${badge(w.artisan_verification)}<br><span class="tiny">${h(w.artisan_id)} · ${h(w.village)}, ${h(w.taluka)}</span></dd>
    <dt>Category</dt><dd>${h(w.category)} · ${h(w.theme || '')}</dd><dt>Declared size</dt><dd>${+w.width_in} × ${+w.height_in} in</dd><dt>Declared materials</dt><dd>${h(w.medium)} on ${h(w.surface)}</dd><dt>Created</dt><dd>${fmtDate(w.creation_date)}</dd><dt>Registered by</dt><dd>${h(w.registered_by_name)}</dd></dl></div>
  <div class="panel"><h2>Decision</h2>
    <form method="post" action="/ops/verification/${h(w.artwork_id)}/approve" class="stack">
      ${artworksSvc.VERIFICATION_CRITERIA.map(([k, l]) => `<label class="check"><input type="checkbox" name="c_${k}" value="1" required><span>${h(l)}</span></label>`).join('')}
      <div class="field"><label for="notes">Notes</label><input type="text" id="notes" name="notes"></div>
      <button class="btn" ${ownWork || w.artisan_verification !== 'VERIFIED' ? 'disabled' : ''}>Approve & issue digital identity</button></form>
    <hr style="border:0;border-top:1px solid #eee;margin:18px 0">
    <form method="post" action="/ops/verification/${h(w.artwork_id)}/reject" class="stack"><div class="field"><label for="reason">Reason for rejection *</label><textarea id="reason" name="reason" required placeholder="Tell the artisan what needs to change"></textarea></div><button class="btn danger" ${ownWork ? 'disabled' : ''}>Reject</button></form>
  </div></div>
  ${otherWorks.length ? `<div class="panel"><h2>Previously verified work by this artisan</h2><div style="display:flex;gap:14px;flex-wrap:wrap">${otherWorks.map((o) => `<a href="/ops/artworks/${h(o.artwork_id)}" style="width:110px">${artworkSvg(o)}<span class="tiny">${h(o.title)}</span></a>`).join('')}</div></div>` : ''}`,
  });
});
router.post('/verification/:id/approve', auth.requireRole('verifier'), (req, res, next) => {
  try {
    const checklist = Object.fromEntries(artworksSvc.VERIFICATION_CRITERIA.map(([k]) => [k, req.body['c_' + k] === '1']));
    artworksSvc.approve(req.params.id, req.user, { checklist, notes: req.body.notes });
    back(res, `/ops/artworks/${req.params.id}`, 'ok:Verified. Digital identity and QR code issued. The coordinator can now list it for sale.');
  } catch (e) { next(e); }
});
router.post('/verification/:id/reject', auth.requireRole('verifier'), (req, res, next) => {
  try { artworksSvc.reject(req.params.id, req.user, req.body.reason); back(res, '/ops/verification', `ok:${req.params.id} rejected. The coordinator can correct and resubmit it.`); } catch (e) { next(e); }
});

// ── Sales
router.get('/sales', (req, res) => {
  const { channel } = req.query;
  const rows = salesSvc.listSales({ channel });
  const buyer = canSeeBuyer(req.user.role);
  res.page({
    title: 'Sales', active: 'sales', body: `<div class="page-head"><div><h1>Sales</h1><p>Website and offline sales in one ledger. Each sale is attributed automatically to the artisan who made the artwork.</p></div>${isRole(req.user, 'coordinator', 'finance') ? '<a class="btn" href="/ops/sales/new">+ Record offline sale</a>' : ''}</div>
  <div class="filters"><a class="chip${!channel ? ' on' : ''}" href="/ops/sales">All channels</a>${config.channels.map((c) => `<a class="chip${channel === c ? ' on' : ''}" href="/ops/sales?channel=${encodeURIComponent(c)}">${c}</a>`).join('')}</div>
  <div class="panel table-scroll"><table class="data"><thead><tr><th>Sale</th><th>Date</th><th>Artwork</th><th>Artisan</th><th>Channel</th><th class="num">Price</th><th class="num">Artisan share</th><th>Payout</th>${buyer ? '<th>Buyer</th>' : ''}</tr></thead><tbody>
  ${rows.map((s) => `<tr><td class="mono"><a href="/ops/sales/${h(s.sale_id)}">${h(s.sale_id)}</a>${s.status === 'RETURNED' ? ' ' + badge('RETURNED') : ''}</td><td>${fmtDate(s.sale_date)}</td><td>${h(s.title)}<div class="tiny mono">${h(s.artwork_id)}</div></td><td><a href="/ops/artisans/${h(s.artisan_id)}">${h(s.artisan_name)}</a><div class="tiny">${h(s.taluka)}</div></td><td>${h(s.channel)}</td><td class="num">${inr(s.sale_price)}</td><td class="num">${inr(s.artisan_entitlement)}</td><td>${badge(s.payout_status)}</td>${buyer ? `<td class="small">${h(s.buyer_name || '—')}</td>` : ''}</tr>`).join('') || '<tr><td colspan="9" class="empty">No sales.</td></tr>'}
  </tbody></table></div>`,
  });
});

router.get('/sales/new', auth.requireRole('coordinator', 'finance'), (req, res) => {
  const raw = String(req.query.artwork || '').trim().toUpperCase();
  const id = (raw.match(/WAR-\d{4}-\d{5}/) || [])[0];
  const w = id && artworksSvc.getFull(id);
  let step2 = '';
  if (raw && !w) step2 = `<div class="alert error">No artwork found for “${h(raw)}”.</div>`;
  else if (w && !lifecycle.SELLABLE.includes(w.status)) step2 = `<div class="alert error"><strong>${h(w.artwork_id)}</strong> is ${h(lifecycle.label(w.status))} and cannot be sold. Only verified artworks can be sold.</div>`;
  else if (w) {
    const s = salesSvc.split(w.selling_price, w.artisan_entitlement);
    step2 = `<div class="panel"><h2>2. Sale details</h2><div style="display:grid;grid-template-columns:140px 1fr;gap:18px;margin-bottom:16px">${artworkSvg(w)}<dl class="kv"><dt>Artwork</dt><dd>${h(w.title)} <span class="mono tiny">${h(w.artwork_id)}</span></dd><dt>Artisan</dt><dd>${h(w.artisan_name)} <span class="mono tiny">${h(w.artisan_id)}</span> · ${h(w.village)}, ${h(w.taluka)}</dd><dt>List price</dt><dd>${inr(w.selling_price)}</dd><dt>Artisan entitlement</dt><dd><strong>${inr(s.artisan_entitlement)}</strong> — protected, regardless of the final price</dd></dl></div>
    <form method="post" action="/ops/sales" class="stack"><input type="hidden" name="artwork_id" value="${h(w.artwork_id)}"><div class="cols">
      ${field('Channel', 'channel', 'Exhibition', { required: true, options: config.channels.filter((c) => c !== 'Website') })}${field('Sale price (₹)', 'sale_price', w.selling_price, { type: 'number', required: true, attrs: 'min="1"' })}${field('Sale date', 'sale_date', today(), { type: 'date', required: true, attrs: `max="${today()}"` })}
      ${field('Buyer name', 'buyer_name', '', { hint: 'Optional. Private: visible to finance and admin only.' })}${field('Buyer email', 'buyer_email', '', { type: 'email' })}${field('Buyer city', 'buyer_city', '')}</div>
      <div class="actions"><button class="btn">Complete sale</button></div></form></div>`;
  }
  res.page({
    title: 'Record offline sale', active: 'sales', crumbs: '<a href="/ops/sales">Sales</a> /',
    body: `<div class="page-head"><div><h1>Record offline sale</h1><p>Exhibition, gallery, corporate, retail, direct or export sales go into the same ledger as website sales.</p></div></div>
  <div class="panel"><h2>1. Find the artwork</h2><form method="get" action="/ops/sales/new" class="toolbar" id="find"><div class="field" style="flex:1"><label for="artwork">Scan the QR tag or type the artwork ID</label><input type="search" id="artwork" name="artwork" value="${h(raw)}" placeholder="WAR-2026-00456 or the verify URL" autocomplete="off" ${w ? '' : 'autofocus'}></div><button class="btn small">Find</button><button type="button" class="btn small ghost" id="scan" hidden>Scan with camera</button></form>
  <video id="cam" playsinline muted style="display:none;max-width:320px;border-radius:8px;margin-top:10px"></video></div>
  ${step2}
  <script src="/static/scan.js"></script>`,
  });
});
router.post('/sales', auth.requireRole('coordinator', 'finance'), (req, res, next) => {
  try {
    if (req.body.channel === 'Website') throw new HttpError(400, 'Website sales are recorded by checkout.');
    const r = salesSvc.recordSale(req.body, req.user);
    back(res, `/ops/sales/${r.sale_id}`, `${r.below_entitlement ? 'warn:Sale recorded below cost: the organisation margin is negative, but the artisan still receives the full entitlement.' : `ok:Sale ${r.sale_id} recorded and credited to ${r.artisan_id}. Payout of ${inr(r.artisan_entitlement)} created.`}`);
  } catch (e) { next(e); }
});

router.get('/sales/:id', (req, res, next) => {
  const s = salesSvc.getSale(req.params.id);
  if (!s) return next(new HttpError(404, 'Sale not found.'));
  const buyer = canSeeBuyer(req.user.role);
  res.page({
    title: s.sale_id, active: 'sales', crumbs: '<a href="/ops/sales">Sales</a> /',
    body: `<div class="page-head"><div><h1>${h(s.sale_id)} ${badge(s.status)}</h1><p>${fmtDate(s.sale_date)} · ${h(s.channel)} · recorded by ${h(s.recorded_by_name || 'website checkout')}</p></div>
    ${s.status === 'COMPLETED' && isRole(req.user, 'finance', 'coordinator') ? `<form method="post" action="/ops/sales/${h(s.sale_id)}/return" onsubmit="return confirm('Record this sale as returned? Unpaid artisan payout will be cancelled.')"><button class="btn ghost small">Record return</button></form>` : ''}</div>
  <div class="split even"><div class="panel"><h2>Automatically linked to</h2><dl class="kv">
    <dt>Artwork</dt><dd><a href="/ops/artworks/${h(s.artwork_id)}">${h(s.title)}</a> <span class="mono tiny">${h(s.artwork_id)}</span></dd>
    <dt>Artisan</dt><dd><a href="/ops/artisans/${h(s.artisan_id)}">${h(s.artisan_name)}</a> <span class="mono tiny">${h(s.artisan_id)}</span></dd>
    <dt>Village</dt><dd>${h(s.village)}</dd><dt>Taluka</dt><dd>${h(s.taluka)}</dd><dt>Channel</dt><dd>${h(s.channel)}</dd>
    ${buyer ? `<dt>Buyer</dt><dd>${h(s.buyer_name || '—')}${s.buyer_email ? ` · ${h(s.buyer_email)}` : ''}${s.buyer_city ? ` · ${h(s.buyer_city)}` : ''}</dd>` : `<dt>Buyer</dt><dd><span class="redacted">restricted</span> · ${h(s.buyer_city || '')}</dd>`}</dl></div>
  <div class="panel"><h2>Split</h2><dl class="kv"><dt>Sale price</dt><dd><strong>${inr(s.sale_price)}</strong></dd><dt>Artisan entitlement</dt><dd><strong>${inr(s.artisan_entitlement)}</strong></dd><dt>Taxes, payment & fees</dt><dd>${inr(s.taxes_fees)}</dd><dt>Marketing, logistics & operations</dt><dd>${inr(s.org_margin)}</dd></dl>
    <h2 style="margin-top:18px">Artisan payout</h2><dl class="kv"><dt>Payout</dt><dd class="mono">${isRole(req.user, 'finance') ? `<a href="/ops/payouts/${h(s.payout_id)}">${h(s.payout_id)}</a>` : h(s.payout_id)}</dd><dt>Status</dt><dd>${badge(s.payout_status)}</dd><dt>Paid</dt><dd>${inr(s.amount_paid)}${s.payment_date ? ` on ${fmtDate(s.payment_date)}` : ''}</dd></dl></div></div>`,
  });
});
router.post('/sales/:id/return', auth.requireRole('finance', 'coordinator'), (req, res, next) => {
  try { salesSvc.returnSale(req.params.id, req.user, req.body.note); back(res, `/ops/sales/${req.params.id}`, 'ok:Return recorded. Artwork marked Returned; unpaid payout cancelled.'); } catch (e) { next(e); }
});

// ── Payouts
router.get('/payouts', auth.requireRole('finance', 'coordinator'), (req, res) => {
  const status = req.query.status || 'open';
  const rows = salesSvc.listPayouts({ status: status === 'open' ? ['DUE', 'PARTIAL'] : status === 'all' ? undefined : status });
  const totalDue = rows.reduce((t, p) => t + (['DUE', 'PARTIAL'].includes(p.status) ? p.amount_due - p.amount_paid : 0), 0);
  res.page({
    title: 'Artisan payouts', active: 'payouts', body: `<div class="page-head"><div><h1>Artisan payouts</h1><p>Generated automatically for every sale. ${status === 'open' ? `${rows.length} open · ${inr(totalDue)} owed to artisans.` : ''}</p></div></div>
  <div class="filters">${[['open', 'Open'], ['PAID', 'Paid'], ['CANCELLED', 'Cancelled'], ['all', 'All']].map(([v, l]) => `<a class="chip${status === v ? ' on' : ''}" href="/ops/payouts?status=${v}">${l}</a>`).join('')}</div>
  <div class="panel table-scroll"><table class="data"><thead><tr><th>Payout</th><th>Sale date</th><th>Artisan</th><th>Artwork</th><th class="num">Due</th><th class="num">Paid</th><th class="num">Age</th><th>Status</th><th></th></tr></thead><tbody>
  ${rows.map((p) => { const age = daysBetween(p.sale_date, today()); const open = ['DUE', 'PARTIAL'].includes(p.status); return `<tr><td class="mono">${h(p.payout_id)}</td><td>${fmtDate(p.sale_date)}</td><td><a href="/ops/artisans/${h(p.artisan_id)}">${h(p.artisan_name)}</a><div class="tiny">${h(p.taluka)}</div></td><td class="mono small">${h(p.artwork_id)}</td><td class="num">${inr(p.amount_due)}</td><td class="num">${inr(p.amount_paid)}</td><td class="num">${open ? (age > config.impact.overduePayoutDays ? `<span class="badge critical">${age} days</span>` : `${age} days`) : ''}</td><td>${badge(p.status)}</td><td>${open && isRole(req.user, 'finance') ? `<a class="btn small" href="/ops/payouts/${h(p.payout_id)}">Pay</a>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="9" class="empty">Nothing here.</td></tr>'}
  </tbody></table></div>`,
  });
});
router.get('/payouts/:id', auth.requireRole('finance'), (req, res, next) => {
  const p = db.one('SELECT p.*, s.sale_date, s.artwork_id, s.channel, s.sale_price FROM payouts p JOIN sales s ON s.sale_id = p.sale_id WHERE p.payout_id = ?', req.params.id);
  if (!p) return next(new HttpError(404, 'Payout not found.'));
  const a = staffArtisan(artisansSvc.get(p.artisan_id), req.user.role);
  const remaining = p.amount_due - p.amount_paid;
  res.page({
    title: p.payout_id, active: 'payouts', crumbs: '<a href="/ops/payouts">Artisan payouts</a> /',
    body: `<div class="page-head"><div><h1>${h(p.payout_id)} ${badge(p.status)}</h1><p>For <a href="/ops/sales/${h(p.sale_id)}">${h(p.sale_id)}</a> · ${fmtDate(p.sale_date)} · ${h(p.channel)}</p></div></div>
  <div class="split even"><div class="panel"><h2>Pay to</h2><dl class="kv"><dt>Artisan</dt><dd><a href="/ops/artisans/${h(a.artisan_id)}">${h(a.name)}</a> <span class="mono tiny">${h(a.artisan_id)}</span></dd><dt>UPI</dt><dd>${privateVal(a, 'upi_id')}</dd><dt>Bank</dt><dd>${a.bank_account_no ? `${h(a.bank_account_name)} · ${h(a.bank_account_no)} · ${h(a.bank_ifsc)}` : '—'}</dd><dt>Mobile</dt><dd>${privateVal(a, 'mobile')}</dd>
    <dt>Amount due</dt><dd><strong>${inr(p.amount_due)}</strong></dd><dt>Already paid</dt><dd>${inr(p.amount_paid)}${p.payment_date ? ` (last ${fmtDate(p.payment_date)}, ${h(p.payment_method)} ${h(p.payment_ref || '')})` : ''}</dd></dl></div>
  ${['DUE', 'PARTIAL'].includes(p.status) ? `<div class="panel"><h2>Record payment</h2><form method="post" action="/ops/payouts/${h(p.payout_id)}/pay" class="stack"><div class="cols">
    ${field('Amount (₹)', 'amount', remaining, { type: 'number', required: true, attrs: `min="1" max="${remaining}"` })}${field('Payment date', 'payment_date', today(), { type: 'date', required: true, attrs: `max="${today()}"` })}
    ${field('Method', 'payment_method', a.upi_id ? 'UPI' : 'Bank transfer', { required: true, options: ['UPI', 'Bank transfer', 'Cheque', 'Cash'] })}${field('Reference / UTR', 'payment_ref', '')}</div>
    <div class="actions"><button class="btn">Record payment</button></div></form></div>` : ''}</div>`,
  });
});
router.post('/payouts/:id/pay', auth.requireRole('finance'), (req, res, next) => {
  try { const s = salesSvc.recordPayment(req.params.id, req.body, req.user); back(res, `/ops/payouts/${req.params.id}`, `ok:Payment recorded. Payout is ${s.toLowerCase()}.`); } catch (e) { next(e); }
});

// ── Audit
router.get('/audit', auth.requireRole(), (req, res) => {
  const rows = db.all('SELECT l.*, u.name FROM audit_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 300');
  res.page({
    title: 'Audit log', active: 'audit', body: `<div class="page-head"><div><h1>Audit log</h1><p>Every change to the registry, sales and payments. Private values are never written to the log, only which fields changed.</p></div></div>
  <div class="panel table-scroll"><table class="data"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>
  ${rows.map((r) => `<tr><td class="small">${h(r.at.slice(0, 16).replace('T', ' '))}</td><td>${h(r.name || 'Website')}</td><td class="mono small">${h(r.action)}</td><td class="mono small">${h(r.entity_id)}</td><td class="tiny wrap">${h(r.detail || '')}</td></tr>`).join('')}</tbody></table></div>`,
  });
});

module.exports = router;
