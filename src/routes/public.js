// PUBLIC WEBSITE. Only data shaped by src/privacy.js is rendered here.
const express = require('express');
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const db = require('../db');
const config = require('../config');
const artworksSvc = require('../services/artworks');
const salesSvc = require('../services/sales');
const lifecycle = require('../lifecycle');
const { publicArtisan, publicArtwork, isArtisanPublic } = require('../privacy');
const { publicPage } = require('../views/layout');
const { artworkSvg, portraitSvg } = require('../views/art');
const { icon, select } = require('../views/components');
const { h, inr, fmtDate, fmtMonth, HttpError } = require('../util');

const router = express.Router();

const verifyUrl = (id) => `${config.publicBaseUrl}/verify/${id}`;
const orderToken = (saleId) => crypto.createHmac('sha256', config.recordSecret).update('order:' + saleId).digest('hex').slice(0, 20);
const sizeClass = (w) => { const m = Math.max(w.width_in, w.height_in); return m <= 16 ? 'Small' : m <= 30 ? 'Medium' : 'Large'; };
const dims = (w) => `${+w.width_in} × ${+w.height_in} in`;

// Loads public artworks joined to their (raw) artisans and shapes both through privacy.js.
function publicArtworks({ where = [], params = [], order = 'w.updated_at DESC', limit = 200 } = {}) {
  const rows = db.all(`SELECT w.*, a.artisan_id AS a_id FROM artworks w JOIN artisans a ON a.artisan_id = w.artisan_id
    WHERE w.status IN ('VERIFIED','LISTED','RESERVED','SOLD','DELIVERED') ${where.length ? 'AND ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`, ...params, limit);
  const cache = new Map();
  return rows.map((w) => {
    if (!cache.has(w.artisan_id)) cache.set(w.artisan_id, db.one('SELECT * FROM artisans WHERE artisan_id = ?', w.artisan_id));
    return publicArtwork(w, cache.get(w.artisan_id));
  }).filter(Boolean);
}

const artistName = (pw) => (pw.artisan?.anonymous ? `A Warli artisan of ${pw.artisan.taluka}` : pw.artisan?.name);
const artistHref = (pw) => (pw.artisan?.anonymous ? null : `/artisans/${pw.artisan.artisan_id}`);

function artCard(pw) {
  return `<a class="card-art" href="/artworks/${h(pw.artwork_id)}">
    <div class="frame">${artworkSvg(pw)}</div>
    <h3>${h(pw.title)}</h3>
    <div class="by">${h(artistName(pw))}${pw.artisan?.village ? ` · ${h(pw.artisan.village)}, ${h(pw.artisan.taluka)}` : ''}</div>
    <div class="row">${pw.available ? `<span class="price">${inr(pw.selling_price)}</span>` : `<span class="status-pill sold">${pw.status === 'RESERVED' ? 'Reserved' : 'Sold'}</span>`}
    <span class="verified-tag">${icon.check} Authenticity verified</span></div></a>`;
}

function personCard(a, extra = '') {
  return `<a class="card-person" href="/artisans/${h(a.artisan_id)}">${portraitSvg(a)}<h3>${h(a.name)}</h3><p>${h(a.village)}, ${h(a.taluka)}</p>${extra}</a>`;
}

function publicArtisans({ limit = 500, order = 'a.name' } = {}) {
  return db.all(`SELECT a.*, (SELECT COUNT(*) FROM artworks w WHERE w.artisan_id = a.artisan_id AND w.status = 'LISTED') AS available,
      (SELECT COUNT(*) FROM artworks w WHERE w.artisan_id = a.artisan_id AND w.status IN ('VERIFIED','LISTED','RESERVED','SOLD','DELIVERED')) AS works
    FROM artisans a WHERE a.consent_public_profile = 1 AND a.verification_status = 'VERIFIED' AND a.status != 'EXITED' ORDER BY ${order} LIMIT ?`, limit)
    .map((a) => ({ ...publicArtisan(a), available: a.available, works: a.works }));
}

// ── Home
router.get('/', (req, res) => {
  const artists = publicArtisans({ limit: 6, order: "(a.artisan_id = 'ART-00034') DESC, works DESC" });
  const art = publicArtworks({ where: ["w.status = 'LISTED'", 'a.consent_public_profile = 1'], order: 'w.updated_at DESC', limit: 8 });
  const heroArt = publicArtworks({ where: ["w.theme IN ('Tarpa Dance','Harvest','Forest & Wildlife')"], order: 'w.selling_price DESC', limit: 3 });
  const counts = db.one("SELECT (SELECT COUNT(*) FROM artisans WHERE verification_status='VERIFIED') AS artisans, (SELECT COUNT(*) FROM artworks WHERE status IN ('VERIFIED','LISTED','RESERVED','SOLD','DELIVERED')) AS works, (SELECT COUNT(DISTINCT village) FROM artisans) AS villages");
  res.send(publicPage({
    body: `
<section class="hero"><div class="wrap">
  <div><p class="kicker">Authentic Warli art · Palghar, Maharashtra</p>
  <h1>Art that carries a name. <em>A village.</em> A story.</h1>
  <p class="lead">Original Warli artworks, each one registered to the artisan who painted it, verified, and given its own digital identity you can scan.</p>
  <p style="display:flex;gap:12px;flex-wrap:wrap"><a class="btn" href="/shop">Explore art</a><a class="btn ghost" href="/verify">Verify an artwork</a></p>
  <p class="muted small">${counts.artisans} verified artisans · ${counts.villages} villages · ${counts.works} authenticated artworks</p></div>
  <div class="hero-art" aria-hidden="true">${heroArt.map((w, i) => `<div class="${i === 0 ? 'tall' : ''}">${artworkSvg(w)}</div>`).join('')}</div>
</div></section>

<section class="band alt"><div class="wrap">
  <div class="section-head"><div><p class="kicker">Meet the artists</p><h2>The people behind the paintings</h2></div><a href="/artisans">All artisans →</a></div>
  <div class="grid people">${artists.map((a) => personCard(a)).join('')}</div>
</div></section>

<section class="band"><div class="wrap">
  <div class="section-head"><div><p class="kicker">Shop original Warli art</p><h2>Newly listed</h2></div><a href="/shop">See all artworks →</a></div>
  <div class="grid art">${art.map(artCard).join('')}</div>
</div></section>

<section class="band dark"><div class="wrap">
  <p class="kicker" style="color:#f3b9a3">Traceability</p>
  <h2 style="font-family:var(--serif);font-weight:400;font-size:2.2rem;margin:0">Every artwork can be traced back to its creator</h2>
  <ol class="trace">
    <li><strong>Made</strong><span>Painted by a registered artisan</span></li>
    <li><strong>Registered</strong><span>Recorded against the artisan's permanent ID</span></li>
    <li><strong>Verified</strong><span>Checked by an independent verifier</span></li>
    <li><strong>Digitally identified</strong><span>Its own ID and QR code</span></li>
    <li><strong>Purchased</strong><span>The sale is credited to the artisan</span></li>
  </ol>
  <p class="muted">Scan the QR on the tag of any artwork to discover its origin, or <a href="/verify" style="color:#fff">enter its ID</a>.</p>
</div></section>

<section class="band alt"><div class="wrap split even" style="display:grid;align-items:center">
  <div><p class="kicker">Cultural heritage</p><h2 style="font-family:var(--serif);font-weight:400;font-size:2.2rem;margin:0 0 12px">A living tradition from the Sahyadri foothills</h2>
  <p class="muted">Warli painting is the art of the Warli community of the North Sahyadri range. Painted in white on earthen walls for weddings, harvests and festivals, its circles, triangles and lines describe a whole world: the village, the forest, the river and the dance.</p>
  <p><a href="/story">Read the Warli story →</a> &nbsp; <a href="/authenticity">Authenticity & GI →</a></p></div>
  <div style="max-width:420px">${artworkSvg({ artwork_id: 'home-tarpa', theme: 'Tarpa Dance', width_in: 30, height_in: 24, title: 'Tarpa dance motif' })}</div>
</div></section>`,
  }));
});

// ── Shop
router.get('/shop', (req, res) => {
  const { theme, size, taluka, sort = 'new', show = 'available' } = req.query;
  const where = [];
  const params = [];
  if (show !== 'all') where.push("w.status = 'LISTED'");
  if (config.themes.includes(theme)) { where.push('w.theme = ?'); params.push(theme); }
  if (config.talukas.includes(taluka)) { where.push('a.taluka = ?'); params.push(taluka); }
  if (size === 'Small') where.push('MAX(w.width_in, w.height_in) <= 16');
  if (size === 'Medium') where.push('MAX(w.width_in, w.height_in) > 16 AND MAX(w.width_in, w.height_in) <= 30');
  if (size === 'Large') where.push('MAX(w.width_in, w.height_in) > 30');
  const order = { price_asc: 'w.selling_price ASC', price_desc: 'w.selling_price DESC' }[sort] || 'w.updated_at DESC';
  const items = publicArtworks({ where, params, order, limit: 120 });
  const qs = (patch) => '/shop?' + new URLSearchParams(Object.fromEntries(Object.entries({ theme, size, taluka, sort, show, ...patch }).filter(([, v]) => v))).toString();
  const chips = (key, values, label) => `<span class="tiny" style="margin-right:2px">${label}</span><a class="chip${!req.query[key] ? ' on' : ''}" href="${h(qs({ [key]: '' }))}">All</a>` + values.map((v) => `<a class="chip${req.query[key] === v ? ' on' : ''}" href="${h(qs({ [key]: v }))}">${h(v)}</a>`).join('');
  res.send(publicPage({
    title: 'Shop original Warli art', active: 'shop',
    body: `<section class="band"><div class="wrap">
  <div class="section-head"><div><p class="kicker">Shop</p><h2>Original Warli paintings</h2></div>
  <form method="get" action="/shop" class="filters" style="margin:0">${['theme', 'size', 'taluka', 'show'].filter((k) => req.query[k]).map((k) => `<input type="hidden" name="${k}" value="${h(req.query[k])}">`).join('')}
    <label class="sr-only" for="sort">Sort</label>${select('sort', [['new', 'Newest'], ['price_asc', 'Price: low to high'], ['price_desc', 'Price: high to low']], sort, { attrs: 'onchange="this.form.submit()"' })}<noscript><button class="btn small">Sort</button></noscript></form></div>
  <div class="filters">${chips('theme', config.themes, 'Theme')}</div>
  <div class="filters">${chips('size', ['Small', 'Medium', 'Large'], 'Size')} &nbsp; ${chips('taluka', config.talukas, 'From')}</div>
  <div class="filters"><a class="chip${show !== 'all' ? ' on' : ''}" href="${h(qs({ show: '' }))}">Available now</a><a class="chip${show === 'all' ? ' on' : ''}" href="${h(qs({ show: 'all' }))}">Include sold works</a></div>
  ${items.length ? `<div class="grid art">${items.map(artCard).join('')}</div>` : '<p class="empty">No artworks match these filters.</p>'}
</div></section>`,
  }));
});

// ── Artwork page
router.get('/artworks/:id', (req, res, next) => {
  const w = artworksSvc.get(req.params.id);
  const a = w && db.one('SELECT * FROM artisans WHERE artisan_id = ?', w.artisan_id);
  const pw = publicArtwork(w, a);
  if (!pw) return next(new HttpError(404, 'This artwork is not available.'));
  const more = pw.artisan?.anonymous ? [] : publicArtworks({ where: ['w.artisan_id = ?', "w.status = 'LISTED'", 'w.artwork_id != ?'], params: [w.artisan_id, w.artwork_id], limit: 4 });
  res.send(publicPage({
    title: `${pw.title} by ${artistName(pw)}`, active: 'shop', description: pw.story,
    body: `<div class="wrap"><div class="product">
  <div class="stage">${artworkSvg(pw)}</div>
  <div>
    <p class="kicker">${h(pw.category)}${pw.theme ? ` · ${h(pw.theme)}` : ''}</p>
    <h1>${h(pw.title)}</h1>
    <p class="artist-line">by ${artistHref(pw) ? `<a href="${artistHref(pw)}">${h(artistName(pw))}</a>` : h(artistName(pw))}${pw.artisan?.village ? `, ${h(pw.artisan.village)}, ${h(pw.artisan.taluka)}` : ''}</p>
    ${pw.available ? `<div class="big-price">${inr(pw.selling_price)}</div><p class="tiny">One of a kind. This is the physical original, not a print.</p>
      <p><a class="btn" href="/checkout/${h(pw.artwork_id)}">Buy this original</a></p>`
      : `<div class="big-price">${pw.status === 'RESERVED' ? 'Reserved' : 'Sold'}</div>${more.length ? '<p class="muted">See other available works by this artist below.</p>' : ''}`}
    <div class="auth-box">${icon.shield}<div><strong>Authenticity verified</strong><br><span class="small">Registered to the artisan and verified on ${fmtDate(pw.verified_at)}. Digital ID <span class="mono">${h(pw.artwork_id)}</span>. <a href="/verify/${h(pw.artwork_id)}">View its digital passport →</a></span></div></div>
    <dl class="specs"><dt>Artwork ID</dt><dd class="mono">${h(pw.artwork_id)}</dd><dt>Size</dt><dd>${dims(pw)} (${sizeClass(pw)})</dd><dt>Surface</dt><dd>${h(pw.surface)}</dd><dt>Medium</dt><dd>${h(pw.medium)}</dd><dt>Created</dt><dd>${fmtMonth(pw.creation_date)}</dd></dl>
    ${pw.story ? `<h2 style="font-family:var(--serif);font-weight:400">The story</h2><p class="muted">${h(pw.story)}</p>` : ''}
    <p class="tiny">Image shown is an illustrative placeholder generated for this prototype.</p>
  </div></div>
  ${more.length ? `<section class="band" style="padding-top:0"><div class="section-head"><h2>More by ${h(pw.artisan.name)}</h2><a href="${artistHref(pw)}">View profile →</a></div><div class="grid art">${more.map(artCard).join('')}</div></section>` : ''}
</div>`,
  }));
});

// ── Artisans
router.get('/artisans', (req, res) => {
  const people = publicArtisans();
  const byTaluka = config.talukas.map((t) => [t, people.filter((p) => p.taluka === t)]).filter(([, p]) => p.length);
  res.send(publicPage({
    title: 'Meet the artisans', active: 'artisans',
    body: `<section class="band"><div class="wrap"><div class="section-head"><div><p class="kicker">Meet the artisans</p><h2>${people.length} Warli artists, ${byTaluka.length} talukas</h2></div></div>
  <p class="muted" style="max-width:640px">Every artisan has a permanent registry ID. Only artisans who have agreed to a public profile are shown here.</p>
  ${byTaluka.map(([t, p]) => `<h3 style="font-family:var(--serif);font-weight:400;font-size:1.5rem;margin:40px 0 16px">${h(t)}</h3><div class="grid people">${p.map((a) => personCard(a, `<p class="tiny">${a.available} available · ${a.works} works</p>`)).join('')}</div>`).join('')}
</div></section>`,
  }));
});

router.get('/artisans/:id', (req, res, next) => {
  const raw = db.one('SELECT * FROM artisans WHERE artisan_id = ?', req.params.id);
  const a = publicArtisan(raw);
  if (!a) return next(new HttpError(404, 'This artisan profile is not public.'));
  const works = publicArtworks({ where: ['w.artisan_id = ?'], params: [a.artisan_id], order: "(w.status = 'LISTED') DESC, w.creation_date DESC" });
  const available = works.filter((w) => w.available);
  res.send(publicPage({
    title: a.name, active: 'artisans', description: a.story,
    body: `<div class="wrap"><div class="profile">
  <div>${portraitSvg(a)}<p class="tiny" style="margin-top:8px">Artisan ID <span class="mono">${h(a.artisan_id)}</span></p></div>
  <div><p class="kicker">Warli artist</p><h1>${h(a.name)}</h1><p class="muted" style="font-size:1.1rem">${h(a.village)}, ${h(a.taluka)} · ${h(a.district)} district</p>
    ${a.story ? `<blockquote>${h(a.story)}</blockquote>` : ''}
    <div class="facts"><div><strong>${a.years_practicing ?? '—'}</strong><span>years practising Warli art</span></div><div><strong>${works.length}</strong><span>authenticated works</span></div><div><strong>${available.length}</strong><span>available now</span></div></div>
  </div></div>
  <section class="band" style="padding-top:8px"><div class="section-head"><h2>Artworks by ${h(a.name.split(' ')[0])}</h2></div>
  ${works.length ? `<div class="grid art">${works.map(artCard).join('')}</div>` : '<p class="empty">No artworks yet.</p>'}</section>
</div>`,
  }));
});

// ── Verification / digital product passport
router.get('/verify', (req, res) => {
  const id = String(req.query.id || '').trim().toUpperCase();
  if (id) return res.redirect(`/verify/${encodeURIComponent(id)}`);
  res.send(publicPage({
    title: 'Trace your artwork', active: 'verify',
    body: `<div class="wrap"><div class="lookup"><p class="kicker">Trace your artwork</p><h1 style="font-family:var(--serif);font-weight:400;font-size:2.4rem;margin:0">Where did this painting come from?</h1>
  <p class="muted">Scan the QR code on the artwork's tag, or type the artwork ID printed beneath it.</p>
  <form method="get" action="/verify"><label for="id" class="sr-only">Artwork ID</label><input id="id" name="id" placeholder="WAR-2026-00456" required pattern="[Ww][Aa][Rr]-\\d{4}-\\d{5}" autocomplete="off"><button class="btn">Verify</button></form>
  <p class="tiny" style="margin-top:18px">Artwork IDs look like WAR-2026-00456.</p></div></div>`,
  }));
});

function provenance(events) {
  const seen = new Set();
  const out = [];
  for (const e of events) {
    const label = lifecycle.PROVENANCE_LABEL[e.to_status];
    if (!label || e.to_status === 'PENDING_VERIFICATION') continue;
    const key = e.to_status + (['LISTED', 'SOLD', 'RETURNED'].includes(e.to_status) ? e.id : '');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ label, at: e.at, status: e.to_status });
  }
  return out;
}

router.get('/verify/:id', async (req, res) => {
  const id = req.params.id.toUpperCase();
  const w = artworksSvc.getFull(id);
  const a = w && db.one('SELECT * FROM artisans WHERE artisan_id = ?', w.artisan_id);
  const shell = (seal, inner) => publicPage({ title: `Verify ${id}`, active: 'verify', body: `<div class="wrap"><article class="passport">${seal}<div class="body">${inner}</div></article></div>` });
  const sealHtml = (cls, ic, title, sub) => `<div class="seal ${cls}">${ic}<div><h1>${title}</h1><p>${sub}</p></div></div>`;
  const again = '<p><a href="/verify">Check another ID</a></p>';

  if (!w) {
    return res.status(404).send(shell(sealHtml('bad', icon.x, 'No record found', `<span class="mono">${h(id)}</span>`),
      `<p>This ID is not in the Warli artisan registry. If it came from a tag or certificate, the artwork may not be registered or the tag may not be genuine.</p><p class="muted">Please contact the seller and the initiative before purchasing.</p>${again}`));
  }
  if (!lifecycle.AUTHENTICATED.includes(w.status)) {
    const [title, text] = w.status === 'REJECTED' ? ['Not authenticated', 'This artwork was registered but did not pass verification. It must not be sold as an authenticated Warli artwork.']
      : w.status === 'DAMAGED' ? ['Record retired', 'This artwork was registered but has been withdrawn from circulation (damaged).']
      : ['Registered — verification pending', 'This artwork is registered to an artisan but has not yet been verified. Authenticity cannot be confirmed yet.'];
    return res.send(shell(sealHtml(w.status === 'REJECTED' || w.status === 'DAMAGED' ? 'bad' : 'wait', icon.alert, title, `<span class="mono">${h(id)}</span>`), `<p>${text}</p>${again}`));
  }

  const pw = publicArtwork(w, a);
  const intact = artworksSvc.checkSignature(w);
  const prov = provenance(artworksSvc.events(id));
  const done = new Set(prov.map((p) => p.status));
  const upcoming = [['LISTED', 'Listed'], ['SOLD', 'Purchased']].filter(([s]) => !done.has(s) && !done.has('SOLD'));
  const qr = await QRCode.toString(verifyUrl(id), { type: 'svg', margin: 1, color: { dark: '#221a15', light: '#ffffff' } });
  res.send(shell(
    intact ? sealHtml('', icon.shield, 'Authenticity verified', `Original Warli artwork · <span class="mono">${h(id)}</span>`) : sealHtml('bad', icon.alert, 'Record changed after verification', 'Please contact the initiative before relying on this record.'),
    `<div class="top">${artworkSvg(pw)}<div>
      <p class="kicker">${h(pw.category)}</p><h2>${h(pw.title)}</h2>
      <dl class="specs" style="margin:14px 0"><dt>Artwork ID</dt><dd class="mono">${h(pw.artwork_id)}</dd><dt>Size</dt><dd>${dims(pw)}</dd><dt>Medium</dt><dd>${h(pw.medium)} on ${h(pw.surface.toLowerCase())}</dd><dt>Created</dt><dd>${fmtMonth(pw.creation_date)}</dd><dt>Status</dt><dd>${pw.available ? `Available · <a href="/artworks/${h(id)}">${inr(pw.selling_price)}</a>` : h(lifecycle.label(pw.status))}</dd></dl>
    </div></div>
    <h3>Created by</h3>
    ${pw.artisan.anonymous ? `<div class="creator"><div><strong>A registered Warli artisan</strong><br><span class="muted small">${h(pw.artisan.taluka)}, ${h(pw.artisan.district)} district · the artisan has chosen not to have a public profile</span></div></div>`
      : `<a class="creator" href="/artisans/${h(pw.artisan.artisan_id)}" style="text-decoration:none;color:inherit">${portraitSvg(pw.artisan)}<div><strong style="font-size:1.15rem">${h(pw.artisan.name)}</strong><br><span class="muted small">${h(pw.artisan.village)}, ${h(pw.artisan.taluka)} · Warli artist for ${h(pw.artisan.years_practicing)} years</span><br><span class="small" style="color:var(--ochre)">View ${h(pw.artisan.name.split(' ')[0])}'s story →</span></div></a>`}
    <h3>Verification</h3>
    <dl class="specs" style="margin:0 0 14px"><dt>Verified on</dt><dd>${fmtDate(w.verified_at)}</dd><dt>Verified by</dt><dd>${h(w.verifier_name || 'Authentication panel')}, Warli Art authentication panel</dd><dt>Criteria</dt><dd>Artisan identity, hand-made, traditional idiom, declared materials, photographs, dimensions</dd></dl>
    <div class="integrity ${intact ? 'ok' : 'bad'}">${intact ? icon.check : icon.alert}<div>${intact ? `Digital record authenticated — the registered details match what the verifier approved. <span class="tiny mono">Fingerprint ${h(artworksSvc.fingerprint(w))}</span>` : 'The registered details no longer match the verified record.'}</div></div>
    <h3>Provenance</h3>
    <ul class="timeline">${prov.map((p) => `<li><span>${h(p.label)}</span><span class="tiny">${p.status === 'SOLD' || p.status === 'DELIVERED' ? fmtMonth(p.at) : fmtDate(p.at)}</span></li>`).join('')}${upcoming.map(([, l]) => `<li class="future"><span>${l}</span><span class="tiny">—</span></li>`).join('')}</ul>
    <h3>This passport</h3>
    <div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap"><div class="qr-box" style="width:120px">${qr}</div><p class="small muted" style="flex:1;min-width:220px;margin:0">This QR code is unique to this one physical artwork. Buyer details are never shown here. <br><span class="mono tiny">${h(verifyUrl(id))}</span></p></div>
    ${again}`));
});

// QR image for a verified artwork (encodes only the public verify URL).
router.get('/qr/:id.svg', async (req, res, next) => {
  const w = artworksSvc.get(req.params.id);
  if (!w || !w.record_signature) return next(new HttpError(404, 'No QR: artwork is not verified.'));
  res.type('image/svg+xml').send(await QRCode.toString(verifyUrl(w.artwork_id), { type: 'svg', margin: 1 }));
});

// ── Checkout (single original; payment is simulated in the prototype)
router.get('/checkout/:id', (req, res, next) => {
  const w = artworksSvc.get(req.params.id);
  const pw = publicArtwork(w, w && db.one('SELECT * FROM artisans WHERE artisan_id = ?', w.artisan_id));
  if (!pw || !pw.available) return next(new HttpError(404, 'This artwork is not available to buy.'));
  res.send(publicPage({
    title: 'Checkout', active: 'shop',
    body: `<div class="wrap"><div class="product" style="grid-template-columns:.8fr 1.2fr">
  <div><div class="stage" style="min-height:0;padding:28px">${artworkSvg(pw)}</div><h2 style="font-family:var(--serif);font-weight:400">${h(pw.title)}</h2><p class="muted">by ${h(artistName(pw))} · <span class="mono">${h(pw.artwork_id)}</span></p><p class="big-price">${inr(pw.selling_price)}</p></div>
  <div><h1 style="font-size:2rem">Checkout</h1>
  <div class="alert warn">Prototype: no real payment is taken. Submitting records a website sale so you can follow it through to the artisan's income.</div>
  <form method="post" action="/checkout/${h(pw.artwork_id)}" class="stack">
    <div class="field"><label for="buyer_name">Full name</label><input type="text" id="buyer_name" name="buyer_name" required maxlength="120" autocomplete="name"></div>
    <div class="field"><label for="buyer_email">Email</label><input type="email" id="buyer_email" name="buyer_email" required autocomplete="email"></div>
    <div class="field"><label for="buyer_city">City</label><input type="text" id="buyer_city" name="buyer_city" required maxlength="80" autocomplete="address-level2"></div>
    <p class="tiny">Your details are used only to deliver the artwork. They are never shown on the artwork's public passport.</p>
    <button class="btn">Pay ${inr(pw.selling_price)} (simulated)</button>
  </form></div></div></div>`,
  }));
});

router.post('/checkout/:id', (req, res, next) => {
  try {
    const w = artworksSvc.get(req.params.id);
    if (!w || w.status !== 'LISTED') throw new HttpError(409, 'Sorry, this artwork is no longer available.');
    for (const f of ['buyer_name', 'buyer_email', 'buyer_city']) if (!String(req.body[f] || '').trim()) throw new HttpError(400, 'Please fill in all fields.');
    const sale = salesSvc.recordSale({ artwork_id: w.artwork_id, channel: 'Website', sale_price: w.selling_price, buyer_name: req.body.buyer_name, buyer_email: req.body.buyer_email, buyer_city: req.body.buyer_city }, null);
    res.redirect(`/orders/${sale.sale_id}?t=${orderToken(sale.sale_id)}`);
  } catch (e) { next(e); }
});

router.get('/orders/:saleId', (req, res, next) => {
  const s = salesSvc.getSale(req.params.saleId);
  const t = String(req.query.t || '');
  const expected = s ? orderToken(s.sale_id) : '';
  if (!s || t.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(expected))) return next(new HttpError(404, 'Order not found.'));
  const a = db.one('SELECT * FROM artisans WHERE artisan_id = ?', s.artisan_id);
  const name = isArtisanPublic(a) ? a.name : 'the artisan';
  res.send(publicPage({
    title: 'Thank you',
    body: `<div class="wrap"><div class="lookup" style="max-width:640px"><p class="kicker">Order ${h(s.sale_id)}</p><h1 style="font-family:var(--serif);font-weight:400;font-size:2.4rem;margin:0">Thank you, ${h(s.buyer_name)}.</h1>
  <p class="muted">You now own <strong>${h(s.title)}</strong>, an original by ${h(name)}. Its purchase has been added to the artwork's provenance and credited to the artisan who made it.</p>
  <p><a class="btn" href="/verify/${h(s.artwork_id)}">View the artwork's passport</a></p></div></div>`,
  }));
});

// ── Content pages (copy to be finalised with the enterprise)
const content = (title, key, html) => (req, res) => res.send(publicPage({ title, active: key, body: `<section class="band"><div class="wrap"><div class="prose">${html}</div></div></section>` }));

router.get('/story', content('The Warli story', 'story', `<p class="kicker">The Warli story</p><h1 style="font-family:var(--serif);font-weight:400;font-size:2.8rem;margin:0">A world drawn in circles, triangles and lines</h1>
<p>The Warli are an Adivasi community living in the hills and coastal plains of the North Sahyadri range, in and around Palghar district of Maharashtra. Their painting tradition began on the walls of their homes: a base of mud and cow dung, painted in white made from rice paste, applied with a chewed bamboo stick.</p>
<p>The vocabulary is spare. A circle for the sun and moon, a triangle for mountains and trees, a square for a sacred enclosure. The human figure is two triangles balanced at the waist, always in motion: farming, fishing, carrying water, dancing.</p>
<h2>The tarpa dance</h2><p>The most recognised Warli image is the spiral of dancers around the tarpa player. The circle has no beginning and no end: life, season and community turning together.</p>
<h2>The chauk</h2><p>Traditionally painted for weddings, the chauk is a square enclosure that holds the image of the mother goddess Palaghata, surrounded by scenes of daily life.</p>
<h2>From walls to canvas</h2><p>Over the last decades Warli painting moved from walls onto paper, cloth and canvas, reaching buyers across India and the world. That success also brought mass-produced imitations. This platform exists so that buyers can tell the difference, and so that the income goes to the people who carry the tradition.</p>
<p class="tiny">Draft copy for the prototype; final text to be written with the artisan community.</p>`));

router.get('/authenticity', content('Authenticity & GI', 'authenticity', `<p class="kicker">Authenticity & GI</p><h1 style="font-family:var(--serif);font-weight:400;font-size:2.8rem;margin:0">How we know a painting is genuine</h1>
<p>Warli painting is protected as a Geographical Indication (GI) of Maharashtra. A GI recognises that a product's character comes from the place and community that makes it.</p>
<h2>What "verified" means here</h2>
<p>Every artwork sold through this platform goes through the same steps:</p>
<ol><li><strong>The artisan is registered</strong> with a permanent ID after a field visit and identity check.</li>
<li><strong>The artwork is registered</strong> against that ID, with photographs, dimensions and materials. The maker is chosen from the registry, never typed in.</li>
<li><strong>An independent verifier reviews it</strong> against fixed criteria: the artisan's identity, that it is hand-painted, the traditional idiom, declared materials, photographs and dimensions. The person who registered a work cannot verify it.</li>
<li><strong>Only then does it receive its digital passport and QR code</strong>, and only then can it be sold.</li></ol>
<h2>The QR tag</h2><p>Each physical artwork has its own QR code, not one per artist or per design. Scanning it opens the artwork's passport, which shows the maker, the verification and the provenance. The core details are digitally sealed at verification: if anyone changes them afterwards, the passport says so.</p>
<p><a class="btn" href="/verify">Verify an artwork</a></p>`));

router.get('/about', content('About the initiative', 'about', `<p class="kicker">About</p><h1 style="font-family:var(--serif);font-weight:400;font-size:2.8rem;margin:0">The Warli Artisan Traceability & Marketplace Platform</h1>
<p>This platform connects four things that are usually kept apart: who made an artwork, proof that it is genuine, where and for how much it was sold, and how much the artisan actually received.</p>
<p>Behind this website sit an artisan registry, an artwork registry, a verification workflow and a livelihood dashboard used by the enterprise to see which artisans are earning, which are not, and where support is needed.</p>
<h2>Fair income</h2><p>When an artwork is registered, the artisan's share is agreed and recorded. When it sells, online or at an exhibition, that share is credited to the artisan automatically. A discount reduces the organisation's margin, never the artisan's share.</p>
<h2>Privacy</h2><p>Artisans decide whether they have a public profile. Phone numbers, bank details, identity documents and income are never published. Buyers' details are never shown on an artwork's passport.</p>`));

module.exports = router;
