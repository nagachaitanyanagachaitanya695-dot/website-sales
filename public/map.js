'use strict';
/* global L, h, api, toast, guard, inr, state, put, onCleanup, VIEWS, fx, t, km */
// Live tracking (like Ola / Rapido): agent goes On duty → phone sends GPS every ~15 s → owner's map moves live.

function haversine(a, b) {
  const R = 6371000; const r = (d) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// ---------- the agent's phone: send GPS while on duty ----------
const tracker = (() => {
  const QUEUE_KEY = 'pendingPoints';
  let watchId = null; let timer = null; let wake = null; let last = null; let onDuty = false;
  const listeners = new Set();
  let buf = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  const save = () => localStorage.setItem(QUEUE_KEY, JSON.stringify(buf.slice(-1000)));

  function onPos(p) {
    const pt = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy), speed: p.coords.speed, at: p.timestamp || Date.now() };
    state.pos = pt;
    listeners.forEach((fn) => fn(pt));
    // Store a point when the agent moved 15 m+, or once a minute while standing.
    if (!last || haversine(last, pt) >= 15 || pt.at - last.at >= 60000) { buf.push(pt); last = pt; save(); }
  }
  async function flush() {
    if (!buf.length || !navigator.onLine) return;
    const batch = buf.slice(0, 100);
    try {
      await api('/api/location', { method: 'POST', body: { points: batch } });
      buf = buf.slice(batch.length); save();
    } catch (e) { if (e.status === 409) { buf = []; save(); stopLocal(); } } // server says not on duty
  }
  async function keepAwake() {
    try { if ('wakeLock' in navigator && document.visibilityState === 'visible') wake = await navigator.wakeLock.request('screen'); } catch { /* optional */ }
  }
  document.addEventListener('visibilitychange', () => { if (onDuty && document.visibilityState === 'visible') { keepAwake(); flush(); } });
  window.addEventListener('online', flush);

  function startLocal() {
    onDuty = true;
    if (watchId === null && navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(onPos, () => {}, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    }
    clearInterval(timer); timer = setInterval(flush, 15000);
    keepAwake();
  }
  function stopLocal() {
    onDuty = false;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null; clearInterval(timer); last = null;
    if (wake) { wake.release().catch(() => {}); wake = null; }
  }
  return {
    get onDuty() { return onDuty; },
    async resume() { try { const d = await api('/api/duty'); if (d.on_duty) startLocal(); } catch { /* offline */ } },
    async start() {
      const pos = await getPosition();
      if (!pos) throw new Error('Turn on location (GPS) to go on duty');
      await api('/api/duty/start', { method: 'POST', body: pos });
      startLocal();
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
      ? `📡 Sharing live location with the owner. Petrol is paid at ₹${d.cost_per_km}/km from your GPS trail. Keep this page open — phones pause websites in the background.`
      : 'Go on duty before you ride to your first shop, so your petrol (per km) and time get paid.'));
}

// ---------- map helpers ----------
function baseMap(el, center = [20.59, 78.96], zoom = 5) {
  const map = L.map(el, { zoomControl: true, attributionControl: true }).setView(center, zoom);
  const cfg = state.catalog?.map || {};
  L.tileLayer(cfg.tiles || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: cfg.attribution || '' }).addTo(map);
  onCleanup(() => map.remove());
  setTimeout(() => map.invalidateSize(), 50);
  return map;
}
const STATUS_COLOR = { new: '#e2552b', visited: '#b7791f', lead: '#1f8a4c', not_interested: '#9a9a9a' };
function shopMarker(b) {
  return L.circleMarker([b.lat, b.lng], { radius: 7, weight: 2, color: '#fff', fillColor: STATUS_COLOR[b.status] || '#555', fillOpacity: 1 });
}
function personIcon(label, cls = '') {
  const wrap = document.createElement('div'); wrap.className = 'person ' + cls;
  const dot = document.createElement('span'); dot.className = 'dot';
  const pulse = document.createElement('span'); pulse.className = 'pulse';
  const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = label;
  wrap.append(pulse, dot, tag);
  return L.divIcon({ html: wrap, className: 'person-icon', iconSize: [18, 18], iconAnchor: [9, 9] });
}
// Glide a marker to its new position instead of jumping (like ride apps).
function glide(marker, to, ms = 1200) {
  const from = marker.getLatLng(); const t0 = performance.now();
  if (fx.reduced()) return marker.setLatLng(to);
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms); const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    marker.setLatLng([from.lat + (to[0] - from.lat) * e, from.lng + (to[1] - from.lng) * e]);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Agent's own map: me + shops to visit, nearest one linked with a dashed line.
function agentMap(el, shops) { whenMounted(el, () => drawAgentMap(el, shops)); }
function drawAgentMap(el, shops) {
  if (typeof L === 'undefined') return;
  if (el._map) { el._map.remove(); el._map = null; }
  const me = state.pos;
  const located = shops.filter((s) => s.lat != null);
  if (!me && !located.length) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const map = baseMap(el, me ? [me.lat, me.lng] : [located[0].lat, located[0].lng], 15);
  el._map = map;
  const pts = [];
  for (const s of located) {
    shopMarker(s).addTo(map).bindTooltip(s.name).on('click', () => document.getElementById('shop-' + s.id)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    pts.push([s.lat, s.lng]);
  }
  if (me) {
    const meMarker = L.marker([me.lat, me.lng], { icon: personIcon('You', 'me'), zIndexOffset: 1000 }).addTo(map);
    pts.push([me.lat, me.lng]);
    const nearest = located[0];
    let line = nearest ? L.polyline([[me.lat, me.lng], [nearest.lat, nearest.lng]], { color: '#e2552b', weight: 3, dashArray: '6 8', className: 'route-dash' }).addTo(map) : null;
    const off = tracker.subscribe((p) => { glide(meMarker, [p.lat, p.lng]); if (line && nearest) line.setLatLngs([[p.lat, p.lng], [nearest.lat, nearest.lng]]); });
    onCleanup(off);
  }
  if (pts.length > 1) map.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
}

// ---------- owner: live map ----------
async function renderLive() {
  const data = await api('/api/live');
  const mapEl = h('div', { class: 'map map-live' });
  const panel = h('div', { class: 'live-panel' });
  const feed = h('ul', { class: 'feed small' });
  put(h('div', { class: 'live-head' }, h('h1', {}, 'Live map ', h('span', { class: 'live-badge' }, 'LIVE')),
    h('p', { class: 'small muted' }, 'Agents appear when they go on duty. Orange = to visit · Green = lead · Amber = call back · Grey = not interested.')),
  h('div', { class: 'live-grid' }, mapEl, h('div', {}, panel, h('h3', { class: 'feed-title' }, 'Activity'), feed)));

  whenMounted(mapEl, () => startLiveMap(mapEl, panel, feed, data));
}
function startLiveMap(mapEl, panel, feed, data) {
  const map = baseMap(mapEl);
  const shopLayer = new Map();
  for (const s of data.shops) shopLayer.set(s.id, shopMarker(s).addTo(map).bindTooltip(`${s.name} · ${s.area}`));
  const agents = new Map(); // agent_id → { marker, trail, info }
  const bounds = [];

  function upsertAgent(a) {
    let e = agents.get(a.agent_id);
    if (!e) {
      const pos = a.last ? [a.last.lat, a.last.lng] : null;
      if (!pos) { agents.set(a.agent_id, { info: a }); return; }
      const marker = L.marker(pos, { icon: personIcon(a.name.split(' ')[0]) }).addTo(map);
      const trail = L.polyline(a.trail || [pos], { color: '#2b6de2', weight: 4, opacity: 0.7, className: 'trail' }).addTo(map);
      e = { marker, trail, info: a }; agents.set(a.agent_id, e); bounds.push(pos);
    }
    e.info = { ...e.info, ...a };
  }
  function drawPanel() {
    const list = [...agents.values()].map((e) => e.info);
    panel.replaceChildren(h('h3', {}, `${list.length} on duty`),
      ...(list.length ? list.map((a) => h('button', { type: 'button', class: 'agent-row', onclick: () => {
        const e = agents.get(a.agent_id); if (e?.marker) map.flyTo(e.marker.getLatLng(), 16, { duration: 1.2 });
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
  if (bounds.length) map.fitBounds([...bounds, ...data.shops.map((s) => [s.lat, s.lng])].slice(0, 500), { padding: [30, 30], maxZoom: 15 });
  else if (data.shops.length) map.fitBounds(data.shops.map((s) => [s.lat, s.lng]), { padding: [30, 30], maxZoom: 15 });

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
      glide(e.marker, [p.lat, p.lng]); e.trail.addLatLng([p.lat, p.lng]); e.info.last = p; drawPanel();
    }
    else upsertAgent({ agent_id: p.agent_id, name: p.name, last: p, trail: [[p.lat, p.lng]] }), drawPanel();
  });
  es.addEventListener('duty', async (ev) => {
    const d = JSON.parse(ev.data);
    log(`${d.name} went ${d.on ? 'on' : 'off'} duty`);
    if (!d.on) { const e = agents.get(d.agent_id); if (e?.marker) { e.marker.remove(); e.trail.remove(); } agents.delete(d.agent_id); }
    drawPanel();
  });
  es.addEventListener('booking', (ev) => {
    const b = JSON.parse(ev.data);
    const shop = data.shops.find((s) => s.id === b.business_id); const m = shopLayer.get(b.business_id);
    const status = b.outcome === 'interested' ? 'lead' : b.outcome === 'not_interested' ? 'not_interested' : 'visited';
    if (m) { m.setStyle({ fillColor: STATUS_COLOR[status] }); const el = m.getElement(); el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 2400); }
    const who = agents.get(b.agent_id)?.info.name || 'An agent';
    log(`${who} submitted ${shop ? shop.name : 'a visit'} — ${b.outcome.replace('_', ' ')}`);
    if (b.outcome === 'interested') toast(`🎉 New lead: ${shop ? shop.name : ''}`);
  });
  const tick = setInterval(drawPanel, 30000); onCleanup(() => clearInterval(tick));
}
function ago(ms) { const s = Math.round((Date.now() - ms) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; }

VIEWS.live = renderLive;
