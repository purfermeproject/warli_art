// Procedural Warli-style illustrations used as stand-ins for artwork photographs in the
// prototype. In production these are replaced by the real photographs captured at registration.
const crypto = require('node:crypto');

const GROUNDS = ['#8c3b26', '#7a3420', '#6b3f2a', '#5a2e1f', '#9a4a2c', '#2c2a33', '#3a2a22'];
const PAINT = '#f3ead8';

function seeded(str) {
  let seed = crypto.createHash('sha1').update(str).digest().readUInt32BE(0);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f = (n) => Math.round(n * 10) / 10;

// The Warli human: two triangles meeting at the waist, a round head, stick limbs.
function figure(x, y, s, { arms = 'down', legs = 'stand', pot = false, rot = 0 } = {}) {
  const sw = f(Math.max(0.8, s * 0.045));
  const hx = (dx) => f(x + dx * s);
  const hy = (dy) => f(y + dy * s);
  const arm = {
    down: [[-0.17, 0.2, -0.32, 0.5], [0.17, 0.2, 0.32, 0.5]],
    up: [[-0.17, 0.2, -0.38, -0.05], [0.17, 0.2, 0.38, -0.05]],
    link: [[-0.17, 0.2, -0.48, 0.34], [0.17, 0.2, 0.48, 0.34]],
    hip: [[-0.17, 0.2, -0.32, 0.36], [0.17, 0.2, 0.32, 0.36]],
    work: [[-0.17, 0.2, -0.3, 0.62], [0.17, 0.2, 0.05, 0.66]],
  }[arms];
  const leg = {
    stand: [[-0.1, 0.78, -0.22, 1.1], [0.1, 0.78, 0.22, 1.1]],
    dance: [[-0.1, 0.78, -0.3, 1.0], [0.1, 0.78, 0.18, 1.12]],
    walk: [[-0.1, 0.78, -0.28, 1.1], [0.1, 0.78, 0.14, 1.1]],
  }[legs];
  let out = `<g transform="rotate(${f(rot)} ${f(x)} ${f(y + 0.5 * s)})">`;
  out += `<circle cx="${hx(0)}" cy="${hy(0)}" r="${f(s * 0.12)}"/>`;
  out += `<path d="M${hx(-0.2)} ${hy(0.16)}L${hx(0.2)} ${hy(0.16)}L${hx(0)} ${hy(0.47)}ZM${hx(0)} ${hy(0.47)}L${hx(-0.2)} ${hy(0.78)}L${hx(0.2)} ${hy(0.78)}Z"/>`;
  out += [...arm, ...leg].map(([a, b, c, d]) => `<line x1="${hx(a)}" y1="${hy(b)}" x2="${hx(c)}" y2="${hy(d)}" stroke-width="${sw}"/>`).join('');
  if (pot) out += `<circle cx="${hx(0)}" cy="${hy(-0.26)}" r="${f(s * 0.11)}"/>`;
  return out + '</g>';
}

function tree(x, y, s, rnd) {
  const sw = f(s * 0.03);
  let out = `<line x1="${f(x)}" y1="${f(y)}" x2="${f(x)}" y2="${f(y - s)}" stroke-width="${f(s * 0.05)}"/>`;
  const n = 5 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const by = y - s * (0.3 + (0.7 * i) / n);
    const len = s * (0.45 - (0.3 * i) / n);
    for (const dir of [-1, 1]) {
      const ex = x + dir * len;
      const ey = by - len * 0.5;
      out += `<line x1="${f(x)}" y1="${f(by)}" x2="${f(ex)}" y2="${f(ey)}" stroke-width="${sw}"/>`;
      for (let k = 1; k <= 3; k++) out += `<ellipse cx="${f(x + dir * len * k / 3.3)}" cy="${f(by - len * 0.5 * k / 3.3 - s * 0.035)}" rx="${f(s * 0.022)}" ry="${f(s * 0.045)}"/>`;
    }
  }
  return out;
}

function hut(x, y, s) {
  return `<path d="M${f(x - s * 0.55)} ${f(y - s * 0.55)}L${f(x)} ${f(y - s)}L${f(x + s * 0.55)} ${f(y - s * 0.55)}Z"/>` +
    `<rect x="${f(x - s * 0.42)}" y="${f(y - s * 0.55)}" width="${f(s * 0.84)}" height="${f(s * 0.55)}" fill="none" stroke-width="${f(s * 0.04)}"/>` +
    `<rect x="${f(x - s * 0.1)}" y="${f(y - s * 0.35)}" width="${f(s * 0.2)}" height="${f(s * 0.35)}"/>`;
}

function sun(x, y, r) {
  let out = `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/>`;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    out += `<line x1="${f(x + Math.cos(a) * r * 1.25)}" y1="${f(y + Math.sin(a) * r * 1.25)}" x2="${f(x + Math.cos(a) * r * 1.7)}" y2="${f(y + Math.sin(a) * r * 1.7)}" stroke-width="${f(r * 0.12)}"/>`;
  }
  return out;
}
const moon = (x, y, r, bg) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/><circle cx="${f(x + r * 0.45)}" cy="${f(y - r * 0.2)}" r="${f(r * 0.9)}" fill="${bg}"/>`;

function animal(x, y, s, kind = 'deer') {
  const sw = f(s * 0.05);
  let out = `<path d="M${f(x - s * 0.5)} ${f(y - s * 0.6)}L${f(x + s * 0.5)} ${f(y - s * 0.6)}L${f(x)} ${f(y - s * 0.35)}Z"/>`;
  out += `<path d="M${f(x)} ${f(y - s * 0.35)}L${f(x - s * 0.45)} ${f(y - s * 0.15)}L${f(x + s * 0.45)} ${f(y - s * 0.15)}Z" opacity="0.001"/>`;
  for (const dx of [-0.4, -0.25, 0.25, 0.4]) out += `<line x1="${f(x + dx * s)}" y1="${f(y - s * 0.6)}" x2="${f(x + dx * s)}" y2="${f(y)}" stroke-width="${sw}"/>`;
  out += `<line x1="${f(x + s * 0.5)}" y1="${f(y - s * 0.6)}" x2="${f(x + s * 0.68)}" y2="${f(y - s * 0.9)}" stroke-width="${sw}"/><circle cx="${f(x + s * 0.72)}" cy="${f(y - s * 0.95)}" r="${f(s * 0.09)}"/>`;
  if (kind === 'deer') out += `<path d="M${f(x + s * 0.72)} ${f(y - s * 1.02)}l${f(-s * 0.08)} ${f(-s * 0.22)}m${f(s * 0.08)} ${f(s * 0.22)}l${f(s * 0.12)} ${f(-s * 0.2)}" fill="none" stroke-width="${sw}"/>`;
  else out += `<path d="M${f(x + s * 0.65)} ${f(y - s * 1.0)}q${f(-s * 0.1)} ${f(-s * 0.15)} ${f(s * 0.05)} ${f(-s * 0.2)}m${f(s * 0.12)} ${f(s * 0.2)}q${f(s * 0.1)} ${f(-s * 0.15)} ${f(-s * 0.05)} ${f(-s * 0.2)}" fill="none" stroke-width="${sw}"/>`;
  out += `<line x1="${f(x - s * 0.5)}" y1="${f(y - s * 0.6)}" x2="${f(x - s * 0.65)}" y2="${f(y - s * 0.45)}" stroke-width="${sw}"/>`;
  return out;
}

function bird(x, y, s) {
  return `<path d="M${f(x - s * 0.4)} ${f(y)}L${f(x + s * 0.3)} ${f(y - s * 0.15)}L${f(x + s * 0.3)} ${f(y + s * 0.15)}Z"/><circle cx="${f(x + s * 0.42)}" cy="${f(y - s * 0.12)}" r="${f(s * 0.1)}"/><path d="M${f(x - s * 0.4)} ${f(y)}l${f(-s * 0.2)} ${f(-s * 0.15)}m${f(s * 0.2)} ${f(s * 0.15)}l${f(-s * 0.2)} ${f(s * 0.12)}" fill="none" stroke-width="${f(s * 0.06)}"/>`;
}
const fish = (x, y, s) => `<path d="M${f(x - s * 0.5)} ${f(y)}Q${f(x)} ${f(y - s * 0.32)} ${f(x + s * 0.5)} ${f(y)}Q${f(x)} ${f(y + s * 0.32)} ${f(x - s * 0.5)} ${f(y)}ZM${f(x - s * 0.5)} ${f(y)}l${f(-s * 0.22)} ${f(-s * 0.18)}v${f(s * 0.36)}Z"/>`;

function border(W, H, m, rnd) {
  let out = `<rect x="${f(m)}" y="${f(m)}" width="${f(W - 2 * m)}" height="${f(H - 2 * m)}" fill="none" stroke-width="1.4"/>`;
  const step = 9;
  if (rnd() < 0.5) {
    for (let x = m + 5; x < W - m - 2; x += step) out += `<circle cx="${f(x)}" cy="${f(m + 5)}" r="1.4"/><circle cx="${f(x)}" cy="${f(H - m - 5)}" r="1.4"/>`;
    for (let y = m + 5 + step; y < H - m - 5; y += step) out += `<circle cx="${f(m + 5)}" cy="${f(y)}" r="1.4"/><circle cx="${f(W - m - 5)}" cy="${f(y)}" r="1.4"/>`;
  } else {
    let d = '';
    for (let x = m; x < W - m - step / 2; x += step) d += `M${f(x)} ${f(m + 9)}L${f(x + step / 2)} ${f(m + 3)}L${f(x + step)} ${f(m + 9)}M${f(x)} ${f(H - m - 9)}L${f(x + step / 2)} ${f(H - m - 3)}L${f(x + step)} ${f(H - m - 9)}`;
    out += `<path d="${d}" fill="none" stroke-width="1.2"/>`;
  }
  return out;
}

const COMPOSE = {
  'Tarpa Dance'(W, H, rnd) {
    const cx = W / 2; const cy = H / 2;
    const R0 = Math.min(W, H) * 0.42;
    let out = '';
    for (const [ring, size] of [[1, 0.13], [0.68, 0.11]]) {
      const R = R0 * ring;
      const n = Math.round((2 * Math.PI * R) / (Math.min(W, H) * size * 0.85));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI;
        const x = cx + Math.sin(a) * R; const y = cy - Math.cos(a) * R;
        const s = Math.min(W, H) * size;
        out += figure(x, y - s * 0.5, s, { arms: 'link', legs: 'dance', rot: (a * 180) / Math.PI });
      }
    }
    const s = Math.min(W, H) * 0.16;
    out += figure(cx, cy - s * 0.55, s, { arms: 'up', legs: 'dance' });
    out += `<path d="M${f(cx + s * 0.38)} ${f(cy - s * 0.6)}q${f(s * 0.5)} ${f(-s * 0.3)} ${f(s * 0.7)} ${f(-s * 0.05)}" fill="none" stroke-width="${f(s * 0.07)}"/><circle cx="${f(cx + s * 1.1)}" cy="${f(cy - s * 0.65)}" r="${f(s * 0.14)}"/>`;
    if (rnd() < 0.7) out += sun(W * 0.12, H * 0.1, Math.min(W, H) * 0.035);
    return out;
  },
  Harvest(W, H, rnd) {
    let out = sun(W * (0.15 + rnd() * 0.7), H * 0.13, Math.min(W, H) * 0.05);
    const rows = H > W ? 3 : 2;
    for (let r = 0; r < rows; r++) {
      const y = H * (0.15 + ((r + 1) * 0.77) / rows);
      out += `<line x1="${f(W * 0.08)}" y1="${f(y + 2)}" x2="${f(W * 0.92)}" y2="${f(y + 2)}" stroke-width="1"/>`;
      const s = H * 0.11;
      const n = Math.floor(W / (s * 0.9));
      for (let i = 0; i < n; i++) {
        const x = W * 0.1 + ((W * 0.8) * (i + 0.5)) / n;
        if ((i + r) % 3 === 2) {
          for (let k = -3; k <= 3; k++) out += `<line x1="${f(x)}" y1="${f(y)}" x2="${f(x + k * s * 0.06)}" y2="${f(y - s * 0.9)}" stroke-width="${f(s * 0.03)}"/>`;
        } else out += figure(x, y - s * 1.1, s, { arms: (i + r) % 2 ? 'work' : 'hip', legs: 'walk' });
      }
    }
    return out;
  },
  'Village Life'(W, H, rnd) {
    let out = '';
    const base = H * 0.5;
    const n = W > H ? 4 : 3;
    for (let i = 0; i < n; i++) out += hut(W * (0.15 + (0.7 * i) / (n - 1)), base, Math.min(W, H) * 0.2);
    out += tree(W * 0.08, base, H * 0.2, rnd) + tree(W * 0.92, base, H * 0.2, rnd);
    const s = H * 0.12;
    const m = Math.floor(W / (s * 0.9));
    for (let i = 0; i < m; i++) out += figure(W * 0.1 + (W * 0.8 * (i + 0.5)) / m, H * 0.6, s, { arms: i % 2 ? 'hip' : 'down', legs: 'walk', pot: i % 2 === 1 });
    for (let i = 0; i < 3; i++) out += animal(W * (0.25 + i * 0.25), H * 0.92, H * 0.09, i === 1 ? 'cow' : 'deer');
    out += moon(W * 0.85, H * 0.12, Math.min(W, H) * 0.045, 'var(--g)');
    return out;
  },
  'Forest & Wildlife'(W, H, rnd) {
    let out = tree(W / 2, H * 0.9, H * 0.72, rnd);
    out += tree(W * 0.14, H * 0.9, H * 0.27, rnd) + tree(W * 0.86, H * 0.9, H * 0.27, rnd);
    for (let i = 0; i < 6; i++) out += bird(W * (0.2 + rnd() * 0.6), H * (0.12 + rnd() * 0.35), Math.min(W, H) * 0.05);
    out += animal(W * 0.3, H * 0.92, H * 0.1, 'deer') + animal(W * 0.68, H * 0.92, H * 0.1, 'deer');
    out += figure(W * 0.12, H * 0.48, H * 0.11, { arms: 'up' }) + figure(W * 0.88, H * 0.48, H * 0.11, { arms: 'up' });
    return out;
  },
  'Wedding Chauk'(W, H, rnd) {
    const m = Math.min(W, H) * 0.2;
    let out = `<rect x="${f(m)}" y="${f(m)}" width="${f(W - 2 * m)}" height="${f(H - 2 * m)}" fill="none" stroke-width="2.4"/><rect x="${f(m + 6)}" y="${f(m + 6)}" width="${f(W - 2 * m - 12)}" height="${f(H - 2 * m - 12)}" fill="none" stroke-width="1"/>`;
    const s = Math.min(W, H) * 0.32;
    out += figure(W / 2, H / 2 - s * 0.55, s, { arms: 'up' });
    out += `<path d="M${f(W / 2 - s * 0.6)} ${f(H / 2 + s * 0.6)}L${f(W / 2)} ${f(H / 2 - s * 0.1)}L${f(W / 2 + s * 0.6)} ${f(H / 2 + s * 0.6)}" fill="none" stroke-width="1.4"/>`;
    for (let i = 0; i < 4; i++) out += tree(m + 14 + (i % 2) * (W - 2 * m - 28), m + 14 + Math.floor(i / 2) * (H - 2 * m - 28) + (i < 2 ? 36 : 0), 34, rnd);
    const fs = Math.min(W, H) * 0.08;
    for (let i = 0; i < 7; i++) out += figure(W * (0.12 + i * 0.127), H - m * 0.85, fs, { arms: 'link', legs: 'dance' });
    for (let i = 0; i < 7; i++) out += figure(W * (0.12 + i * 0.127), m * 0.25, fs, { arms: 'link', legs: 'dance' });
    return out;
  },
  'River & Fishing'(W, H, rnd) {
    let out = sun(W * 0.82, H * 0.12, Math.min(W, H) * 0.04);
    for (let r = 0; r < 6; r++) {
      const y = H * (0.5 + r * 0.08);
      let d = `M${f(W * 0.06)} ${f(y)}`;
      for (let x = W * 0.06; x < W * 0.94; x += 14) d += `q7 -5 14 0`;
      out += `<path d="${d}" fill="none" stroke-width="1"/>`;
    }
    for (let i = 0; i < 7; i++) out += fish(W * (0.12 + rnd() * 0.76), H * (0.54 + rnd() * 0.36), Math.min(W, H) * 0.07);
    out += `<path d="M${f(W * 0.3)} ${f(H * 0.46)}Q${f(W * 0.45)} ${f(H * 0.52)} ${f(W * 0.6)} ${f(H * 0.46)}Z"/>`;
    out += figure(W * 0.4, H * 0.31, H * 0.12, { arms: 'up' }) + figure(W * 0.52, H * 0.31, H * 0.12, { arms: 'link' });
    out += tree(W * 0.1, H * 0.46, H * 0.28, rnd) + hut(W * 0.84, H * 0.46, H * 0.14);
    return out;
  },
  'Sun & Moon'(W, H, rnd) {
    let out = sun(W * 0.3, H * 0.2, Math.min(W, H) * 0.09) + moon(W * 0.72, H * 0.2, Math.min(W, H) * 0.08, 'var(--g)');
    for (let i = 0; i < 24; i++) out += `<circle cx="${f(W * (0.08 + rnd() * 0.84))}" cy="${f(H * (0.05 + rnd() * 0.35))}" r="1"/>`;
    for (let i = 0; i < 4; i++) out += `<path d="M${f(W * (0.05 + i * 0.24))} ${f(H * 0.62)}L${f(W * (0.17 + i * 0.24))} ${f(H * 0.45)}L${f(W * (0.29 + i * 0.24))} ${f(H * 0.62)}Z"/>`;
    const s = H * 0.13;
    const n = Math.floor(W / (s * 0.7));
    for (let i = 0; i < n; i++) out += figure(W * 0.08 + (W * 0.84 * (i + 0.5)) / n, H * 0.68, s, { arms: 'link', legs: 'dance' });
    return out;
  },
};

// Returns a self-contained <svg> for an artwork record.
function artworkSvg(w, { cls = '', title } = {}) {
  const rnd = seeded(w.artwork_id || w.title || 'x');
  const max = Math.max(w.width_in || 3, w.height_in || 4);
  const W = Math.round((300 * (w.width_in || 3)) / max);
  const H = Math.round((300 * (w.height_in || 4)) / max);
  const g = GROUNDS[Math.floor(rnd() * GROUNDS.length)];
  const theme = COMPOSE[w.theme] ? w.theme : Object.keys(COMPOSE)[Math.floor(rnd() * 7)];
  const body = COMPOSE[theme](W, H, rnd);
  const label = title || `${w.title || 'Warli artwork'} — illustrative image`;
  return `<svg class="${cls}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label.replace(/"/g, '&quot;')}" style="--g:${g}" xmlns="http://www.w3.org/2000/svg">` +
    `<rect width="${W}" height="${H}" fill="${g}"/><g fill="${PAINT}" stroke="${PAINT}" stroke-linecap="round" stroke-linejoin="round">${border(W, H, 6, rnd)}${body}</g></svg>`;
}

// Placeholder portrait (until real photographs are added to the registry).
function portraitSvg(artisan, { cls = '' } = {}) {
  const rnd = seeded(artisan.artisan_id || artisan.name);
  const g = GROUNDS[Math.floor(rnd() * GROUNDS.length)];
  const initials = (artisan.name || '?').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return `<svg class="${cls}" viewBox="0 0 200 240" role="img" aria-label="Portrait placeholder for ${String(artisan.name).replace(/"/g, '&quot;')}" xmlns="http://www.w3.org/2000/svg">` +
    `<rect width="200" height="240" fill="${g}"/><g fill="${PAINT}" stroke="${PAINT}" stroke-linecap="round">${border(200, 240, 6, rnd)}${sun(100, 62, 16)}${figure(100, 112, 80, { arms: 'up', legs: 'dance' })}</g>` +
    `<text x="100" y="222" text-anchor="middle" font-family="Georgia, serif" font-size="20" letter-spacing="4" fill="${PAINT}">${initials}</text></svg>`;
}

module.exports = { artworkSvg, portraitSvg };
