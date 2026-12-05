// Central configuration. Commercial split values are ASSUMPTIONS for the prototype
// and must be confirmed with the enterprise (see docs/ARCHITECTURE.md §Open decisions).
const path = require('node:path');

const port = Number(process.env.PORT || 3000);

module.exports = {
  port,
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/$/, ''),
  dbFile: process.env.DB_FILE || path.join(__dirname, '..', 'data', 'warli.db'),
  // Used to sign verified artwork records (digital product passport integrity check).
  recordSecret: process.env.RECORD_SECRET || 'dev-only-secret-change-me',
  demoMode: process.env.DEMO_MODE !== '0',
  commercial: {
    // Share of the sale price set aside for taxes, payment gateway and fees.
    taxesFeesRate: 0.125,
    // Default artisan entitlement suggested at registration (fraction of list price).
    defaultEntitlementRate: 2 / 3,
  },
  // Thresholds used by the livelihood dashboard. Definitions: docs/IMPACT_METRICS.md
  impact: {
    recentDays: 90,
    lowIncomeMonthly: 3000,
    incomeBands: [5000, 10000],
    staleVerificationDays: 14,
    overduePayoutDays: 30,
  },
  talukas: ['Dahanu', 'Talasari', 'Jawhar', 'Vikramgad', 'Mokhada', 'Palghar'],
  categories: ['Original Warli Painting', 'Small Original', 'Large Original', 'Wall Mural Panel', 'Painted Object'],
  themes: ['Tarpa Dance', 'Harvest', 'Village Life', 'Forest & Wildlife', 'Wedding Chauk', 'River & Fishing', 'Sun & Moon'],
  surfaces: ['Canvas', 'Handmade paper', 'Cloth', 'Mud-plastered board', 'Wood'],
  media: ['Natural pigment', 'Rice paste & cow-dung base', 'Acrylic', 'Poster colour'],
  channels: ['Website', 'Exhibition', 'Gallery', 'Direct', 'Corporate', 'Retail', 'Export'],
};
