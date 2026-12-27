'use strict';
/* global mapkit, whenMounted, getPosition, render, h, api, toast, guard, inr, state, put, onCleanup, VIEWS, t, icon, phone, pageHead, dist */
// Live tracking (like Ola / Rapido): agent goes On duty → phone sends GPS every ~15 s → owner's map moves live.

function haversine(a, b) {
  const R = 6371000; const r = (d) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// ---------- the agent's phone: send GPS while on duty ----------
// In the Android app (Capacitor) a native foreground service keeps GPS running with the screen off,
// and uploads go through native HTTP (Android slows WebView requests after ~5 min in the background).
// In a normal browser it falls back to watchPosition + Wake Lock.
const nativeApp = (() => {
  const C = window.Capacitor;
  const ok = Boolean(C && C.isNativePlatform && C.isNativePlatform());
  return {
    ok,
    get geo() { return ok ? C.Plugins.BackgroundGeolocation : null; },
    get http() { return ok ? C.Plugins.CapacitorHttp : null; },
  };
})();

const tracker = (() => {
  const QUEUE_KEY = 'pendingPoints';
  let watchId = null; let nativeWatch = null; let timer = null; let wake = null; let last = null; let onDuty = false; let lastFlush = 0; let flushing = false;
  const listeners = new Set();
  let buf = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  const save = () => localStorage.setItem(QUEUE_KEY, JSON.stringify(buf.slice(-1000)));

  function addPoint(pt) {
    state.pos = pt;
    listeners.forEach((fn) => fn(pt));
    // Store a point when the agent moved 15 m+, or once a minute while standing.
    if (!last || haversine(last, pt) >= 15 || pt.at - last.at >= 60000) { buf.push(pt); last = pt; save(); }
    // Timers sleep in the background; a new GPS fix also triggers the upload.
    if (Date.now() - lastFlush >= 15000) flush();
  }
  function onPos(p) {
    addPoint({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy), speed: p.coords.speed, at: p.timestamp || Date.now() });
  }
  function onNativePos(loc, err) {
    if (err) {
      if (err.code === 'NOT_AUTHORIZED') {
        toast('Location permission is off. Allow "location all the time" for this app in Settings.');
        nativeApp.geo.openSettings().catch(() => {});
      }
      return;
    }
    if (!loc) return;
    addPoint({ lat: loc.latitude, lng: loc.longitude, accuracy: Math.round(loc.accuracy), speed: loc.speed, at: loc.time || Date.now() });
  }
  async function post(points) {
    if (phone || !nativeApp.ok) return api('/api/location', { method: 'POST', body: { points } });
    const r = await nativeApp.http.request({ url: new URL('/api/location', location.href).href, method: 'POST', headers: { 'Content-Type': 'application/json' }, data: { points } });
    if (r.status >= 400) { const e = new Error((r.data && r.data.error) || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return r.data;
  }
  async function flush() {
    if (flushing || !buf.length || (!phone && !navigator.onLine)) return;
    flushing = true; lastFlush = Date.now();
    const batch = buf.slice(0, 100);
    try {
      await post(batch);
      buf = buf.slice(batch.length); save();
    } catch (e) { if (e.status === 409 || e.status === 403) { buf = []; save(); stopLocal(); } } // not on duty, or no agreement to be tracked
    finally { flushing = false; }
  }
  async function keepAwake() {
    if (nativeApp.ok) return; // the native service keeps running; no need to hold the screen on
    try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch { /* optional */ }
  }
  document.addEventListener('visibilitychange', () => { if (onDuty && document.visibilityState === 'visible') { keepAwake(); flush(); } });
  window.addEventListener('online', flush);

  async function startLocal() {
    onDuty = true;
    if (nativeApp.ok) {
      if (nativeWatch === null) {
        nativeWatch = 'pending';
        try {
          nativeWatch = await nativeApp.geo.addWatcher({
            backgroundTitle: 'On duty — sharing location',
            backgroundMessage: 'Your route is recorded so your petrol and time get paid. Go off duty to stop.',
            requestPermissions: true, stale: false, distanceFilter: 15,
          }, onNativePos);
        } catch (e) { nativeWatch = null; throw e; }
      }
    } else if (watchId === null && navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(onPos, () => {}, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    }
    clearInterval(timer); timer = setInterval(flush, 15000);
    keepAwake();
  }
  function stopLocal() {
    onDuty = false;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    if (nativeWatch && nativeWatch !== 'pending') nativeApp.geo.removeWatcher({ id: nativeWatch }).catch(() => {});
    watchId = null; nativeWatch = null; clearInterval(timer); last = null;
    if (wake) { wake.release().catch(() => {}); wake = null; }
  }
  return {
    get onDuty() { return onDuty; },
    native: nativeApp.ok,
    async resume() { try { const d = await api('/api/duty'); if (d.on_duty) await startLocal(); } catch { /* offline */ } },
    async start() {
      const pos = await getPosition();
      if (!pos) throw new Error('Turn on location (GPS) to go on duty');
      await api('/api/duty/start', { method: 'POST', body: pos });
      await startLocal();
    },
    async stop() { await flush(); await api('/api/duty/stop', { method: 'POST', body: {} }); stopLocal(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
})();

// Slide to go on duty (tap works too). When on, it shows today's money and distance.
async function dutyBar() {
  const d = await api('/api/duty'); const on = d.on_duty;
  const knob = h('span', { class: 'knob' }, icon(on ? 'bike' : 'right'));
  const sw = h('button', { type: 'button', class: 'slide' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on), 'aria-label': 'On duty' }, knob,
    h('span', { class: 'slide-text', text: on ? 'On duty' : 'Slide to start work' }));
  const flip = guard(async () => {
    if (on) { await tracker.stop(); toast('Off duty. Your location is no longer recorded.'); } else { await tracker.start(); toast('On duty. Your ride now counts towards your pay.'); }
    render();
  });
  let x0 = null; let moved = 0; let dragged = false;
  const room = () => sw.clientWidth - knob.offsetWidth - 12;
  sw.addEventListener('pointerdown', (e) => { x0 = e.clientX; moved = 0; dragged = false; sw.setPointerCapture(e.pointerId); });
  sw.addEventListener('pointermove', (e) => {
    if (x0 === null) return;
    moved = on ? Math.max(-room(), Math.min(0, e.clientX - x0)) : Math.max(0, Math.min(room(), e.clientX - x0));
    if (Math.abs(e.clientX - x0) > 8) dragged = true;
    knob.style.transition = 'none'; knob.style.transform = `translateX(${moved}px)`;
  });
  const settle = () => { x0 = null; knob.style.transition = ''; knob.style.transform = ''; };
  const run = () => flip({ currentTarget: sw, preventDefault() {} });
  // A finger drag sends no click on phones, a mouse drag does: so drags are handled here and clicks only when nothing was dragged.
  sw.addEventListener('pointerup', () => { if (x0 === null) return; const far = Math.abs(moved) > room() * 0.45; if (dragged && far) { x0 = null; run(); } else settle(); });
  sw.addEventListener('pointercancel', settle);
  sw.addEventListener('click', () => { if (dragged) { dragged = false; return; } run(); });
  if (!on) return h('div', { class: 'duty' }, sw);
  const kmEl = h('b', { text: `${Number(d.session_km).toFixed(1)} km` });
  const timer = setInterval(async () => { try { const n = await api('/api/duty'); if (n.on_duty) kmEl.textContent = `${Number(n.session_km).toFixed(1)} km`; } catch { /* offline */ } }, 20000);
  onCleanup(() => clearInterval(timer));
  return h('div', { class: 'duty on' }, sw, h('div', { class: 'duty-nums' },
    h('div', {}, h('b', { text: inr(d.today.earned) }), h('span', { text: 'earned today' })), h('div', {}, kmEl, h('span', { text: 'this ride' })), h('div', {}, h('b', { text: String(d.today.visits) }), h('span', { text: d.today.visits === 1 ? 'visit' : 'visits' }))),
  tracker.native ? null : h('p', { class: 'hint', text: 'Keep this page open while you ride. The Android app also works with the screen off.' }));
}

// ---------- maps (Google Maps when configured — see mapkit.js) ----------
async function newMap(el, center, zoom) {
  const m = await mapkit.create(el, center, zoom);
  onCleanup(() => m.remove());
  return m;
}
function directionsLink(to) {
  return `https://www.google.com/maps/dir/?api=1&travelmode=two-wheeler&destination=${encodeURIComponent(`${to.lat},${to.lng}`)}`;
}

// Agent's own map: me and the shops, with the way to the nearest one.
function agentMap(el, shops, me) { whenMounted(el, () => drawAgentMap(el, shops, me).catch((e) => console.warn(e))); }
let agentMapNow = null;
async function drawAgentMap(el, shops, me) {
  const located = shops.filter((s) => s.lat != null);
  if (agentMapNow) { agentMapNow(); agentMapNow = null; }
  if (!me && !located.length) return;
  const canvas = h('div', { class: 'map-canvas' }); el.replaceChildren(canvas);
  const map = await mapkit.create(canvas, me ? [me.lat, me.lng] : [located[0].lat, located[0].lng], 16);
  let unsub = () => {}; let gone = false;
  const close = () => { if (gone) return; gone = true; unsub(); map.remove(); };
  agentMapNow = close; onCleanup(() => { close(); if (agentMapNow === close) agentMapNow = null; });
  for (const s of located) map.addShop(s, { onClick: () => { location.hash = '#/shop/' + s.id; } });
  if (!me) { map.fit(located.map((s) => [s.lat, s.lng]), 16); return; }
  const meMarker = map.addPerson([me.lat, me.lng], 'You', 'me'); const target = located[0]; // nearest first
  let from0 = null; let at0 = 0;
  async function drawRoute(from) {
    // Ask for a new route only after moving 300 m or a minute: keeps Google costs low.
    if (!target || (from0 && (haversine(from0, from) < 300 && Date.now() - at0 < 60000))) return;
    from0 = from; at0 = Date.now();
    try { await map.route([from.lat, from.lng], [target.lat, target.lng]); } catch (e) { console.warn('route', e); }
  }
  drawRoute(me);
  unsub = tracker.subscribe((p) => { meMarker.setPosition([p.lat, p.lng]); drawRoute(p); });
  map.fit([[me.lat, me.lng], ...located.slice(0, 8).map((s) => [s.lat, s.lng])], 17);
}

// ---------- owner: live map (part of the Today page) ----------
function livePanel(data) {
  const mapEl = h('div', { class: 'livemap' }); const panel = h('div', { class: 'agents' }); const feed = h('ul', { class: 'feed' });
  const trafficBtn = mapkit.isGoogle() ? h('button', { type: 'button', class: 'chip traffic', 'aria-pressed': 'false' }, 'Traffic') : null;
  whenMounted(mapEl, () => startLiveMap(mapEl, panel, feed, data, trafficBtn).catch((e) => toast(e.message, true)));
  return { mapEl: h('div', { class: 'livewrap' }, mapEl, trafficBtn), panel, feed };
}
async function startLiveMap(mapEl, panel, feed, data, trafficBtn) {
  const map = await newMap(mapEl);
  if (trafficBtn) trafficBtn.addEventListener('click', () => {
    const on = trafficBtn.getAttribute('aria-pressed') !== 'true';
    trafficBtn.setAttribute('aria-pressed', String(on)); map.setTraffic(on);
  });
  const shopLayer = new Map();
  for (const s of data.shops) shopLayer.set(s.id, map.addShop(s, { title: s.name }));
  const agents = new Map(); // agent_id → { marker, trail, info }
  const bounds = [];

  function upsertAgent(a) {
    let e = agents.get(a.agent_id);
    if (!e) {
      const pos = a.last ? [a.last.lat, a.last.lng] : null;
      if (!pos) { agents.set(a.agent_id, { info: a }); return; }
      const trail = map.addLine(a.trail?.length ? a.trail : [pos], { color: '#1b3fd6', weight: 5 });
      const marker = map.addPerson(pos, a.name.split(' ')[0]);
      e = { marker, trail, info: a }; agents.set(a.agent_id, e); bounds.push(pos);
    }
    e.info = { ...e.info, ...a };
  }
  function drawPanel() {
    const list = [...agents.values()].map((e) => e.info);
    panel.replaceChildren(h('h2', { text: list.length ? `${list.length} on duty now` : 'Nobody is on duty' }),
      ...list.map((a) => h('button', { type: 'button', class: 'agent', onclick: () => {
        const e = agents.get(a.agent_id); if (e?.marker) { map.flyTo(e.marker.getPosition(), 16); mapEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      } }, h('span', { class: 'live' }), h('span', { class: 'grow' }, h('b', { text: a.name }),
        h('small', { text: a.last ? `Seen ${ago(a.last.at)}` : 'Waiting for GPS' })), h('span', { class: 'right' }, h('b', { text: inr(a.earned || 0) }), h('small', { text: `${a.km ?? 0} km, ${a.visits ?? 0} visits` })))));
  }
  function log(text) {
    feed.prepend(h('li', {}, h('time', {}, new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })), text));
    while (feed.children.length > 30) feed.lastChild.remove();
  }
  data.agents.forEach(upsertAgent); drawPanel();
  const shopPts = data.shops.map((s) => [s.lat, s.lng]);
  map.fit([...bounds, ...shopPts].slice(0, 500), 15);

  // Live updates over Server-Sent Events.
  const es = phone ? phone.stream('/api/live/stream') : new EventSource('/api/live/stream');
  onCleanup(() => es.close());
  es.addEventListener('location', (ev) => {
    const p = JSON.parse(ev.data); const e = agents.get(p.agent_id);
    if (e?.marker) {
      const prev = e.info.last;
      if (prev) { // keep the km counter live, using the same glitch filter as the server
        const d = haversine(prev, p); const hours = Math.max((p.at - prev.at) / 3600000, 1 / 3600);
        if (d >= 10 && d / 1000 / hours <= 120) e.info.km = Math.round(((e.info.km || 0) + d / 1000) * 10) / 10;
      }
      e.marker.setPosition([p.lat, p.lng]); e.trail.addPoint([p.lat, p.lng]); e.info.last = p;
    } else {
      if (e) agents.delete(p.agent_id); // was waiting for its first GPS fix
      upsertAgent({ ...(e?.info || {}), agent_id: p.agent_id, name: p.name, last: p, trail: [[p.lat, p.lng]] });
    }
    drawPanel();
  });
  es.addEventListener('duty', (ev) => {
    const d = JSON.parse(ev.data);
    log(`${d.name} went ${d.on ? 'on' : 'off'} duty`);
    if (!d.on) { const e = agents.get(d.agent_id); if (e?.marker) { e.marker.remove(); e.trail.remove(); } agents.delete(d.agent_id); }
    drawPanel();
  });
  es.addEventListener('booking', (ev) => {
    const b = JSON.parse(ev.data);
    const shop = data.shops.find((s) => s.id === b.business_id); const m = shopLayer.get(b.business_id);
    const status = b.outcome === 'interested' ? 'lead' : b.outcome === 'not_interested' ? 'not_interested' : 'visited';
    if (m) { m.setStatus(status); m.flash(); }
    const who = agents.get(b.agent_id)?.info.name || 'An agent';
    log(`${who} visited ${shop ? shop.name : 'a shop'}: ${t(b.outcome).toLowerCase()}`);
    if (b.outcome === 'interested') toast(`${shop ? shop.name : 'A shop'} said yes`);
  });
  const tick = setInterval(drawPanel, 30000); onCleanup(() => clearInterval(tick));
}
function ago(ms) { const s = Math.round((Date.now() - ms) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; }

