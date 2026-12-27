'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { openDb } = require('../src/db');
const { createApp, ensureOwner } = require('../src/app');
const { trailKm, computeVisitPay } = require('../src/pay');
const { DEFAULTS, costPerKm } = require('../src/settings');

const ENV = { SESSION_SECRET: 'y'.repeat(40), OWNER_PHONE: '9000000001', OWNER_PIN: '2580' };

async function boot() {
  const db = openDb(':memory:');
  ensureOwner(db, ENV, () => {});
  const server = http.createServer(createApp({ db, env: ENV, adapter: { name: 'fake', send: async () => ({ status: 'sent' }) } }));
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => { let cookie = ''; const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  }; call.cookie = () => cookie; return call; };
  return { db, server, client, base };
}

test('trailKm ignores GPS teleports and standing-still jitter', () => {
  const t0 = 0; const min = 60000;
  const pts = [
    { lat: 12.9700, lng: 77.6400, at: t0 },
    { lat: 12.9790, lng: 77.6400, at: t0 + 3 * min },          // ~1 km north in 3 min (20 km/h) ✓
    { lat: 13.5000, lng: 77.6400, at: t0 + 3 * min + 1000 },   // 58 km in 1 s — glitch ✗
    { lat: 12.97902, lng: 77.64001, at: t0 + 4 * min },        // 2 m jitter ✗
    { lat: 12.9880, lng: 77.6400, at: t0 + 7 * min },          // another ~1 km ✓
  ];
  assert.ok(Math.abs(trailKm(pts) - 2.0) < 0.05, `got ${trailKm(pts)}`);
});

test('visit pay: freelancer vs staff, and nothing when not at the shop', () => {
  const s = { ...DEFAULTS };
  const anchor = { lat: 12.97, lng: 77.64, at: 0 };
  const trail = [{ lat: 12.97, lng: 77.64, at: 60000 }, { lat: 12.988, lng: 77.64, at: 20 * 60000 }];
  const args = { settings: s, onDuty: true, trail, anchor, here: { lat: 12.988, lng: 77.64 }, now: 30 * 60000, distanceFromShopM: 40, outcome: 'interested', contactPhone: '9000000003' };
  const free = computeVisitPay({ ...args, agent: { agent_type: 'freelancer' } });
  assert.equal(free.travel_minutes, 30);
  assert.equal(free.pay_travel, Math.round(free.travel_km * costPerKm(s)));
  assert.equal(free.pay_time, 60);          // 30 min × ₹120/h
  assert.equal(free.pay_visit, 20);
  assert.equal(free.pay_bonus, 50);
  assert.equal(free.pay_total, free.pay_travel + 60 + 20 + 50);
  const staff = computeVisitPay({ ...args, agent: { agent_type: 'staff' } });
  assert.equal(staff.pay_time, 0); assert.equal(staff.pay_visit, 0); assert.equal(staff.pay_total, staff.pay_travel);
  const far = computeVisitPay({ ...args, agent: { agent_type: 'freelancer' }, distanceFromShopM: 2500 });
  assert.equal(far.pay_total, 0); assert.match(far.pay_note, /needs review/);
  const capped = computeVisitPay({ ...args, agent: { agent_type: 'freelancer' }, now: 5 * 3600000 });
  assert.equal(capped.travel_minutes, 60);
});

test('live tracking → paid visit → commission on Won → payout; join requests', async (t) => {
  const { db, server, client, base } = await boot();
  t.after(() => server.close());
  const owner = client(); const agent = client(); const anon = client();
  await owner('POST', '/api/login', { phone: '9000000001', pin: '2580' });
  await owner('PUT', '/api/privacy/business', { company: 'Asha Web Services', contact_name: 'Asha', phone: '9000000001' });

  // Only approved people become agents.
  assert.equal((await anon('POST', '/api/apply', { name: 'Kiran', phone: '9000000005', city: 'Bengaluru', vehicle: 'bike', pitch: 'I sold insurance door to door for 3 years', consent: true, adult: true })).status, 200);
  const apps = (await owner('GET', '/api/applications')).data.applications;
  assert.equal(apps[0].status, 'pending');
  assert.equal((await agent('POST', '/api/login', { phone: '9000000005', pin: '4917' })).status, 401);
  assert.equal((await owner('POST', `/api/applications/${apps[0].id}/approve`, { pin: '4917' })).status, 200);
  assert.equal((await agent('POST', '/api/login', { phone: '9000000005', pin: '4917' })).status, 200);
  await agent('POST', '/api/consent', { tracking: true });

  const shop = (await owner('POST', '/api/businesses', { name: 'Glow Salon', city: 'Bengaluru', area: 'Indiranagar', lat: 12.988, lng: 77.64 })).data.business;

  // Owner opens the live stream.
  const ac = new AbortController();
  const stream = await fetch(base + '/api/live/stream', { headers: { cookie: owner.cookie() }, signal: ac.signal });
  assert.equal(stream.headers.get('content-type'), 'text/event-stream');
  const reader = stream.body.getReader(); let streamed = '';
  const readSome = (async () => { for (;;) { const { value, done } = await reader.read(); if (done) break; streamed += new TextDecoder().decode(value); } })().catch(() => {});

  assert.equal((await agent('POST', '/api/location', { lat: 1, lng: 1 })).status, 409, 'no tracking before going on duty');
  assert.equal((await agent('POST', '/api/duty/start', { lat: 12.97, lng: 77.64 })).status, 200);
  // Pretend the shift started 30 min ago and the phone reported the ride.
  db.prepare(`UPDATE duty_sessions SET started_at = datetime('now', '-30 minutes')`).run();
  db.prepare('UPDATE locations SET at = ?').run(Date.now() - 30 * 60000);
  const now = Date.now();
  await agent('POST', '/api/location', { points: [
    { lat: 12.976, lng: 77.64, accuracy: 10, at: now - 20 * 60000 },
    { lat: 12.982, lng: 77.64, accuracy: 10, at: now - 12 * 60000 },
    { lat: 12.9879, lng: 77.64, accuracy: 10, at: now - 2 * 60000 },
  ] });
  const live = (await owner('GET', '/api/live')).data;
  assert.equal(live.agents.length, 1); assert.ok(live.agents[0].km >= 1.9 && live.agents[0].km <= 2.1, `km ${live.agents[0].km}`);
  assert.equal(live.agents[0].trail.length, 4);

  const b = (await agent('POST', '/api/bookings', { business_id: shop.id, outcome: 'interested', budget_band: '10k_25k', package_key: 'website',
    contact_phone: '9000000003', owner_agreed_contact: true, lat: 12.988, lng: 77.6401 })).data.booking;
  assert.equal(b.at_shop, 1);
  assert.ok(b.travel_km >= 1.9 && b.travel_km <= 2.1, `travel ${b.travel_km}`);
  assert.ok(b.travel_minutes >= 29 && b.travel_minutes <= 31);
  assert.equal(b.pay_visit, 20); assert.equal(b.pay_bonus, 50);
  assert.equal(b.pay_total, b.pay_travel + b.pay_time + 70);

  // Commission only when the deal is won: 10% of ₹9,999 setup.
  const won = (await owner('PATCH', `/api/bookings/${b.id}`, { status: 'won' })).data.booking;
  assert.equal(won.pay_commission, 1000);
  const mine = (await agent('GET', '/api/earnings')).data;
  assert.equal(mine.totals[0].unpaid, b.pay_total + 1000);
  assert.equal((await agent('POST', '/api/earnings/mark-paid', { agent_id: b.agent_id })).status, 403);
  assert.equal((await owner('POST', '/api/earnings/mark-paid', { agent_id: b.agent_id })).data.paid, b.pay_total + 1000);
  assert.equal((await owner('PATCH', `/api/bookings/${b.id}`, { status: 'lost' })).data.booking.pay_commission, 1000, 'paid commission is frozen');

  // Settings: owner only, validated.
  assert.equal((await agent('PUT', '/api/settings', { petrol_price_per_litre: 1 })).status, 403);
  assert.equal((await owner('PUT', '/api/settings', { petrol_price_per_litre: 1 })).status, 400);
  assert.equal((await owner('PUT', '/api/settings', { petrol_price_per_litre: 110 })).data.settings.petrol_price_per_litre, 110);

  assert.equal((await agent('POST', '/api/duty/stop', {})).status, 200);
  await new Promise((r) => setTimeout(r, 50)); ac.abort(); await readSome;
  assert.match(streamed, /event: duty/); assert.match(streamed, /event: location/); assert.match(streamed, /event: booking/);
  assert.equal((await owner('GET', '/api/live')).data.agents.length, 0);
});


test('Google Maps: key only for logged-in users, CSP opens Google only when configured', async (t) => {
  const make = async (extra) => {
    const db = openDb(':memory:'); ensureOwner(db, ENV, () => {});
    const server = http.createServer(createApp({ db, env: { ...ENV, ...extra } }));
    await new Promise((r) => server.listen(0, r)); t.after(() => server.close());
    return `http://127.0.0.1:${server.address().port}`;
  };
  const key = 'AIzaFAKEKEYfortests_1234567890abc';
  const g = await make({ GOOGLE_MAPS_API_KEY: key });
  assert.equal((await fetch(g + '/api/catalog')).status, 401, 'key not given to strangers');
  const login = await fetch(g + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9000000001', pin: '2580' }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const cat = await (await fetch(g + '/api/catalog', { headers: { cookie } })).json();
  assert.deepEqual(cat.map, { provider: 'google', key, mapId: 'DEMO_MAP_ID' });
  const csp = (await fetch(g + '/')).headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' https:\/\/\*\.googleapis\.com/);
  assert.ok(!(await (await fetch(g + '/')).text()).includes(key), 'key is not in the page source');

  const plain = await make({});
  const csp2 = (await fetch(plain + '/')).headers.get('content-security-policy');
  assert.ok(!csp2.includes('googleapis'), 'no Google domains without a key');
  assert.match(csp2, /script-src 'self';/);
});
