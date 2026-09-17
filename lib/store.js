'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const F = {
  dataset: path.join(DATA_DIR, 'dataset.json'),
  users: path.join(DATA_DIR, 'users.json'),
  history: path.join(DATA_DIR, 'history.json'),
  secret: path.join(DATA_DIR, '.session-secret')
};

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

let dataset, users, history;

function init() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  dataset = readJSON(F.dataset, null);
  if (!dataset) {
    dataset = readJSON(path.join(__dirname, '..', 'seed', 'dataset.json'), { p: [], r: [], rows: [], src: '', at: '' });
    writeJSON(F.dataset, dataset);
  }
  users = readJSON(F.users, null);
  if (!users) {
    const adminPw = process.env.ADMIN_PASSWORD || 'Jamjoom@Admin26';
    users = [
      newUser({ name: 'Administrator', username: process.env.ADMIN_USERNAME || 'admin', role: 'admin', regions: 'ALL', password: adminPw })
    ];
    users.forEach(u => { u.mustChange = true; });
    writeJSON(F.users, users);
    console.log(`Created default accounts: ${users.map(u => u.username).join(', ')} (password change required at first sign-in)`);
  }
  addSeedUsers();
  history = readJSON(F.history, []);
}

// Accounts from seed/users.json.
// Missing ones are added. Accounts marked "fixed" always get their seed password back
// at start-up, are never asked to change it, and cannot change it from the app.
function addSeedUsers() {
  const seed = readJSON(path.join(__dirname, '..', 'seed', 'users.json'), []);
  let changed = 0;
  for (const s of seed) {
    if (!s.username || !s.hash) continue;
    const u = users.find(x => x.username.toLowerCase() === s.username.toLowerCase());
    if (!u) {
      users.push({
        id: crypto.randomUUID(), name: s.name || s.username, username: s.username,
        role: s.role === 'admin' ? 'admin' : 'user', regions: s.regions || 'ALL', active: true,
        hash: s.hash, mustChange: false, fixed: !!s.fixed, tokenVersion: 1, createdAt: new Date().toISOString()
      });
      changed++;
    } else if (s.fixed) {
      if (u.hash !== s.hash) { u.hash = s.hash; u.tokenVersion = (u.tokenVersion || 1) + 1; }
      u.username = s.username; u.mustChange = false; u.active = true; u.fixed = true;
      changed++;
    }
  }
  if (changed) { writeJSON(F.users, users); console.log(`Synced ${changed} account(s) from seed/users.json`); }
}

function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  let s = null;
  try { s = fs.readFileSync(F.secret, 'utf8').trim(); } catch {}
  if (!s) { s = crypto.randomBytes(48).toString('hex'); fs.writeFileSync(F.secret, s, { mode: 0o600 }); }
  return s;
}

function newUser({ name, username, role, regions, password, active = true }) {
  return {
    id: crypto.randomUUID(), name, username, role, regions, active,
    hash: bcrypt.hashSync(password, 10), mustChange: false, tokenVersion: 1,
    createdAt: new Date().toISOString()
  };
}
const publicUser = u => ({ id: u.id, name: u.name, username: u.username, role: u.role, regions: u.regions, active: u.active, mustChange: !!u.mustChange, fixed: !!u.fixed, createdAt: u.createdAt });

module.exports = {
  DATA_DIR, init, sessionSecret, newUser, publicUser,
  getDataset: () => dataset,
  setDataset(d, meta) {
    dataset = d; writeJSON(F.dataset, d);
    history.unshift(meta); history = history.slice(0, 50); writeJSON(F.history, history);
  },
  getHistory: () => history,
  getUsers: () => users,
  saveUsers() { writeJSON(F.users, users); },
  findUser: pred => users.find(pred)
};
