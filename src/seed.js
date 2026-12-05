// Demo data generator. ALL PEOPLE AND RECORDS ARE FICTIONAL.
// Simulates ~2 years of activity relative to today, by calling the same services the
// application uses, so every sale, payout and provenance event is internally consistent.
// Usage: node src/seed.js [--reset]
const fs = require('node:fs');
const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const artisans = require('./services/artisans');
const artworks = require('./services/artworks');
const sales = require('./services/sales');
const { today, addDays } = require('./util');

// Deterministic PRNG (mulberry32) so the demo is reproducible.
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const R = rng(20261205);
const pick = (arr) => arr[Math.floor(R() * arr.length)];
const between = (a, b) => a + R() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const chance = (p) => R() < p;
const weighted = (pairs) => { let x = R() * pairs.reduce((t, [, w]) => t + w, 0); for (const [v, w] of pairs) { if ((x -= w) <= 0) return v; } return pairs[0][0]; };
const at = (date, hour = 10) => `${date}T${String(Math.min(23, Math.max(0, Math.floor(hour)))).padStart(2, '0')}:${String(int(0, 59)).padStart(2, '0')}:00.000Z`;
const round = (n, step) => Math.round(n / step) * step;

const FEMALE = ['Savitri', 'Sunita', 'Meena', 'Lata', 'Kamla', 'Jaya', 'Sita', 'Radha', 'Vanita', 'Manisha', 'Sangita', 'Pushpa', 'Shalini', 'Kavita', 'Rekha', 'Anita', 'Suman', 'Yamuna', 'Gita', 'Chandrakala', 'Hirabai', 'Janki', 'Sarita', 'Pramila', 'Asha', 'Nirmala', 'Bhagi', 'Tara'];
const MALE = ['Ramesh', 'Sunil', 'Prakash', 'Mahadu', 'Kashinath', 'Rajesh', 'Ganpat', 'Dilip', 'Santosh', 'Vijay', 'Navsu', 'Laxman', 'Somnath', 'Dattu', 'Kisan', 'Haresh', 'Anil', 'Tukaram', 'Vitthal', 'Balu'];
const SURNAMES = ['Vartha', 'Tumbada', 'Dhadve', 'Bhoye', 'Dhodi', 'Wangad', 'Bhujad', 'Ravte', 'Kadu', 'Thakare', 'Jadhav', 'Gavit', 'Dumada', 'Karbat', 'Valvi', 'Pardhi', 'Bhusara', 'Kharpade', 'Rinjad', 'Mahala'];
// Demo village names per taluka — replace with registry data.
const VILLAGES = {
  Dahanu: ['Ganjad', 'Kasa', 'Vangaon', 'Saravali', 'Chinchani', 'Gholvad'],
  Talasari: ['Udhwa', 'Zari', 'Kochai', 'Talasari'],
  Jawhar: ['Jawhar', 'Jamsar', 'Dehere', 'Vavar'],
  Vikramgad: ['Vikramgad', 'Ozar', 'Talwade'],
  Mokhada: ['Mokhada', 'Khodala', 'Suryamal'],
  Palghar: ['Manor', 'Saphale', 'Boisar'],
};
const TALUKA_COUNTS = { Dahanu: 22, Jawhar: 16, Talasari: 14, Vikramgad: 12, Mokhada: 10, Palghar: 10 };
// Market access in the simulation (Mokhada deliberately weak, to show an intervention signal).
const MARKET = { Dahanu: 1.0, Jawhar: 0.9, Talasari: 0.8, Palghar: 0.75, Vikramgad: 0.5, Mokhada: 0.15 };
const SHGS = ['Kansari Mahila Bachat Gat', 'Tarpa Kala Mandal', 'Sahyadri Artisan SHG', 'Gaondevi Self Help Group', 'Jai Jagdamba Bachat Gat', null];

const TITLES = {
  'Tarpa Dance': ['Tarpa Dance Circle', 'Night of the Tarpa', 'Festival Circle', 'Dancers Around the Tarpa Player'],
  Harvest: ['Harvest Festival', 'Rice Transplanting', 'Threshing Day', 'Monsoon Sowing'],
  'Village Life': ['Village Morning', 'Water Carriers at the Well', 'Market Day', 'Hut and Hearth'],
  'Forest & Wildlife': ['Forest Song', 'Peacock Grove', 'Tree of Life', 'Deer in the Forest'],
  'Wedding Chauk': ['Lagna Chauk', 'Palaghata Blessing', 'Wedding Procession'],
  'River & Fishing': ['Fishermen at Dawn', 'River Crossing', 'Net Casting'],
  'Sun & Moon': ['Sun and Moon', 'Night Sky over the Village', 'Wheel of Seasons'],
};
const STORIES = {
  'Tarpa Dance': 'The tarpa, a long wind instrument made from a dried gourd, leads the dancers in a spiralling circle. Linked arms show a community that moves as one.',
  Harvest: 'Painted after the paddy harvest, when families gather the crop together and give thanks for the rains.',
  'Village Life': 'Everyday life in the hamlet: carrying water, tending animals and returning home at dusk.',
  'Forest & Wildlife': 'The forest provides food, medicine and shelter. Birds and animals share the canvas with the people who depend on them.',
  'Wedding Chauk': 'The chauk is painted on the walls of the home for a wedding, invoking blessings for the couple and the household.',
  'River & Fishing': 'Fishing in the river and creeks after the monsoon, a season of plenty for the village.',
  'Sun & Moon': 'The sun and moon watch over the rhythm of planting, harvest and celebration.',
};
const SIZES = [
  { w: 8, h: 10, cat: 'Small Original', base: 1600 }, { w: 10, h: 12, cat: 'Small Original', base: 2200 }, { w: 12, h: 16, cat: 'Small Original', base: 3200 },
  { w: 18, h: 24, cat: 'Original Warli Painting', base: 5500 }, { w: 20, h: 30, cat: 'Original Warli Painting', base: 7500 },
  { w: 24, h: 36, cat: 'Large Original', base: 11000 }, { w: 30, h: 40, cat: 'Large Original', base: 15000 }, { w: 36, h: 48, cat: 'Large Original', base: 21000 },
];

function seed({ reset = false } = {}) {
  if (reset && config.dbFile !== ':memory:') {
    db.close();
    for (const f of [config.dbFile, config.dbFile + '-wal', config.dbFile + '-shm']) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
  db.open();
  if (db.one('SELECT COUNT(*) AS n FROM users').n > 0) {
    console.log('Database already has data. Use --reset to rebuild the demo.');
    return;
  }

  const users = {};
  for (const u of [
    { username: 'admin', name: 'Platform Administrator', role: 'admin' },
    { username: 'coordinator', name: 'Priya Kulkarni', role: 'coordinator' },
    { username: 'coordinator2', name: 'Mahesh Patil', role: 'coordinator' },
    { username: 'verifier', name: 'Dr. Anjali Deshmukh', role: 'verifier' },
    { username: 'verifier2', name: 'Vinod Sawant', role: 'verifier' },
    { username: 'finance', name: 'Kiran Joshi', role: 'finance' },
    { username: 'management', name: 'Programme Director', role: 'management' },
  ]) {
    auth.createUser({ ...u, password: 'warli-demo' });
    users[u.username] = { ...db.one('SELECT id, username, name, role FROM users WHERE username = ?', u.username) };
  }
  const coordinators = [users.coordinator, users.coordinator2];
  const verifiers = [users.verifier, users.verifier2];

  const END = today();
  const START = addDays(END, -700);
  const queue = [];
  let seq = 0;
  const q = (time, fn) => queue.push({ time, seq: seq++, fn });

  // ── Plan artisans
  const plans = [];
  for (const [taluka, n] of Object.entries(TALUKA_COUNTS)) {
    for (let i = 0; i < n; i++) {
      const female = chance(0.64);
      plans.push({
        name: `${pick(female ? FEMALE : MALE)} ${pick(SURNAMES)}`, gender: female ? 'Female' : 'Male', taluka, village: pick(VILLAGES[taluka]),
        years: int(2, 35), skill: between(0.25, 1), market: MARKET[taluka],
        onboard: addDays(START, Math.floor(Math.pow(R(), 0.8) * 640)),
      });
    }
  }
  // A few very recent onboardings, still awaiting identity verification.
  for (const p of plans.slice(-3)) p.onboard = addDays(END, -int(1, 4));
  plans.sort((a, b) => a.onboard.localeCompare(b.onboard));
  // Featured artisans from the concept note (fictional demo records).
  Object.assign(plans[33], { name: 'Savitri Vartha', gender: 'Female', taluka: 'Dahanu', village: 'Ganjad', years: 18, skill: 0.95, market: 1, featured: true, slump: false });
  Object.assign(plans[12], { name: 'Ramesh Tumbada', gender: 'Male', taluka: 'Jawhar', village: 'Jawhar', years: 25, skill: 0.9, market: 0.9 });
  Object.assign(plans[20], { name: 'Meena Dhadve', gender: 'Female', taluka: 'Talasari', village: 'Talasari', years: 12, skill: 0.8, market: 0.8 });
  const seenNames = new Set();
  for (const p of plans) {
    while (seenNames.has(p.name)) p.name = `${pick(p.gender === 'Female' ? FEMALE : MALE)} ${pick(SURNAMES)}`;
    seenNames.add(p.name);
    p.noArt = !p.featured && chance(0.08);
    p.inactive = !p.featured && chance(0.05);
    if (p.slump === undefined) p.slump = chance(0.15); // production drops in the last 4 months
  }

  for (const p of plans) {
    const coord = pick(coordinators);
    q(at(p.onboard, 9), (time) => {
      p.id = artisans.create({
        name: p.name, village: p.village, taluka: p.taluka, gender: p.gender, birth_year: String(int(1958, 2000)), years_practicing: String(p.years),
        shg_group: pick(SHGS) || '',
        story: p.featured
          ? 'Savitri learned to paint from her grandmother on the mud walls of their home in Ganjad. For eighteen years she has painted the harvest, the tarpa dance and the forest around her village, using rice paste and natural pigments. Her income from painting now supports her daughters’ education.'
          : `${p.name.split(' ')[0]} has been painting in the Warli tradition for ${p.years} years in ${p.village}, ${p.taluka}. ${pick(['Learned from family elders, painting chauks for weddings and festivals.', 'Began painting on the walls of the family home and moved to canvas through a training workshop.', 'Paints scenes of farming, festivals and the forest in the traditional style.', 'Is known in the village for detailed tarpa dance circles.'])}`,
        mobile: String(int(7, 9)) + String(int(100000000, 999999999)),
        upi_id: chance(0.7) ? `${p.name.split(' ')[0].toLowerCase()}${int(10, 99)}@upi` : '',
        bank_account_name: p.name, bank_account_no: String(int(10000000000, 99999999999)), bank_ifsc: pick(['SBIN0001234', 'BKID0000567', 'MAHB0000890', 'UBIN0532215']),
        id_doc_type: 'Aadhaar', id_doc_last4: String(int(1000, 9999)),
        consent_public_profile: p.featured || chance(0.9) ? '1' : '0',
      }, coord, time);
    });
    // Identity verification 3–25 days later; the most recent onboards remain pending.
    p.verifiedOn = addDays(p.onboard, int(3, 25));
    if (p.verifiedOn <= addDays(END, -2)) q(at(p.verifiedOn, 11), (time) => artisans.setVerification(p.id, 'VERIFIED', pick(verifiers), 'Field visit and documents checked', time));
    else p.verifiedOn = null;
    if (p.inactive) {
      p.inactiveOn = addDays(p.onboard, int(60, 200));
      if (p.inactiveOn > END) p.inactiveOn = END;
      q(at(p.inactiveOn, 8), (time) => artisans.setStatus(p.id, 'INACTIVE', users.admin, time));
    }

    // ── Plan artworks
    if (p.noArt) continue;
    const rate = 0.4 + p.skill * 1.3; // artworks per month
    let d = addDays(p.onboard, int(7, 30));
    let count = 0;
    while (d <= END && !(p.inactive && addDays(d, 15) >= p.inactiveOn)) {
      const slumping = p.slump && d >= addDays(END, -120);
      if (!slumping || chance(0.15)) planArtwork(p, d, coord);
      count++;
      d = addDays(d, Math.max(4, Math.round(-Math.log(1 - R()) * 30 / rate)));
    }
    if (p.featured) planArtwork(p, addDays(END, -24), coord, { title: 'Harvest Celebration', theme: 'Harvest', size: SIZES[5], price: 12000, entitlement: 8000, sell: false, story: STORIES.Harvest + ' Savitri painted this after the 2026 kharif harvest in Ganjad.' });
  }

  function planArtwork(p, created, coord, fixed = {}) {
    const theme = fixed.theme || pick(config.themes);
    const size = fixed.size || weighted(SIZES.map((s, i) => [s, [6, 7, 6, 6, 4, 3, 2, 1][i]]));
    const price = fixed.price || round(size.base * (0.75 + p.skill * 0.6) * between(0.9, 1.15), 250);
    const entitlement = fixed.entitlement || round(price * between(0.6, 0.7), 50);
    const regOn = addDays(created, int(1, 10));
    if (regOn > END || (p.inactiveOn && regOn >= p.inactiveOn)) return;
    const art = {};
    q(at(regOn, 12), (time) => {
      art.id = artworks.register({
        artisan_id: p.id, title: fixed.title || pick(TITLES[theme]), category: size.cat, theme, width_in: size.w, height_in: size.h,
        surface: weighted([['Canvas', 6], ['Handmade paper', 4], ['Cloth', 2], ['Mud-plastered board', 1]]),
        medium: weighted([['Natural pigment', 5], ['Rice paste & cow-dung base', 3], ['Acrylic', 2], ['Poster colour', 1]]),
        creation_date: created, story: fixed.story || STORIES[theme], selling_price: price, artisan_entitlement: entitlement,
      }, coord, { submit: true, at: time });
    });
    // Verification
    let vOn = addDays(regOn, int(2, fixed.title ? 6 : 18));
    if (p.verifiedOn && vOn <= p.verifiedOn) vOn = addDays(p.verifiedOn, 1);
    if (!p.verifiedOn || vOn > addDays(END, -1)) return; // stays pending
    if (!fixed.title && chance(0.06)) {
      q(at(vOn, 14), (time) => artworks.reject(art.id, pick(verifiers), pick(['Photographs do not show the full artwork; please re-photograph.', 'Declared medium does not match: appears to be acrylic, not natural pigment.', 'Dimensions recorded incorrectly.']), time));
      if (chance(0.6)) {
        const re = addDays(vOn, int(5, 20));
        const re2 = addDays(re, int(2, 10));
        if (re2 >= END) return;
        q(at(re, 10), (time) => artworks.transition(art.id, 'PENDING_VERIFICATION', coord, 'Corrected and resubmitted', time));
        vOn = re2;
      } else return;
    }
    const checklist = Object.fromEntries(artworks.VERIFICATION_CRITERIA.map(([k]) => [k, true]));
    q(at(vOn, 15), (time) => artworks.approve(art.id, pick(verifiers), { checklist }, time));
    const lOn = addDays(vOn, int(1, 5));
    if (lOn > END) return;
    q(at(lOn, 16), (time) => artworks.transition(art.id, 'LISTED', coord, null, time));
    if (chance(0.02)) { q(at(addDays(lOn, int(5, 60)) > END ? END : addDays(lOn, int(5, 60)), 17), (time) => artworks.transition(art.id, 'WITHDRAWN', coord, 'Artisan requested to keep the work', time)); return; }
    if (chance(0.01)) { q(at(addDays(lOn, int(5, 60)) > END ? END : addDays(lOn, int(5, 60)), 17), (time) => artworks.transition(art.id, 'DAMAGED', coord, 'Water damage in storage', time)); return; }
    if (fixed.sell === false) return;
    // Sale
    // Demand grows as the platform matures.
    const maturity = Math.min(1, 0.6 + 0.4 * (Date.parse(lOn) - Date.parse(START)) / (Date.parse(END) - Date.parse(START)));
    const pSale = (0.25 + 0.7 * p.market * p.skill) * maturity;
    if (!chance(pSale)) return;
    const sOn = addDays(lOn, Math.round(-Math.log(1 - R()) * 40) + 2);
    if (sOn > END) return;
    const channel = weighted([['Website', 45], ['Exhibition', 20], ['Gallery', 10], ['Direct', 8], ['Corporate', 10], ['Retail', 5], ['Export', 2]]);
    const salePrice = channel === 'Website' ? price : round(price * between(0.9, 1.0), 50);
    let saleId;
    q(at(sOn, 13), (time) => {
      saleId = sales.recordSale({
        artwork_id: art.id, channel, sale_price: salePrice, sale_date: sOn,
        buyer_name: pick(['A. Mehta', 'R. Iyer', 'S. Fernandes', 'N. Shah', 'K. Rao', 'Corporate buyer', 'J. Smith', 'P. Banerjee']),
        buyer_email: channel === 'Website' ? `buyer${int(100, 999)}@example.com` : '', buyer_city: pick(['Mumbai', 'Pune', 'Bengaluru', 'Delhi', 'Nashik', 'Ahmedabad', 'Hyderabad', 'London']),
      }, channel === 'Website' ? null : pick([coord, users.finance]), time).sale_id;
    });
    const delOn = addDays(sOn, int(4, 14));
    if (delOn <= END) q(at(delOn, 11), (time) => artworks.transition(art.id, 'DELIVERED', coord, null, time));
    if (chance(0.015) && addDays(sOn, 20) <= END) {
      q(at(addDays(sOn, 20), 12), (time) => sales.returnSale(saleId, users.finance, 'Buyer returned within return window', time));
      return;
    }
    // Payout: usually 5–30 days after sale; a few slip badly.
    const late = chance(0.04);
    const payOn = addDays(sOn, late ? int(45, 120) : int(5, 30));
    if (payOn <= END) q(at(payOn, 17), (time) => sales.recordPayment(saleId.replace('SALE-', 'PAY-'), { amount: String(entitlement), payment_date: payOn, payment_method: pick(['UPI', 'UPI', 'Bank transfer']), payment_ref: 'UTR' + int(100000000, 999999999) }, users.finance, time));
  }

  queue.sort((a, b) => a.time.localeCompare(b.time) || a.seq - b.seq);
  let errors = 0;
  for (const item of queue) {
    try { item.fn(item.time); } catch (e) { errors++; if (errors < 10) console.warn('seed step skipped:', e.message); }
  }
  const n = (sql) => db.one(sql).n;
  console.log(`Seeded ${n('SELECT COUNT(*) n FROM artisans')} artisans, ${n('SELECT COUNT(*) n FROM artworks')} artworks, ${n('SELECT COUNT(*) n FROM sales')} sales, ${n('SELECT COUNT(*) n FROM payouts WHERE status = \'PAID\'')} payouts paid. (${errors} skipped steps)`);
  console.log('Demo logins (password "warli-demo"): admin, coordinator, verifier, finance, management');
}

if (require.main === module) seed({ reset: process.argv.includes('--reset') });
module.exports = { seed };
