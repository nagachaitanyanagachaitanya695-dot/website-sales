'use strict';
/* global t, icon, shopfront, tracker */
// Core of the app: talking to the server (or to the phone's own engine), page switching, dialogs, login and first open.
const phone = window.phoneEngine || null; // present only in the app that works by itself (see android-app/engine)
const state = { user: null, catalog: null, pos: null, radius: Number(localStorage.getItem('radius')) || 2 };
const mountPoint = document.getElementById('view');
let view = mountPoint; // each render builds into a fresh detached node, mounted only if still current
let renderGen = 0;
function put(...nodes) { view.append(...nodes.flat().filter((n) => n !== null && n !== undefined && n !== false)); }
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const inr = (n) => rupees.format(Number(n) || 0);

// ---------- helpers ----------
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
async function api(path, opts = {}) {
  let status; let data;
  if (phone) ({ status, data } = await phone.request(path, opts));
  else {
    const res = await fetch(path, { method: opts.method || 'GET', headers: opts.body ? { 'Content-Type': 'application/json' } : {},
      body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
    status = res.status; data = await res.json().catch(() => ({}));
  }
  if (status === 401 && !['/api/login', '/api/me'].includes(path)) { state.user = null; render(); }
  if (status >= 400) throw Object.assign(new Error(data.error || `Error ${status}`), { status });
  return data;
}
const post = (path, body = {}) => api(path, { method: 'POST', body });
let toastTimer;
function toast(msg, isError) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = ''; }, isError ? 5000 : 3000);
}
function formData(form) { return Object.fromEntries(new FormData(form).entries()); }
function dist(m) { return m == null ? '' : m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`; }
const toDate = (s) => new Date(s.replace(' ', 'T') + 'Z');
function when(s) {
  const d = toDate(s); const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return days === 0 ? `Today, ${time}` : days === 1 ? `Yesterday, ${time}` : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) + `, ${time}`;
}
function mobile(p) { return String(p || '').replace('-field', ''); }
function pkgName(key) { return state.catalog?.packages.find((p) => p.key === key)?.name || ''; }
function field(label, input, hint) { return h('label', { class: 'field' }, h('span', { text: label }), input, hint ? h('small', { text: hint }) : null); }
function select(name, options, value, extra = {}) {
  return h('select', { name, ...extra }, options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value ?? '') }, l)));
}
function chips(options, value, onPick) {
  const row = h('div', { class: 'chips', role: 'group' }, options.map(([v, l]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(v === value), onclick: (e) => {
    row.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === e.currentTarget))); onPick(v);
  } }, l)));
  return row;
}
function guard(fn) { return async (e) => { e?.preventDefault?.(); const btn = e?.submitter || (e?.type === 'submit' ? e.target.querySelector('[type=submit]') : e?.currentTarget);
  if (btn && btn.disabled !== undefined) btn.disabled = true;
  try { await fn(e); } catch (err) { toast(err.message, true); } finally { if (btn && btn.disabled !== undefined) btn.disabled = false; } }; }
function askPosition(options) {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }), () => resolve(null), options);
  });
}
// Exact position first. Indoors that often fails, so then take a rougher one.
async function getPosition() {
  if (!navigator.geolocation) return null;
  const p = await askPosition({ enableHighAccuracy: true, timeout: 9000, maximumAge: 30000 }) || await askPosition({ enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 });
  if (p) localStorage.setItem('lastPos', JSON.stringify(p));
  return p;
}
function empty(title, text, action) { return h('div', { class: 'empty' }, shopfront({ category: '' }), h('h2', { text: title }), h('p', { text }), action || null); }
function tag(status) { return h('span', { class: 'tag ' + status, text: t(status) }); }

// A panel that slides up from the bottom. Resolves with what was picked, or null if closed.
function ask({ title, text, body, actions }) {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const back = () => done(null);
    const done = (v) => { window.removeEventListener('popstate', back); document.removeEventListener('keydown', esc); wrap.remove(); if (before && before.focus) before.focus(); resolve(v); };
    const esc = (e) => { if (e.key === 'Escape') done(null); };
    const form = h('form', { class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onsubmit: (e) => {
      e.preventDefault(); const v = e.submitter ? e.submitter.value : actions[0][0]; done(body ? { action: v, ...formData(form) } : v);
    } }, h('h2', { text: title }), text ? h('p', { text }) : null, body || null,
    h('div', { class: 'panel-actions' }, actions.map(([v, l, cls]) => h('button', { type: 'submit', value: v, class: cls || 'primary' }, l)),
      h('button', { type: 'button', class: 'quiet', onclick: () => done(null) }, 'Cancel')));
    const wrap = h('div', { class: 'panel-wrap', onclick: (e) => { if (e.target === wrap) done(null); } }, form);
    document.body.append(wrap); document.addEventListener('keydown', esc); window.addEventListener('popstate', back);
    (form.querySelector('input,textarea') || form.querySelector('button')).focus();
  });
}

// ---------- pages ----------
const TABS = {
  agent: [['shops', 'store'], ['add', 'plus'], ['earnings', 'wallet'], ['visits', 'list'], ['me', 'user']],
  admin: [['today', 'map'], ['leads', 'list'], ['team', 'users'], ['more', 'more']],
  owner: [['today', 'map'], ['leads', 'list'], ['approve', 'send'], ['team', 'users'], ['more', 'more']],
};
// Pages reached from another page: [who can open it, which tab stays lit].
const SUBPAGES = { shop: 'shops', join: 'team', payouts: 'more', businesses: 'more', settings: 'more', shops: 'more', visits: 'more', add: 'more', privacy: 'more' };
const VIEWS = {};        // name → function that builds the page
const PUBLIC_VIEWS = {}; // for people who are not logged in (apply page)
const cleanups = [];     // run before every re-render (close live streams, remove maps)
function onCleanup(fn) { cleanups.push(fn); }
let mountedQueue = [];   // work that needs the page on screen (maps measure their size)
function whenMounted(el, fn) { if (el.isConnected) fn(); else mountedQueue.push(() => { if (el.isConnected) fn(); }); }
function route() { const [name, arg] = location.hash.replace(/^#\/?/, '').split('/'); return { name, arg }; }
function go(path) { if (location.hash === '#/' + path) render(); else location.hash = '#/' + path; }
function pageHead(title, sub, back) {
  return h('header', { class: 'head' }, back ? h('a', { href: back, class: 'round', 'aria-label': 'Back' }, icon('back')) : null,
    h('div', {}, h('h1', { text: title }), sub ? h('p', { text: sub }) : null));
}

async function render() {
  const nav = document.getElementById('tabs');
  const gen = ++renderGen;
  while (cleanups.length) { try { cleanups.pop()(); } catch { /* ignore */ } }
  view = document.createElement('div'); mountedQueue = [];
  const mount = () => {
    if (gen !== renderGen) return;
    mountPoint.replaceChildren(view); window.scrollTo(0, 0); mountPoint.focus({ preventScroll: true });
    const q = mountedQueue; mountedQueue = []; q.forEach((fn) => fn());
  };
  if (!state.user) {
    nav.classList.add('hidden'); document.body.className = 'signed-out';
    const { name } = route();
    if (PUBLIC_VIEWS[name]) await PUBLIC_VIEWS[name](); else if (phone && !(await phone.hasAccount())) renderWelcome(); else renderLogin();
    return mount();
  }
  if (!state.catalog) state.catalog = await api('/api/catalog');
  // A field partner must agree to location tracking before anything else in the app (the privacy page stays open).
  if (state.user.role === 'agent' && !state.user.tracking_consent_at && route().name !== 'privacy') {
    nav.classList.add('hidden'); document.body.className = 'signed-out';
    await renderConsent();
    return mount();
  }
  const myTabs = TABS[state.user.role];
  let { name, arg } = route();
  const isTab = myTabs.some(([k]) => k === name);
  if (!isTab && !(SUBPAGES[name] && VIEWS[name])) { name = myTabs[0][0]; arg = undefined; history.replaceState(null, '', '#/' + name); }
  if (gen !== renderGen) return;
  document.body.className = 'signed-in page-' + name;
  const lit = isTab || myTabs.some(([k]) => k === name) ? name : myTabs.some(([k]) => k === SUBPAGES[name]) ? SUBPAGES[name] : 'more';
  nav.replaceChildren(...myTabs.map(([k, ic]) => h('a', { href: '#/' + k, class: k === 'add' ? 'add' : null, 'aria-current': k === lit ? 'page' : null }, h('span', {}, icon(ic)), t('tab_' + k))));
  nav.classList.remove('hidden');
  try { await VIEWS[name](arg); } catch (err) { put(h('div', { class: 'body' }, empty('This page did not open', err.message, h('button', { class: 'primary', type: 'button', onclick: render }, 'Try again')))); }
  mount();
}
window.addEventListener('hashchange', render);

// The Android app calls this when the phone's back button is pressed. false = nothing left to go back to.
window.onPhoneBack = () => {
  const panel = document.querySelector('.panel-wrap');
  if (panel) { panel.click(); return true; }
  const { name } = route();
  if (!state.user) { if (name) { go(''); return true; } return false; }
  if (name === 'shop' && !document.querySelector('.finish') && history.state && history.state.step !== undefined) { history.back(); return true; }
  const tabs = TABS[state.user.role].map(([k]) => k);
  if (name === tabs[0] || !name) return false;
  go(tabs.includes(name) || !tabs.includes(SUBPAGES[name]) ? tabs[0] : SUBPAGES[name]);
  return true;
};

async function logOut() { await post('/api/logout'); state.user = null; state.catalog = null; location.hash = ''; render(); }
async function enter(user) {
  state.user = user; state.catalog = null;
  if (user.role === 'agent') await tracker.resume();
  go(TABS[user.role][0][0]);
}

// ---------- first open (the app that works by itself) ----------
function street() {
  return h('div', { class: 'street' }, shopfront({ category: 'Salon' }), shopfront({ name: 'Your next shop', category: 'Electronics', painted: true, big: true }), shopfront({ category: 'Sweets' }));
}
function renderWelcome() {
  put(h('section', { class: 'welcome' }, street(),
    h('h1', { text: 'Find shops with no website. Get them one. Get paid.' }),
    h('form', { onsubmit: guard(async (e) => {
      await phone.setup(formData(e.target));
      await enter((await api('/api/me')).user);
    }) },
    field('Your name', h('input', { name: 'name', autocomplete: 'name', required: true })),
    field('Mobile number', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', autocomplete: 'tel-national', maxlength: 14, required: true })),
    field('City', h('input', { name: 'city', autocomplete: 'address-level2', required: true })),
    h('button', { class: 'primary wide', type: 'submit' }, 'Find shops near me'))));
}
function renderLogin() {
  if (phone) { // the account is on this phone, so there is nothing to type
    put(h('section', { class: 'welcome' }, street(), h('h1', { text: 'Welcome back' }),
      h('div', { class: 'stack' }, h('button', { class: 'primary wide', type: 'button', onclick: guard(async () => { await phone.switchTo('agent'); await enter((await api('/api/me')).user); }) }, 'Open the app'))));
    return;
  }
  put(h('section', { class: 'welcome' }, street(), h('h1', { text: 'Log in to start visiting shops' }),
    h('form', { onsubmit: guard(async (e) => { await enter((await post('/api/login', formData(e.target))).user); }) },
      field('Mobile number', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', autocomplete: 'username', required: true })),
      field('PIN', h('input', { name: 'pin', type: 'password', inputmode: 'numeric', autocomplete: 'current-password', pattern: '\\d{4,8}', required: true })),
      h('button', { class: 'primary wide', type: 'submit' }, 'Log in'),
      h('a', { class: 'textlink', href: '#/join' }, 'New here? Apply to become a field partner'))));
}
