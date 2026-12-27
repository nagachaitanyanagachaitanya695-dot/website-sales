'use strict';
// Privacy notice, the agreement that field partners give before they are tracked, and the owner's privacy tools.
// Keep LEGAL.version in step with src/legal.js on the server.
const LEGAL = {
  version: '2026-12-27-draft',
  draft: true, // shows a "not yet reviewed" banner until a lawyer has checked the wording and the blanks
  company: '[Company name]',
  email: '[privacy contact email]',
  grievance: '[grievance officer name and email]',
};

const NOTICE = [
  ['Who we are', [
    `${LEGAL.company} runs this app. Field partners use it to visit local shops that have no website, and to offer them a website, a WhatsApp bot or call answering.`,
  ]],
  ['What we collect', [
    'Field partners: name, mobile number, city, a PIN (stored only as a scrambled code), your location while you are on duty, your location when you save a shop visit, visit notes, and your earnings and payouts.',
    'Shop owners and managers: the shop’s name, address and phone number (from public map data, or typed in by a field partner), the owner’s name and mobile number if they give them, the budget and package they choose, and notes from the visit.',
    'Our team: name, mobile number and login details.',
  ]],
  ['Why we use it', [
    'To find shops, give directions, record visits, work out pay, follow up on the package the owner chose, and keep the app safe and working.',
  ]],
  ['Your agreement and our promises', [
    'Field partners agree to location tracking before they start. Location is recorded only while you are on duty, and once more when you save a visit, to check that you were at the shop. Going off duty stops tracking.',
    'We follow up with a shop owner only if they agreed at the shop. We never message a number that has asked us to stop. Every message is read and approved by a person before it is sent.',
  ]],
  ['Who we share it with', [
    'Google, for maps and directions, when a Google Maps key is set up. OpenStreetMap, for map data and map tiles. The WhatsApp or messaging provider, only for messages a person has approved. Our hosting provider, which stores the data for us. We do not sell personal data.',
  ]],
  ['How long we keep it', [
    'Location points are deleted after 30 days.',
    'Visit, lead and pay records are kept for [period to be set after legal review], so that pay and tax records can be checked.',
    'A “do not contact” record is kept so that we can keep to it.',
    'When someone asks us to erase their details, we remove them from the app straight away. Messages already sent stay in the log with their text and number replaced.',
  ]],
  ['Your rights', [
    'You can ask what we hold about you, ask us to correct it, ask us to erase it, and withdraw your agreement to tracking. Field partners can withdraw from the Me tab, which also logs you out.',
    `To ask for any of this, write to ${LEGAL.email}. For a complaint, contact ${LEGAL.grievance}. You can also complain to the Data Protection Board of India.`,
  ]],
  ['Keeping it safe', [
    'Your data is sent over HTTPS when the app uses a shared server. PINs are stored scrambled. Sessions are signed. Only the owner and the staff who need it can see personal data. Changes to personal data are written to an audit log that does not hold the data itself.',
  ]],
  ['Children and changes', [
    'This app is for adults (18 and over). If we change this notice, we will change its version and ask you to agree again.',
  ]],
];

function renderPrivacy() {
  const signedIn = Boolean(state.user);
  const head = pageHead('Privacy and your data', 'How we use your details, and what you can ask us to do', signedIn ? '#/' + (state.user.role === 'agent' ? 'shops' : 'today') : '#/');
  const sections = NOTICE.map(([title, paras]) => h('section', { class: 'notice' }, h('h2', { text: title }), paras.map((p) => h('p', { text: p }))));
  put(head, h('div', { class: 'body' },
    LEGAL.draft ? h('div', { class: 'note warn' }, h('b', { text: 'Draft, not yet checked by a lawyer' }), h('p', { text: 'Fill in the [square brackets] and have this reviewed before real people use the app.' })) : null,
    h('p', { class: 'small', text: `Version ${LEGAL.version}` }),
    sections,
    signedIn && state.user.role === 'agent' ? copyTools('/api/privacy/my-data') : null,
    signedIn && state.user.role === 'owner' ? ownerPrivacyTools() : null));
}

// Agents must agree before they can use the app. Shown in place of the app until they do.
function renderConsent() {
  const box = h('input', { type: 'checkbox', name: 'agree', required: true });
  put(h('section', { class: 'welcome consent' }, street(),
    h('h1', { text: 'Before you go on duty' }),
    h('p', { class: 'lead', text: 'Your location is used only for your work, as described below.' }),
    h('ul', { class: 'facts' },
      h('li', { text: 'While you are on duty, your location is recorded, to show where you are and to work out your petrol and time pay.' }),
      h('li', { text: 'When you save a shop visit, your location is checked against the shop’s, to confirm you were there.' }),
      h('li', { text: 'Going off duty stops tracking. Location points are deleted after 30 days.' }),
      h('li', { text: 'You can withdraw from the Me tab at any time. That also logs you out.' })),
    h('form', { onsubmit: guard(async (e) => {
      e.preventDefault();
      if (!box.checked) throw new Error('Tick the box to agree, or log out');
      const { user } = await post('/api/consent', { tracking: true });
      state.user = user; render();
    }) },
    h('label', { class: 'check' }, box, h('span', { text: 'I have read the privacy notice and agree to location tracking as described.' })),
    h('button', { class: 'primary wide', type: 'submit' }, 'Agree and continue'),
    h('a', { class: 'textlink', href: '#/privacy' }, 'Read the privacy notice'),
    h('button', { class: 'textlink', type: 'button', onclick: guard(logOut) }, 'Log out'))));
}

// Shows a copy of the data as text on the screen. Works the same in the browser and on the phone.
function copyTools(path, withPhone) {
  const out = h('pre', { class: 'export' });
  const go = async (phone) => { out.textContent = 'Loading…'; const d = await api(path + (phone ? `?phone=${encodeURIComponent(phone)}` : '')); out.textContent = JSON.stringify(d, null, 2); };
  if (!withPhone) return h('section', { class: 'notice' }, h('h2', { text: 'Your copy' }),
    h('p', { text: 'A copy of everything the app holds about you. Location points are deleted after 30 days.' }),
    h('button', { class: 'btn', type: 'button', onclick: guard(() => go()) }, 'Show what the app holds about me'), out);
  return h('form', { class: 'stack', onsubmit: guard(async (e) => { e.preventDefault(); const p = formData(e.target).phone; if (!p) throw new Error('Enter a number'); await go(p); }) },
    field('Look up a number (copy of its data)', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', required: true, placeholder: '10-digit mobile number' })),
    h('button', { class: 'btn', type: 'submit' }, 'Show data for this number'), out);
}

// Owner tools: stop messages to a number, erase a shop owner's details, erase an agent's location history.
function ownerPrivacyTools() {
  const phoneInput = () => h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', required: true, placeholder: '10-digit mobile number' });
  const optout = h('form', { class: 'stack', onsubmit: guard(async (e) => {
    e.preventDefault(); await post('/api/optouts', { phone: formData(e.target).phone });
    e.target.reset(); toast('Done. We will not contact that number.');
  }) }, field('Stop contacting a number', phoneInput()), h('button', { class: 'btn', type: 'submit' }, 'Stop contacting this number'));
  const erase = h('form', { class: 'stack', onsubmit: guard(async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.confirm.checked) throw new Error('Tick the box to confirm');
    const r = await post('/api/privacy/erase-phone', { phone: formData(f).phone });
    f.reset(); toast(`Erased ${r.erased_visits} visit${r.erased_visits === 1 ? '' : 's'} and ${r.erased_shops} shop${r.erased_shops === 1 ? '' : 's'}.`);
  }) }, field('Erase a shop owner’s details', phoneInput()),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'confirm' }), h('span', { text: 'I understand this cannot be undone.' })),
    h('button', { class: 'btn danger', type: 'submit' }, 'Erase their details'));
  const agentSelect = h('select', { name: 'agent' }, h('option', { value: '', text: 'Loading…' }));
  api('/api/users').then((d) => {
    const agents = d.users.filter((u) => u.role === 'agent');
    agentSelect.replaceChildren(...(agents.length ? agents.map((u) => h('option', { value: u.id, text: u.name })) : [h('option', { value: '', text: 'No field partners yet' })]));
  }).catch(() => agentSelect.replaceChildren(h('option', { value: '', text: 'Could not load' })));
  const wipe = h('form', { class: 'stack', onsubmit: guard(async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.confirm.checked) throw new Error('Tick the box to confirm');
    const id = formData(f).agent; if (!id) throw new Error('Choose a field partner');
    const r = await post(`/api/privacy/erase-locations/${id}`, {});
    f.reset(); toast(`Deleted ${r.deleted_points} location points. Pay and visit records are kept.`);
  }) }, field('Erase a field partner’s location history', agentSelect),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'confirm' }), h('span', { text: 'Their pay and visit records stay. Only the location points are deleted.' })),
    h('button', { class: 'btn danger', type: 'submit' }, 'Delete location history'));
  return h('section', { class: 'notice owner-tools' }, h('h2', { text: 'Requests' }), copyTools('/api/privacy/export', true), optout, erase, wipe);
}

PUBLIC_VIEWS.privacy = renderPrivacy;
VIEWS.privacy = renderPrivacy;
