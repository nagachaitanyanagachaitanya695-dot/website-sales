'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb } = require('./src/db');
const { createApp, ensureOwner } = require('./src/app');

// Load .env for local runs (never committed). Real deployments set these as secrets.
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// Railway sets RAILWAY_VOLUME_MOUNT_PATH when a volume is attached. Without one, every redeploy would wipe all data.
if (process.env.RAILWAY_ENVIRONMENT_ID && !process.env.RAILWAY_VOLUME_MOUNT_PATH) {
  console.error('[setup] No volume attached, so bookings would be lost on every update. In Railway: right-click the service → Attach volume, mount path /data. Then redeploy.');
  process.exit(1);
}
const dbFile = process.env.DATABASE_FILE
  || path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data'), 'app.db');

// Signs logins. If you don't set one, it is made once and kept next to the database (never in the code).
if (!process.env.SESSION_SECRET) {
  const file = path.join(path.dirname(dbFile), 'session-secret');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  process.env.SESSION_SECRET = fs.readFileSync(file, 'utf8').trim();
}

const db = openDb(dbFile);
ensureOwner(db);
const port = Number(process.env.PORT) || 3000;
http.createServer(createApp({ db })).listen(port, () => console.log(`website-sales running on http://localhost:${port}`));
