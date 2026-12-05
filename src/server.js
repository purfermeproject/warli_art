const path = require('node:path');
const express = require('express');
const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const { publicPage, opsPage } = require('./views/layout');
const { h } = require('./util');

function createApp() {
  db.open();
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    next();
  });
  app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));
  app.use(express.urlencoded({ extended: false, limit: '200kb' }));
  app.use(auth.session);
  app.use('/', require('./routes/public'));
  app.use('/ops', require('./routes/ops'));
  app.use('/impact', require('./routes/impact'));

  app.use((req, res) => {
    const body = `<div class="wrap"><div class="lookup"><h1 style="font-family:var(--serif);font-weight:400">Page not found</h1><p><a href="/">Return home</a></p></div></div>`;
    res.status(404).send(publicPage({ title: 'Not found', body }));
  });
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    const message = status >= 500 ? 'Something went wrong.' : err.message;
    const isStaff = req.path.startsWith('/ops') || req.path.startsWith('/impact');
    const body = `<div class="${isStaff ? '' : 'wrap'}"><div class="${isStaff ? 'panel' : 'lookup'}"><h1 style="font-family:var(--serif);font-weight:400">${status === 404 ? 'Not found' : status === 403 ? 'Not permitted' : 'Could not complete that'}</h1><p>${h(message)}</p><p><a href="javascript:history.back()">Go back</a></p></div></div>`;
    res.status(status).send(isStaff && req.user ? opsPage({ title: 'Error', user: req.user, body }) : publicPage({ title: 'Error', body }));
  });
  return app;
}

if (require.main === module) {
  if (db.open() && db.one('SELECT COUNT(*) AS n FROM users').n === 0) {
    console.log('Empty database: loading fictional demo data…');
    require('./seed').seed();
  }
  createApp().listen(config.port, () => console.log(`Warli platform running at ${config.publicBaseUrl}  (ops: /ops, impact: /impact)`));
}

module.exports = { createApp };
