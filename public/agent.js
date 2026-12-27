'use strict';
/* global state, api, post, h, icon, put, inr, dist, when, t, tag, field, select, chips, guard, toast, ask, empty, go, render, formData, getPosition, pageHead, mobile, pkgName,
   shopfront, samplePhone, dutyBar, agentMap, tracker, nativeApp, fx, VIEWS, phone, logOut, enter, onCleanup, directionsLink */
// The field agent's side: shops near me → the visit → done.

// ---------- shops near me ----------
async function renderShops() {
  const mapBox = h('div', { class: 'homemap' });
  const title = h('h1', { text: 'Finding shops near you' });
  const list = h('div', { class: 'shops' }, [0, 1, 2].map(() => h('div', { class: 'ghost' })));
  const isAgent = state.user.role === 'agent';
  let shown = null; let run = 0;
  // Until the phone knows where it is, show the shops around the last known place. Never used as proof of a visit.
  let here = state.pos; try { here = here || JSON.parse(localStorage.getItem('lastPos')); } catch { /* none saved */ }

  async function load({ look } = {}) {
    const mine = ++run;
    here = state.pos || here;
    if (!here) {
      title.textContent = 'Where are you?';
      mapBox.classList.add('nolocation');
      list.replaceChildren(empty('Turn on location', 'The app uses your location to find shops around you that have no website.',
        h('button', { class: 'primary', type: 'button', onclick: guard(locate) }, icon('locate'), 'Turn on location')));
      return;
    }
    mapBox.classList.remove('nolocation');
    const q = `/api/nearby?lat=${here.lat}&lng=${here.lng}&radius_km=${state.radius}`;
    const show = async (final) => {
      const { businesses } = await api(q);
      if (mine !== run || !list.isConnected) return;
      if (businesses.length) {
        title.textContent = businesses.length === 1 ? '1 shop here has no website' : `${businesses.length}${businesses.length === 100 ? '+' : ''} shops here have no website`;
        list.replaceChildren(...businesses.map(shopRow));
      } else if (final) {
        title.textContent = 'No shops found here';
        list.replaceChildren(empty('Nothing within ' + state.radius + ' km', 'Search a bigger area, or add a shop you can see that has no website.', h('a', { class: 'btn primary', href: '#/add' }, icon('plus'), 'Add a shop')));
      }
      const key = businesses.map((b) => b.id + b.status).join();
      if (key !== shown && (businesses.length || final)) { shown = key; agentMap(mapBox, businesses, here); }
    };
    await show(false);
    if (look === false || !state.pos) return;
    try { await post('/api/businesses/discover', { lat: here.lat, lng: here.lng, radius_km: state.radius }); await show(true); }
    catch (e) { await show(true); if (mine === run) toast(e.message, true); }
  }
  async function locate() {
    state.pos = await getPosition();
    if (!state.pos) {
      toast('Location is still off. Allow it for this app in your phone settings.', true);
      if (nativeApp.ok) nativeApp.geo.openSettings().catch(() => {});
    }
    await load();
  }
  put(mapBox, h('section', { class: 'sheet' }, isAgent ? await dutyBar() : null,
    h('div', { class: 'sheet-head' }, title,
      chips([[1, '1 km'], [2, '2 km'], [5, '5 km']], state.radius, (v) => { state.radius = v; localStorage.setItem('radius', v); load().catch((e) => toast(e.message, true)); })), list));
  // Show the page at once; the list fills in when the phone knows where it is.
  setTimeout(async () => { try { if (!state.pos) { if (here) await load({ look: false }); state.pos = await getPosition(); if (!state.pos && here) toast('Location is off or weak. Showing shops near your last place.', true); } await load(); } catch (e) { toast(e.message, true); } }, 0);
}
function shopRow(b, i) {
  return h('article', { class: 'shop' + (i === 0 ? ' first' : ''), id: 'shop-' + b.id },
    h('a', { href: '#/shop/' + b.id, class: 'shop-main' }, shopfront({ category: b.category }),
      h('div', {}, h('h2', { text: b.name }), h('p', { text: b.category || 'Shop' }),
        h('p', { class: 'where' }, b.distance_m != null ? h('b', { text: dist(b.distance_m) + ' away' }) : null, h('span', { text: b.area !== 'Nearby' ? b.area : b.address || '' })),
        b.status === 'visited' ? h('span', { class: 'tag visited', text: 'Asked you to call back' }) : null)),
    h('a', { href: b.directions_url, target: '_blank', rel: 'noopener', class: 'round nav-to', 'aria-label': 'Directions to ' + b.name }, icon('nav')));
}

// ---------- the visit ----------
async function renderShop(id) {
  const { business: b, history: visits } = await api('/api/businesses/' + Number(id));
  const cat = state.catalog;
  const answers = { budget_band: null, budget_amount: '', package_key: null, contact_name: b.owner_name || '', contact_phone: b.phone || '', follow_up_date: '', notes: '', owner_agreed_contact: false, owner_asked_stop: false };
  const steps = [stepShow, stepBudget, stepPackage, stepContact];
  let step = 0;
  const bar = h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': steps.length, 'aria-label': 'Visit' }, steps.map(() => h('i')));
  const stage = h('div', { class: 'stage' });
  const page = h('div', { class: 'visit' });
  put(page);

  // Every step is its own history entry, so the phone's back button goes one step back and keeps the answers.
  let saved = false;
  function forward(n) { step = n; history.pushState({ step: n }, '', location.hash); draw(); }
  const onBack = (e) => {
    if (saved || location.hash !== '#/shop/' + id) return;
    if (e.state && e.state.step !== undefined) { step = e.state.step; draw(); } else start();
  };
  window.addEventListener('popstate', onBack); onCleanup(() => window.removeEventListener('popstate', onBack));

  function start() {
    page.className = 'visit intro';
    page.replaceChildren(
      h('div', { class: 'facade' }, h('a', { href: '#/' + (state.user.role === 'agent' ? 'shops' : 'more'), class: 'round', 'aria-label': 'Back' }, icon('back')), shopfront({ category: b.category, big: true })),
      h('div', { class: 'body' }, h('h1', { text: b.name }),
        h('p', { class: 'lead' }, [b.category || 'Shop', b.area !== 'Nearby' ? `in ${b.area}` : null].filter(Boolean).join(' ')),
        b.address ? h('p', { text: b.address }) : null,
        // No call button: a sales call to an owner who has not agreed breaks the telemarketing rules. Visit instead.
        h('a', { class: 'btn', href: b.directions_url, target: '_blank', rel: 'noopener' }, icon('nav'), 'Directions'),
        visits.length ? h('div', { class: 'note' }, h('b', { text: 'Visited before' }), ...visits.slice(0, 3).map((x) => h('p', {}, `${when(x.created_at)}: ${t(x.outcome).toLowerCase()} (${x.agent_name})`))) : null,
        h('h2', { text: 'What to do at the shop' }),
        h('ol', { class: 'todo' }, h('li', { text: 'Show the owner a website with their shop name on it.' }), h('li', { text: 'Ask their budget.' }), h('li', { text: 'Ask which package they want.' }), h('li', { text: 'Save their number.' }))),
      h('div', { class: 'dock' }, h('button', { class: 'primary wide', type: 'button', onclick: () => forward(0) }, 'I am at the shop'),
        h('button', { class: 'quiet', type: 'button', onclick: guard(alreadyHas) }, 'They already have a website')));
    window.scrollTo(0, 0);
  }
  async function alreadyHas() {
    if (!await ask({ title: 'Remove this shop?', text: `${b.name} already has a website, so it will disappear from everyone's list.`, actions: [['yes', 'Yes, remove it']] })) return;
    await post(`/api/businesses/${b.id}/has-website`); toast('Removed from the list'); go('shops');
  }

  function draw() {
    page.className = 'visit asking';
    bar.setAttribute('aria-valuenow', step + 1);
    [...bar.children].forEach((x, i) => { x.className = i <= step ? 'on' : ''; });
    const { title, sub, content, next, ready } = steps[step]();
    const nextBtn = h('button', { class: 'primary wide', type: 'button', disabled: ready && !ready() }, next);
    nextBtn.addEventListener('click', guard(async () => { if (step < steps.length - 1) forward(step + 1); else await submit('interested'); }));
    stage.onchange = stage.oninput = () => { if (ready) nextBtn.disabled = !ready(); };
    stage.replaceChildren(h('h1', { text: title }), sub ? h('p', { class: 'lead', text: sub }) : '', content);
    page.replaceChildren(h('div', { class: 'topline' }, h('button', { class: 'round', type: 'button', 'aria-label': 'Back', onclick: () => history.back() }, icon('back')), bar),
      stage, h('div', { class: 'dock' }, nextBtn,
        h('div', { class: 'pair' }, h('button', { class: 'quiet', type: 'button', onclick: guard(callBack) }, 'Call back later'),
          h('button', { class: 'quiet', type: 'button', onclick: guard(saidNo) }, 'They said no'))));
    window.scrollTo(0, 0);
  }
  function stepShow() {
    return { title: 'Show them this', sub: `“This is how ${b.name} could look online.”`, next: 'Next: ask their budget',
      content: h('div', {}, samplePhone(b), h('p', { class: 'hint', text: 'Sample only. Drag the phone to turn it.' })) };
  }
  function option(name, value, checked, ...inside) {
    return h('label', { class: 'option' }, h('input', { type: 'radio', name, value, checked }), h('span', { class: 'option-box' }, ...inside));
  }
  function stepBudget() {
    const amount = h('input', { type: 'number', min: 0, step: 500, inputmode: 'numeric', value: answers.budget_amount, 'aria-label': 'Exact budget in rupees' });
    const box = h('div', { class: 'options two' }, cat.budgetBands.map((x) => option('budget', x.key, answers.budget_band === x.key, h('b', { text: x.label }))));
    box.addEventListener('change', (e) => { answers.budget_band = e.target.value; answers.budget_amount = ''; amount.value = ''; });
    amount.addEventListener('input', () => { answers.budget_amount = amount.value; if (amount.value) { answers.budget_band = null; box.querySelectorAll('input').forEach((x) => { x.checked = false; }); } });
    return { title: 'What is their budget?', sub: 'Ask: “How much would you like to spend?”', next: 'Next: choose a package',
      ready: () => Boolean(answers.budget_band || Number(answers.budget_amount) > 0),
      content: h('div', {}, box, field('Or type the exact amount (₹)', amount)) };
  }
  function ceiling() {
    if (Number(answers.budget_amount) > 0) return Number(answers.budget_amount);
    const x = cat.budgetBands.find((y) => y.key === answers.budget_band);
    return !x || x.min === null ? null : x.max === null ? Infinity : x.max;
  }
  function stepPackage() {
    const top = ceiling(); const icons = { website: 'globe', whatsapp_bot: 'chat', call_answering: 'headset' };
    const box = h('div', { class: 'options' }, cat.packages.map((p) => option('package', p.key, answers.package_key === p.key, icon(icons[p.key] || 'star'),
      h('span', { class: 'grow' }, h('b', { text: p.name }), h('span', { class: 'cost', text: `${inr(p.setup)}, then ${inr(p.monthly)} a month` }),
        h('small', { text: p.includes.slice(0, 3).join(', ') }),
        top === null ? null : p.setup + p.monthly <= top ? h('em', { class: 'fits', text: 'Fits their budget' }) : h('em', { class: 'over', text: 'More than their budget' })))));
    box.addEventListener('change', (e) => { answers.package_key = e.target.value; });
    return { title: 'Which package do they want?', next: 'Next: their number', ready: () => Boolean(answers.package_key), content: box };
  }
  function contactFields(extra) {
    const keep = (k) => (e) => { answers[k] = e.target.value; };
    return h('div', {}, field("Owner's name", h('input', { name: 'contact_name', value: answers.contact_name, oninput: keep('contact_name') })),
      field('Mobile number', h('input', { name: 'contact_phone', type: 'tel', inputmode: 'numeric', value: answers.contact_phone, oninput: keep('contact_phone') })),
      extra ? field('When to follow up', h('input', { name: 'follow_up_date', type: 'date', value: answers.follow_up_date, oninput: keep('follow_up_date') })) : null,
      field('Notes', h('textarea', { name: 'notes', rows: 3, maxlength: 1000, oninput: keep('notes') }, answers.notes)));
  }
  function stepContact() {
    return { title: 'Who should we call?', sub: 'We contact them only after the message is approved.', next: 'Save this lead',
      content: h('div', {}, contactFields(true), contactConsent()) };
  }
  // Ask the owner, in plain words, before any follow-up. Nothing is sent to them unless they agree here.
  function contactConsent() {
    const tick = (key) => (e) => { answers[key] = e.target.checked; };
    return h('div', { class: 'consent-box' },
      h('p', { text: 'Read this to the owner: “May we keep your name and number, and message or call you about this package? You can say stop at any time.”' }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'owner_agreed_contact', checked: answers.owner_agreed_contact, onchange: tick('owner_agreed_contact') }),
        h('span', { text: 'The owner said yes. Without this tick, their name and number are not saved.' })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'owner_asked_stop', checked: answers.owner_asked_stop, onchange: tick('owner_asked_stop') }),
        h('span', { text: 'The owner asked us not to contact them.' })));
  }
  async function callBack() {
    const r = await ask({ title: 'Call back later', text: 'The shop stays on your list.', actions: [['save', 'Save']],
      body: h('div', {}, field('When?', h('input', { name: 'follow_up_date', type: 'date', value: answers.follow_up_date })), field('Mobile number', h('input', { name: 'contact_phone', type: 'tel', inputmode: 'numeric', value: answers.contact_phone })),
        field('Notes', h('input', { name: 'notes', value: answers.notes })), contactConsent()) });
    if (r) { Object.assign(answers, { follow_up_date: r.follow_up_date, contact_phone: r.contact_phone, notes: r.notes, owner_agreed_contact: Boolean(r.owner_agreed_contact), owner_asked_stop: Boolean(r.owner_asked_stop) }); await submit('call_back'); }
  }
  async function saidNo() {
    const r = await ask({ title: 'They said no', text: 'It still counts as a visit.', actions: [['save', 'Save visit']], body: field('Why? (optional)', h('input', { name: 'notes' })) });
    if (r) { answers.notes = r.notes || answers.notes; await submit('not_interested'); }
  }
  async function submit(outcome) {
    const pos = await getPosition() || state.pos;
    const { booking } = await post('/api/bookings', { ...answers, budget_amount: answers.budget_amount || null, business_id: b.id, outcome, lat: pos?.lat, lng: pos?.lng });
    done(booking);
  }
  function done(k) {
    saved = true;
    const yes = k.outcome === 'interested'; const agent = state.user.role === 'agent';
    page.className = 'visit done ' + k.outcome;
    page.replaceChildren(h('div', { class: 'finish' }, shopfront({ name: b.name, category: b.category, painted: yes, big: true }),
      h('h1', { text: yes ? `${b.name} said yes!` : k.outcome === 'call_back' ? 'Saved. Call them back later.' : 'Visit saved' }),
      agent ? h('div', { class: 'earned' }, h('strong', { text: inr(k.pay_total) }), h('span', { text: 'earned for this visit' })) : null,
      agent && yes ? h('p', { text: 'You also earn commission when they pay for the package.' }) : null,
      yes && !k.owner_agreed_contact ? h('p', { class: 'why', text: 'They did not agree to a follow-up, so their name and number were not saved and no message will be sent.' }) : null,
      agent && k.pay_note ? h('p', { class: 'why', text: k.pay_note }) : null),
    h('div', { class: 'dock' }, h('button', { class: 'primary wide', type: 'button', onclick: () => go(agent ? 'shops' : 'today') }, agent ? 'Next shop' : 'Done'),
      agent ? h('a', { class: 'btn quiet', href: '#/earnings' }, 'See my earnings') : null));
    if (yes) fx.confetti();
    window.scrollTo(0, 0);
  }
  start();
}

// ---------- add a shop ----------
async function renderAdd() {
  const staff = state.user.role !== 'agent';
  const kinds = ['Grocery', 'Restaurant', 'Sweets', 'Bakery', 'Salon', 'Clothes', 'Pharmacy', 'Clinic', 'Electronics', 'Garage', 'Hardware', 'Jewellery', 'Hotel', 'Gym', 'Classes', 'Shop'];
  const pos = { lat: null, lng: null };
  const where = h('p', { class: 'located', text: 'Getting your location…' });
  const front = h('div', { class: 'addfront' }, shopfront({}));
  const form = h('form', { class: 'body', onsubmit: guard(async (e) => {
    const d = formData(e.target); if (!d.maps_link) delete d.maps_link;
    if (d.has_website === 'yes') { toast('They already have a website, so there is no need to add them.', true); return; }
    const { business } = await post('/api/businesses', { ...d, area: d.area || 'Nearby', city: d.city || state.user.city || 'India', ...(d.maps_link ? {} : pos) });
    toast('Shop added'); go(staff ? 'businesses' : 'shop/' + business.id);
  }) }, front,
  field('Shop name', h('input', { name: 'name', required: true, maxlength: 120, oninput: draw })),
  field('Kind of shop', select('category', kinds.map((x) => [x, x]), 'Shop', { onchange: draw })),
  h('fieldset', { class: 'yesno' }, h('legend', { text: 'Do they have a website?' }),
    h('div', { class: 'options two' }, [['no', 'No website'], ['yes', 'Yes']].map(([v, l]) => h('label', { class: 'option' }, h('input', { type: 'radio', name: 'has_website', value: v, required: true }), h('span', { class: 'option-box' }, h('b', { text: l })))))),
  staff ? field('Shop phone (optional)', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric' }), 'Only a number the shop made public or gave you.') : null,
  h('div', { class: 'pair' }, field('Area', h('input', { name: 'area', required: staff })), field('City', h('input', { name: 'city', value: state.user.city || '', required: staff }))),
  staff ? field('Google Maps link (optional)', h('input', { name: 'maps_link' }), 'Paste the link of the shop. Without it, your own location is used.') : null, where,
  h('button', { class: 'primary wide', type: 'submit' }, 'Add shop'));
  function draw() { front.replaceChildren(shopfront({ category: form.category.value })); }
  put(pageHead('Add a shop', 'Only shops that have no website', staff ? '#/businesses' : null), form);
  getPosition().then((p) => {
    if (p) { pos.lat = p.lat; pos.lng = p.lng; state.pos = p; where.textContent = 'Uses the place where you are standing now.'; where.classList.add('ok'); }
    else where.textContent = staff ? 'No location. Paste a Google Maps link so agents can find the shop.' : 'Location is off. Turn it on and open this page again.';
  });
}

// ---------- my visits ----------
async function renderVisits() {
  const { bookings } = await api('/api/my-bookings');
  put(pageHead('My visits', bookings.length ? `${bookings.filter((k) => k.outcome === 'interested').length} said yes, out of ${bookings.length}` : null),
    h('div', { class: 'body' }, bookings.length ? h('div', { class: 'rows' }, bookings.map((k) => h('article', { class: 'row' },
      shopfront({ name: k.business_name, category: k.category, painted: k.outcome === 'interested' }),
      h('div', { class: 'grow' }, h('h2', { text: k.business_name }), h('p', { text: when(k.created_at) }),
        k.package_key ? h('p', { text: pkgName(k.package_key) }) : null, k.follow_up_date ? h('p', {}, 'Follow up on ', new Date(k.follow_up_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })) : null),
      tag(k.status === 'won' ? 'won' : k.outcome))))
      : empty('No visits yet', 'Every shop you visit is saved here.', h('a', { class: 'btn primary', href: '#/shops' }, 'See shops near me'))));
}

// ---------- me ----------
async function renderMe() {
  const u = state.user;
  put(pageHead(u.name, '+91 ' + mobile(u.phone)), h('div', { class: 'body' },
    h('div', { class: 'menu' },
      h('a', { href: '#/earnings' }, icon('wallet'), h('span', { text: 'My earnings' }), icon('right')),
      h('a', { href: '#/visits' }, icon('list'), h('span', { text: 'My visits' }), icon('right')),
      h('a', { href: '#/privacy' }, icon('settings'), h('span', { text: 'Privacy and my data' }), icon('right')),
      phone ? switchButton('owner') : h('button', { type: 'button', onclick: guard(leave) }, icon('logout'), h('span', { text: 'Log out' }))),
    h('div', { class: 'stack' }, h('button', { class: 'textlink', type: 'button', onclick: guard(withdrawTracking) }, 'Withdraw location agreement')),
    phone ? h('div', { class: 'note' }, h('b', { text: 'Saved on this phone' }), h('p', { text: 'Your shops, visits and earnings are kept on this phone only. Uninstalling the app deletes them.' })) : null));
}
function switchButton(role) {
  return h('button', { type: 'button', onclick: guard(async () => {
    if (tracker.onDuty) throw new Error('Go off duty first');
    await phone.switchTo(role); await enter((await api('/api/me')).user);
  }) }, icon('swap'), h('span', {}, role === 'owner' ? 'Switch to owner view' : 'Switch to field agent view', h('small', { text: role === 'owner' ? 'Leads, message approval, pay rates' : 'Find shops and visit them' })), icon('right'));
}
// Withdrawing stops tracking. The app then asks for the agreement again before it can be used.
async function withdrawTracking() {
  if (tracker.onDuty) throw new Error('Go off duty first');
  const { user } = await post('/api/consent', { tracking: false });
  state.user = user; render();
}
async function leave() {
  if (tracker.onDuty) throw new Error('Go off duty before you log out');
  await logOut();
}
Object.assign(VIEWS, { shops: renderShops, shop: renderShop, add: renderAdd, visits: renderVisits, me: renderMe });
