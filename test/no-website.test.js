'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { openDb } = require('../src/db');
const { createApp, ensureOwner } = require('../src/app');
const { toShop, buildQuery } = require('../src/discover');

const ENV = { SESSION_SECRET: 'x'.repeat(40), OWNER_PHONE: '9000000001', OWNER_PIN: '2580' };
const HERE = { lat: 18.5204, lng: 73.8567 };
const node = (id, tags, d = 0.001) => ({ type: 'node', id, lat: HERE.lat + d, lon: HERE.lng, tags });

async function start(t, fetchImpl) {
  const db = openDb(':memory:'); ensureOwner(db, ENV, () => {});
  const server = http.createServer(createApp({ db, env: ENV, fetchImpl }));
  await new Promise((r) => server.listen(0, r)); t.after(() => server.close());
  const client = () => { let cookie = ''; return async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json() };
  }; };
  const owner = client(); const agent = client();
  await owner('POST', '/api/login', { phone: '9000000001', pin: '2580' });
  await owner('PUT', '/api/privacy/business', { company: 'Asha Web Services', contact_name: 'Asha', phone: '9000000001' });
  await owner('POST', '/api/users', { name: 'Ravi', phone: '9000000002', pin: '5172', role: 'agent', agent_type: 'freelancer', city: 'Pune' });
  assert.equal((await agent('POST', '/api/login', { phone: '9000000002', pin: '5172' })).status, 200);
  await agent('POST', '/api/consent', { tracking: true });
  return { db, owner, agent };
}
const nearby = async (who) => (await who('GET', `/api/nearby?lat=${HERE.lat}&lng=${HERE.lng}&radius_km=2`)).data.businesses.map((b) => b.name);

test('shops are found once, never with a website, and the exact position is not sent', async (t) => {
  const asked = [];
  const { agent } = await start(t, async (_url, o) => { asked.push(decodeURIComponent(o.body)); return { ok: true, json: async () => ({ elements: [
    node(1, { name: 'Ganesh Kirana', shop: 'convenience', phone: '+91 98220 11223' }), node(2, { name: 'Online Cafe', amenity: 'cafe', website: 'https://x.example' }), node(3, { shop: 'yes' })] }) }; });
  const spot = { lat: 18.52043, lng: 73.85674, radius_km: 2 };
  assert.equal((await agent('POST', '/api/businesses/discover', spot)).data.added, 1);
  assert.equal((await agent('POST', '/api/businesses/discover', spot)).data.fresh, true);
  assert.equal(asked.length, 1);
  assert.ok(!asked[0].includes('18.52043') && asked[0].includes('[!"website"]'));
  assert.deepEqual(await nearby(agent), ['Ganesh Kirana']);
});

test('a failed or timed-out search says so and is tried again next time', async (t) => {
  let remark = 'runtime error: Query timed out';
  const { agent } = await start(t, async () => ({ ok: true, json: async () => ({ remark, elements: remark ? [] : [node(1, { name: 'A', shop: 'yes' })] }) }));
  assert.equal((await agent('POST', '/api/businesses/discover', { ...HERE })).status, 502);
  remark = undefined;
  assert.equal((await agent('POST', '/api/businesses/discover', { ...HERE })).data.added, 1);
});

test('agents add shops without a website only, and those visits are pointed out to the owner', async (t) => {
  const { owner, agent } = await start(t);
  const shop = { name: 'Asha Tailors', category: 'Clothes', area: 'Kasba', city: 'Pune', ...HERE };
  assert.equal((await agent('POST', '/api/businesses', { ...shop, has_website: 'yes' })).status, 400);
  assert.equal((await agent('POST', '/api/businesses', { ...shop, lat: null, lng: null })).status, 400);
  const { data } = await agent('POST', '/api/businesses', { ...shop, has_website: 'no' });
  assert.equal((await agent('POST', '/api/businesses', { ...shop, has_website: 'no' })).status, 409);
  await agent('POST', '/api/bookings', { business_id: data.business.id, outcome: 'interested', budget_band: 'not_sure', package_key: 'website', contact_phone: '9822011223', ...HERE });
  assert.match((await owner('GET', '/api/bookings')).data.bookings[0].pay_note, /Agent added this shop/);
});

test('"they already have a website" takes the shop off the list, and the list is limited by distance', async (t) => {
  const { owner, agent } = await start(t);
  const a = await owner('POST', '/api/businesses', { name: 'Near', category: 'Shop', area: 'X', city: 'Pune', ...HERE });
  await owner('POST', '/api/businesses', { name: 'Far', category: 'Shop', area: 'X', city: 'Pune', lat: HERE.lat + 1, lng: HERE.lng });
  assert.deepEqual(await nearby(agent), ['Near']);
  assert.equal((await agent('POST', `/api/businesses/${a.data.business.id}/has-website`, {})).status, 200);
  assert.deepEqual(await nearby(agent), []);
});

test('map tags are read into a shop', () => {
  const s = toShop(node(9, { name: 'दवा', 'name:en': 'Patil Medical', amenity: 'pharmacy', phone: '020 2445 0000; 098220-11223' }), 'Pune');
  assert.equal(s.name, 'Patil Medical'); assert.equal(s.category, 'Pharmacy'); assert.equal(s.phone, '9822011223'); assert.equal(s.city, 'Pune');
  assert.match(buildQuery(1, 2, 500), /around:500,1,2/);
});
