'use strict';
/* global t */
const state = { user: null, catalog: null, pos: null, radius: 5 };
const mountPoint = document.getElementById('view');
let view = mountPoint; // each render builds into a fresh detached node, mounted only if still current
let renderGen = 0;
function put(...nodes) { view.append(...nodes.filter((n) => n !== null && n !== undefined && n !== false)); }
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 0 });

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
  const res = await fetch(path, { method: opts.method || 'GET', headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !['/api/login', '/api/me'].includes(path)) { state.user = null; render(); }
  if (!res.ok) throw Object.assign(new Error(data.error || `Error ${res.status}`), { status: res.status });
  return data;
}
let toastTimer;
function toast(msg, isError) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.className = 'show' + (isError ? ' error' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = ''; }, 4000);
}
function formData(form) { return Object.fromEntries(new FormData(form).entries()); }
function km(m) { return m == null ? '' : m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`; }
function when(s) { return new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }); }
function pkgName(key) { return state.catalog?.packages.find((p) => p.key === key)?.name || '—'; }
function field(label, input) { return h('label', { class: 'field' }, h('span', { text: label }), input); }
function select(name, options, value, extra = {}) {
  return h('select', { name, ...extra }, options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value ?? '') }, l)));
}
function guard(fn) { return async (e) => { e?.preventDefault?.(); const btn = e?.submitter || e?.currentTarget;
  if (btn && btn.disabled !== undefined) btn.disabled = true;
  try { await fn(e); } catch (err) { toast(err.message, true); } finally { if (btn && btn.disabled !== undefined) btn.disabled = false; } }; }
function getPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });
}

// ---------- navigation ----------
const TABS = {
  agent: [['nearby', 'tab_nearby'], ['earnings', 'tab_earnings'], ['mine', 'tab_my_visits']],
  admin: [['live', 'tab_live'], ['businesses', 'tab_businesses'], ['team', 'tab_team'], ['bookings', 'tab_bookings'], ['nearby', 'tab_nearby']],
  owner: [['live', 'tab_live'], ['bookings', 'tab_bookings'], ['approvals', 'tab_approvals'], ['payouts', 'tab_payouts'],
    ['team', 'tab_team'], ['businesses', 'tab_businesses'], ['settings', 'tab_settings']],
};
const VIEWS = {};       // name → render function; map.js and money.js add theirs
const PUBLIC_VIEWS = {}; // views for people who are not logged in (join page)
const cleanups = [];    // run before every re-render (close live streams, remove maps)
function onCleanup(fn) { cleanups.push(fn); }
let mountedQueue = [];  // work that needs the page on screen (maps measure their size)
function whenMounted(el, fn) { if (el.isConnected) fn(); else mountedQueue.push(() => { if (el.isConnected) fn(); }); }
function route() { const [name, arg] = location.hash.replace(/^#\/?/, '').split('/'); return { name, arg }; }
function go(path) { location.hash = '#/' + path; }

async function render() {
  const tabs = document.getElementById('tabs');
  const logout = document.getElementById('logout');
  const gen = ++renderGen;
  while (cleanups.length) { try { cleanups.pop()(); } catch { /* ignore */ } }
  view = document.createElement('div');
  view.className = 'view-enter';
  mountedQueue = [];
  const mount = () => { if (gen === renderGen) { mountPoint.replaceChildren(view); mountPoint.focus({ preventScroll: true }); fx.enhance(view); const q = mountedQueue; mountedQueue = []; q.forEach((fn) => fn()); } };
  if (!state.user) {
    tabs.replaceChildren(); logout.classList.add('hidden');
    const { name } = route();
    if (PUBLIC_VIEWS[name]) await PUBLIC_VIEWS[name](); else renderLogin();
    return mount();
  }
  logout.classList.remove('hidden');
  if (!state.catalog) state.catalog = await api('/api/catalog');
  const myTabs = TABS[state.user.role];
  let { name, arg } = route();
  if (name !== 'visit' && !myTabs.some(([k]) => k === name)) { name = myTabs[0][0]; history.replaceState(null, '', '#/' + name); }
  if (gen !== renderGen) return;
  tabs.replaceChildren();
  for (const [k, label] of myTabs) tabs.append(h('a', { href: '#/' + k, class: k === name ? 'active' : null }, t(label)));
  try { await VIEWS[name](arg); } catch (err) { put(h('p', { class: 'error' }, err.message)); }
  mount();
}
window.addEventListener('hashchange', render);
document.getElementById('logout').addEventListener('click', guard(async () => { await api('/api/logout', { method: 'POST', body: {} }); state.user = null; render(); }));

// ---------- login ----------
function renderLogin() {
  const form = h('form', { class: 'card narrow', onsubmit: guard(async (e) => {
    const { user } = await api('/api/login', { method: 'POST', body: formData(e.target) });
    state.user = user; if (user.role === 'agent') await tracker.resume();
    const target = '#/' + TABS[user.role][0][0];
    if (location.hash === target) render(); else location.hash = target;
  }) },
  h('h2', { text: t('login_title') }),
  field(t('mobile'), h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', autocomplete: 'username', placeholder: '98XXXXXXXX', required: true })),
  field(t('pin'), h('input', { name: 'pin', type: 'password', inputmode: 'numeric', autocomplete: 'current-password', pattern: '\\d{4,8}', required: true })),
  h('button', { class: 'primary', type: 'submit' }, t('login')),
  h('p', { class: 'small muted center' }, 'Want to work with us? ', h('a', { href: '#/join' }, 'Apply as a field partner →')));
  put(h('section', { class: 'landing' },
    h('div', { class: 'hero' },
      h('h1', { class: 'hero-title' }, 'Bring every local shop ', h('span', { class: 'grad' }, 'online.')),
      h('p', { class: 'muted' }, 'Websites, WhatsApp bots and call answering for India\'s neighbourhood businesses — sold door to door by our field partners.'),
      fx.cube([
        ['🌐', 'Website', 'from ₹9,999'], ['💬', 'WhatsApp Bot', 'from ₹4,999'], ['📞', 'Call Answering', 'from ₹2,999'],
        ['🛵', 'Field partners', 'paid per km'], ['📍', 'Live tracking', 'like Rapido'], ['✅', 'You approve', 'every message'],
      ]),
      h('p', { class: 'small muted center' }, 'Drag the cube ↻')),
    form));
}

// ---------- field agent: nearby ----------
async function renderNearby() {
  const list = h('div', { class: 'list' });
  const note = h('p', { class: 'muted' });
  const radiusSel = select('radius', [[1, '1 km'], [2, '2 km'], [5, '5 km'], [10, '10 km'], [25, '25 km']], state.radius,
    { onchange: (e) => { state.radius = Number(e.target.value); load(); } });
  const { areas } = await api('/api/areas');
  const cities = [...new Set(areas.map((a) => a.city))];
  const citySel = select('city', [['', 'All cities'], ...cities.map((c) => [c, c])], state.user.city || '', { onchange: () => load() });
  const areaSel = select('area', [['', 'All areas']], '', { onchange: () => load() });
  function fillAreas() {
    const opts = areas.filter((a) => !citySel.value || a.city === citySel.value).map((a) => [a.area, `${a.area} (${a.pending} new)`]);
    areaSel.replaceChildren(...[['', 'All areas'], ...opts].map(([v, l]) => h('option', { value: v }, l)));
  }
  citySel.addEventListener('change', fillAreas); fillAreas();

  async function load() {
    const q = new URLSearchParams({ radius_km: state.radius });
    if (state.pos) { q.set('lat', state.pos.lat); q.set('lng', state.pos.lng); }
    if (citySel.value) q.set('city', citySel.value);
    if (areaSel.value) q.set('area', areaSel.value);
    note.textContent = state.pos ? '' : t('no_location');
    const { businesses } = await api('/api/nearby?' + q);
    list.replaceChildren(...(businesses.length ? businesses.map(shopCard) : [h('p', { class: 'muted' }, t('no_shops'))]));
    fx.enhance(list);
    agentMap(mapBox, businesses);
  }
  const locBtn = h('button', { type: 'button', onclick: guard(async () => {
    state.pos = await getPosition();
    if (!state.pos) toast('Could not get your location. Allow location access in the browser.', true);
    await load();
  }) }, '📍 ' + t('use_location'));

  const mapBox = h('div', { class: 'map map-agent' });
  put(h('section', {}, state.user.role === 'agent' ? await dutyCard() : null, h('h1', { text: t('nearby_title') }), mapBox,
    h('div', { class: 'toolbar' }, locBtn, field(t('radius'), radiusSel), field('City', citySel), field('Area', areaSel)), note, list));
  if (!state.pos) state.pos = await getPosition();
  await load();
}
function shopCard(b) {
  return h('article', { class: 'card shop tilt', id: 'shop-' + b.id },
    h('div', { class: 'shop-head' }, h('h3', { text: b.name }), b.distance_m != null ? h('span', { class: 'pill' }, `${km(b.distance_m)} ${t('away')}`) : null),
    h('p', { class: 'muted' }, [b.category, `${b.area}, ${b.city}`].filter(Boolean).join(' · ')),
    b.address ? h('p', { class: 'small' }, b.address) : null,
    b.status === 'visited' ? h('span', { class: 'pill warn' }, 'Visited — call back') : null,
    h('div', { class: 'actions' },
      h('a', { class: 'btn', href: b.directions_url, target: '_blank', rel: 'noopener' }, '🧭 ' + t('directions')),
      h('a', { class: 'btn primary', href: `#/visit/${b.id}` }, t('start_visit'))));
}

// ---------- field agent: the visit (2 questions) ----------
async function renderVisit(id) {
  const { business: b, history } = await api('/api/businesses/' + Number(id));
  const cat = state.catalog;
  const amount = h('input', { name: 'budget_amount', type: 'number', min: 0, step: 500, inputmode: 'numeric', placeholder: 'e.g. 15000' });
  const bandBox = h('div', { class: 'choices' }, cat.budgetBands.map((band) =>
    h('label', { class: 'choice' }, h('input', { type: 'radio', name: 'budget_band', value: band.key, onchange: refreshFit }), h('span', { text: band.label }))));
  const pkgBox = h('div', { class: 'packages' }, cat.packages.map((p) =>
    h('label', { class: 'choice package tilt' },
      h('input', { type: 'radio', name: 'package_key', value: p.key }),
      h('div', {}, h('strong', { text: p.name }), h('div', { class: 'price' }, `${inr.format(p.setup)} setup + ${inr.format(p.monthly)}/month`),
        h('p', { class: 'small' }, p.pitch), h('ul', { class: 'small' }, p.includes.map((i) => h('li', { text: i }))),
        h('span', { class: 'fit', 'data-pkg': p.key })))));
  amount.addEventListener('input', refreshFit);
  function refreshFit() {
    const band = cat.budgetBands.find((x) => x.key === form.querySelector('[name=budget_band]:checked')?.value);
    const amt = Number(amount.value) || null;
    const ceiling = amt || (band ? (band.max ?? (band.min !== null ? Infinity : null)) : null);
    for (const el of pkgBox.querySelectorAll('.fit')) {
      const p = cat.packages.find((x) => x.key === el.dataset.pkg);
      if (ceiling == null) { el.textContent = ''; el.className = 'fit'; continue; }
      const ok = p.setup + p.monthly <= ceiling;
      el.textContent = ok ? '✓ ' + t('fits') : t('over'); el.className = 'fit ' + (ok ? 'ok' : 'over');
    }
  }
  async function submit(outcome) {
    const data = formData(form);
    const pos = await getPosition();
    const { booking } = await api('/api/bookings', { method: 'POST', body: { ...data, business_id: b.id, outcome, lat: pos?.lat, lng: pos?.lng } });
    if (outcome === 'interested') fx.confetti();
    const earned = booking.pay_total ? ` You earned ${inr.format(booking.pay_total)} for this visit.` : booking.pay_note ? ` (${booking.pay_note})` : '';
    toast(t('submitted') + earned, !booking.pay_total && Boolean(booking.pay_note)); go(state.user.role === 'agent' ? 'earnings' : 'mine');
  }
  const form = h('form', { class: 'visit', onsubmit: guard(() => submit('interested')) },
    h('fieldset', {}, h('legend', { text: t('q1') }), bandBox, field(t('q1_amount'), amount)),
    h('fieldset', {}, h('legend', { text: t('q2') }), pkgBox),
    h('fieldset', {}, h('legend', { text: t('contact') }),
      h('div', { class: 'grid2' }, field(t('contact_name'), h('input', { name: 'contact_name', value: b.owner_name || '' })),
        field(t('contact_phone'), h('input', { name: 'contact_phone', type: 'tel', inputmode: 'numeric', value: b.phone || '' }))),
      h('div', { class: 'grid2' }, field(t('follow_up'), h('input', { name: 'follow_up_date', type: 'date' })), h('span')),
      field(t('notes'), h('textarea', { name: 'notes', rows: 3, maxlength: 1000 }))),
    h('div', { class: 'actions sticky' },
      h('button', { class: 'primary', type: 'submit' }, t('submit_lead')),
      h('button', { type: 'button', onclick: guard(() => submit('call_back')) }, t('call_back')),
      h('button', { type: 'button', class: 'ghost', onclick: guard(() => submit('not_interested')) }, t('not_interested'))));

  put(h('a', { href: '#/nearby', class: 'back' }, '← Back'),
    h('div', { class: 'card' }, h('h1', { text: b.name }), h('p', { class: 'muted' }, [b.category, `${b.area}, ${b.city}`].filter(Boolean).join(' · ')),
      b.address ? h('p', { class: 'small' }, b.address) : null,
      h('a', { class: 'btn', href: b.directions_url, target: '_blank', rel: 'noopener' }, '🧭 ' + t('directions')),
      history.length ? h('p', { class: 'small muted' }, `Earlier visits: ${history.map((x) => `${when(x.created_at)} by ${x.agent_name} (${x.outcome.replace('_', ' ')})`).join('; ')}`) : null),
    form);
}

async function renderMine() {
  const { bookings } = await api('/api/my-bookings');
  put(h('h1', { text: t('tab_my_visits') }),
    bookings.length ? h('div', { class: 'list' }, bookings.map(bookingCard)) : h('p', { class: 'muted' }, 'No visits yet.'));
}

// ---------- owner: bookings & summaries ----------
function bookingCard(k, editable) {
  const statusSel = editable ? select('status', [['new', 'New'], ['contacted', 'Contacted'], ['won', 'Won'], ['lost', 'Lost']], k.status, {
    onchange: guard(async (e) => { await api('/api/bookings/' + k.id, { method: 'PATCH', body: { status: e.target.value } }); toast('Updated'); }) }) : null;
  return h('article', { class: 'card booking' },
    h('div', { class: 'shop-head' }, h('h3', { text: k.business_name }), h('span', { class: 'pill ' + k.outcome }, k.outcome.replace('_', ' '))),
    h('p', { class: 'muted small' }, `${k.area}, ${k.city} · ${when(k.created_at)}${k.agent_name ? ` · ${k.agent_name} (${k.agent_type || 'staff'})` : ''}`),
    h('pre', { class: 'summary', text: k.summary }),
    k.agent_type && (k.pay_total || k.pay_commission || k.pay_note) ? h('p', { class: 'small pay-line' },
      `Agent pay: ${inr.format((k.pay_total || 0) + (k.pay_commission || 0))}`,
      k.travel_km ? ` · ${k.travel_km} km, ${k.travel_minutes} min` : '', k.pay_commission ? ` · incl. ${inr.format(k.pay_commission)} commission` : '',
      k.pay_note ? h('span', { class: 'pill warn' }, k.pay_note) : null) : null,
    statusSel ? field('Status', statusSel) : h('span', { class: 'pill' }, k.status));
}
async function renderBookings() {
  const s = await api('/api/stats');
  const range = new URLSearchParams(location.search).get('range') || state.range || 'all';
  const list = h('div', { class: 'list' });
  async function load(r) { state.range = r; const { bookings } = await api('/api/bookings?range=' + r);
    list.replaceChildren(...(bookings.length ? bookings.map((k) => bookingCard(k, true)) : [h('p', { class: 'muted' }, 'No bookings yet.')])); }
  const stat = (n, l) => h('div', { class: 'stat' }, h('strong', { text: String(n) }), h('span', { text: l }));
  put(h('h1', { text: 'Booking summaries' }),
    h('div', { class: 'stats' }, stat(s.visits_today, 'Visits today'), stat(s.leads_total, 'Leads'), stat(s.won, 'Won'),
      stat(s.to_visit, 'Shops to visit'), stat(inr.format(s.open_pipeline_inr_year1), 'Open pipeline (yr 1)'),
      h('a', { href: '#/live', class: 'stat link' }, h('strong', { text: String(s.agents_on_duty) }), h('span', { text: 'Agents on duty' })),
      state.user.role === 'owner' ? h('a', { href: '#/approvals', class: 'stat link' }, h('strong', { text: String(s.pending_messages) }), h('span', { text: 'Need approval' })) : null),
    h('p', { class: 'small muted' }, s.by_package.map((p) => `${pkgName(p.package_key)}: ${p.n}`).join(' · ') || ''),
    h('div', { class: 'toolbar' }, select('range', [['all', 'All time'], ['today', 'Today'], ['week', 'Last 7 days']], range, { onchange: (e) => load(e.target.value) })),
    list);
  await load(range);
}

// ---------- owner: approve every real message ----------
async function renderApprovals() {
  const s = await api('/api/stats');
  const { messages } = await api('/api/outbox');
  const pending = messages.filter((m) => m.status === 'pending_approval');
  const done = messages.filter((m) => m.status !== 'pending_approval').slice(0, 30);
  const mode = s.messaging_mode === 'manual'
    ? 'Sending mode: manual. Approving gives you a WhatsApp link to send from your own phone. (Connect WhatsApp Cloud API later to send automatically.)'
    : 'Sending mode: WhatsApp Cloud API. Approving sends the message immediately.';
  put(h('h1', { text: t('approvals_title') }), h('p', { class: 'notice' }, t('approvals_help')), h('p', { class: 'small muted' }, mode),
    !s.owner_whatsapp_set ? h('p', { class: 'small muted' }, 'Tip: set OWNER_WHATSAPP on the server to also get each booking summary on your WhatsApp (after you approve it).') : null,
    pending.length ? h('div', { class: 'list' }, pending.map(messageCard)) : h('p', { class: 'muted' }, 'Nothing waiting. 🎉'),
    done.length ? h('details', {}, h('summary', {}, `History (${done.length})`), h('div', { class: 'list' }, done.map(messageCard))) : null);
}
function messageCard(m) {
  const body = h('textarea', { rows: 6, maxlength: 4000, disabled: m.status !== 'pending_approval' }); body.value = m.body;
  const who = m.purpose === 'owner_summary' ? 'To you (booking summary)' : 'To shop owner (follow-up)';
  const actions = m.status === 'pending_approval' ? h('div', { class: 'actions' },
    h('button', { class: 'primary', type: 'button', onclick: guard(async () => {
      if (body.value !== m.body) await api('/api/outbox/' + m.id, { method: 'PATCH', body: { body: body.value } });
      if (!confirm(`Send this ${m.channel} message to +91 ${m.recipient}?`)) return;
      const { message } = await api(`/api/outbox/${m.id}/approve`, { method: 'POST', body: {} });
      if (message.manualLink) { window.open(message.manualLink, '_blank', 'noopener'); toast('Approved — WhatsApp opened for you to send.'); }
      else toast('Sent.');
      render();
    }) }, t('approve')),
    h('button', { type: 'button', onclick: guard(async () => { await api(`/api/outbox/${m.id}/reject`, { method: 'POST', body: {} }); toast('Rejected — not sent.'); render(); }) }, t('reject')))
    : h('p', { class: 'small' }, h('span', { class: 'pill ' + m.status }, m.status.replace('_', ' ')), m.error ? ` ${m.error}` : '');
  return h('article', { class: 'card' },
    h('div', { class: 'shop-head' }, h('h3', { text: who }), h('span', { class: 'pill' }, m.channel)),
    h('p', { class: 'muted small' }, `+91 ${m.recipient}${m.business_name ? ' · ' + m.business_name : ''} · ${when(m.created_at)}`),
    body, actions);
}

// ---------- admin: businesses by city & area ----------
async function renderBusinesses() {
  const [{ areas }, { users }] = await Promise.all([api('/api/areas'), api('/api/users')]);
  const agents = users.filter((u) => u.role === 'agent' && u.active);
  const list = h('div', { class: 'list' });
  const cityF = select('city', [['', 'All cities'], ...[...new Set(areas.map((a) => a.city))].map((c) => [c, c])], '');
  const statusF = select('status', [['', 'Any status'], ['new', 'New'], ['visited', 'Visited'], ['lead', 'Lead'], ['not_interested', 'Not interested']], '');
  async function load() {
    const q = new URLSearchParams(); if (cityF.value) q.set('city', cityF.value); if (statusF.value) q.set('status', statusF.value);
    const { businesses } = await api('/api/businesses?' + q);
    list.replaceChildren(...(businesses.length ? businesses.map(bizRow) : [h('p', { class: 'muted' }, 'No businesses yet. Add the first one above.')]));
  }
  function bizRow(b) {
    const assign = select('assigned_to', [['', 'Any agent'], ...agents.map((a) => [a.id, `${a.name} (${a.agent_type})`])], b.assigned_to ?? '', {
      onchange: guard(async (e) => { await api('/api/businesses/' + b.id, { method: 'PATCH', body: { assigned_to: e.target.value || null } }); toast('Assigned'); }) });
    return h('article', { class: 'card row' },
      h('div', {}, h('strong', { text: b.name }), h('p', { class: 'small muted' }, [b.category, `${b.area}, ${b.city}`, b.phone ? '+91 ' + b.phone : null,
        b.lat != null ? '📍 located' : '⚠ no map location'].filter(Boolean).join(' · '))),
      h('span', { class: 'pill ' + b.status }, b.status.replace('_', ' ')), field('Agent', assign));
  }
  const datalistCities = h('datalist', { id: 'cities' }, [...new Set(areas.map((a) => a.city))].map((c) => h('option', { value: c })));
  const datalistAreas = h('datalist', { id: 'areas' }, [...new Set(areas.map((a) => a.area))].map((c) => h('option', { value: c })));
  const latIn = h('input', { name: 'lat', type: 'number', step: 'any', placeholder: '12.9716' });
  const lngIn = h('input', { name: 'lng', type: 'number', step: 'any', placeholder: '77.5946' });
  const addForm = h('form', { class: 'card', onsubmit: guard(async (e) => {
    const data = formData(e.target); if (!data.maps_link) delete data.maps_link;
    await api('/api/businesses', { method: 'POST', body: data }); toast('Business added'); e.target.reset(); await load();
  }) },
  h('h2', { text: 'Add a business' }),
  h('div', { class: 'grid2' }, field('City *', h('input', { name: 'city', list: 'cities', required: true, placeholder: 'Bengaluru' })),
    field('Area *', h('input', { name: 'area', list: 'areas', required: true, placeholder: 'Indiranagar' }))),
  h('div', { class: 'grid2' }, field('Business name *', h('input', { name: 'name', required: true })), field('Category', h('input', { name: 'category', placeholder: 'Salon, Clinic, Kirana…' }))),
  h('div', { class: 'grid2' }, field('Owner name', h('input', { name: 'owner_name' })), field('Shop mobile', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric' }))),
  field('Address', h('input', { name: 'address' })),
  field('Google Maps link (optional — we read the location from it)', h('input', { name: 'maps_link', placeholder: 'https://www.google.com/maps/@12.97,77.59,17z' })),
  h('div', { class: 'grid2' }, field('Latitude', latIn), field('Longitude', lngIn)),
  h('div', { class: 'actions' },
    h('button', { type: 'button', onclick: guard(async () => { const p = await getPosition(); if (!p) throw new Error('Location not available');
      latIn.value = p.lat.toFixed(6); lngIn.value = p.lng.toFixed(6); }) }, '📍 I am at the shop — use my location'),
    h('button', { class: 'primary', type: 'submit' }, 'Add business')), datalistCities, datalistAreas);
  const importForm = h('form', { onsubmit: guard(async (e) => {
    const r = await api('/api/businesses/import', { method: 'POST', body: formData(e.target) });
    toast(`Added ${r.added}${r.errors.length ? ` · ${r.errors.length} rows skipped` : ''}`, r.errors.length > 0);
    if (r.errors.length) alert(r.errors.join('\n')); e.target.reset(); await load();
  }) }, h('p', { class: 'small muted' }, 'One per line: name,category,mobile,address,area,city,lat,lng (no commas inside fields)'),
  h('textarea', { name: 'csv', rows: 5, placeholder: 'Sharma Medicals,Pharmacy,9876543210,12 MG Road,Indiranagar,Bengaluru,12.9784,77.6408' }),
  h('button', { type: 'submit' }, 'Import'));
  cityF.addEventListener('change', load); statusF.addEventListener('change', load);
  put(h('h1', { text: 'Businesses by city & area' }), addForm,
    h('details', { class: 'card' }, h('summary', {}, 'Bulk add (paste CSV)'), importForm),
    h('div', { class: 'toolbar' }, field('City', cityF), field('Status', statusF)),
    h('p', { class: 'small muted' }, areas.map((a) => `${a.city} › ${a.area}: ${a.total} (${a.pending} new)`).join(' · ')), list);
  await load();
}

// ---------- admin: field team ----------
async function renderTeam() {
  const { users } = await api('/api/users');
  const roleOpts = state.user.role === 'owner' ? [['agent', 'Field agent'], ['admin', 'Admin']] : [['agent', 'Field agent']];
  const form = h('form', { class: 'card', onsubmit: guard(async (e) => {
    await api('/api/users', { method: 'POST', body: formData(e.target) }); toast('Added. Share the mobile number and PIN with them.'); render();
  }) }, h('h2', { text: 'Add team member' }),
  h('div', { class: 'grid2' }, field('Name', h('input', { name: 'name', required: true })), field('Mobile', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', required: true }))),
  h('div', { class: 'grid2' }, field('Role', select('role', roleOpts, 'agent')), field('Type', select('agent_type', [['staff', 'My own staff'], ['freelancer', 'Freelancer']], 'staff'))),
  h('div', { class: 'grid2' }, field('Home city', h('input', { name: 'city', placeholder: 'Bengaluru' })),
    field('Starting PIN (4–8 digits)', h('input', { name: 'pin', inputmode: 'numeric', pattern: '\\d{4,8}', required: true }))),
  h('button', { class: 'primary', type: 'submit' }, 'Add'));
  const rows = users.map((u) => h('article', { class: 'card row' },
    h('div', {}, h('strong', { text: u.name }), h('p', { class: 'small muted' },
      `+91 ${u.phone} · ${u.role}${u.agent_type ? ' · ' + u.agent_type : ''}${u.city ? ' · ' + u.city : ''} · ${u.visits} visits, ${u.leads} leads, ${u.won} won`
      + (u.conversion != null ? ` · ${u.conversion}% close rate` : '') + (u.role === 'agent' ? ` · earned ${inr.format(u.earned)}` : '')),
      u.on_duty ? h('span', { class: 'pill live-dot' }, 'On duty') : null,
      u.flagged ? h('span', { class: 'pill warn' }, 'Low close rate — review') : null),
    u.role === 'owner' || (u.role === 'admin' && state.user.role !== 'owner') ? h('span') :
      h('button', { type: 'button', onclick: guard(async () => { await api('/api/users/' + u.id, { method: 'PATCH', body: { active: !u.active } }); render(); }) },
        u.active ? 'Deactivate' : 'Activate')));
  put(h('h1', { text: 'Field team' }), await applicationsPanel(), form, h('div', { class: 'list' }, rows));
}

Object.assign(VIEWS, { nearby: renderNearby, visit: renderVisit, mine: renderMine, bookings: renderBookings,
  approvals: renderApprovals, businesses: renderBusinesses, team: renderTeam });
// Boot happens in boot.js, after map.js and money.js have registered their views.
