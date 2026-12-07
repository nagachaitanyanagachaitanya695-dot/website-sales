'use strict';
/* global h, api, toast, guard, inr, state, put, VIEWS, PUBLIC_VIEWS, field, select, formData, when, fx, render */
// Agent pay: petrol per km + time + visit fee + lead bonus, plus commission when the shop signs (owner marks Won).

function rateLine(r) {
  return `₹${r.cost_per_km}/km petrol & upkeep · ₹${r.time_rate_per_hour}/hour · ₹${r.visit_fee} per verified visit · ₹${r.lead_bonus} lead bonus · ${r.commission_pct}% commission when the shop signs`;
}
function payBreakdown(k) {
  const parts = [];
  if (k.pay_travel) parts.push(`Petrol ${inr.format(k.pay_travel)} (${k.travel_km} km)`);
  if (k.pay_time) parts.push(`Time ${inr.format(k.pay_time)} (${k.travel_minutes} min)`);
  if (k.pay_visit) parts.push(`Visit ${inr.format(k.pay_visit)}`);
  if (k.pay_bonus) parts.push(`Lead bonus ${inr.format(k.pay_bonus)}`);
  if (k.pay_commission) parts.push(`Commission ${inr.format(k.pay_commission)} 🏆`);
  return parts.join(' + ') || '—';
}

// ---------- agent: my earnings ----------
async function renderEarnings() {
  const { rows, totals, rates } = await api('/api/earnings');
  const t = totals[0] || { unpaid: 0, paid: 0, km: 0, visits: 0 };
  const stat = (n, l) => h('div', { class: 'stat' }, h('strong', { text: n }), h('span', { text: l }));
  put(h('h1', {}, 'My earnings'),
    h('div', { class: 'stats' }, stat(inr.format(t.unpaid), 'To be paid'), stat(inr.format(t.paid), 'Paid so far'),
      stat(`${Number(t.km).toFixed(1)} km`, 'Travelled'), stat(String(t.visits), 'Visits')),
    h('div', { class: 'card how' }, h('h3', {}, 'How you are paid'), h('p', { class: 'small' }, rateLine(rates)),
      h('p', { class: 'small muted' }, `Be on duty while riding, and submit the visit within ${rates.verify_radius_m} m of the shop — otherwise the visit is sent to the owner for review. The biggest money is commission: get the shop owner to say yes!`)),
    h('div', { class: 'list' }, rows.length ? rows.map((k) => h('article', { class: 'card earn' },
      h('div', { class: 'shop-head' }, h('h3', { text: k.business_name }), h('strong', { class: 'amount' }, inr.format(k.pay_total + k.pay_commission))),
      h('p', { class: 'small muted' }, `${k.area} · ${when(k.created_at)} · ${k.outcome.replace('_', ' ')}${k.status === 'won' ? ' · WON' : ''}`),
      h('p', { class: 'small' }, payBreakdown(k)),
      k.pay_note ? h('span', { class: 'pill warn' }, k.pay_note) : null,
      h('span', { class: 'pill ' + (k.paid_at ? 'sent' : '') }, k.paid_at ? 'Paid' : 'Unpaid'))) : h('p', { class: 'muted' }, 'No visits yet. Go on duty and visit your first shop!')));
}

// ---------- owner: payouts ----------
async function renderPayouts() {
  const { rows, totals, rates } = await api('/api/earnings');
  const byAgent = (id) => rows.filter((r) => r.agent_id === id);
  put(h('h1', {}, 'Agent payouts'), h('p', { class: 'small muted' }, 'Current rates: ' + rateLine(rates) + '. Change them in Settings.'),
    h('div', { class: 'list' }, totals.length ? totals.map((a) => {
      const visits = byAgent(a.agent_id);
      return h('article', { class: 'card' },
        h('div', { class: 'shop-head' }, h('h3', {}, `${a.name} `, h('span', { class: 'small muted' }, a.agent_type)),
          h('strong', { class: 'amount count' }, inr.format(a.unpaid))),
        h('p', { class: 'small muted' }, `${a.visits} visits · ${Number(a.km).toFixed(1)} km · paid so far ${inr.format(a.paid)}`),
        a.needs_review ? h('span', { class: 'pill warn' }, `${a.needs_review} visit(s) need review`) : null,
        h('div', { class: 'actions' }, a.unpaid > 0 ? h('button', { class: 'primary', type: 'button', onclick: guard(async () => {
          if (!confirm(`Mark ${inr.format(a.unpaid)} as paid to ${a.name}? (Pay them by UPI/cash first — this only records it.)`)) return;
          await api('/api/earnings/mark-paid', { method: 'POST', body: { agent_id: a.agent_id } }); toast('Recorded as paid'); render();
        }) }, `Mark ${inr.format(a.unpaid)} paid`) : null),
        visits.length ? h('details', {}, h('summary', {}, 'Visit details'), h('ul', { class: 'small visit-pay' }, visits.map((k) => h('li', {},
          h('strong', {}, `${k.business_name}: ${inr.format(k.pay_total + k.pay_commission)}`), ` — ${payBreakdown(k)} · ${when(k.created_at)}`,
          k.pay_note ? h('span', { class: 'pill warn' }, k.pay_note) : null,
          !k.paid_at && !k.at_shop ? h('button', { type: 'button', class: 'mini', onclick: guard(async () => {
            const amt = prompt(`Set pay for this visit to ${k.business_name} (₹):`, '0'); if (amt === null) return;
            await api(`/api/bookings/${k.id}/pay`, { method: 'POST', body: { amount: Number(amt) } }); toast('Pay updated'); render();
          }) }, 'Set pay') : null)))) : null);
    }) : h('p', { class: 'muted' }, 'No field agents yet.')));
}

// ---------- owner: settings ----------
const SETTING_FIELDS = [
  ['Fuel & travel', [['petrol_price_per_litre', 'Petrol price (₹/litre)'], ['mileage_km_per_litre', 'Bike mileage (km/litre)'],
    ['upkeep_per_km', 'Upkeep (₹/km)'], ['max_km_per_visit', 'Max km paid per visit'], ['road_factor', 'Road factor (when GPS trail missing)']]],
  ['Time', [['time_rate_per_hour', 'Time pay (₹/hour)'], ['max_minutes_per_visit', 'Max minutes paid per visit']]],
  ['Per visit & results', [['visit_fee', 'Visit fee (₹, freelancers)'], ['lead_bonus', 'Lead bonus (₹, interested + mobile)'],
    ['commission_pct', 'Commission when Won (% of setup fee)']]],
  ['Checks', [['verify_radius_m', 'Must be within (m) of shop to be paid'], ['min_conversion_pct', 'Flag agents below close rate (%)']]],
];
async function renderSettings() {
  const { settings: s } = await api('/api/settings');
  const preview = h('div', { class: 'card preview' });
  const form = h('form', { class: 'settings', oninput: () => update(), onsubmit: guard(async (e) => {
    const data = formData(e.target); data.staff_paid_for_time = e.target.staff_paid_for_time.checked;
    await api('/api/settings', { method: 'PUT', body: data }); toast('Settings saved. New visits use these rates.');
  }) },
  ...SETTING_FIELDS.map(([legend, fields]) => h('fieldset', {}, h('legend', {}, legend),
    h('div', { class: 'grid2' }, fields.map(([k, label]) => field(label, h('input', { name: k, type: 'number', step: 'any', value: s[k], required: true })))))),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'staff_paid_for_time', checked: s.staff_paid_for_time }),
    ' Also pay salaried staff for time, visit fee and bonus (normally staff get petrol only)'),
  h('div', { class: 'actions sticky' }, h('button', { class: 'primary', type: 'submit' }, 'Save settings')));
  function update() {
    const v = (k) => Number(form[k].value) || 0;
    const perKm = v('petrol_price_per_litre') / Math.max(v('mileage_km_per_litre'), 1) + v('upkeep_per_km');
    const example = Math.round(3 * perKm) + Math.round((25 / 60) * v('time_rate_per_hour')) + v('visit_fee');
    preview.replaceChildren(h('h3', {}, 'What this means'),
      h('p', {}, h('strong', {}, `1 km = ₹${perKm.toFixed(2)}`), ` (₹${v('petrol_price_per_litre')} ÷ ${v('mileage_km_per_litre')} km/l + ₹${v('upkeep_per_km')} upkeep)`),
      h('p', { class: 'small' }, `Example freelancer visit — 3 km ride, 25 min: ₹${Math.round(3 * perKm)} petrol + ₹${Math.round((25 / 60) * v('time_rate_per_hour'))} time + ₹${v('visit_fee')} visit = `,
        h('strong', {}, inr.format(example)), `. If the shop signs a website: + ${inr.format(Math.round(9999 * v('commission_pct') / 100))} commission.`));
  }
  update();
  put(h('h1', {}, 'Settings — agent pay'), h('p', { class: 'small muted' }, 'Rates are saved on each visit when it happens, so changes apply to new visits only.'), preview, form);
}

// ---------- public: apply to become a field partner ----------
async function renderJoin() {
  let rates = null; try { rates = await api('/api/public/rates'); } catch { /* show form anyway */ }
  const out = h('div', { class: 'calc-out' });
  const sliders = {
    visits: h('input', { type: 'range', min: 4, max: 25, value: 10 }), km: h('input', { type: 'range', min: 1, max: 8, step: 0.5, value: 3 }),
    rate: h('input', { type: 'range', min: 0, max: 50, value: 15 }),
  };
  const calc = () => {
    if (!rates) return;
    const visits = Number(sliders.visits.value); const kmEach = Number(sliders.km.value); const conv = Number(sliders.rate.value) / 100;
    const day = visits * (kmEach * rates.cost_per_km + (20 / 60) * rates.time_rate_per_hour + rates.visit_fee) + visits * 0.4 * rates.lead_bonus;
    const avgSetup = rates.packages.reduce((a, p) => a + p.setup, 0) / rates.packages.length;
    const commission = visits * conv * avgSetup * rates.commission_pct / 100;
    out.replaceChildren(
      h('div', {}, h('span', { class: 'small muted' }, 'Per day (estimate)'), h('strong', { class: 'big' }, inr.format(Math.round(day + commission)))),
      h('div', {}, h('span', { class: 'small muted' }, 'Per month (24 days)'), h('strong', { class: 'big grad' }, inr.format(Math.round((day + commission) * 24)))),
      h('p', { class: 'small muted' }, `${visits} visits × ${kmEach} km, ${Math.round(conv * 100)}% of shops sign. Commission is where good closers earn most.`));
  };
  Object.values(sliders).forEach((s) => s.addEventListener('input', calc));
  const form = h('form', { class: 'card', onsubmit: guard(async (e) => {
    await api('/api/apply', { method: 'POST', body: formData(e.target) });
    form.replaceChildren(h('h2', {}, '🙏 Thank you!'), h('p', {}, 'We will call you. If you are selected, you will get a login PIN on your mobile number.'));
    fx.confetti();
  }) },
  h('h2', {}, 'Apply'),
  h('div', { class: 'grid2' }, field('Your name *', h('input', { name: 'name', required: true })), field('Mobile *', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', required: true }))),
  h('div', { class: 'grid2' }, field('City', h('input', { name: 'city' })), field('Areas you know well', h('input', { name: 'area' }))),
  field('Vehicle', select('vehicle', [['bike', 'Bike / scooter'], ['cycle', 'Cycle'], ['none', 'No vehicle']], 'bike')),
  field('Sales experience', h('input', { name: 'experience', placeholder: 'e.g. 2 years selling insurance door to door' })),
  field('Why will shop owners say yes to you? *', h('textarea', { name: 'pitch', rows: 3, required: true, placeholder: 'Tell us how you convince people' })),
  h('button', { class: 'primary', type: 'submit' }, 'Send application'));
  put(h('section', { class: 'join' },
    h('a', { href: '#/', class: 'back' }, '← Log in'),
    h('h1', { class: 'hero-title' }, 'Earn as a ', h('span', { class: 'grad' }, 'field partner')),
    h('p', { class: 'muted' }, 'Visit local shops near you and help them get a website, WhatsApp bot or call answering. Petrol and time are paid for every visit — and you earn commission on every shop that signs. We select people who are good at convincing shop owners.'),
    rates ? h('div', { class: 'card calc tilt' }, h('h3', {}, 'Earnings calculator'),
      field('Visits per day', sliders.visits), field('Km between shops', sliders.km), field('% of shops that sign', sliders.rate), out,
      h('p', { class: 'small muted' }, rateLine(rates))) : null,
    form));
  calc();
}

// ---------- owner/admin: join requests (shown on Team) ----------
async function applicationsPanel() {
  const { applications } = await api('/api/applications');
  const pending = applications.filter((a) => a.status === 'pending');
  if (!pending.length) return h('p', { class: 'small muted' }, 'No new join requests. Share your site link + "#/join" with people you want to recruit.');
  return h('section', { class: 'card apps' }, h('h2', {}, `Join requests (${pending.length})`),
    h('p', { class: 'small muted' }, 'Only people you approve can log in. Call them first and check how well they can convince a shop owner.'),
    ...pending.map((a) => h('div', { class: 'app-row' },
      h('div', {}, h('strong', { text: a.name }), h('div', { class: 'small muted' }, [`+91 ${a.phone}`, a.city, a.area, a.vehicle, a.experience].filter(Boolean).join(' · ')),
        a.pitch ? h('blockquote', { class: 'small' }, `“${a.pitch}”`) : null),
      state.user.role === 'owner' ? h('div', { class: 'actions' },
        h('a', { class: 'btn', href: `tel:+91${a.phone}` }, '📞 Call'),
        h('button', { class: 'primary', type: 'button', onclick: guard(async () => {
          const pin = prompt(`Starting PIN for ${a.name} (4–8 digits). Share it with them privately.`); if (!pin) return;
          const staff = confirm('Are they your own salaried STAFF? OK = staff, Cancel = freelancer (paid per visit).');
          await api(`/api/applications/${a.id}/approve`, { method: 'POST', body: { pin, agent_type: staff ? 'staff' : 'freelancer' } });
          toast(`${a.name} approved. They can log in with their mobile and PIN.`); render();
        }) }, 'Approve'),
        h('button', { type: 'button', onclick: guard(async () => { await api(`/api/applications/${a.id}/reject`, { method: 'POST', body: {} }); render(); }) }, 'Reject'))
        : null)));
}

Object.assign(VIEWS, { earnings: renderEarnings, payouts: renderPayouts, settings: renderSettings });
PUBLIC_VIEWS.join = renderJoin;
