// Stops a build that would ship an app pointing nowhere.
const url = process.env.APP_SERVER_URL || '';
if (!url) {
  console.error('Set APP_SERVER_URL to your website address, e.g. APP_SERVER_URL=https://sales.example.in');
  process.exit(1);
}
let u;
try { u = new URL(url); } catch { console.error(`APP_SERVER_URL is not a valid URL: ${url}`); process.exit(1); }
if (u.protocol === 'http:' && !/^(localhost|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)) {
  console.error('Use https for a public address. Plain http is allowed only for testing on your own Wi-Fi.');
  process.exit(1);
}
// The error page must be self-contained (its own files may not load when the site is down).
const fs = require('fs'); const path = require('path');
const tpl = fs.readFileSync(path.join(__dirname, 'offline.template.html'), 'utf8');
const safe = JSON.stringify(u.origin).replace(/</g, '\\u003c');
fs.writeFileSync(path.join(__dirname, '..', 'www', 'offline.html'), tpl.replace('__APP_SERVER_URL__', safe));
console.log(`App will open: ${u.origin}`);
