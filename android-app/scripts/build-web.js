// Fills www/ (what goes inside the app).
//  • No APP_SERVER_URL: the whole app, working on the phone by itself.
//  • APP_SERVER_URL set: the app opens that server; only the "no connection" page is bundled.
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..'); const www = path.join(root, 'www'); const pub = path.join(root, '..', 'public');
const url = process.env.APP_SERVER_URL || '';
if (url) {
  let u;
  try { u = new URL(url); } catch { console.error(`APP_SERVER_URL is not a valid URL: ${url}`); process.exit(1); }
  if (u.protocol === 'http:' && !/^(localhost|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)) {
    console.error('Use https for a public address. Plain http is allowed only for testing on your own Wi-Fi.'); process.exit(1);
  }
}
fs.rmSync(www, { recursive: true, force: true }); fs.mkdirSync(www, { recursive: true });
(async () => {
  if (url) {
    const page = fs.readFileSync(path.join(__dirname, 'offline.template.html'), 'utf8').replace('__SERVER_URL__', () => encodeURI(url));
    fs.writeFileSync(path.join(www, 'offline.html'), page); fs.writeFileSync(path.join(www, 'index.html'), page);
    console.log(`App will open: ${url}`); return;
  }
  fs.cpSync(pub, www, { recursive: true });
  const f = (n) => path.join(root, 'engine', n);
  await require('esbuild').build({
    entryPoints: [f('index.js')], outfile: path.join(www, 'engine.js'), bundle: true, minify: true, format: 'iife', target: 'chrome80',
    alias: { 'node:sqlite': f('sqlite.js'), 'node:crypto': f('crypto.js'), 'node:fs': f('empty.js'), 'node:path': f('empty.js'),
      fs: f('empty.js'), path: f('empty.js'), crypto: f('crypto.js') },
    inject: [f('globals.js')], define: { __MAPS_KEY__: JSON.stringify(process.env.GOOGLE_MAPS_API_KEY || '') }, logLevel: 'error', loader: { '.wasm': 'binary' },
  });
  const html = path.join(www, 'index.html');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace('<script src="/compat.js"></script>', '<script src="/compat.js"></script>\n  <script src="/engine.js"></script>'));
  console.log('App works on the phone by itself (no server).');
})().catch((e) => { console.error(e); process.exit(1); });
