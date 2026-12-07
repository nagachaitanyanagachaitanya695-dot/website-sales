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

if (!process.env.SESSION_SECRET) {
  if (process.env.NODE_ENV === 'production') { console.error('SESSION_SECRET is required in production'); process.exit(1); }
  process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('[dev] No SESSION_SECRET set — using a temporary one; everyone is logged out on restart.');
}

const db = openDb(process.env.DATABASE_FILE || path.join(__dirname, 'data', 'app.db'));
ensureOwner(db);
const port = Number(process.env.PORT) || 3000;
http.createServer(createApp({ db })).listen(port, () => console.log(`website-sales running on http://localhost:${port}`));
