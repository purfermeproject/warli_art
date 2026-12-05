const { h, inr } = require('../util');
const { STATUSES } = require('../lifecycle');

const icon = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
};

const BRAND_MARK = '<svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#8c3b26"/><g fill="#f3ead8" stroke="#f3ead8" stroke-linecap="round"><circle cx="20" cy="10" r="3"/><path d="M14 14h12l-6 7zM20 21l-6 7h12z"/><path d="M14.5 14.5 9 20M25.5 14.5 31 20M17 28l-3 5M23 28l3 5" stroke-width="1.6"/></g></svg>';

function badge(status, text) {
  const s = STATUSES[status];
  const tone = s?.tone || { VERIFIED: 'good', PENDING: 'warning', REJECTED: 'critical', ACTIVE: 'good', INACTIVE: 'neutral', EXITED: 'neutral', DUE: 'warning', PARTIAL: 'warning', PAID: 'good', CANCELLED: 'neutral', COMPLETED: 'good', RETURNED: 'warning' }[status] || 'neutral';
  return `<span class="badge ${tone}">${h(text || s?.label || status.charAt(0) + status.slice(1).toLowerCase())}</span>`;
}

const kpi = (value, label, sub) => `<div class="kpi"><div class="v">${value}</div><div class="l">${h(label)}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div>`;

const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;

// Horizontal bars (HTML) — single series, labels on the left, value on the right.
function hbars(rows, { value, label, display = (r) => value(r), href, sub } = {}) {
  const max = Math.max(1, ...rows.map(value));
  return `<div class="hbars">${rows.map((r) => {
    const tag = href ? 'a' : 'div';
    return `<${tag} class="hbar"${href ? ` href="${h(href(r))}"` : ''} title="${h(label(r))}: ${h(display(r))}">
      <span>${h(label(r))}${sub ? ` <span class="tiny">${h(sub(r))}</span>` : ''}</span>
      <span class="track"><span class="fill" style="width:${((value(r) / max) * 100).toFixed(1)}%;display:block"></span></span>
      <span class="n">${display(r)}</span></${tag}>`;
  }).join('')}</div>`;
}

// Vertical column chart (SVG) — one series, native tooltips on each column, plus a data table.
function columns(rows, { value, label, display = (v) => inr(v), height = 230, title = 'Chart', caption } = {}) {
  const W = 560; const H = height; const pad = { t: 24, r: 6, b: 26, l: 6 };
  const max = Math.max(1, ...rows.map(value));
  const n = rows.length; const slot = (W - pad.l - pad.r) / n; const bw = Math.min(42, slot * 0.62);
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const ticks = [0.5, 1].map((t) => t * max);
  let out = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${h(title)}"><g class="grid">${ticks.map((t) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/>`).join('')}</g>`;
  const maxIdx = rows.reduce((best, r, i) => (value(r) > value(rows[best]) ? i : best), 0);
  rows.forEach((r, i) => {
    const v = value(r); const x = pad.l + slot * i + (slot - bw) / 2; const top = y(v); const hgt = Math.max(0, H - pad.b - top);
    const path = hgt > 0 ? `M${x} ${H - pad.b}V${top + Math.min(4, hgt)}q0 -4 4 -4h${bw - 8}q4 0 4 4V${H - pad.b}Z` : '';
    out += `<g><title>${h(label(r))}: ${h(display(v))}</title><rect class="hit" x="${pad.l + slot * i}" y="${pad.t}" width="${slot}" height="${H - pad.t - pad.b}" fill="transparent"/>${path ? `<path class="bar" d="${path}"/>` : ''}`;
    if (i === maxIdx || i === n - 1) out += `<text class="val" x="${x + bw / 2}" y="${top - 6}" text-anchor="middle">${h(display(v))}</text>`;
    out += `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${h(label(r))}</text></g>`;
  });
  out += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${H - pad.b}" y2="${H - pad.b}" stroke="#cfc3b2"/></svg>`;
  const table = `<details class="table-view"><summary>Show as table</summary><table class="data"><thead><tr><th>${h(caption || 'Period')}</th><th class="num">Value</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${h(label(r))}</td><td class="num">${h(display(value(r)))}</td></tr>`).join('')}</tbody></table></details>`;
  return out + table;
}

function flash(msg) {
  if (!msg) return '';
  const [kind, ...rest] = msg.split(':');
  return `<div class="alert ${['ok', 'error', 'warn'].includes(kind) ? kind : 'ok'}" role="status">${h(rest.join(':') || msg)}</div>`;
}

function select(name, options, current, { blank, attrs = '' } = {}) {
  return `<select name="${h(name)}" id="${h(name)}" ${attrs}>${blank !== undefined ? `<option value="">${h(blank)}</option>` : ''}${options.map((o) => {
    const [v, l] = Array.isArray(o) ? o : [o, o];
    return `<option value="${h(v)}"${String(v) === String(current ?? '') ? ' selected' : ''}>${h(l)}</option>`;
  }).join('')}</select>`;
}

module.exports = { icon, BRAND_MARK, badge, kpi, pct, hbars, columns, flash, select };
