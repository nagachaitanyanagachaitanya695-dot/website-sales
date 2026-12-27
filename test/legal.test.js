'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { openDb } = require('../src/db');
const { createApp, ensureOwner } = require('../src/app');

const ENV = { SESSION_SECRET: 'x'.repeat(40), OWNER_PHONE: '9000000001', OWNER_PIN: '2580' };
const HERE = { lat: 18.5204, lng: 73.8567 };
const sent = [];

async function start(t) {
  const db = openDb(':memory:'); ensureOwner(db, ENV, () => {});
  const adapter = { name: 'test', async send(msg) { sent.push(msg); return { status: 'sent', providerRef: 'r' }; } };
  const server = http.createServer(createApp({ db, env: ENV, adapter, fetchImpl: async () => ({ ok: false, json: async () => ({}) }) }));
  await new Promise((r) => server.listen(0, r)); t.after(() => server.close());
  const client = () => { let cookie = ''; return async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json() };
  }; };
  const owner = client(); const agent = client(); const anon = client();
  await owner('POST', '/api/login', { phone: '9000000001', pin: '2580' });
  await owner('POST', '/api/users', { name: 'Ravi', phone: '9000000002', pin: '5172', role: 'agent', agent_type: 'freelancer', city: 'Pune' });
  const shop = await owner('POST', '/api/businesses', { name: 'Shree Salon', category: 'salon', phone: '9822011223', owner_name: 'Meena', city: 'Pune', area: 'Kasba', lat: HERE.lat, lng: HERE.lng });
  return { db, owner, agent, anon, shop: shop.data.business };
}

test('a new applicant must agree to the privacy notice, and the agreement is recorded', async (t) => {
  const { db, anon } = await start(t);
  const body = { name: 'Kiran', phone: '9000000005', city: 'Pune', vehicle: 'bike' };
  assert.equal((await anon('POST', '/api/apply', body)).status, 400);
  assert.equal((await anon('POST', '/api/apply', { ...body, consent: true })).status, 200);
  const row = db.prepare('SELECT consent_at, consent_version FROM applications WHERE phone = ?').get('9000000005');
  assert.ok(row.consent_at); assert.match(row.consent_version, /draft/);
});

test('an agent must agree to location tracking before going on duty, visiting or sending a location', async (t) => {
  const { agent, owner, shop } = await start(t);
  await agent('POST', '/api/login', { phone: '9000000002', pin: '5172' });
  assert.equal((await agent('POST', '/api/duty/start', HERE)).status, 403);
  assert.equal((await agent('POST', '/api/location', { lat: 1, lng: 1 })).status, 403);
  assert.equal((await agent('POST', '/api/bookings', { business_id: shop.id, outcome: 'not_interested', ...HERE })).status, 403);
  assert.equal((await agent('POST', '/api/consent', {})).status, 400);

  const yes = await agent('POST', '/api/consent', { tracking: true });
  assert.equal(yes.status, 200); assert.ok(yes.data.user.tracking_consent_at);
  assert.equal((await agent('POST', '/api/duty/start', HERE)).status, 200);

  // Withdrawing ends the duty session and blocks tracking again.
  const no = await agent('POST', '/api/consent', { tracking: false });
  assert.equal(no.data.user.tracking_consent_at, null);
  assert.equal((await agent('GET', '/api/duty')).data.on_duty, false);
  assert.equal((await agent('POST', '/api/duty/start', HERE)).status, 403);
  assert.equal((await owner('GET', '/api/users')).status, 200);
});

test('the owner must agree before a follow-up is queued, and a "do not contact" number gets nothing', async (t) => {
  const { agent, owner, shop } = await start(t);
  await agent('POST', '/api/login', { phone: '9000000002', pin: '5172' });
  await agent('POST', '/api/consent', { tracking: true });
  const visit = { business_id: shop.id, outcome: 'interested', budget_band: '10k_25k', package_key: 'website', contact_name: 'Meena', contact_phone: '9822011223', ...HERE };

  assert.equal((await agent('POST', '/api/bookings', visit)).status, 200);
  const followUps = () => owner('GET', '/api/outbox').then((r) => r.data.messages.filter((m) => m.purpose === 'shop_followup'));
  assert.equal((await followUps()).length, 0, 'no follow-up without the owner agreeing');

  // Owner agreed on a second visit: the follow-up waits for approval.
  await agent('POST', '/api/bookings', { ...visit, owner_agreed_contact: true });
  const queued = await followUps();
  assert.equal(queued.length, 1); assert.equal(queued[0].status, 'pending_approval');

  // The owner then asks us to stop. The waiting message is cancelled and nothing is sent.
  await agent('POST', '/api/bookings', { ...visit, owner_agreed_contact: true, owner_asked_stop: true });
  const after = (await followUps()).map((m) => m.status);
  assert.ok(after.includes('rejected'));
  assert.equal(sent.filter((m) => m.recipient === '9822011223').length, 0);
  const approve = await owner('POST', `/api/outbox/${queued[0].id}/approve`, {});
  assert.equal(approve.status, 409);
  assert.equal(sent.filter((m) => m.recipient === '9822011223').length, 0);
});

test('erasing a shop owner removes their details and stops future messages', async (t) => {
  const { agent, owner, shop, db } = await start(t);
  await agent('POST', '/api/login', { phone: '9000000002', pin: '5172' });
  await agent('POST', '/api/consent', { tracking: true });
  await agent('POST', '/api/bookings', { business_id: shop.id, outcome: 'interested', budget_band: '10k_25k', package_key: 'website',
    contact_name: 'Meena', contact_phone: '9822011223', notes: 'Has two kids at home', owner_agreed_contact: true, ...HERE });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM outbox WHERE recipient = ?').get('9822011223').n, 1);

  const r = await owner('POST', '/api/privacy/erase-phone', { phone: '98220 11223' });
  assert.equal(r.status, 200); assert.equal(r.data.erased_visits, 1);
  const b = db.prepare('SELECT contact_name, contact_phone, notes, summary FROM bookings').get();
  assert.equal(b.contact_name, null); assert.equal(b.contact_phone, null); assert.equal(b.notes, null);
  assert.doesNotMatch(b.summary, /Meena|9822011223/);
  assert.equal(db.prepare('SELECT phone, owner_name FROM businesses WHERE id = ?').get(shop.id).owner_name, null);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM outbox WHERE body NOT LIKE ? AND recipient = ?').get('[erased]', '9822011223').n, 0);
  assert.ok(db.prepare('SELECT 1 FROM contact_optouts WHERE phone = ?').get('9822011223'));
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'erase_contact'").get());
});

test('erasing an agent location history keeps pay and visit records', async (t) => {
  const { agent, owner, shop, db } = await start(t);
  await agent('POST', '/api/login', { phone: '9000000002', pin: '5172' });
  await agent('POST', '/api/consent', { tracking: true });
  const duty = await agent('POST', '/api/duty/start', HERE);
  await agent('POST', '/api/location', { points: [{ lat: HERE.lat + 0.001, lng: HERE.lng, at: Date.now() }] });
  await agent('POST', '/api/duty/stop', {});
  const agentId = db.prepare("SELECT id FROM users WHERE role = 'agent'").get().id;
  const before = db.prepare('SELECT COUNT(*) n FROM locations WHERE agent_id = ?').get(agentId).n;
  assert.ok(before >= 1, `had ${before} points (duty ${duty.status})`);
  await agent('POST', '/api/bookings', { business_id: shop.id, outcome: 'not_interested', ...HERE });
  const r = await owner('POST', `/api/privacy/erase-locations/${agentId}`, {});
  assert.equal(r.status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM locations WHERE agent_id = ?').get(agentId).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM bookings WHERE agent_id = ?').get(agentId).n, 1);
  assert.equal((await agent('POST', '/api/consent', { tracking: true })).status, 200);
  assert.equal((await agent('POST', '/api/optouts', { phone: '9822011223' })).status, 200);
});

test('a field partner can see their own data, without shop owners’ contact details', async (t) => {
  const { agent, shop, db } = await start(t);
  await agent('POST', '/api/login', { phone: '9000000002', pin: '5172' });
  await agent('POST', '/api/consent', { tracking: true });
  await agent('POST', '/api/duty/start', HERE);
  await agent('POST', '/api/location', { points: [{ lat: HERE.lat, lng: HERE.lng, at: Date.now() }] });
  await agent('POST', '/api/bookings', { business_id: shop.id, outcome: 'interested', budget_band: '10k_25k', package_key: 'website',
    contact_name: 'Meena', contact_phone: '9822011223', owner_agreed_contact: true, ...HERE });
  const copy = await agent('GET', '/api/privacy/my-data');
  assert.equal(copy.status, 200);
  assert.equal(copy.data.me.name, 'Ravi');
  assert.ok(copy.data.location_points.length >= 1);
  assert.equal(copy.data.visits[0].shop, 'Shree Salon');
  assert.doesNotMatch(JSON.stringify(copy.data), /9822011223|Meena/);
  assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'data_copy_self'").get());
});

test('the owner can copy everything held for one number, including a do-not-contact record', async (t) => {
  const { agent, owner, shop } = await start(t);
  await agent('POST', '/api/login', { phone: '9000000002', pin: '5172' });
  await agent('POST', '/api/consent', { tracking: true });
  await agent('POST', '/api/bookings', { business_id: shop.id, outcome: 'interested', budget_band: '10k_25k', package_key: 'website',
    contact_name: 'Meena', contact_phone: '9822011223', owner_agreed_contact: true, ...HERE });
  const before = await owner('GET', '/api/privacy/export?phone=98220%2011223');
  assert.equal(before.status, 200);
  assert.equal(before.data.visits.length, 1); assert.equal(before.data.visits[0].contact_name, 'Meena');
  assert.equal(before.data.do_not_contact, null);
  await owner('POST', '/api/optouts', { phone: '9822011223' });
  assert.equal((await owner('GET', '/api/privacy/export?phone=9822011223')).data.do_not_contact.reason, 'asked to stop');
  assert.equal((await agent('GET', '/api/privacy/export?phone=9822011223')).status, 403, 'only the owner can look up a number');
});

test('location points older than 30 days are deleted when the app starts', async (t) => {
  const db = openDb(':memory:'); ensureOwner(db, ENV, () => {});
  db.prepare("INSERT INTO users (name, phone, role, pin_hash) VALUES ('Ravi', '9000000002', 'agent', 'x')").run();
  const session = Number(db.prepare("INSERT INTO duty_sessions (agent_id) VALUES (2)").run().lastInsertRowid);
  const old = Date.now() - 31 * 86400000; const recent = Date.now() - 86400000;
  db.prepare('INSERT INTO locations (agent_id, session_id, lat, lng, at) VALUES (2, ?, 1, 1, ?)').run(session, old);
  db.prepare('INSERT INTO locations (agent_id, session_id, lat, lng, at) VALUES (2, ?, 1, 1, ?)').run(session, recent);
  const server = http.createServer(createApp({ db, env: ENV, adapter: { name: 'test', async send() { return {}; } } }));
  t.after(() => server.close());
  assert.deepEqual(db.prepare('SELECT at FROM locations').all().map((r) => r.at), [recent]);
});
