'use strict';
// Privacy notice (English and Hindi), the agreement field partners give before they are tracked, and the privacy tools.
// Who is responsible, how long data is kept and the version come from the server (src/legal.js), so they cannot drift apart.
// If you change what the notice MEANS, bump LEGAL_VERSION in src/legal.js: everyone is then asked to agree again.

const contactOf = (b) => [b.phone ? '+91 ' + mobile(b.phone) : null, b.email].filter(Boolean).join(', ');
const NOTICE = {
  en: (b, r) => [
    ['Who is responsible', [
      `${b.company} decides how your details are used in this app.${b.address ? ` Address: ${b.address}.` : ''}`,
      `Questions, requests and complaints go to ${b.contact_name} (grievance contact): ${contactOf(b)}.`,
    ]],
    ['What we keep, and why', [
      'Field partners: name, mobile number, city and a scrambled PIN, to give you an account. Location while on duty, and once when you save a visit, to show routes, confirm you were at the shop and work out petrol and time pay. Visits and earnings, to pay you.',
      'Shop owners: your name and number only if you agree at the shop, with your budget, package and visit notes, to follow up on the package you asked about. Shop names, addresses and phone numbers can also come from OpenStreetMap, a public map.',
      'People who apply: the answers on the form, to decide who joins.',
    ]],
    ['What you agree to', [
      'Field partners agree to location tracking before they start. It runs only on duty and stops by itself after 12 hours.',
      'We message or call a shop owner only if they agreed, and a person approves every message first. Anyone can say stop at any time.',
      'You can take back your agreement as easily as you gave it. What was done before that stays valid.',
    ]],
    ['Who else sees it', [
      'The map service (OpenStreetMap, or Google Maps when it is turned on) receives the area you are looking at, not your name. WhatsApp receives messages we approve. If the app runs on a shared server, the hosting company stores the data for us. Some of these companies may handle data outside India. We do not sell personal data.',
      phone ? 'In this version of the app, the records are kept on this phone only.' : null,
    ]],
    ['How long we keep it', [
      `Location: ${r.location_days} days. Shop owners who did not buy: ${r.lead_months} months. Applications: ${r.application_months} months. Customers and pay records: ${r.records_years} years, for accounts and tax. The log of agreements and requests: ${r.audit_years} years. After that the app deletes the personal details by itself.`,
      'A number that asked us to stop stays on the stop list, so that we do not contact it again.',
    ]],
    ['Your rights', [
      'You can ask for a copy of your details, ask us to correct, complete or erase them, take back your agreement, and name someone to use these rights for you if you die or cannot act yourself.',
      `Contact ${b.contact_name}. We answer complaints within one month and every request within 90 days at most. If you are not satisfied, you can complain to the Data Protection Board of India once it accepts complaints for this.`,
      'We may have to keep some records, such as pay and tax records, even after a request to erase.',
    ]],
    ['Safety and age', [
      'PINs are scrambled, wrong PINs are limited, and only people who need the details can see them. If a leak affects you, we will tell you what happened and what you can do.',
      'This app is only for people aged 18 or older.',
    ]],
  ],
  hi: (b, r) => [
    ['ज़िम्मेदार कौन है', [
      `इस ऐप में आपकी जानकारी का इस्तेमाल कैसे होगा, यह ${b.company} तय करता है।${b.address ? ` पता: ${b.address}.` : ''}`,
      `सवाल, अनुरोध और शिकायत के लिए संपर्क करें: ${b.contact_name} (शिकायत संपर्क), ${contactOf(b)}.`,
    ]],
    ['हम क्या रखते हैं, और क्यों', [
      'फ़ील्ड पार्टनर: नाम, मोबाइल नंबर, शहर और कोड में बदला हुआ पिन, ताकि आपका खाता बने। ड्यूटी के समय की लोकेशन, और विज़िट सेव करते समय एक बार, ताकि रास्ता दिखे, यह पक्का हो कि आप दुकान पर थे, और पेट्रोल व समय का पैसा निकले। विज़िट और कमाई, ताकि आपको पैसा दिया जा सके।',
      'दुकान मालिक: आपका नाम और नंबर तभी, जब आप दुकान पर सहमति दें। साथ में बजट, पैकेज और विज़िट के नोट, ताकि आपने जो पैकेज पूछा उस पर बात हो सके। दुकान का नाम, पता और फ़ोन नंबर OpenStreetMap नाम के सार्वजनिक नक्शे से भी आ सकते हैं।',
      'आवेदन करने वाले: फ़ॉर्म के जवाब, ताकि तय हो सके कि कौन जुड़ेगा।',
    ]],
    ['आप किस बात पर सहमत होते हैं', [
      'फ़ील्ड पार्टनर काम शुरू करने से पहले लोकेशन ट्रैकिंग पर सहमति देते हैं। यह सिर्फ़ ड्यूटी पर चलती है और 12 घंटे बाद अपने आप बंद हो जाती है।',
      'हम दुकान मालिक को मैसेज या कॉल तभी करते हैं जब उन्होंने सहमति दी हो, और हर मैसेज को पहले एक व्यक्ति मंज़ूरी देता है। कोई भी कभी भी मना कर सकता है।',
      'आप अपनी सहमति उतनी ही आसानी से वापस ले सकते हैं जितनी आसानी से दी थी। उससे पहले जो काम हुआ, वह मान्य रहता है।',
    ]],
    ['और कौन देखता है', [
      'नक्शा सेवा (OpenStreetMap, या चालू होने पर Google Maps) को वह इलाका पता चलता है जो आप देख रहे हैं, आपका नाम नहीं। WhatsApp को वे मैसेज मिलते हैं जिन्हें हम मंज़ूरी देते हैं। अगर ऐप साझा सर्वर पर चलता है, तो होस्टिंग कंपनी हमारे लिए डेटा रखती है। इनमें से कुछ कंपनियाँ भारत के बाहर भी डेटा रख सकती हैं। हम निजी जानकारी नहीं बेचते।',
      phone ? 'ऐप के इस रूप में रिकॉर्ड सिर्फ़ इसी फ़ोन पर रहते हैं।' : null,
    ]],
    ['हम कितने समय तक रखते हैं', [
      `लोकेशन: ${r.location_days} दिन। जिन दुकान मालिकों ने नहीं खरीदा: ${r.lead_months} महीने। आवेदन: ${r.application_months} महीने। ग्राहक और भुगतान के रिकॉर्ड: ${r.records_years} साल, हिसाब और टैक्स के लिए। सहमति और अनुरोधों का रिकॉर्ड: ${r.audit_years} साल। इसके बाद ऐप निजी जानकारी अपने आप हटा देता है।`,
      'जिस नंबर ने संपर्क के लिए मना किया है, वह मनाही की सूची में रहता है, ताकि हम दोबारा संपर्क न करें।',
    ]],
    ['आपके अधिकार', [
      'आप अपनी जानकारी की कॉपी माँग सकते हैं, उसे ठीक, पूरा या मिटाने को कह सकते हैं, सहमति वापस ले सकते हैं, और किसी को नामित कर सकते हैं जो आपकी मृत्यु या असमर्थता में ये अधिकार इस्तेमाल करे।',
      `${b.contact_name} से संपर्क करें। हम शिकायत का जवाब एक महीने में, और हर अनुरोध का जवाब ज़्यादा से ज़्यादा 90 दिन में देते हैं। संतुष्ट न हों तो आप भारत के डेटा संरक्षण बोर्ड से शिकायत कर सकते हैं, जब वह ऐसी शिकायतें लेना शुरू करे।`,
      'मिटाने के अनुरोध के बाद भी हमें कुछ रिकॉर्ड, जैसे भुगतान और टैक्स के, रखने पड़ सकते हैं।',
    ]],
    ['सुरक्षा और उम्र', [
      'पिन कोड में बदलकर रखे जाते हैं, गलत पिन की कोशिशें सीमित हैं, और जानकारी सिर्फ़ ज़रूरी लोग देख सकते हैं। अगर डेटा लीक का असर आप पर पड़े, तो हम बताएँगे कि क्या हुआ और आप क्या कर सकते हैं।',
      'यह ऐप सिर्फ़ 18 साल या उससे ज़्यादा उम्र के लोगों के लिए है।',
    ]],
  ],
};
const CONSENT_TEXT = {
  en: { title: 'Before you go on duty', lead: 'Your location is used only for your work.',
    points: ['On duty, your location is recorded to show your route and work out petrol and time pay.', 'When you save a visit, your location is checked once, to confirm you were at the shop.',
      'Tracking stops when you go off duty, or by itself after 12 hours. Location is deleted after 30 days.', 'You can take back this agreement in the Me tab at any time. You cannot do paid visits without it.'],
    who: (b) => `${b.company} is responsible. Contact ${b.contact_name}: ${contactOf(b)}.`,
    tick: 'I am 18 or older, I have read the privacy notice, and I agree to location tracking as described.', yes: 'Agree and continue', read: 'Read the privacy notice', out: 'Log out' },
  hi: { title: 'ड्यूटी शुरू करने से पहले', lead: 'आपकी लोकेशन सिर्फ़ आपके काम के लिए इस्तेमाल होती है।',
    points: ['ड्यूटी पर आपकी लोकेशन रिकॉर्ड होती है, ताकि रास्ता दिखे और पेट्रोल व समय का पैसा निकले।', 'विज़िट सेव करते समय लोकेशन एक बार जाँची जाती है, ताकि पक्का हो कि आप दुकान पर थे।',
      'ड्यूटी बंद करते ही, या 12 घंटे बाद अपने आप, ट्रैकिंग रुक जाती है। लोकेशन 30 दिन बाद मिटा दी जाती है।', 'आप Me टैब में जाकर कभी भी सहमति वापस ले सकते हैं। इसके बिना पैसे वाली विज़िट नहीं हो सकती।'],
    who: (b) => `ज़िम्मेदार: ${b.company}. संपर्क: ${b.contact_name}, ${contactOf(b)}.`,
    tick: 'मेरी उम्र 18 साल या ज़्यादा है, मैंने गोपनीयता सूचना पढ़ी है, और मैं बताई गई लोकेशन ट्रैकिंग पर सहमत हूँ।', yes: 'सहमत हूँ, आगे बढ़ें', read: 'गोपनीयता सूचना पढ़ें', out: 'लॉग आउट' },
};
const noticeLang = () => (localStorage.getItem('noticeLang') === 'hi' ? 'hi' : 'en');
function langSwitch() {
  const other = noticeLang() === 'hi' ? 'en' : 'hi';
  return h('button', { class: 'textlink', type: 'button', lang: other, onclick: () => { localStorage.setItem('noticeLang', other); render(); } }, other === 'hi' ? 'हिंदी में पढ़ें' : 'Read in English');
}

async function renderPrivacy() {
  const n = await api('/api/public/notice'); const role = state.user && state.user.role; const lang = noticeLang();
  put(pageHead(lang === 'hi' ? 'गोपनीयता और आपकी जानकारी' : 'Privacy and your data', null, '#/' + (role === 'agent' ? (state.user.tracking_consent_at ? 'me' : '') : role ? 'more' : '')),
    h('div', { class: 'body' }, langSwitch(),
      role === 'owner' ? businessForm(n.business) : null,
      n.business ? h('div', { lang }, NOTICE[lang](n.business, n.retention).map(([title, paras]) => h('section', { class: 'notice' }, h('h2', { text: title }), paras.filter(Boolean).map((p) => h('p', { text: p })))))
        : h('div', { class: 'note warn' }, h('b', { text: 'The privacy notice is not ready yet' }), h('p', { text: role === 'owner' ? 'Fill in your business details above. Until then nobody can apply or go on duty.' : 'The owner of this app has to fill in the business details first.' })),
      h('p', { class: 'small', text: `Version ${n.version}` }),
      role ? null : stopForm(),
      role === 'agent' ? [copyTools('/api/privacy/my-data'), phone ? null : closeAccount()] : null,
      role === 'owner' ? ownerPrivacyTools() : null));
}
// The owner's name and contact, shown to everyone in the notice.
function businessForm(b) {
  const v = b || {};
  return h('form', { class: 'stack notice', onsubmit: guard(async (e) => {
    await api('/api/privacy/business', { method: 'PUT', body: formData(e.target) }); toast('Saved. Everyone can see these details in the notice.'); render();
  }) }, h('h2', { text: 'Your business details' }), h('p', { text: 'Shown to everyone in the privacy notice. Use a number and email you are happy to make public.' }),
  field('Business name', h('input', { name: 'company', value: v.company || '', required: true, maxlength: 120 })),
  field('Who answers privacy requests?', h('input', { name: 'contact_name', value: v.contact_name || '', required: true, maxlength: 80 })),
  field('Mobile number', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', value: v.phone || '' })),
  field('Email', h('input', { name: 'email', type: 'email', value: v.email || '' })),
  field('Business address (optional)', h('input', { name: 'address', value: v.address || '', maxlength: 300 })),
  h('button', { class: 'btn', type: 'submit' }, 'Save business details'));
}
// For shop owners: no account needed.
function stopForm() {
  return h('form', { class: 'stack notice', onsubmit: guard(async (e) => {
    await post('/api/public/stop', formData(e.target)); e.target.reset(); toast('Done. We will not contact that number.');
  }) }, h('h2', { text: 'Stop messages and calls' }), field('Your mobile number', h('input', { name: 'phone', type: 'tel', inputmode: 'numeric', required: true })),
  h('button', { class: 'btn', type: 'submit' }, 'Do not contact me'));
}
function closeAccount() {
  return h('section', { class: 'notice' }, h('h2', { text: 'Close my account' }), h('p', { text: 'Deletes your location history and logs you out for good. Your name, visits and pay stay in the accounts for the time shown above. Unpaid money is still owed to you.' }),
    h('button', { class: 'btn danger', type: 'button', onclick: guard(async () => {
      if (!await ask({ title: 'Close your account?', text: 'This cannot be undone.', actions: [['yes', 'Close my account']] })) return;
      if (tracker.onDuty) throw new Error('Go off duty first');
      await post('/api/privacy/close-account', { confirm: true }); state.user = null; state.catalog = null; location.hash = ''; render(); toast('Your account is closed.');
    }) }, 'Close my account'));
}

// Agents must agree before they can use the app. Shown in place of the app until they do.
async function renderConsent() {
  const { business } = await api('/api/public/notice'); const lang = noticeLang(); const c = CONSENT_TEXT[lang];
  const out = h('button', { class: 'textlink', type: 'button', onclick: guard(logOut) }, c.out);
  if (!business) {
    put(h('section', { class: 'welcome consent' }, street(), h('h1', { text: 'Almost ready' }), h('p', { class: 'lead', text: 'The owner has to fill in the business details before you can start. Ask them to open More, then Privacy and data.' }), out));
    return;
  }
  const box = h('input', { type: 'checkbox', name: 'agree', required: true });
  put(h('section', { class: 'welcome consent', lang }, street(), langSwitch(),
    h('h1', { text: c.title }), h('p', { class: 'lead', text: c.lead }),
    h('ul', { class: 'facts' }, c.points.map((p) => h('li', { text: p }))), h('p', { class: 'small', text: c.who(business) }),
    h('form', { onsubmit: guard(async () => {
      if (!box.checked) throw new Error('Tick the box to agree, or log out');
      const { user } = await post('/api/consent', { tracking: true });
      state.user = user; render();
    }) },
    h('label', { class: 'check' }, box, h('span', { text: c.tick })),
    h('button', { class: 'primary wide', type: 'submit' }, c.yes),
    h('a', { class: 'textlink', href: '#/privacy' }, c.read), out)));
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
