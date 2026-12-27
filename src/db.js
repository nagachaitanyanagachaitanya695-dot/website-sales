'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','agent')),
  agent_type TEXT CHECK (agent_type IN ('staff','freelancer')),
  city TEXT,
  pin_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT,
  owner_name TEXT,
  phone TEXT,
  address TEXT,
  city TEXT NOT NULL,
  area TEXT NOT NULL,
  lat REAL,
  lng REAL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','visited','lead','not_interested')),
  assigned_to INTEGER REFERENCES users(id),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_biz_city_area ON businesses(city, area);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id),
  agent_id INTEGER NOT NULL REFERENCES users(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('interested','not_interested','call_back')),
  budget_band TEXT,
  budget_amount INTEGER,
  package_key TEXT,
  contact_name TEXT,
  contact_phone TEXT,
  notes TEXT,
  follow_up_date TEXT,
  agent_lat REAL,
  agent_lng REAL,
  distance_m INTEGER,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','won','lost')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER REFERENCES bookings(id),
  purpose TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','sms','email')),
  recipient TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval','approved','sent','rejected','failed')),
  created_by INTEGER REFERENCES users(id),
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT,
  sent_at TEXT,
  provider_ref TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

const CREATE_EXTRA = `
CREATE TABLE IF NOT EXISTS map_searches (cell TEXT PRIMARY KEY, radius_m INTEGER NOT NULL, at INTEGER NOT NULL);
-- Numbers that asked not to be contacted. Nothing is ever queued or sent to them.
CREATE TABLE IF NOT EXISTS contact_optouts (phone TEXT PRIMARY KEY, reason TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')));
-- Who changed what about personal data, and when. Never holds the personal data itself.
CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now')), user_id INTEGER, action TEXT NOT NULL, detail TEXT);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS duty_sessions (
  id INTEGER PRIMARY KEY,
  agent_id INTEGER NOT NULL REFERENCES users(id),
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  start_lat REAL, start_lng REAL
);
CREATE INDEX IF NOT EXISTS idx_duty_agent ON duty_sessions(agent_id, ended_at);
CREATE TABLE IF NOT EXISTS locations (
  id INTEGER PRIMARY KEY,
  agent_id INTEGER NOT NULL REFERENCES users(id),
  session_id INTEGER NOT NULL REFERENCES duty_sessions(id),
  lat REAL NOT NULL, lng REAL NOT NULL, accuracy REAL, speed REAL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_loc_session ON locations(session_id, at);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, phone TEXT NOT NULL, city TEXT, area TEXT,
  vehicle TEXT, experience TEXT, pitch TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by INTEGER REFERENCES users(id), decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;
// Columns added after v0.1 — added in place so existing databases keep working.
const BOOKING_PAY_COLUMNS = {
  session_id: 'INTEGER', travel_km: 'REAL', travel_minutes: 'INTEGER', at_shop: 'INTEGER',
  pay_travel: 'INTEGER DEFAULT 0', pay_time: 'INTEGER DEFAULT 0', pay_visit: 'INTEGER DEFAULT 0',
  pay_bonus: 'INTEGER DEFAULT 0', pay_commission: 'INTEGER DEFAULT 0', pay_total: 'INTEGER DEFAULT 0',
  pay_note: 'TEXT', paid_at: 'TEXT',
  owner_agreed_contact: 'INTEGER NOT NULL DEFAULT 0', // owner said we may message or call them about the package
};
// Consent records. Each one stores the notice version the person saw.
const USER_CONSENT_COLUMNS = {
  tracking_consent_at: 'TEXT',       // field agent agreed to location tracking; NULL = not agreed or withdrawn
  tracking_consent_version: 'TEXT',
};
const APPLICATION_CONSENT_COLUMNS = { consent_at: 'TEXT', consent_version: 'TEXT' };

const BUSINESS_COLUMNS = {
  has_website: 'INTEGER NOT NULL DEFAULT 0', // 1 = already has a website, so nobody needs to visit
  source: 'TEXT',                            // 'map' (found automatically), 'agent' or 'owner' (typed in)
  source_ref: 'TEXT',                        // map id, so the same shop is never added twice
};

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  db.exec(CREATE_EXTRA);
  const addColumns = (table, columns) => {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [col, type] of Object.entries(columns)) if (!have.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  addColumns('bookings', BOOKING_PAY_COLUMNS);
  addColumns('applications', APPLICATION_CONSENT_COLUMNS);
  const bizCols = new Set(db.prepare('PRAGMA table_info(businesses)').all().map((c) => c.name));
  for (const [col, type] of Object.entries(BUSINESS_COLUMNS)) {
    if (!bizCols.has(col)) db.exec(`ALTER TABLE businesses ADD COLUMN ${col} ${type}`);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_biz_source ON businesses(source_ref) WHERE source_ref IS NOT NULL');
  const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  // Bumped whenever a PIN changes or an account is switched off: every old login for that person stops working.
  if (!userCols.has('session_ver')) db.exec('ALTER TABLE users ADD COLUMN session_ver INTEGER NOT NULL DEFAULT 0');
  addColumns('users', USER_CONSENT_COLUMNS);
  return db;
}

module.exports = { openDb };
