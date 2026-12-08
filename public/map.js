'use strict';
/* global mapkit, whenMounted, getPosition, render, h, api, toast, guard, inr, state, put, onCleanup, VIEWS, fx, t, km */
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
    if (!nativeApp.ok) return api('/api/location', { method: 'POST', body: { points } });
    const r = await nativeApp.http.request({ url: new URL('/api/location', location.href).href, method: 'POST', headers: { 'Content-Type': 'application/json' }, data: { points } });
    if (r.status >= 400) { const e = new Error((r.data && r.data.error) || `HTTP ${r.status}`); e.status = r.status; throw e; }
    return r.data;
  }
  async function flush() {
    if (flushing || !buf.length || !navigator.onLine) return;
    flushing = true; lastFlush = Date.now();
    const batch = buf.slice(0, 100);
    try {
      await post(batch);
      buf = buf.slice(batch.length); save();
    } catch (e) { if (e.status === 409) { buf = []; save(); stopLocal(); } } // server says not on duty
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
            backgroundMessage: 'Your route is shared with the owner so petrol and time get paid. Go off duty to stop.',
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

// Duty switch card at the top of the agent's Nearby screen.
async function dutyCard() {
  const d = await api('/api/duty');
  const on = d.on_duty;
  const sw = h('button', { type: 'button', class: 'duty-switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on),
    onclick: guard(async () => {
      if (tracker.onDuty || on) { await tracker.stop(); toast('Off duty. Location sharing stopped.'); }
      else { await tracker.start(); toast('You are on duty. Your location is shared with the owner until you go off duty.'); }
      render();
    }) }, h('span', { class: 'knob' }), h('span', { class: 'label' }, on ? 'ON DUTY' : 'GO ON DUTY'));
  const kmEl = h('strong', {}, `${Number(on ? d.session_km : d.today.km).toFixed(1)} km`);
  if (on) {
    const timer = setInterval(async () => {
      try { const n = await api('/api/duty'); if (n.on_duty) kmEl.textContent = `${Number(n.session_km).toFixed(1)} km`; } catch { /* offline */ }
    }, 20000);
    onCleanup(() => clearInterval(timer));
  }
  return h('div', { class: 'card duty' + (on ? ' on' : '') },
    h('div', { class: 'duty-top' }, sw,
      h('div', { class: 'duty-stats' },
        h('div', {}, h('strong', { class: 'count' }, inr.format(d.today.earned)), h('span', {}, 'earned today')),
        h('div', {}, kmEl, h('span', {}, on ? 'this shift' : 'travelled today')),
        h('div', {}, h('strong', { class: 'count' }, String(d.today.visits)), h('span', {}, 'visits')))),
    h('p', { class: 'small muted' }, on
      ? `📡 Sharing live location with the owner. Petrol is paid at ₹${d.cost_per_km}/km from your GPS trail. ${tracker.native ? 'It keeps working with the screen off.' : 'Keep this page open — phones pause websites in the background. The Android app keeps tracking with the screen off.'}`
      : 'Go on duty before you ride to your first shop, so your petrol (per km) and time get paid.'));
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

// Agent's own map: me + shops, road route + ETA to the nearest shop (like Ola/Rapido).
function agentMap(el, shops) { whenMounted(el, () => drawAgentMap(el, shops).catch((e) => console.warn(e))); }
async function drawAgentMap(el, shops) {
  const me = state.pos;
  const located = shops.filter((s) => s.lat != null);
  if (!me && !located.length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const canvas = h('div', { class: 'map-canvas' }); const chip = h('div', { class: 'eta-chip hidden' });
  el.replaceChildren(canvas, chip);
  const map = await newMap(canvas, me ? [me.lat, me.lng] : [located[0].lat, located[0].lng], 15);
  const pts = [];
  for (const s of located) {
    map.addShop(s, { onClick: () => document.getElementById('shop-' + s.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) });
    pts.push([s.lat, s.lng]);
  }
  if (me) {
    const meMarker = map.addPerson([me.lat, me.lng], 'You', 'me');
    pts.push([me.lat, me.lng]);
    const target = located[0]; // list is sorted nearest first
    let routedFrom = null; let routedAt = 0;
    async function drawRoute(from) {
      if (!target) return;
      // Re-ask for a route only after moving 300 m or 1 minute — keeps Google costs low.
      if (routedFrom && haversine(routedFrom, from) < 300 && Date.now() - routedAt < 60000) return;
      routedFrom = from; routedAt = Date.now();
      try {
        const r = await map.route([from.lat, from.lng], [target.lat, target.lng]);
        chip.replaceChildren(h('div', {}, r.minutes != null ? h('strong', {}, `🛵 ${r.minutes} min`) : h('strong', {}, '📍 Nearest'),
          r.minutes != null ? ` · ${r.km.toFixed(1)} km` : ` · ${r.km.toFixed(1)} km away`,
          h('div', { class: 'small muted' }, `to ${target.name}`)),
          h('a', { class: 'btn primary', href: directionsLink(target), target: '_blank', rel: 'noopener' }, 'Navigate'));
        chip.classList.remove('hidden');
      } catch (e) { console.warn('route', e); }
    }
    drawRoute(me);
    onCleanup(tracker.subscribe((p) => { meMarker.setPosition([p.lat, p.lng]); drawRoute(p); }));
  }
  if (pts.length > 1) map.fit(pts, 16);
}

// ---------- owner: live map ----------
async function renderLive() {
  const data = await api('/api/live');
  const mapEl = h('div', { class: 'map map-live' });
  const panel = h('div', { class: 'live-panel' });
  const feed = h('ul', { class: 'feed small' });
  const trafficBtn = mapkit.isGoogle() ? h('button', { type: 'button', class: 'mini traffic-btn', 'aria-pressed': 'false' }, '🚦 Traffic') : null;
  put(h('div', { class: 'live-head' }, h('h1', {}, 'Live map ', h('span', { class: 'live-badge' }, 'LIVE'), trafficBtn),
    h('p', { class: 'small muted' }, 'Agents appear when they go on duty. Orange = to visit · Green = lead · Amber = call back · Grey = not interested.')),
  h('div', { class: 'live-grid' }, mapEl, h('div', {}, panel, h('h3', { class: 'feed-title' }, 'Activity'), feed)));
  whenMounted(mapEl, () => startLiveMap(mapEl, panel, feed, data, trafficBtn).catch((e) => toast(e.message, true)));
}
async function startLiveMap(mapEl, panel, feed, data, trafficBtn) {
  const map = await newMap(mapEl);
  if (trafficBtn) trafficBtn.addEventListener('click', () => {
    const on = trafficBtn.getAttribute('aria-pressed') !== 'true';
    trafficBtn.setAttribute('aria-pressed', String(on)); map.setTraffic(on);
  });
  const shopLayer = new Map();
  for (const s of data.shops) shopLayer.set(s.id, map.addShop(s, { title: `${s.name} · ${s.area}` }));
  const agents = new Map(); // agent_id → { marker, trail, info }
  const bounds = [];

  function upsertAgent(a) {
    let e = agents.get(a.agent_id);
    if (!e) {
      const pos = a.last ? [a.last.lat, a.last.lng] : null;
      if (!pos) { agents.set(a.agent_id, { info: a }); return; }
      const trail = map.addLine(a.trail?.length ? a.trail : [pos], { color: '#1a73e8', weight: 5 });
      const marker = map.addPerson(pos, a.name.split(' ')[0]);
      e = { marker, trail, info: a }; agents.set(a.agent_id, e); bounds.push(pos);
    }
    e.info = { ...e.info, ...a };
  }
  function drawPanel() {
    const list = [...agents.values()].map((e) => e.info);
    panel.replaceChildren(h('h3', {}, `${list.length} on duty`),
      ...(list.length ? list.map((a) => h('button', { type: 'button', class: 'agent-row', onclick: () => {
        const e = agents.get(a.agent_id); if (e?.marker) map.flyTo(e.marker.getPosition(), 16);
      } }, h('span', { class: 'live-dot' }), h('div', {}, h('strong', { text: a.name }),
        h('span', { class: 'small muted' }, ` ${a.agent_type || ''} · ${a.km ?? 0} km · ${a.visits ?? 0} visits · ${inr.format(a.earned || 0)}`),
        a.last ? h('div', { class: 'small muted' }, `seen ${ago(a.last.at)}${a.last.accuracy ? ` · ±${a.last.accuracy} m` : ''}`) : h('div', { class: 'small muted' }, 'waiting for GPS…'))))
        : [h('p', { class: 'muted small' }, 'Nobody is on duty right now.')]));
  }
  function log(text) {
    feed.prepend(h('li', { class: 'feed-item' }, h('time', {}, new Date().toLocaleTimeString('en-IN', { timeStyle: 'short' })), ' ', text));
    while (feed.children.length > 30) feed.lastChild.remove();
  }
  data.agents.forEach(upsertAgent); drawPanel();
  const shopPts = data.shops.map((s) => [s.lat, s.lng]);
  map.fit([...bounds, ...shopPts].slice(0, 500), 15);

  // Live updates over Server-Sent Events.
  const es = new EventSource('/api/live/stream');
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
    log(`${who} submitted ${shop ? shop.name : 'a visit'} — ${b.outcome.replace('_', ' ')}`);
    if (b.outcome === 'interested') toast(`🎉 New lead: ${shop ? shop.name : ''}`);
  });
  const tick = setInterval(drawPanel, 30000); onCleanup(() => clearInterval(tick));
}
function ago(ms) { const s = Math.round((Date.now() - ms) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; }

VIEWS.live = renderLive;
