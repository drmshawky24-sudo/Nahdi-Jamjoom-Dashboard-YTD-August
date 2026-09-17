'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const store = require('./lib/store');
const { parseWorkbook, UserError } = require('./lib/parse');

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
const COOKIE = 'nso_session';
const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);

store.init();
const SECRET = store.sessionSecret();
if (PROD && !process.env.SESSION_SECRET) console.warn('SESSION_SECRET is not set; using a generated secret stored in the data folder.');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
  });
  next();
});

/* ---------- sessions (signed, stateless) ---------- */
const sign = body => crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
function issue(res, user) {
  const body = Buffer.from(JSON.stringify({ id: user.id, v: user.tokenVersion, exp: Date.now() + SESSION_HOURS * 3600e3 })).toString('base64url');
  res.cookie(COOKIE, `${body}.${sign(body)}`, { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: SESSION_HOURS * 3600e3, path: '/' });
}
function readSession(req) {
  const raw = req.cookies[COOKIE];
  if (!raw) return null;
  const [body, sig] = raw.split('.');
  if (!body || !sig) return null;
  const expected = sign(body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  let data; try { data = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { return null; }
  if (!data.exp || data.exp < Date.now()) return null;
  const user = store.findUser(u => u.id === data.id);
  if (!user || !user.active || user.tokenVersion !== data.v) return null;
  return user;
}
function auth(req, res, next) {
  const u = readSession(req);
  if (!u) return res.status(401).json({ error: 'Your session has ended. Sign in again.' });
  req.user = u;
  if (u.mustChange && !['/api/me', '/api/me/password', '/api/logout'].includes(req.path)) {
    return res.status(403).json({ error: 'Change your password to continue.', mustChange: true });
  }
  next();
}
const admin = (req, res, next) => (req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access required.' }));

/* ---------- login throttle ---------- */
const attempts = new Map();
function throttled(key) {
  const a = attempts.get(key);
  if (!a) return false;
  if (Date.now() - a.first > 15 * 60e3) { attempts.delete(key); return false; }
  return a.count >= 8;
}
function fail(key) {
  const a = attempts.get(key) || { count: 0, first: Date.now() };
  a.count++; attempts.set(key, a);
}

const validPassword = pw => typeof pw === 'string' && pw.length >= 8 && pw.length <= 128;

/* ---------- auth routes ---------- */
app.post('/api/login', (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const key = `${req.ip}|${username}`;
  if (throttled(key)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  const u = store.findUser(x => x.username.toLowerCase() === username);
  if (!u || !u.active || !bcrypt.compareSync(password, u.hash)) {
    fail(key);
    return res.status(401).json({ error: 'Username or password is incorrect.' });
  }
  attempts.delete(key);
  issue(res, u);
  res.json({ user: store.publicUser(u) });
});
app.post('/api/logout', (req, res) => { res.clearCookie(COOKIE, { path: '/' }); res.json({ ok: true }); });
app.get('/api/me', auth, (req, res) => res.json({ user: store.publicUser(req.user) }));
app.post('/api/me/password', auth, (req, res) => {
  if (req.user.fixed) return res.status(403).json({ error: 'This account has a fixed password. Ask the admin to change it.' });
  const { current, next: pw } = req.body || {};
  if (!bcrypt.compareSync(String(current || ''), req.user.hash)) return res.status(400).json({ error: 'Current password is incorrect.' });
  if (!validPassword(pw)) return res.status(400).json({ error: 'New password needs 8 to 128 characters.' });
  if (bcrypt.compareSync(pw, req.user.hash)) return res.status(400).json({ error: 'Choose a password different from the current one.' });
  req.user.hash = bcrypt.hashSync(pw, 10);
  req.user.mustChange = false;
  req.user.tokenVersion++;
  store.saveUsers();
  issue(res, req.user);
  res.json({ user: store.publicUser(req.user) });
});

/* ---------- data ---------- */
app.get('/api/data', auth, (req, res) => {
  const d = store.getDataset();
  let rows = d.rows;
  if (req.user.regions !== 'ALL') {
    const allowed = new Set(req.user.regions.map(r => d.r.indexOf(r)).filter(i => i >= 0));
    rows = rows.filter(x => allowed.has(x[1]));
  }
  res.set('Cache-Control', 'no-store');
  res.json({ p: d.p, r: d.r, rows, src: d.src, at: d.at });
});

/* ---------- admin: upload ---------- */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 40 * 1024 * 1024, files: 1 } });
const pending = new Map();
app.post('/api/admin/upload', auth, admin, (req, res) => {
  upload.single('file')(req, res, async err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File is larger than 40 MB.' : 'Upload failed.' });
    if (!req.file) return res.status(400).json({ error: 'Select an .xlsx file.' });
    if (!/\.xlsx$/i.test(req.file.originalname)) return res.status(400).json({ error: 'Only .xlsx files are supported. Save the workbook as .xlsx and try again.' });
    try {
      const { dataset, summary } = await parseWorkbook(req.file.buffer, path.basename(req.file.originalname));
      const id = crypto.randomUUID();
      pending.set(id, { dataset, summary, by: req.user.id, at: Date.now() });
      for (const [k, v] of pending) if (Date.now() - v.at > 30 * 60e3) pending.delete(k);
      res.json({ id, summary });
    } catch (e) {
      if (e instanceof UserError) return res.status(400).json({ error: e.message });
      console.error(e);
      res.status(400).json({ error: 'This file could not be read. Check that it is a valid .xlsx workbook.' });
    }
  });
});
app.post('/api/admin/upload/:id/confirm', auth, admin, (req, res) => {
  const p = pending.get(req.params.id);
  if (!p || p.by !== req.user.id) return res.status(404).json({ error: 'This upload expired. Upload the file again.' });
  pending.delete(req.params.id);
  store.setDataset(p.dataset, { file: p.summary.fileName, rows: p.summary.rowsKept, latest: `${p.summary.latestMonth}/${p.summary.currentYear}`, by: req.user.name, at: new Date().toISOString() });
  res.json({ ok: true });
});
app.get('/api/admin/history', auth, admin, (req, res) => res.json({ history: store.getHistory() }));

/* ---------- admin: users ---------- */
function cleanUser(body, existing) {
  const d = store.getDataset();
  const name = String(body.name || '').trim();
  const username = String(body.username || '').trim();
  const role = body.role === 'admin' ? 'admin' : 'user';
  let regions = body.regions === 'ALL' ? 'ALL' : Array.isArray(body.regions) ? body.regions.filter(r => d.r.includes(r)) : [];
  if (!name || name.length > 80) throw new UserError('Enter a full name (up to 80 characters).');
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) throw new UserError('Username must be 3 to 40 letters, numbers, dots, dashes or underscores.');
  if (store.findUser(u => u.username.toLowerCase() === username.toLowerCase() && (!existing || u.id !== existing.id))) throw new UserError('That username is taken.');
  if (regions !== 'ALL' && !regions.length) throw new UserError('Select at least one region.');
  if (regions !== 'ALL' && regions.length === d.r.length) regions = 'ALL';
  if (!existing && !validPassword(body.password)) throw new UserError('Password needs 8 to 128 characters.');
  if (existing && body.password && !validPassword(body.password)) throw new UserError('Password needs 8 to 128 characters.');
  return { name, username, role, regions, active: body.active !== false, password: body.password };
}
const handle = fn => (req, res) => {
  try { fn(req, res); } catch (e) {
    if (e instanceof UserError) return res.status(400).json({ error: e.message });
    console.error(e); res.status(500).json({ error: 'Something went wrong. Try again.' });
  }
};
const activeAdmins = () => store.getUsers().filter(u => u.role === 'admin' && u.active);

app.get('/api/admin/users', auth, admin, (req, res) => res.json({ users: store.getUsers().map(store.publicUser) }));
app.post('/api/admin/users', auth, admin, handle((req, res) => {
  const c = cleanUser(req.body);
  const u = store.newUser(c);
  u.mustChange = req.body.mustChange === true;
  store.getUsers().push(u); store.saveUsers();
  res.json({ user: store.publicUser(u) });
}));
app.put('/api/admin/users/:id', auth, admin, handle((req, res) => {
  const u = store.findUser(x => x.id === req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found.' });
  const c = cleanUser(req.body, u);
  const self = u.id === req.user.id;
  if (u.fixed && c.password) throw new UserError('This account has a fixed password set in seed/users.json. Change it there.');
  if (u.fixed) c.active = true;
  if (self) { c.role = u.role; c.active = true; }
  if (u.role === 'admin' && (c.role !== 'admin' || !c.active) && activeAdmins().length <= 1) throw new UserError('Keep at least one active admin.');
  const scopeChanged = u.role !== c.role || JSON.stringify(u.regions) !== JSON.stringify(c.regions) || u.active !== c.active;
  Object.assign(u, { name: c.name, username: c.username, role: c.role, regions: c.regions, active: c.active });
  if (c.password) { u.hash = bcrypt.hashSync(c.password, 10); u.mustChange = !self && req.body.mustChange === true; }
  if (c.password || scopeChanged) u.tokenVersion++;
  store.saveUsers();
  if (self) issue(res, u);
  res.json({ user: store.publicUser(u) });
}));
app.delete('/api/admin/users/:id', auth, admin, handle((req, res) => {
  const list = store.getUsers();
  const i = list.findIndex(x => x.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'User not found.' });
  if (list[i].id === req.user.id) throw new UserError('You cannot delete your own account.');
  if (list[i].role === 'admin' && activeAdmins().length <= 1) throw new UserError('Keep at least one active admin.');
  list.splice(i, 1); store.saveUsers();
  res.json({ ok: true });
}));

/* ---------- static ---------- */
app.get('/vendor/chart.umd.js', (req, res) => res.sendFile(path.join(__dirname, 'node_modules', 'chart.js', 'dist', 'chart.umd.js')));
app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html', maxAge: PROD ? '1h' : 0 }));
app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`Nahdi dashboard running on http://localhost:${PORT} (data: ${store.DATA_DIR})`));
