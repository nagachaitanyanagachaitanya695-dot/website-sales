'use strict';
/* global icon, h, fx */
// The app's own artwork: a small Indian shopfront whose signboard is BLANK until the owner says yes,
// and a sample website that carries the shop's real name, for the agent to show at the counter.

const KINDS = [
  { re: /restaurant|cafe|food|sweet|bakery|ice|tiffin|hotel food|dhaba/i, color: '#d92b3a', icon: 'food', line: 'Fresh food, made every day', items: ['Our menu', 'Order for home', 'Party orders'] },
  { re: /salon|beauty|parlou?r|hair|spa/i, color: '#b0208a', icon: 'scissors', line: 'Look good, feel good', items: ['Haircut', 'Facial', 'Bridal make-up'] },
  { re: /pharm|medical|clinic|dent|doctor|health|optic/i, color: '#0c8f5b', icon: 'pill', line: 'Care you can trust, close to home', items: ['Timings', 'Services', 'Book a visit'] },
  { re: /grocer|kirana|general|dairy|supermarket|provision|vegetable/i, color: '#c26a00', icon: 'basket', line: 'Everything for your home', items: ['Daily needs', 'Home delivery', 'Monthly list'] },
  { re: /cloth|tailor|boutique|fashion|saree|shoe|textile/i, color: '#6a35d4', icon: 'shirt', line: 'New styles for every occasion', items: ['New arrivals', 'Stitching', 'Wedding wear'] },
  { re: /electronic|mobile|computer|photo/i, color: '#1b3fd6', icon: 'plug', line: 'Sales, service and repair', items: ['Products', 'Repair', 'Accessories'] },
  { re: /garage|repair|motor|bike|car|hardware|workshop|furniture|electrical/i, color: '#33507a', icon: 'wrench', line: 'Good work, done on time', items: ['Services', 'Price list', 'Book a slot'] },
  { re: /jewel|gold/i, color: '#8c6a00', icon: 'gem', line: 'Made for your special days', items: ['Collections', 'Custom work', 'Exchange'] },
  { re: /hotel|guest|lodge/i, color: '#0b7a99', icon: 'bed', line: 'A comfortable stay', items: ['Rooms', 'Tariff', 'Book a room'] },
  { re: /class|school|stationery|book|tuition/i, color: '#0b7a99', icon: 'book', line: 'Learn something new', items: ['Courses', 'Timings', 'Join now'] },
  { re: /gym|fitness|dance|yoga/i, color: '#d92b3a', icon: 'dumbbell', line: 'Get stronger every week', items: ['Plans', 'Trainers', 'Free trial'] },
];
const OTHER = { color: '#0b7a99', icon: 'store', line: 'Your neighbourhood shop', items: ['Products', 'Offers', 'Visit us'] };
function kindOf(category) { return KINDS.find((k) => k.re.test(category || '')) || OTHER; }

const NS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}

// painted: the signboard shows the shop's name. Otherwise it is an empty board: no website yet.
function shopfront({ name = '', category = '', painted = false, big = false } = {}) {
  const k = kindOf(category); const W = 120;
  const s = svg('svg', { viewBox: `0 0 ${W} 100`, class: 'front' + (big ? ' big' : ''), 'aria-hidden': 'true' });
  s.append(svg('rect', { x: 10, y: 30, width: 100, height: 66, fill: '#f7f9ff' }));
  // shutter half up, counter below
  s.append(svg('rect', { x: 18, y: 50, width: 52, height: 46, fill: '#101b4d' }));
  const shutter = svg('g', { class: 'shutter' });
  for (let i = 0; i < 4; i++) shutter.append(svg('rect', { x: 18, y: 50 + i * 4, width: 52, height: 3, fill: '#aab6dd' }));
  s.append(shutter);
  const ic = icon(k.icon); ic.setAttribute('x', 35); ic.setAttribute('y', 71); ic.setAttribute('width', 18); ic.setAttribute('height', 18); ic.setAttribute('stroke', '#ffc420');
  s.append(ic);
  s.append(svg('rect', { x: 76, y: 56, width: 27, height: 24, rx: 2, fill: '#cfd9fb' }), svg('path', { d: 'M76 68h27M89.500 56v24', stroke: '#f7f9ff', 'stroke-width': 2 }));
  // awning
  for (let i = 0; i < 8; i++) {
    const x = 4 + i * 14;
    s.append(svg('path', { d: `M${x} 34h14v13a7 7 0 0 1-14 0z`, fill: i % 2 ? '#ffffff' : k.color, stroke: k.color, 'stroke-width': 0.6 }));
  }
  // signboard
  const label = name.length > 26 ? name.slice(0, 25).trim() + '…' : name;
  s.append(svg('rect', { class: 'board', x: 6, y: 6, width: 108, height: 27, rx: 3, fill: painted ? k.color : '#ffffff', stroke: painted ? '#ffc420' : '#8d9ac8', 'stroke-width': painted ? 2.4 : 1.6, ...(painted ? {} : { 'stroke-dasharray': '5 4' }) }));
  if (painted) {
    const text = svg('text', { x: 60, y: 24.5, 'text-anchor': 'middle', fill: '#fff', 'font-family': 'Baloo 2, sans-serif', 'font-weight': 700, 'font-size': Math.min(16, 188 / Math.max(label.length, 1)) });
    text.textContent = label; s.append(text);
  }
  return s;
}

function webName(name) { return (name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '').slice(0, 22) || 'yourshop') + '.in'; }

// A sample of the website this shop could have. Only the shop's own name, kind and area are used: nothing is made up about them.
function samplePhone(b) {
  const k = kindOf(b.category); const place = [b.area !== 'Nearby' ? b.area : null, b.city !== 'India' ? b.city : null].filter(Boolean).join(', ');
  const hero = h('div', { class: 'site-hero' }, h('strong', { text: b.name }), h('span', { text: k.line }), h('i', { text: 'Message on WhatsApp' }));
  const site = h('div', { class: 'site' },
    h('div', { class: 'site-bar' }, icon('globe'), h('span', { text: webName(b.name) })),
    h('div', { class: 'site-awning' }), hero,
    h('div', { class: 'site-items' }, k.items.map((x) => h('div', {}, icon(k.icon), h('span', { text: x })))),
    h('div', { class: 'site-foot' }, icon('pin'), h('span', { text: place || 'Find us on the map' })));
  site.style.setProperty('--shop', k.color);
  const phone = h('div', { class: 'phone' }, h('div', { class: 'phone-back' }), h('div', { class: 'phone-side' }), h('div', { class: 'phone-face' }, site));
  const scene = h('div', { class: 'scene' }, phone);
  fx.turntable(scene, phone);
  return scene;
}
