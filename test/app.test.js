'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { openDb } = require('../src/db');
const { createApp, ensureOwner } = require('../src/app');
const { hashPin } = require('../src/auth');
const { parseLatLng, distanceMeters, directionsUrl } = require('../src/geo');
const { fitsBudget, getPackage, formatINR } = require('../src/catalog');
const { whatsappCloudAdapter } = require('../src/messaging');

const ENV = { SESSION_SECRET: 'x'.repeat(40), OWNER_PHONE: '9000000001', OWNER_PIN: '2580', OWNER_WHATSAPP: '9000000001' };

async function startServer(adapter) {
  const db = openDb(':memory:');
  ensureOwner(db, ENV, () => {});
  const sent = [];
  const fake = adapter || { name: 'fake', async send(m) { sent.push(m); return { status: 'sent', providerRef: 'ref-' + m.id }; } };
  const server = http.createServer(createApp({ db, env: ENV, adapter: fake }));
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    return async (method, path, body) => {
      const res = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie },
        body: body ? JSON.stringify(body) : undefined });
      const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
      return { status: res.status, data: await res.json() };
    };
  };
  return { db, sent, server, client };
}

test('full flow: admin adds business, agent visits, owner approves message', async (t) => {
  const { db, sent, server, client } = await startServer();
  t.after(() => server.close());
  const owner = client(); const agent = client();

  assert.equal((await owner('POST', '/api/login', { phone: '+91 90000 00001', pin: '2580' })).status, 200);

  await owner('PUT', '/api/privacy/business', { company: 'Asha Web Services', contact_name: 'Asha', phone: '9000000001' });
  const add = await owner('POST', '/api/users', { name: 'Ravi', phone: '9000000002', pin: '5172', role: 'agent', agent_type: 'freelancer', city: 'Pune' });
  assert.equal(add.status, 200); assert.equal(add.data.user.agent_type, 'freelancer');

  const biz = await owner('POST', '/api/businesses', { name: 'Shree Salon', category: 'Salon', city: 'Pune', area: 'Kothrud',
    phone: '9000000003', maps_link: 'https://www.google.com/maps/place/x/@18.5074,73.8077,17z' });
  assert.equal(biz.status, 200); assert.equal(biz.data.business.lat, 18.5074);
  await owner('POST', '/api/businesses', { name: 'Far Away Shop', city: 'Pune', area: 'Hinjewadi', lat: 18.59, lng: 73.73 });

  assert.equal((await agent('POST', '/api/login', { phone: '9000000002', pin: '5172' })).status, 200);
  await agent('POST', '/api/consent', { tracking: true });
  assert.equal((await agent('GET', '/api/businesses')).status, 403, 'agents cannot use admin list');
  const near = await agent('GET', '/api/nearby?lat=18.5080&lng=73.8080&radius_km=2');
  assert.deepEqual(near.data.businesses.map((b) => b.name), ['Shree Salon']);
  assert.match(near.data.businesses[0].directions_url, /^https:\/\/www\.google\.com\/maps\/dir\//);

  const missing = await agent('POST', '/api/bookings', { business_id: biz.data.business.id, outcome: 'interested', package_key: 'website' });
  assert.equal(missing.status, 400); assert.match(missing.data.error, /budget/);

  const booking = await agent('POST', '/api/bookings', { business_id: biz.data.business.id, outcome: 'interested', budget_band: '10k_25k',
    package_key: 'whatsapp_bot', contact_name: 'Meena', contact_phone: '9000000003', owner_agreed_contact: true, lat: 18.5075, lng: 73.8078 });
  assert.equal(booking.status, 200);
  assert.match(booking.data.booking.summary, /Budget: ₹10,000 – ₹25,000/);
  assert.match(booking.data.booking.summary, /Package: WhatsApp Bot/);
  assert.ok(booking.data.booking.distance_m < 50);

  // Messages are only queued — nothing sent yet.
  const queued = db.prepare('SELECT * FROM outbox ORDER BY id').all();
  assert.deepEqual(queued.map((m) => [m.purpose, m.status]), [['owner_summary', 'pending_approval'], ['shop_followup', 'pending_approval']]);
  assert.equal(sent.length, 0);

  assert.equal((await agent('POST', `/api/outbox/${queued[0].id}/approve`, {})).status, 403, 'agents cannot approve');
  assert.equal(sent.length, 0);

  const ok = await owner('POST', `/api/outbox/${queued[0].id}/approve`, {});
  assert.equal(ok.status, 200); assert.equal(ok.data.message.status, 'sent'); assert.equal(sent.length, 1);
  assert.equal((await owner('POST', `/api/outbox/${queued[0].id}/approve`, {})).status, 409, 'cannot send twice');
  assert.equal((await owner('POST', `/api/outbox/${queued[1].id}/reject`, {})).status, 200);
  assert.equal(sent.length, 1, 'rejected message never sent');

  const stats = await owner('GET', '/api/stats');
  assert.equal(stats.data.leads_total, 1); assert.equal(stats.data.pending_messages, 0);
  const list = await owner('GET', '/api/bookings?range=today');
  assert.equal(list.data.bookings.length, 1);
});

test('auth: wrong PIN lockout, CSRF content-type guard, deactivated users', async (t) => {
  const { db, server, client } = await startServer();
  t.after(() => server.close());
  db.prepare(`INSERT INTO users (name, phone, role, agent_type, pin_hash, active) VALUES ('X','9000000009','agent','staff',?,0)`).run(hashPin('1111'));
  const c = client();
  assert.equal((await c('POST', '/api/login', { phone: '9000000009', pin: '1111' })).status, 401);
  for (let i = 0; i < 5; i++) await c('POST', '/api/login', { phone: '9000000001', pin: '9999' });
  assert.equal((await c('POST', '/api/login', { phone: '9000000001', pin: '2580' })).status, 429);
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/api/login`, { method: 'POST', body: 'phone=1', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.equal(res.status, 415);
});

test('helpers', () => {
  assert.deepEqual(parseLatLng('12.9716, 77.5946'), { lat: 12.9716, lng: 77.5946 });
  assert.equal(parseLatLng('hello'), null);
  assert.ok(Math.abs(distanceMeters(12.9716, 77.5946, 13.0827, 80.2707) - 290000) < 10000); // Bengaluru–Chennai
  assert.match(directionsUrl({ name: 'A', city: 'Pune', area: 'Kothrud' }), /destination=A%2C%20Kothrud%2C%20Pune%2C%20India/);
  assert.equal(fitsBudget(getPackage('website'), 'under_10k'), false);
  assert.equal(fitsBudget(getPackage('call_answering'), 'under_10k'), true);
  assert.equal(fitsBudget(getPackage('website'), 'not_sure'), null);
  assert.equal(formatINR(100000), '₹1,00,000');
});

test('whatsapp cloud adapter builds the right request and surfaces errors', async () => {
  const calls = [];
  const ok = whatsappCloudAdapter({ token: 'T', phoneNumberId: '123', fetchImpl: async (url, init) => {
    calls.push({ url, init }); return { ok: true, json: async () => ({ messages: [{ id: 'wamid.1' }] }) }; } });
  assert.deepEqual(await ok.send({ channel: 'whatsapp', recipient: '9000000003', body: 'hi' }), { status: 'sent', providerRef: 'wamid.1' });
  assert.equal(calls[0].url, 'https://graph.facebook.com/v21.0/123/messages');
  assert.equal(JSON.parse(calls[0].init.body).to, '919000000003');
  const bad = whatsappCloudAdapter({ token: 'T', phoneNumberId: '1', fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'bad token' } }) }) });
  await assert.rejects(bad.send({ channel: 'whatsapp', recipient: '9000000003', body: 'x' }), /bad token/);
});

test('security: new PIN or switch-off ends old logins; weak PINs refused; roles enforced on the server', async (t) => {
  const { server, client } = await startServer();
  t.after(() => server.close());
  const owner = client(); const agentPhone1 = client(); const agentPhone2 = client(); const stranger = client();
  await owner('POST', '/api/login', { phone: '9000000001', pin: '2580' });
  await owner('PUT', '/api/privacy/business', { company: 'Asha Web Services', contact_name: 'Asha', phone: '9000000001' });
  for (const weak of ['1234', '0000', '9876', '123456']) {
    assert.equal((await owner('POST', '/api/users', { name: 'W', phone: '9000000040', pin: weak })).status, 400, weak);
  }
  const { data } = await owner('POST', '/api/users', { name: 'Asha', phone: '9000000041', pin: '7302', role: 'agent' });
  await agentPhone1('POST', '/api/login', { phone: '9000000041', pin: '7302' });
  await agentPhone1('POST', '/api/consent', { tracking: true });
  await agentPhone2('POST', '/api/login', { phone: '9000000041', pin: '7302' });
  assert.equal((await agentPhone1('GET', '/api/me')).status, 200);

  // Hole 1: an agent (or a stranger) cannot open owner/admin data, even by typing the address.
  for (const [m, p] of [['GET', '/api/users'], ['GET', '/api/bookings'], ['GET', '/api/outbox'], ['GET', '/api/settings'], ['GET', '/api/live']]) {
    assert.equal((await agentPhone1(m, p)).status, 403, p);
    assert.equal((await stranger(m, p)).status, 401, p);
  }
  // Hole 8: an agent cannot make themselves admin or owner.
  assert.equal((await agentPhone1('PATCH', `/api/users/${data.user.id}`, { role: 'owner' })).status, 403);
  assert.equal((await stranger('POST', '/api/apply', { name: 'X', phone: '9000000042', role: 'owner', consent: true, adult: true })).status, 200);
  assert.equal((await owner('GET', '/api/users')).data.users.find((u) => u.phone === '9000000042'), undefined);

  // Lost phone: owner sets a new PIN -> both phones are logged out at once.
  assert.equal((await owner('PATCH', `/api/users/${data.user.id}`, { pin: '6149' })).status, 200);
  assert.equal((await agentPhone1('GET', '/api/me')).status, 401);
  assert.equal((await agentPhone2('GET', '/api/me')).status, 401);
  await agentPhone1('POST', '/api/login', { phone: '9000000041', pin: '6149' });
  assert.equal((await agentPhone1('GET', '/api/me')).status, 200);
  // Switching an account off ends its logins too.
  await owner('PATCH', `/api/users/${data.user.id}`, { active: false });
  assert.equal((await agentPhone1('GET', '/api/me')).status, 401);
});

test('security: PIN guessing across many numbers from one network is stopped', async (t) => {
  const { server, client } = await startServer();
  t.after(() => server.close());
  const c = client();
  for (let i = 0; i < 30; i++) await c('POST', '/api/login', { phone: `90000002${String(i).padStart(2, '0')}`, pin: '2468' });
  // Even the real owner PIN is refused from that network for now.
  assert.equal((await c('POST', '/api/login', { phone: '9000000001', pin: '2580' })).status, 429);
});
