'use strict';
/* global L, google, state, fx */
// One small map interface, two engines:
//  • Google Maps (when the server has GOOGLE_MAPS_API_KEY): real Google map, live traffic, road routes with ETA — like Ola/Rapido.
//  • Leaflet + OpenStreetMap: free fallback when no Google key is set.
const mapkit = (() => {
  const cfg = () => state.catalog?.map || {};
  const isGoogle = () => cfg().provider === 'google' && cfg().key;

  // ---------- Google loader (once per page) ----------
  let gLoading = null;
  function loadGoogle() {
    if (window.google?.maps?.Map) return Promise.resolve();
    if (gLoading) return gLoading;
    gLoading = new Promise((resolve, reject) => {
      window.__gmapsReady = () => resolve();
      const s = document.createElement('script');
      const q = new URLSearchParams({ key: cfg().key, v: 'weekly', libraries: 'marker', loading: 'async', callback: '__gmapsReady', region: 'IN', language: 'en' });
      s.src = 'https://maps.googleapis.com/maps/api/js?' + q;
      s.async = true;
      s.onerror = () => { gLoading = null; reject(new Error('Google Maps could not load')); };
      document.head.append(s);
    });
    return gLoading;
  }
  window.gm_authFailure = () => { // Google calls this when the key is wrong or not allowed for this site
    const t = document.getElementById('toast');
    if (t) { t.textContent = 'Google Maps key problem — check the key and its website restrictions.'; t.className = 'show error'; }
  };

  // ---------- shared pieces ----------
  function personEl(label, cls = '') {
    const wrap = document.createElement('div'); wrap.className = 'person ' + cls;
    const pulse = document.createElement('span'); pulse.className = 'pulse';
    const dot = document.createElement('span'); dot.className = 'dot';
    const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = label;
    wrap.append(pulse, dot, tag);
    return wrap;
  }
  function shopEl(status) { const el = document.createElement('div'); el.className = 'shop-pin s-' + (status || 'new'); return el; }
  // Ease a position change over ~1.2 s, like ride-hailing apps.
  function animate(from, to, apply, ms = 1200) {
    if (fx.reduced()) return apply(to);
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms); const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      apply([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- Google engine ----------
  async function googleMap(el, center, zoom) {
    await loadGoogle();
    const { AdvancedMarkerElement } = await google.maps.importLibrary('marker');
    const map = new google.maps.Map(el, {
      center: { lat: center[0], lng: center[1] }, zoom, mapId: cfg().mapId || 'DEMO_MAP_ID',
      disableDefaultUI: true, zoomControl: true, fullscreenControl: true, gestureHandling: 'greedy', clickableIcons: false,
    });
    const ll = (p) => ({ lat: p[0], lng: p[1] });
    const owned = [];
    let traffic = null; let directions = null; let routeRenderer = null;
    const api = {
      engine: 'google',
      addShop(b, { title, onClick } = {}) {
        const content = shopEl(b.status);
        const m = new AdvancedMarkerElement({ map, position: ll([b.lat, b.lng]), content, title: title || b.name });
        if (onClick) m.addListener('click', onClick);
        owned.push(m);
        return {
          setStatus(s) { content.className = 'shop-pin s-' + s; },
          flash() { content.classList.add('flash'); setTimeout(() => content.classList.remove('flash'), 2400); },
          remove() { m.map = null; },
        };
      },
      addPerson(pos, label, cls) {
        const m = new AdvancedMarkerElement({ map, position: ll(pos), content: personEl(label, cls), zIndex: 1000 });
        let cur = pos; owned.push(m);
        return {
          getPosition: () => cur,
          setPosition(to) { const from = cur; cur = to; animate(from, to, (p) => { m.position = ll(p); }); },
          remove() { m.map = null; },
        };
      },
      addLine(points, { color = '#2b6de2', weight = 5, dashed = false, opacity = 0.85 } = {}) {
        const line = new google.maps.Polyline({ map, path: points.map(ll), strokeColor: color, strokeWeight: weight,
          strokeOpacity: dashed ? 0 : opacity,
          icons: dashed ? [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, scale: 3 }, offset: '0', repeat: '14px' }] : undefined });
        owned.push(line);
        return {
          setPoints(pts) { line.setPath(pts.map(ll)); },
          addPoint(p) { line.getPath().push(new google.maps.LatLng(p[0], p[1])); },
          remove() { line.setMap(null); },
        };
      },
      fit(points, maxZoom = 16) {
        if (!points.length) return;
        if (points.length === 1) { map.setCenter(ll(points[0])); map.setZoom(maxZoom); return; }
        const b = new google.maps.LatLngBounds(); points.forEach((p) => b.extend(ll(p)));
        map.fitBounds(b, 40);
        google.maps.event.addListenerOnce(map, 'idle', () => { if (map.getZoom() > maxZoom) map.setZoom(maxZoom); });
      },
      flyTo(p, z = 16) { map.panTo(ll(p)); map.setZoom(z); },
      setTraffic(on) { if (!traffic) traffic = new google.maps.TrafficLayer(); traffic.setMap(on ? map : null); },
      // Road route on two wheels (falls back to driving) with ETA, drawn like a ride app.
      async route(from, to) {
        directions = directions || new google.maps.DirectionsService();
        routeRenderer = routeRenderer || new google.maps.DirectionsRenderer({ map, suppressMarkers: true, preserveViewport: true,
          polylineOptions: { strokeColor: '#1a73e8', strokeWeight: 6, strokeOpacity: 0.9 } });
        const ask = (travelMode) => directions.route({ origin: ll(from), destination: ll(to), travelMode, region: 'IN' });
        let res;
        try { res = await ask('TWO_WHEELER'); } catch { res = await ask(google.maps.TravelMode.DRIVING); }
        routeRenderer.setDirections(res);
        const leg = res.routes[0].legs[0];
        return { km: leg.distance.value / 1000, minutes: Math.round(leg.duration.value / 60), road: true };
      },
      remove() { owned.forEach((o) => { if ('map' in o) o.map = null; else o.setMap?.(null); }); routeRenderer?.setMap(null); traffic?.setMap(null); },
    };
    return api;
  }

  // ---------- Leaflet engine (fallback) ----------
  function leafletMap(el, center, zoom) {
    const map = L.map(el, { zoomControl: true }).setView(center, zoom);
    L.tileLayer(cfg().tiles || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: cfg().attribution || '' }).addTo(map);
    setTimeout(() => map.invalidateSize(), 50);
    const colors = { new: '#e2552b', visited: '#b7791f', lead: '#1f8a4c', not_interested: '#9a9a9a' };
    let routeLine = null;
    return {
      engine: 'leaflet',
      addShop(b, { title, onClick } = {}) {
        const m = L.circleMarker([b.lat, b.lng], { radius: 7, weight: 2, color: '#fff', fillColor: colors[b.status] || '#555', fillOpacity: 1 })
          .addTo(map).bindTooltip(title || b.name);
        if (onClick) m.on('click', onClick);
        return {
          setStatus(s) { m.setStyle({ fillColor: colors[s] }); },
          flash() { const e = m.getElement(); e?.classList.add('flash'); setTimeout(() => e?.classList.remove('flash'), 2400); },
          remove() { m.remove(); },
        };
      },
      addPerson(pos, label, cls) {
        const icon = L.divIcon({ html: personEl(label, cls), className: 'person-icon', iconSize: [18, 18], iconAnchor: [9, 9] });
        const m = L.marker(pos, { icon, zIndexOffset: 1000 }).addTo(map); let cur = pos;
        return {
          getPosition: () => cur,
          setPosition(to) { const from = cur; cur = to; animate(from, to, (p) => m.setLatLng(p)); },
          remove() { m.remove(); },
        };
      },
      addLine(points, { color = '#2b6de2', weight = 4, dashed = false, opacity = 0.75 } = {}) {
        const line = L.polyline(points, { color, weight, opacity, dashArray: dashed ? '6 8' : null, className: dashed ? 'route-dash' : 'trail' }).addTo(map);
        return { setPoints: (p) => line.setLatLngs(p), addPoint: (p) => line.addLatLng(p), remove: () => line.remove() };
      },
      fit(points, maxZoom = 16) { if (points.length) map.fitBounds(points, { padding: [30, 30], maxZoom }); },
      flyTo(p, z = 16) { map.flyTo(p, z, { duration: 1.2 }); },
      setTraffic() { /* only with Google Maps */ },
      async route(from, to) { // no road routing without Google: straight line
        if (routeLine) routeLine.remove();
        routeLine = L.polyline([from, to], { color: '#e2552b', weight: 3, dashArray: '6 8', className: 'route-dash' }).addTo(map);
        return { km: map.distance(from, to) / 1000, minutes: null, road: false };
      },
      remove() { map.remove(); },
    };
  }

  async function create(el, center = [20.59, 78.96], zoom = 5) {
    if (isGoogle()) {
      try { return await googleMap(el, center, zoom); } catch (e) { console.warn(e); /* fall through to free map */ }
    }
    if (typeof L === 'undefined') throw new Error('Map library missing');
    return leafletMap(el, center, zoom);
  }

  return { create, isGoogle };
})();
