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
console.log(`App will open: ${u.origin}`);
