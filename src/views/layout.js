const { h } = require('../util');
const config = require('../config');
const { BRAND_MARK, flash } = require('./components');
const { ROLES } = require('../auth');

const BRAND = 'Warli Art';

function publicPage({ title, description, body, active = '' }) {
  const nav = [['/shop', 'Shop art', 'shop'], ['/artisans', 'Meet the artisans', 'artisans'], ['/story', 'The Warli story', 'story'], ['/authenticity', 'Authenticity & GI', 'authenticity'], ['/verify', 'Trace your artwork', 'verify'], ['/about', 'About', 'about']];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${h(title ? `${title} · ${BRAND}` : `${BRAND} — Authentic Warli art, traced to its maker`)}</title>
<meta name="description" content="${h(description || 'Authentic Warli artworks, each with a digital identity that traces it to the artisan who made it.')}">
<link rel="stylesheet" href="/static/styles.css"></head>
<body class="pub">
${config.demoMode ? '<div class="demo-ribbon">Prototype with fictional demo data · <a href="/ops">Operations portal</a> · <a href="/impact">Impact dashboard</a></div>' : ''}
<header class="site"><div class="wrap">
  <a class="brand" href="/">${BRAND_MARK}${BRAND}</a>
  <button class="nav-toggle" aria-expanded="false" aria-controls="mainnav" onclick="const n=document.getElementById('mainnav');n.classList.toggle('open');this.setAttribute('aria-expanded',n.classList.contains('open'))">Menu</button>
  <nav class="main" id="mainnav" aria-label="Main">${nav.map(([href, label, key]) => `<a href="${href}"${active === key ? ' class="on" aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
</div></header>
<main id="main">${body}</main>
<footer class="site"><div class="wrap">
  <div><a class="brand" href="/" style="color:#f3ead8">${BRAND_MARK}${BRAND}</a><p>Every artwork on this site is registered to the artisan who made it, verified, and given its own digital identity and QR code. Scan the tag on any piece to see where it came from.</p></div>
  <div><h4>Explore</h4><a href="/shop">Shop art</a><a href="/artisans">Artisans</a><a href="/story">The Warli story</a></div>
  <div><h4>Trust</h4><a href="/verify">Verify an artwork</a><a href="/authenticity">Authenticity & GI</a><a href="/about">About the initiative</a></div>
</div></footer>
</body></html>`;
}

function opsPage({ title, body, user, active = '', counts = {}, msg, crumbs }) {
  const can = (...roles) => user && (user.role === 'admin' || roles.includes(user.role));
  const link = (href, label, key, count) => `<a href="${href}"${active === key ? ' class="on" aria-current="page"' : ''}><span>${label}</span>${count ? `<span class="count">${count}</span>` : ''}</a>`;
  const nav = [
    '<h5>Operations</h5>',
    link('/ops', 'Overview', 'home'),
    link('/ops/artisans', 'Artisan registry', 'artisans'),
    link('/ops/artworks', 'Artwork registry', 'artworks'),
    can('verifier', 'coordinator') ? link('/ops/verification', 'Verification queue', 'verification', counts.pending) : '',
    link('/ops/sales', 'Sales', 'sales'),
    can('finance', 'coordinator') ? link('/ops/payouts', 'Artisan payouts', 'payouts', counts.payoutsDue) : '',
    can('management', 'finance', 'coordinator') ? '<h5>Impact</h5>' + link('/impact', 'Livelihood & impact', 'impact') + link('/impact/artisans', 'Artisan income', 'impact-artisans') : '',
    can() ? '<h5>Governance</h5>' + link('/ops/audit', 'Audit log', 'audit') : '',
    '<h5>Public</h5><a href="/" target="_blank" rel="noopener">View public site ↗</a>',
  ].join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${h(title)} · ${BRAND} Operations</title><link rel="stylesheet" href="/static/styles.css"></head>
<body class="ops"><div class="shell">
<aside class="side no-print"><a class="brand" href="/ops">${BRAND_MARK}Operations</a><nav aria-label="Operations">${nav}</nav>
${user ? `<div class="who">${h(user.name)}<br><span class="tiny">${h(ROLES[user.role])}</span><form method="post" action="/ops/logout"><button type="submit">Sign out</button></form></div>` : ''}</aside>
<main>${crumbs ? `<div class="crumbs">${crumbs}</div>` : ''}${flash(msg)}${body}</main></div></body></html>`;
}

function bare({ title, body }) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(title)}</title><link rel="stylesheet" href="/static/styles.css"></head><body class="ops">${body}</body></html>`;
}

module.exports = { publicPage, opsPage, bare, BRAND };
