'use strict';
/* global h, icon, api, post, toast, guard, inr, state, put, VIEWS, PUBLIC_VIEWS, field, select, formData, when, fx, render, ask, empty, pageHead, shopfront, t */
// Agent pay: petrol per km + time + visit fee + lead bonus, plus commission when the shop signs (owner marks Won).

function payParts(k) {
  return [['Petrol', k.pay_travel, `${k.travel_km} km`], ['Time', k.pay_time, `${k.travel_minutes} min`], ['Visit', k.pay_visit], ['They said yes', k.pay_bonus], ['Commission', k.pay_commission]].filter((x) => x[1] > 0);
}
function payList(k) {
  const parts = payParts(k);
  return parts.length ? h('dl', { class: 'bill' }, parts.map(([l, n, note]) => h('div', {}, h('dt', {}, l, note ? h('small', { text: note }) : null), h('dd', { text: inr(n) })))) : null;
}
function rateTable(r) {
  return h('dl', { class: 'bill' }, [['Petrol, for every km', `₹${r.cost_per_km}`], ['Your time, for every hour', inr(r.time_rate_per_hour)], ['Each visit at the shop', inr(r.visit_fee)], ['Shop says yes and gives a number', inr(r.lead_bonus)], ['Shop pays for a package', `${r.commission_pct}% of setup`]]
    .map(([l, v]) => h('div', {}, h('dt', { text: l }), h('dd', { text: v }))));
}

// ---------- agent: my earnings ----------
async function renderEarnings() {
  const { rows, totals, rates } = await api('/api/earnings');
  const sum = totals[0] || { unpaid: 0, paid: 0, km: 0, visits: 0 };
  put(h('header', { class: 'head money' }, h('p', { text: 'To be paid to you' }), h('strong', { text: inr(sum.unpaid) }),
    h('div', { class: 'three' }, h('div', {}, h('b', { text: inr(sum.paid) }), h('span', { text: 'paid so far' })), h('div', {}, h('b', { text: `${Number(sum.km).toFixed(1)} km` }), h('span', { text: 'ridden' })), h('div', {}, h('b', { text: String(sum.visits) }), h('span', { text: 'visits' })))),
  h('div', { class: 'body' },
    rows.length ? h('div', { class: 'rows' }, rows.map((k) => h('details', { class: 'row-open' }, h('summary', {}, h('span', { class: 'grow' }, h('b', { text: k.business_name }), h('small', { text: when(k.created_at) })),
      h('span', { class: 'right' }, h('b', { text: inr(k.pay_total + k.pay_commission) }), h('small', { class: k.paid_at ? 'ok' : '', text: k.paid_at ? 'Paid' : 'Not paid yet' })), icon('down')),
    payList(k), k.pay_note ? h('p', { class: 'why', text: k.pay_note }) : null)))
      : empty('No earnings yet', 'Slide to start work, then visit your first shop.', h('a', { class: 'btn primary', href: '#/shops' }, 'See shops near me')),
    h('h2', { text: 'What you are paid' }), rateTable(rates),
    h('p', { class: 'hint', text: `Be on duty while you ride, and save the visit within ${rates.verify_radius_m} m of the shop. Otherwise the owner checks it before you are paid.` })));
}

// ---------- owner: payouts ----------
async function renderPayouts() {
  const { rows, totals } = await api('/api/earnings');
  put(pageHead('Agent payouts', 'Pay by UPI or cash first, then record it here', '#/more'), h('div', { class: 'body' },
    totals.length ? totals.map((a) => h('section', { class: 'payout' },
      h('div', { class: 'line' }, h('div', { class: 'grow' }, h('h2', { text: a.name }), h('p', { text: `${a.visits === 1 ? '1 visit' : a.visits + ' visits'}, ${Number(a.km).toFixed(1)} km, ${inr(a.paid)} paid so far` })), h('strong', { class: 'sum', text: inr(a.unpaid) })),
      a.needs_review ? h('p', { class: 'why', text: a.needs_review === 1 ? '1 visit needs your check' : `${a.needs_review} visits need your check` }) : null,
      a.unpaid > 0 && state.user.role === 'owner' ? h('button', { class: 'primary', type: 'button', onclick: guard(async () => {
        if (!await ask({ title: `Record ${inr(a.unpaid)} as paid?`, text: `Do this after you have paid ${a.name}. The app does not move any money.`, actions: [['yes', 'Yes, I have paid']] })) return;
        await post('/api/earnings/mark-paid', { agent_id: a.agent_id }); toast('Recorded as paid'); render();
      }) }, 'I have paid this') : null,
      h('div', { class: 'rows' }, rows.filter((r) => r.agent_id === a.agent_id).map((k) => h('details', { class: 'row-open' }, h('summary', {}, h('span', { class: 'grow' }, h('b', { text: k.business_name }), h('small', { text: when(k.created_at) })), h('span', { class: 'right' }, h('b', { text: inr(k.pay_total + k.pay_commission) }), h('small', { text: k.paid_at ? 'Paid' : '' })), icon('down')),
        payList(k), k.pay_note ? h('p', { class: 'why', text: k.pay_note }) : null,
        !k.paid_at && !k.at_shop && state.user.role === 'owner' ? h('button', { type: 'button', onclick: guard(async () => {
          const r = await ask({ title: `Pay for ${k.business_name}`, text: 'Set this yourself when the visit was real but GPS failed.', body: field('Amount (₹)', h('input', { name: 'amount', type: 'number', min: 0, inputmode: 'numeric', required: true })), actions: [['save', 'Save']] });
          if (!r) return; await post(`/api/bookings/${k.id}/pay`, { amount: Number(r.amount) }); toast('Pay updated'); render();
        }) }, 'Set the pay') : null)))))
      : empty('No field agents yet', 'Add your first agent in Team.', h('a', { class: 'btn primary', href: '#/team' }, 'Open Team'))));
}

// ---------- owner: pay rates ----------
const SETTING_FIELDS = [
  ['Fuel & travel', [['petrol_price_per_litre', 'Petrol price (₹/litre)'], ['mileage_km_per_litre', 'Bike mileage (km/litre)'],
    ['upkeep_per_km', 'Upkeep (₹/km)'], ['max_km_per_visit', 'Max km paid per visit'], ['road_factor', 'Road factor (when GPS trail missing)']]],
  ['Time', [['time_rate_per_hour', 'Time pay (₹/hour)'], ['max_minutes_per_visit', 'Max minutes paid per visit']]],
  ['Per visit & results', [['visit_fee', 'Visit fee (₹, freelancers)'], ['lead_bonus', 'Lead bonus (₹, interested + mobile)'],
    ['commission_pct', 'Commission when Won (% of setup fee)']]],
  ['Checks', [['verify_radius_m', 'Must be within (m) of shop to be paid'], ['min_conversion_pct', 'Flag agents below close rate (%)']]],
];
async function renderSettings() {
  const { settings: s } = await api('/api/settings'); const canEdit = state.user.role === 'owner';
  const preview = h('div', { class: 'note' });
  const form = h('form', { class: 'body', oninput: () => update(), onsubmit: guard(async (e) => {
    const data = formData(e.target); data.staff_paid_for_time = e.target.staff_paid_for_time.checked;
    await api('/api/settings', { method: 'PUT', body: data }); toast('Saved. New visits use these rates.');
  }) }, preview,
  SETTING_FIELDS.map(([legend, fields]) => h('fieldset', {}, h('legend', { text: legend }),
    h('div', { class: 'pair' }, fields.map(([k, label]) => field(label, h('input', { name: k, type: 'number', step: 'any', value: s[k], required: true, disabled: !canEdit })))))),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'staff_paid_for_time', checked: s.staff_paid_for_time, disabled: !canEdit }), h('span', { text: 'Also pay salaried staff for time and visits (normally they get petrol only)' })),
  canEdit ? h('button', { class: 'primary wide', type: 'submit' }, 'Save rates') : null);
  function update() {
    const v = (k) => Number(form[k].value) || 0;
    const perKm = v('petrol_price_per_litre') / Math.max(v('mileage_km_per_litre'), 1) + v('upkeep_per_km');
    const petrol = Math.round(3 * perKm); const time = Math.round((25 / 60) * v('time_rate_per_hour'));
    preview.replaceChildren(h('b', { text: `A 3 km, 25 minute visit pays ${inr(petrol + time + v('visit_fee'))}` }),
      h('p', { text: `Petrol ${inr(petrol)} (₹${perKm.toFixed(2)} a km), time ${inr(time)}, visit ${inr(v('visit_fee'))}. If the shop buys a website, the agent gets ${inr(9999 * v('commission_pct') / 100)} more.` }));
  }
  put(pageHead('Pay rates', 'Changes apply to new visits only', '#/more'), form); update();
}

// ---------- public: apply to become a field partner ----------
async function renderJoin() {
  let rates = null; try { rates = await api('/api/public/rates'); } catch { /* show the form anyway */ }
  const form = h('form', { onsubmit: guard(async (e) => {
    await post('/api/apply', { ...formData(e.target), consent: e.target.consent.checked, adult: e.target.adult.checked });
    form.replaceChildren(h('h2', { text: 'Application sent' }), h('p', { text: 'We will call you. If you are selected, you get a PIN to log in with your mobile number.' })); fx.confetti();
  }) },
  field('Your name', h('input', { name: 'name', required: true })), field('Mobile number', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', required: true })),
  h('div', { class: 'pair' }, field('City', h('input', { name: 'city' })), field('Areas you know well', h('input', { name: 'area' }))),
  field('How do you travel?', select('vehicle', [['bike', 'Bike or scooter'], ['cycle', 'Cycle'], ['none', 'No vehicle']], 'bike')),
  field('Sales experience', h('input', { name: 'experience' })), field('How would you convince a shop owner?', h('textarea', { name: 'pitch', rows: 3, required: true })),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'adult', required: true }), h('span', { text: 'I am 18 or older.' })),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'consent', required: true }),
    h('span', {}, 'I have read the ', h('a', { href: '#/privacy', text: 'privacy notice' }), ' and agree that these answers are used to decide on my application. हिंदी में भी उपलब्ध।')),
  h('button', { class: 'primary wide', type: 'submit' }, 'Send application'));
  put(pageHead('Become a field partner', 'Visit shops near you that have no website', '#/'), h('div', { class: 'body' }, rates ? [h('h2', { text: 'What you are paid' }), rateTable(rates)] : null, h('h2', { text: 'Apply' }), form));
}

Object.assign(VIEWS, { earnings: renderEarnings, payouts: renderPayouts, settings: renderSettings });
PUBLIC_VIEWS.join = renderJoin;
