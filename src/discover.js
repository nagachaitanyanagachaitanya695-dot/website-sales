'use strict';
// Finds real shops around the agent that have NO website listed, from OpenStreetMap (free, no key).
// The map can be out of date, so the agent still confirms at the counter ("They already have a website").

const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const FRESH_MS = 24 * 3600000; // look at the same spot at most once a day
const MAX_RADIUS_M = 5000;
const MAX_PER_HOUR = 30;

// [map tag, value pattern, what we call it]. First match wins.
const KINDS = [
  ['amenity', /^(pharmacy)$/, 'Pharmacy'], ['shop', /^(chemist|medical_supply)$/, 'Pharmacy'],
  ['amenity', /^(clinic|doctors|veterinary)$/, 'Clinic'], ['amenity', /^dentist$/, 'Dentist'], ['healthcare', /./, 'Clinic'],
  ['shop', /^optician$/, 'Optician'],
  ['amenity', /^(restaurant|fast_food|food_court)$/, 'Restaurant'], ['amenity', /^cafe$/, 'Cafe'], ['amenity', /^ice_cream$/, 'Ice cream'],
  ['shop', /^(bakery|pastry)$/, 'Bakery'], ['shop', /^confectionery$/, 'Sweets'],
  ['shop', /^(hairdresser|beauty|cosmetics|massage)$/, 'Salon'],
  ['shop', /^(supermarket|convenience|general|grocery|greengrocer|dairy|butcher|variety_store|kiosk)$/, 'Grocery'],
  ['shop', /^(clothes|tailor|fabric|boutique|shoes|bag|fashion_accessories)$/, 'Clothes'], ['craft', /^(tailor|dressmaker)$/, 'Tailor'],
  ['shop', /^jewelry$/, 'Jewellery'],
  ['shop', /^(electronics|mobile_phone|computer|appliance)$/, 'Electronics'],
  ['shop', /^(car_repair|motorcycle_repair|bicycle|motorcycle|tyres|car_parts|car)$/, 'Garage'], ['amenity', /^car_wash$/, 'Garage'],
  ['shop', /^(hardware|doityourself|paint|electrical|trade)$/, 'Hardware'], ['shop', /^(furniture|bed|interior_decoration|curtain)$/, 'Furniture'],
  ['shop', /^(stationery|books|copyshop|printing|gift|toys)$/, 'Stationery and gifts'], ['shop', /^florist$/, 'Florist'],
  ['shop', /^(photo|photo_studio)$/, 'Photo studio'], ['craft', /^photographer$/, 'Photo studio'],
  ['leisure', /^(fitness_centre|dance)$/, 'Gym'], ['tourism', /^(guest_house|hotel|hostel)$/, 'Hotel'],
  ['amenity', /^(driving_school|language_school|music_school|training)$/, 'Classes'],
  ['craft', /./, 'Workshop'], ['shop', /./, 'Shop'],
];

function buildQuery(lat, lng, radiusM) {
  // Chains (they have a "brand") and places that list a website are left out.
  const none = '["name"][!"website"][!"contact:website"][!"url"][!"brand"][!"brand:wikidata"]';
  const at = `(around:${Math.round(radiusM)},${lat},${lng})`;
  return `[out:json][timeout:20];(
nwr${at}["shop"]["shop"!~"^(no|vacant|mall)$"]${none};
nwr${at}["amenity"~"^(restaurant|fast_food|food_court|cafe|ice_cream|pharmacy|clinic|doctors|dentist|veterinary|car_wash|driving_school|language_school|music_school|training)$"]${none};
nwr${at}["craft"]${none};
nwr${at}["leisure"~"^(fitness_centre|dance)$"]${none};
nwr${at}["tourism"~"^(guest_house|hotel|hostel)$"]${none};
);out tags center 200;`;
}

function indianMobile(raw) {
  for (const part of String(raw || '').split(/[;,/]/)) {
    let d = part.replace(/\D/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    if (/^[6-9]\d{9}$/.test(d)) return d;
  }
  return null;
}

function toShop(el, fallbackCity) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat; const lng = el.lon ?? el.center?.lon;
  const name = String(t['name:en'] || t.name || '').trim();
  if (!name || lat == null || lng == null) return null;
  if (t.website || t['contact:website'] || t.url) return null;
  const kind = KINDS.find(([k, re]) => t[k] && re.test(t[k]));
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  return {
    ref: `osm:${el.type}/${el.id}`, name: name.slice(0, 120), category: kind ? kind[2] : 'Shop', lat, lng,
    phone: indianMobile(t['contact:mobile'] || t.mobile || t['contact:phone'] || t.phone || t['contact:whatsapp']),
    address: (t['addr:full'] || street || '').slice(0, 300) || null,
    area: String(t['addr:suburb'] || t['addr:neighbourhood'] || t['addr:place'] || 'Nearby').slice(0, 80),
    city: String(t['addr:city'] || fallbackCity || 'India').slice(0, 60),
  };
}

function makeDiscovery(db, { env = {}, fetchImpl } = {}) {
  const doFetch = fetchImpl || ((...a) => fetch(...a));
  const servers = env.OVERPASS_URL ? [env.OVERPASS_URL] : SERVERS;
  const recent = new Map(); // user id → times of recent searches

  // Browsers send their own User-Agent. From a server the map service refuses requests without a clear one.
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded', ...(typeof window === 'undefined' ? { 'User-Agent': 'website-sales-app/1.0' } : {}) };

  async function ask(query) {
    let lastError;
    for (const url of servers) {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 25000);
      try {
        const res = await doFetch(url, { method: 'POST', signal: ctl.signal,
          headers, body: 'data=' + encodeURIComponent(query) });
        if (!res.ok) throw new Error(`map server HTTP ${res.status}`);
        const data = await res.json();
        // The map answers 200 with a "remark" when it ran out of time, so an empty list there is not a real answer.
        if (data.remark && !(data.elements || []).length) throw new Error(data.remark);
        return data.elements || [];
      } catch (e) { lastError = e; } finally { clearTimeout(timer); }
    }
    console.warn('[discover]', lastError?.message);
    throw Object.assign(new Error('Could not search for shops right now. Check your internet and try again.'), { status: 502 });
  }

  return {
    async find({ lat, lng, radiusM, user }) {
      const radius = Math.min(Math.max(radiusM, 300), MAX_RADIUS_M);
      // Rounded to about 500 m: enough to find shops, without sending the agent's exact position to the map service.
      const rlat = Math.round(lat * 200) / 200; const rlng = Math.round(lng * 200) / 200;
      const cell = `${rlat.toFixed(3)},${rlng.toFixed(3)}`;
      const seen = db.prepare('SELECT radius_m, at FROM map_searches WHERE cell = ?').get(cell);
      if (seen && seen.radius_m >= radius && Date.now() - seen.at < FRESH_MS) return { added: 0, fresh: true };
      const hour = (recent.get(user.id) || []).filter((x) => x > Date.now() - 3600000);
      if (hour.length >= MAX_PER_HOUR) return { added: 0, fresh: true };
      recent.set(user.id, [...hour, Date.now()]);

      const shops = (await ask(buildQuery(rlat, rlng, radius + 400))).map((el) => toShop(el, user.city)).filter(Boolean);
      const ins = db.prepare(`INSERT INTO businesses (name, category, phone, address, city, area, lat, lng, created_by, source, source_ref)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'map', ?) ON CONFLICT DO NOTHING`);
      let added = 0;
      db.exec('BEGIN');
      try {
        for (const s of shops) added += Number(ins.run(s.name, s.category, s.phone, s.address, s.city, s.area, s.lat, s.lng, user.id, s.ref).changes);
        db.prepare('INSERT INTO map_searches (cell, radius_m, at) VALUES (?, ?, ?) ON CONFLICT(cell) DO UPDATE SET radius_m = excluded.radius_m, at = excluded.at')
          .run(cell, radius, Date.now());
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return { added, fresh: false };
    },
  };
}

module.exports = { makeDiscovery, buildQuery, toShop };
