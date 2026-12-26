// APP_SERVER_URL is optional: without it the app asks for the website address on first open.
const fs = require('fs'); const path = require('path');
const url = process.env.APP_SERVER_URL || '';
if (url) {
  let u;
  try { u = new URL(url); } catch { console.error(`APP_SERVER_URL is not a valid URL: ${url}`); process.exit(1); }
  if (u.protocol === 'http:' && !/^(localhost|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)) {
    console.error('Use https for a public address. Plain http is allowed only for testing on your own Wi-Fi.');
    process.exit(1);
  }
}
// The error page must be self-contained (its own files may not load when the site is down).
fs.copyFileSync(path.join(__dirname, 'offline.template.html'), path.join(__dirname, '..', 'www', 'offline.html'));
console.log(url ? `App will open: ${url}` : 'App will ask for the website address on first open.');
