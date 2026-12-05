const crypto = require('node:crypto');
const db = require('./db');
const { HttpError } = require('./util');

const ROLES = {
  admin:       'Administrator',
  coordinator: 'Field coordinator',
  verifier:    'Verifier',
  finance:     'Finance',
  management:  'Management / Impact',
};

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = crypto.scryptSync(pw, salt, 32);
  return crypto.timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

function createUser({ username, name, role, password }) {
  return db.run('INSERT INTO users(username, name, role, password_hash) VALUES (?,?,?,?)', username, name, role, hashPassword(password));
}

function login(username, password) {
  const u = db.one('SELECT * FROM users WHERE username = ? AND active = 1', username);
  if (!u || !checkPassword(password, u.password_hash)) return null;
  const token = crypto.randomBytes(24).toString('hex');
  const expires = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
  db.run('INSERT INTO sessions(token, user_id, expires_at) VALUES (?,?,?)', token, u.id, expires);
  return token;
}
function logout(token) {
  db.run('DELETE FROM sessions WHERE token = ?', token);
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

// Express middleware: attaches req.user if a valid session cookie exists.
function session(req, res, next) {
  const token = parseCookies(req.headers.cookie).wsid;
  if (token) {
    const row = db.one('SELECT u.id, u.username, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ? AND u.active = 1', token, new Date().toISOString());
    if (row) { req.user = { ...row }; req.sessionToken = token; }
  }
  res.locals.user = req.user;
  next();
}

function requireLogin(req, res, next) {
  if (!req.user) return res.redirect('/ops/login?next=' + encodeURIComponent(req.originalUrl));
  next();
}
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.redirect('/ops/login?next=' + encodeURIComponent(req.originalUrl));
  if (req.user.role !== 'admin' && !roles.includes(req.user.role)) return next(new HttpError(403, `This page needs one of these roles: ${roles.map((r) => ROLES[r]).join(', ')}.`));
  next();
};

function audit(userId, action, entityType, entityId, detail, at = new Date().toISOString()) {
  db.run('INSERT INTO audit_log(user_id, action, entity_type, entity_id, detail, at) VALUES (?,?,?,?,?,?)', userId ?? null, action, entityType, entityId, detail ? JSON.stringify(detail) : null, at);
}

module.exports = { ROLES, createUser, login, logout, session, requireLogin, requireRole, audit, hashPassword };
