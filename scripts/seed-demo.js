'use strict';
// Adds demo businesses (Bengaluru) and one demo agent so you can try the app. Safe to run once.
const path = require('node:path');
const { openDb } = require('../src/db');
const { hashPin } = require('../src/auth');

const db = openDb(process.env.DATABASE_FILE || path.join(__dirname, '..', 'data', 'app.db'));
if (db.prepare('SELECT COUNT(*) AS n FROM businesses').get().n > 0) { console.log('Businesses already exist — skipping demo seed.'); process.exit(0); }
const shops = [
  ['Sri Lakshmi Sweets', 'Sweet shop', 'Indiranagar', 12.9784, 77.6408],
  ['Glow Unisex Salon', 'Salon', 'Indiranagar', 12.9719, 77.6412],
  ['Care Plus Dental Clinic', 'Clinic', 'Indiranagar', 12.9752, 77.6365],
  ['Annapurna Kirana Store', 'Kirana', 'Koramangala', 12.9352, 77.6245],
  ['FitZone Gym', 'Gym', 'Koramangala', 12.9340, 77.6190],
  ['Shiva Mobile Repairs', 'Electronics', 'Jayanagar', 12.9299, 77.5826],
];
const ins = db.prepare(`INSERT INTO businesses (name, category, area, city, lat, lng) VALUES (?, ?, ?, 'Bengaluru', ?, ?)`);
for (const s of shops) ins.run(...s);
if (!db.prepare(`SELECT id FROM users WHERE phone = '9000000002'`).get()) {
  db.prepare(`INSERT INTO users (name, phone, role, agent_type, city, pin_hash) VALUES ('Demo Agent', '9000000002', 'agent', 'staff', 'Bengaluru', ?)`).run(hashPin('2222'));
}
console.log(`Added ${shops.length} demo businesses and demo agent 9000000002 / PIN 2222.`);
