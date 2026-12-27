// Runs the real server code (src/) inside the app, so it opens straight away with no website or server to set up.
// Everything is kept on this phone. When the app is built with APP_SERVER_URL this file is not included at all.
// Keep sql.js at 1.8: newer ones need BigInt in WebAssembly, which old phones (Android WebView 83) do not have.
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import wasmBinary from 'sql.js/dist/sql-wasm.wasm';
import { setSql, opened } from './sqlite.js';
import { Buffer } from 'buffer/';
import dbModule from '../../src/db.js';
import appModule from '../../src/app.js';
import authModule from '../../src/auth.js';
import legalModule from '../../src/legal.js';

const { openDb } = dbModule; const { createApp, ensureOwner } = appModule; const { makeSessions, normalizePhone, hashPin } = authModule; const { makeBusiness } = legalModule;

// ---------- storage ----------
const idb = new Promise((resolve, reject) => {
  const r = indexedDB.open('website-sales', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
});
async function kv(mode, fn) {
  const store = await idb;
  return new Promise((resolve, reject) => {
    const tx = store.transaction('kv', mode); const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
}
const load = (k) => kv('readonly', (s) => s.get(k));
const save = (k, v) => kv('readwrite', (s) => s.put(v, k));

let db; let handler; let secret; let cookie = localStorage.getItem('sid') || '';
let dirty = false; let saving = Promise.resolve(); let timer = null;
function flush() {
  clearTimeout(timer); timer = null;
  if (!dirty) return saving;
  dirty = false; const bytes = db.bytes();
  saving = saving.catch(() => {}).then(() => save('db', bytes));
  return saving;
}
function markDirty() { dirty = true; if (!timer) timer = setTimeout(flush, 4000); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && db) flush(); });

// On a phone the person using the app is the business. Fill in the privacy notice with the details they typed, once.
function fillBusiness() {
  const owner = db.prepare(`SELECT name, phone FROM users WHERE role = 'owner'`).get();
  const business = makeBusiness(db, normalizePhone);
  if (owner && !business.get()) business.set({ company: owner.name, contact_name: owner.name, phone: owner.phone });
}
function start() {
  fillBusiness();
  const owner = db.prepare(`SELECT phone FROM users WHERE role = 'owner'`).get();
  handler = createApp({ db, env: { SESSION_SECRET: secret, OWNER_WHATSAPP: owner ? owner.phone : '', GOOGLE_MAPS_API_KEY: __MAPS_KEY__ } });
}

const ready = (async () => {
  setSql(await initSqlJs({ wasmBinary: wasmBinary.buffer }));
  secret = await load('secret');
  if (!secret) { secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex'); await save('secret', secret); }
  const bytes = await load('db');
  db = openDb(bytes || ':memory:');
  opened.db.onWrite = markDirty;
  start();
})();

// ---------- a request, without a network ----------
function call(method, path, body, stream) {
  return new Promise((resolve, reject) => {
    const listeners = {};
    const req = { method, url: path, headers: { cookie, 'content-type': 'application/json' }, socket: { remoteAddress: 'phone' }, destroy() {},
      on(ev, fn) {
        if (ev === 'data' && body !== undefined) setTimeout(() => fn(Buffer.from(JSON.stringify(body))), 0);
        if (ev === 'end') setTimeout(fn, 0);
      } };
    const res = { status: 200,
      setHeader(k, v) { if (k === 'Set-Cookie') { cookie = v.split(';')[0]; localStorage.setItem('sid', cookie); } },
      writeHead(s) { this.status = s; },
      write(chunk) { if (stream) stream(chunk); },
      on(ev, fn) { listeners[ev] = fn; },
      end(json) { resolve({ status: this.status, data: json ? JSON.parse(json) : {} }); } };
    if (stream) resolve(() => listeners.close && listeners.close());
    handler(req, res).catch(reject);
  });
}

async function request(path, { method = 'GET', body } = {}) {
  await ready;
  const r = await call(method, path, method === 'GET' ? undefined : body || {});
  // Anything the agent did is written to the phone before we say it worked. GPS points can wait a few seconds.
  if (method !== 'GET' && path !== '/api/location' && r.status < 400) await flush();
  return r;
}

// Same shape as EventSource, for the owner's live map.
function stream(path) {
  const on = {}; let stop = null; let closed = false;
  ready.then(() => call('GET', path, undefined, (chunk) => {
    const m = /^event: (\w+)\ndata: (.*)\n\n$/s.exec(chunk);
    if (m && on[m[1]]) on[m[1]]({ data: m[2] });
  })).then((s) => { stop = s; if (closed) stop(); });
  return { addEventListener(ev, fn) { on[ev] = fn; }, close() { closed = true; if (stop) stop(); } };
}

// ---------- first open, and switching between the two sides of the app ----------
async function switchTo(role) {
  await ready;
  const u = db.prepare('SELECT id, session_ver FROM users WHERE role = ? ORDER BY id LIMIT 1').get(role);
  cookie = 'sid=' + makeSessions(secret).issue(u.id, u.session_ver); localStorage.setItem('sid', cookie);
}
async function setup({ name, phone, city }) {
  await ready;
  const mobile = normalizePhone(phone); const who = String(name || '').trim().slice(0, 80);
  if (!who) throw new Error('Enter your name');
  if (!mobile) throw new Error('Enter your 10-digit mobile number');
  if (!db.prepare('SELECT id FROM users LIMIT 1').get()) {
    ensureOwner(db, { OWNER_PHONE: mobile, OWNER_NAME: who }, () => {});
    // The same person does the field work. A phone number can belong to one account only, so this one is marked.
    db.prepare(`INSERT INTO users (name, phone, role, agent_type, city, pin_hash) VALUES (?, ?, 'agent', 'freelancer', ?, ?)`)
      .run(who, `${mobile}-field`, String(city || '').trim().slice(0, 60) || null, hashPin(Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex')));
  }
  start(); await switchTo('agent'); dirty = true; await flush();
}
async function hasAccount() { await ready; return Boolean(db.prepare('SELECT id FROM users LIMIT 1').get()); }

window.phoneEngine = { request, stream, setup, switchTo, hasAccount, ready };
