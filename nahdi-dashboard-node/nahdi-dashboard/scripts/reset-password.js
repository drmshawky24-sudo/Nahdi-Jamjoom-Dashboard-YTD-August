'use strict';
// Usage: npm run reset-password -- <username> <new-password>
const bcrypt = require('bcryptjs');
const store = require('../lib/store');
const [username, pw] = process.argv.slice(2);
if (!username || !pw || pw.length < 8) { console.error('Usage: npm run reset-password -- <username> <new-password (8+ chars)>'); process.exit(1); }
store.init();
const u = store.findUser(x => x.username.toLowerCase() === username.toLowerCase());
if (!u) { console.error(`No user named ${username}`); process.exit(1); }
u.hash = bcrypt.hashSync(pw, 10); u.mustChange = true; u.active = true; u.tokenVersion++;
store.saveUsers();
console.log(`Password reset for ${u.username}. They must change it at next sign-in.`);
