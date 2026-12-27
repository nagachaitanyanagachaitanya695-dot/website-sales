'use strict';
/* global state, api, post, h, icon, put, inr, when, t, tag, field, select, chips, guard, toast, ask, empty, render, formData, pageHead, mobile, pkgName,
   shopfront, livePanel, VIEWS, phone, switchButton, logOut */
// The owner's side: today, leads, approving messages, the team.

async function renderToday() {
  const [s, live] = await Promise.all([api('/api/stats'), api('/api/live')]);
  const owner = state.user.role === 'owner'; const { mapEl, panel, feed } = livePanel(live);
  const num = (n, l, href) => h(href ? 'a' : 'div', { href }, h('b', { text: String(n) }), h('span', { text: l }));
  put(pageHead('Today', new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })), mapEl, h('div', { class: 'body' },
    owner && s.pending_messages ? h('a', { class: 'callout', href: '#/approve' }, icon('send'), h('span', { class: 'grow' }, h('b', { text: s.pending_messages === 1 ? '1 message waits for you' : `${s.pending_messages} messages wait for you` }), h('small', { text: 'Nothing is sent until you approve it' })), icon('right')) : null,
    s.pending_applications ? h('a', { class: 'callout', href: '#/team' }, icon('users'), h('span', { class: 'grow' }, h('b', { text: s.pending_applications === 1 ? '1 person wants to join' : `${s.pending_applications} people want to join` })), icon('right')) : null,
    h('div', { class: 'numbers' }, num(s.visits_today, 'visits today'), num(s.leads_total, 'said yes', '#/leads'), num(s.won, 'won', '#/leads'), num(s.to_visit, 'left to visit', '#/businesses')),
    s.business_ready ? null : h('a', { class: 'note warn', href: '#/privacy' }, h('b', { text: 'Fill in your business details' }), h('p', { text: 'The privacy notice needs them. Until then nobody can apply or go on duty.' })),
    h('p', { class: 'pipeline' }, 'Open leads are worth ', h('b', { text: inr(s.open_pipeline_inr_year1) }), ' in the first year.'),
    panel, feed));
}

// ---------- leads: a summary of every booking ----------
function budgetOf(k) { return k.budget_amount ? inr(k.budget_amount) : state.catalog.budgetBands.find((b) => b.key === k.budget_band)?.label || 'Not asked'; }
function leadCard(k) {
  const yes = k.outcome === 'interested';
  const facts = [['Budget', yes ? budgetOf(k) : null], ['Package', pkgName(k.package_key)], ['Contact', [k.contact_name, k.contact_phone ? '+91 ' + k.contact_phone : null].filter(Boolean).join(', ')],
    ['May we contact?', yes ? (k.owner_agreed_contact ? 'Yes, they agreed' : 'No. Do not call or message.') : null], ['Follow up', k.follow_up_date], ['Notes', k.notes], ['Visited by', k.agent_name], ['Agent pay', k.pay_total + k.pay_commission ? inr(k.pay_total + k.pay_commission) : null]].filter((x) => x[1]);
  return h('article', { class: 'lead-card' }, h('div', { class: 'line' }, shopfront({ name: k.business_name, category: k.category, painted: yes }),
    h('div', { class: 'grow' }, h('h2', { text: k.business_name }), h('p', { text: when(k.created_at) })), tag(k.outcome)),
  h('dl', { class: 'facts' }, facts.map(([l, v]) => h('div', {}, h('dt', { text: l }), h('dd', { text: v })))),
  k.pay_note ? h('p', { class: 'why', text: k.pay_note }) : null,
  h('div', { class: 'line' }, h('div', { class: 'grow' }, select('status', [['new', 'New'], ['contacted', 'Contacted'], ['won', 'Won'], ['lost', 'Lost']], k.status, { 'aria-label': 'Status of ' + k.business_name,
    onchange: guard(async (e) => { const v = e.target.value; await api('/api/bookings/' + k.id, { method: 'PATCH', body: { status: v } }); toast(v === 'won' ? 'Won! The agent gets commission.' : 'Saved'); }) })),
  k.contact_phone && k.owner_agreed_contact ? h('a', { class: 'round solid', href: 'tel:+91' + k.contact_phone, 'aria-label': 'Call ' + k.business_name }, icon('phone')) : null));
}
async function renderLeads() {
  const list = h('div', {}); let kind = 'interested';
  async function load() {
    const { bookings } = await api('/api/bookings' + (kind === 'all' ? '' : '?outcome=' + kind));
    list.replaceChildren(...(bookings.length ? bookings.map(leadCard) : [empty(kind === 'interested' ? 'No leads yet' : 'Nothing here yet', 'When an agent saves a visit, the summary shows here.')]));
  }
  put(pageHead('Leads', 'A summary of every visit'), h('div', { class: 'body' },
    chips([['interested', 'Said yes'], ['call_back', 'Call back'], ['not_interested', 'Said no'], ['all', 'All']], kind, (v) => { kind = v; load().catch((e) => toast(e.message, true)); }), list));
  await load();
}

// ---------- approve every real message ----------
async function renderApprove() {
  const [s, { messages }] = await Promise.all([api('/api/stats'), api('/api/outbox')]);
  const waiting = messages.filter((m) => m.status === 'pending_approval'); const past = messages.filter((m) => m.status !== 'pending_approval').slice(0, 30);
  put(pageHead('Approve messages', 'Nothing is sent until you approve it'), h('div', { class: 'body' },
    waiting.length ? waiting.map((m) => messageCard(m, s.messaging_mode === 'manual')) : empty('Nothing is waiting', 'When a shop says yes, the message to them waits here for you.'),
    past.length ? [h('h2', { text: 'Earlier messages' }), h('div', { class: 'rows' }, past.map((m) => h('details', { class: 'row-open' }, h('summary', {}, h('span', { class: 'grow' }, h('b', { text: m.business_name || 'You' }), h('small', { text: when(m.created_at) })), tag(m.status), icon('down')), h('p', { class: 'said', text: m.body }), m.error ? h('p', { class: 'why', text: m.error }) : null)))] : null));
}
function messageCard(m, manual) {
  const toMe = m.purpose === 'owner_summary';
  const text = h('textarea', { rows: 7, maxlength: 4000, 'aria-label': 'Message' }); text.value = m.body;
  return h('article', { class: 'message' }, h('h2', { text: toMe ? 'Summary for you' : `To ${m.business_name}` }), h('p', { text: `WhatsApp to +91 ${m.recipient}` }), h('div', { class: 'bubble' }, text),
    h('div', { class: 'pair' }, h('button', { type: 'button', onclick: guard(async () => { await post(`/api/outbox/${m.id}/reject`); toast('Not sent'); render(); }) }, 'Do not send'),
      h('button', { class: 'primary', type: 'button', onclick: guard(async () => {
        if (!await ask({ title: 'Send this message?', text: manual ? `WhatsApp opens with the message ready for +91 ${m.recipient}. You press send there.` : `It goes to +91 ${m.recipient} on WhatsApp now.`, actions: [['yes', manual ? 'Open WhatsApp' : 'Send now']] })) return;
        if (text.value !== m.body) await api('/api/outbox/' + m.id, { method: 'PATCH', body: { body: text.value } });
        const { message } = await post(`/api/outbox/${m.id}/approve`);
        if (message.manualLink) window.open(message.manualLink, '_blank', 'noopener'); else toast('Sent');
        render();
      }) }, 'Approve')));
}

// ---------- shops ----------
async function renderBusinesses() {
  const [{ areas }, { users }] = await Promise.all([api('/api/areas'), api('/api/users')]);
  const agents = users.filter((u) => u.role === 'agent' && u.active);
  const list = h('div', { class: 'rows' }); let status = '';
  const city = select('city', [['', 'Every city'], ...[...new Set(areas.map((a) => a.city))].map((c) => [c, c])], '', { onchange: () => load().catch((e) => toast(e.message, true)), 'aria-label': 'City' });
  async function load() {
    const q = new URLSearchParams(); if (city.value) q.set('city', city.value); if (status) q.set('status', status);
    const { businesses } = await api('/api/businesses?' + q); const rows = businesses.filter((b) => !b.has_website);
    list.replaceChildren(...(rows.length ? rows.map(shopLine) : [empty('No shops here', 'Agents find shops around them automatically. You can also add one.')]));
  }
  const shopLine = (b) => h('details', { class: 'row-open' }, h('summary', {}, h('span', { class: 'grow' }, h('b', { text: b.name }), h('small', { text: [b.category, b.area !== 'Nearby' ? b.area : null, b.city].filter(Boolean).join(', ') })), tag(b.status), icon('down')),
    b.phone ? h('p', { text: '+91 ' + b.phone }) : null, b.lat == null ? h('p', { class: 'why', text: 'No map location yet' }) : null,
    field('Who should visit?', select('assigned_to', [['', 'Any agent'], ...agents.map((a) => [a.id, a.name])], b.assigned_to ?? '', { onchange: guard(async (e) => { await api('/api/businesses/' + b.id, { method: 'PATCH', body: { assigned_to: e.target.value || null } }); toast('Saved'); }) })),
    h('div', { class: 'pair' }, h('a', { class: 'btn', href: '#/shop/' + b.id }, 'Open'), h('button', { type: 'button', onclick: guard(async () => { await post(`/api/businesses/${b.id}/has-website`); toast('Removed: it has a website'); load(); }) }, 'Has a website')));
  const importForm = h('form', { onsubmit: guard(async (e) => {
    const r = await post('/api/businesses/import', formData(e.target)); toast(`${r.added} added${r.errors.length ? `, ${r.errors.length} skipped. ${r.errors[0]}` : ''}`, r.errors.length > 0); e.target.reset(); await load();
  }) }, h('p', { class: 'hint', text: 'One shop on each line: name, category, mobile, address, area, city, latitude, longitude' }), h('textarea', { name: 'csv', rows: 4, 'aria-label': 'Shops' }), h('button', { type: 'submit' }, 'Add these shops'));
  put(pageHead('Shops without a website', null, '#/more'), h('div', { class: 'body' }, h('a', { class: 'btn primary wide', href: '#/add' }, icon('plus'), 'Add a shop'),
    h('details', { class: 'row-open lone' }, h('summary', {}, h('span', { class: 'grow' }, h('b', { text: 'Add many at once' })), icon('down')), importForm),
    chips([['', 'All'], ['new', 'New'], ['visited', 'Call back'], ['lead', 'Said yes'], ['not_interested', 'Said no']], '', (v) => { status = v; load().catch((e) => toast(e.message, true)); }), city, list));
  await load();
}

// ---------- team ----------
async function renderTeam() {
  const [{ users }, { applications }] = await Promise.all([api('/api/users'), api('/api/applications')]); const owner = state.user.role === 'owner';
  const pin = () => h('input', { name: 'pin', inputmode: 'numeric', pattern: '\\d{4,8}', required: true });
  const kind = () => select('agent_type', [['freelancer', 'Freelancer (paid per visit)'], ['staff', 'My own staff (petrol only)']], 'freelancer');
  const addPerson = guard(async () => {
    const r = await ask({ title: 'Add a team member', actions: [['add', 'Add']], body: h('div', {}, field('Name', h('input', { name: 'name', required: true })), field('Mobile number', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', required: true })),
      owner ? field('Role', select('role', [['agent', 'Field agent'], ['admin', 'Admin']], 'agent')) : null, field('Paid as', kind()), field('City', h('input', { name: 'city' })), field('Starting PIN', pin(), '4 to 8 digits. Give it to them privately.')) });
    if (r) { await post('/api/users', { role: 'agent', ...r }); toast('Added. Give them their mobile number and PIN to log in.'); render(); }
  });
  const asking = applications.filter((a) => a.status === 'pending');
  put(pageHead('Team', 'Only people you approve can work'), h('div', { class: 'body' },
    phone ? h('div', { class: 'note' }, h('b', { text: 'Only you, for now' }), h('p', { text: 'This app keeps everything on one phone. To let other agents log in on their own phones, the app needs a shared server.' })) : h('button', { class: 'primary wide', type: 'button', onclick: addPerson }, icon('plus'), 'Add a team member'),
    asking.length ? [h('h2', { text: 'Want to join' }), asking.map((a) => h('article', { class: 'message' }, h('h2', { text: a.name }), h('p', { text: ['+91 ' + a.phone, a.city, a.experience].filter(Boolean).join(', ') }), a.pitch ? h('blockquote', { text: a.pitch }) : null,
      owner ? h('div', { class: 'pair' }, h('button', { type: 'button', onclick: guard(async () => { await post(`/api/applications/${a.id}/reject`); render(); }) }, 'Reject'),
        h('button', { class: 'primary', type: 'button', onclick: guard(async () => {
          const r = await ask({ title: `Approve ${a.name}?`, text: 'Call them first and check how well they talk to shop owners.', actions: [['yes', 'Approve']], body: h('div', {}, field('Paid as', kind()), field('Starting PIN', pin(), '4 to 8 digits. Give it to them privately.')) });
          if (r) { await post(`/api/applications/${a.id}/approve`, r); toast(`${a.name} can log in now`); render(); }
        }) }, 'Approve')) : null))] : null,
    h('div', { class: 'rows' }, users.filter((u) => !phone || u.role === 'agent').map((u) => h('article', { class: 'row' + (u.active ? '' : ' off') }, h('span', { class: 'face', text: u.name.trim()[0].toUpperCase() }),
      h('div', { class: 'grow' }, h('h2', { text: u.name }), h('p', { text: u.role === 'agent' ? `${u.visits === 1 ? '1 visit' : u.visits + ' visits'}, ${u.leads} said yes, ${u.won} won` : u.role === 'owner' ? 'Owner' : 'Admin' }),
        u.flagged ? h('p', { class: 'why', text: 'Few shops say yes. Talk to them.' }) : null, u.on_duty ? h('p', { class: 'ok', text: 'On duty now' }) : null),
      u.role === 'owner' || phone || (u.role === 'admin' && !owner) ? null : h('button', { type: 'button', onclick: guard(async () => {
        const r = await ask({ title: u.name, text: '+91 ' + mobile(u.phone), actions: [['active', u.active ? 'Switch off this account' : 'Switch on this account'], ['pin', 'Set a new PIN', 'plain']] });
        if (r === 'active') { await api('/api/users/' + u.id, { method: 'PATCH', body: { active: !u.active } }); render(); }
        if (r === 'pin') { const p = await ask({ title: `New PIN for ${u.name}`, text: 'This logs them out of every phone.', body: field('New PIN', pin()), actions: [['save', 'Save']] }); if (p) { await api('/api/users/' + u.id, { method: 'PATCH', body: { pin: p.pin } }); toast('New PIN saved'); } }
      }) }, 'Manage'))))));
}

// ---------- more ----------
async function renderMore() {
  const item = (href, ic, label, small) => h('a', { href }, icon(ic), h('span', {}, label, small ? h('small', { text: small }) : null), icon('right'));
  put(pageHead(state.user.name, '+91 ' + mobile(state.user.phone)), h('div', { class: 'body' }, h('div', { class: 'menu' },
    item('#/businesses', 'store', 'Shops without a website'), item('#/payouts', 'wallet', 'Agent payouts'), item('#/settings', 'settings', 'Pay rates', 'Petrol, time, commission'),
    item('#/privacy', 'settings', 'Privacy and data', 'Notice, stop requests, erasing data'),
    phone ? switchButton('agent') : h('button', { type: 'button', onclick: guard(logOut) }, icon('logout'), h('span', { text: 'Log out' })))));
}
Object.assign(VIEWS, { today: renderToday, leads: renderLeads, approve: renderApprove, businesses: renderBusinesses, team: renderTeam, more: renderMore });
