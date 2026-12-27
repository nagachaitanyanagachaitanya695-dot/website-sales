'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { hashPin, verifyPin, validPin, weakPin, normalizePhone, makeSessions, SESSION_DAYS } = require('./auth');
const catalog = require('./catalog');
const { distanceMeters, directionsUrl, parseLatLng } = require('./geo');
const { buildSummary } = require('./summary');
const { makeOutbox, pickAdapter } = require('./messaging');
const { makeSettings, costPerKm } = require('./settings');
const { computeVisitPay, commissionFor, trailKm } = require('./pay');
const { makeTracking } = require('./tracking');
const { makeDiscovery } = require('./discover');
const { LEGAL_VERSION, RETENTION, makeBusiness, pruneOldData } = require('./legal');
const nodeCrypto = require('node:crypto');

const DEFAULT_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const DEFAULT_ATTRIBUTION = '&copy; OpenStreetMap contributors';

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
// Google Maps needs its own domains (Google's published allowlist). They are only allowed when a Google key is configured.
const GOOGLE_CSP = {
  script: 'https://*.googleapis.com https://*.gstatic.com *.google.com https://*.ggpht.com *.googleusercontent.com blob:',
  img: 'https://*.googleapis.com https://*.gstatic.com *.google.com *.googleusercontent.com',
  connect: 'https://*.googleapis.com *.google.com https://*.gstatic.com data: blob:',
  style: "https://fonts.googleapis.com 'unsafe-inline'", font: 'https://fonts.gstatic.com', frame: '*.google.com', worker: 'blob:',
};
function securityHeaders(tileOrigin, google) {
  const g = google ? GOOGLE_CSP : null;
  const csp = [
    "default-src 'self'", `img-src 'self' data: ${tileOrigin}${g ? ' ' + g.img : ''}`, `connect-src 'self'${g ? ' ' + g.connect : ''}`,
    `style-src 'self'${g ? ' ' + g.style : ''}`, `script-src 'self'${g ? ' ' + g.script : ''}`,
    ...(g ? [`font-src 'self' ${g.font}`, `frame-src ${g.frame}`, `worker-src ${g.worker}`] : []),
    "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'",
  ].join('; ');
  return {
  'Content-Security-Policy': csp,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  };
}
const MAX_BODY = 64 * 1024;

const STREAMING = Symbol('streaming');
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);

function str(v, max = 200) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}
function num(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function createApp({ db, env = process.env, adapter, fetchImpl } = {}) {
  const sessions = makeSessions(env.SESSION_SECRET);
  const outbox = makeOutbox(db, adapter || pickAdapter(env));
  const ownerWhatsApp = normalizePhone(env.OWNER_WHATSAPP);
  const loginFails = new Map();
  const applyHits = new Map();
  const settings = makeSettings(db);
  const tracking = makeTracking(db);
  const discovery = makeDiscovery(db, { env, fetchImpl });
  const business = makeBusiness(db, normalizePhone);
  const prune = () => { tracking.endLongDuty(); pruneOldData(db); };
  prune();
  setInterval(prune, 6 * 3600000).unref();
  const tileUrl = env.MAP_TILE_URL || DEFAULT_TILES;
  const tileOrigin = new URL(tileUrl.replace(/\{s\}/, 'a').replace(/\{[^}]+\}/g, '0')).origin.replace('://a.', '://*.');
  // Google Maps browser key: a SECRET in the server environment, never in code. Browsers must receive it to draw the map,
  // so restrict it in Google Cloud to your website's address and to the Maps JavaScript + Directions APIs.
  const googleKey = /^[A-Za-z0-9_-]{20,60}$/.test(env.GOOGLE_MAPS_API_KEY || '') ? env.GOOGLE_MAPS_API_KEY : null;
  if (env.GOOGLE_MAPS_API_KEY && !googleKey) console.warn('[maps] GOOGLE_MAPS_API_KEY looks malformed — using the free map instead');
  const SECURITY_HEADERS = securityHeaders(tileOrigin, Boolean(googleKey));

  // An agreement to an older version of the notice does not count: tracking_consent_at is then empty and the app asks again.
  const userById = (id) => db.prepare(`SELECT id, name, phone, role, agent_type, city, active,
    CASE WHEN tracking_consent_version = '${LEGAL_VERSION}' THEN tracking_consent_at END AS tracking_consent_at FROM users WHERE id = ?`).get(id);
  // Nobody can agree to anything until they can see who is responsible for their details.
  const requireBusiness = () => { if (!business.get()) throw new HttpError(409, 'The owner has to fill in the business details first (More, Privacy and data)'); };
  const endSessions = (id) => db.prepare('UPDATE users SET session_ver = session_ver + 1 WHERE id = ?').run(id);
  const optedOut = (phone) => Boolean(phone && db.prepare('SELECT 1 FROM contact_optouts WHERE phone = ?').get(phone));
  // Audit entries say what happened, never the personal data itself.
  const audit = (userId, action, detail = null) => db.prepare('INSERT INTO audit_log (user_id, action, detail) VALUES (?, ?, ?)').run(userId ?? null, action, detail);
  // Field agents must agree to location tracking before any location is recorded.
  const requireTracking = (user) => {
    if (user.role !== 'agent') return;
    if (!userById(user.id)?.tracking_consent_at) throw new HttpError(403, 'Read the location notice and agree to continue');
  };
  const eraseLocations = (id) => {
    const n = db.prepare('DELETE FROM locations WHERE agent_id = ?').run(id).changes;
    db.prepare('UPDATE duty_sessions SET start_lat = NULL, start_lng = NULL WHERE agent_id = ?').run(id);
    db.prepare('UPDATE bookings SET agent_lat = NULL, agent_lng = NULL WHERE agent_id = ?').run(id);
    return n;
  };
  // Stops every future message to this number and cancels any message still waiting for approval.
  const addOptOut = (phone, reason, userId) => {
    db.prepare('INSERT OR REPLACE INTO contact_optouts (phone, reason) VALUES (?, ?)').run(phone, reason);
    db.prepare(`UPDATE outbox SET status = 'rejected', decided_at = datetime('now'), error = 'Asked not to be contacted'
      WHERE recipient = ? AND status = 'pending_approval' AND purpose <> 'owner_summary'`).run(phone);
    db.prepare('UPDATE bookings SET owner_agreed_contact = 0 WHERE contact_phone = ?').run(phone);
    audit(userId, 'contact_optout', reason);
  };
  const checkNewPin = (pin) => {
    if (!validPin(pin)) throw bad('PIN must be 4–8 digits');
    if (weakPin(pin)) throw bad('That PIN is too easy to guess (like 1234 or 1111). Pick another.');
  };
  // Behind a host's proxy (Railway, Render, nginx) every request comes from the proxy, so read the visitor's own address
  // from X-Forwarded-For — only when TRUST_PROXY=1, because without a proxy anyone could fake that header.
  const trustProxy = env.TRUST_PROXY ? env.TRUST_PROXY === '1' : Boolean(env.RAILWAY_ENVIRONMENT_ID);
  const clientIp = (req) => {
    if (trustProxy) {
      const hops = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (hops.length) return hops[hops.length - 1];
    }
    return req.socket.remoteAddress || 'x';
  };
  const ipFails = new Map();
  const IP_FAIL_LIMIT = 30;
  setInterval(() => {
    const now = Date.now();
    for (const [k, f] of loginFails) if (f.until <= now && f.at < now - 3600000) loginFails.delete(k);
    for (const [k, f] of ipFails) if (f.reset <= now) ipFails.delete(k);
    for (const [k, hits] of applyHits) if (!hits.some((t) => t > now - 3600000)) applyHits.delete(k);
  }, 600000).unref();
  const isStaff = (u) => u.role === 'owner' || u.role === 'admin';

  // ---------- routes ----------
  const routes = [];
  const route = (method, pattern, roles, handler) => routes.push({ method, pattern, roles, handler });

  route('POST', /^\/api\/login$/, null, ({ body, res, req }) => {
    const phone = normalizePhone(body.phone);
    if (!phone || !validPin(body.pin)) throw bad('Enter a 10-digit mobile number and your 4–8 digit PIN');
    const ip = clientIp(req); const fi = ipFails.get(ip);
    if (fi && fi.reset > Date.now() && fi.n >= IP_FAIL_LIMIT) throw new HttpError(429, 'Too many wrong PINs from this network. Try again later.');
    const f = loginFails.get(phone);
    if (f && f.until > Date.now()) throw new HttpError(429, 'Too many wrong PINs. Try again in 10 minutes.');
    const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    if (!u || !u.active || !verifyPin(body.pin, u.pin_hash)) {
      const lockExpired = f && f.until && f.until <= Date.now();
      const fails = (lockExpired ? 0 : f?.fails || 0) + 1;
      loginFails.set(phone, { fails, until: fails >= 5 ? Date.now() + 600000 : 0, at: Date.now() });
      const live = fi && fi.reset > Date.now() ? fi : { n: 0, reset: Date.now() + 3600000 };
      ipFails.set(ip, { n: live.n + 1, reset: live.reset });
      throw new HttpError(401, 'Wrong mobile number or PIN');
    }
    loginFails.delete(phone);
    setCookie(req, res, sessions.issue(u.id, u.session_ver), SESSION_DAYS * 86400);
    return { user: userById(u.id) };
  });

  route('POST', /^\/api\/logout$/, null, ({ res, req }) => { setCookie(req, res, '', 0); return { ok: true }; });
  route('GET', /^\/api\/me$/, ['owner', 'admin', 'agent'], ({ user }) => ({ user }));
  route('GET', /^\/api\/catalog$/, ['owner', 'admin', 'agent'], () => ({
    currency: catalog.CURRENCY, locale: catalog.LOCALE, budgetBands: catalog.BUDGET_BANDS, packages: catalog.PACKAGES,
    map: googleKey
      ? { provider: 'google', key: googleKey, mapId: env.GOOGLE_MAP_ID || 'DEMO_MAP_ID' }
      : { provider: 'leaflet', tiles: tileUrl, attribution: env.MAP_ATTRIBUTION || DEFAULT_ATTRIBUTION },
  }));

  // ----- admin: businesses -----
  route('GET', /^\/api\/areas$/, ['owner', 'admin', 'agent'], () => ({
    areas: db.prepare(`SELECT city, area, COUNT(*) AS total, SUM(status='new') AS pending
      FROM businesses GROUP BY city, area ORDER BY city, area`).all(),
  }));

  route('GET', /^\/api\/businesses$/, ['owner', 'admin'], ({ query }) => {
    const where = []; const args = [];
    for (const k of ['city', 'area', 'status']) {
      const v = str(query.get(k)); if (v) { where.push(`b.${k} = ?`); args.push(v); }
    }
    const q = str(query.get('q')); if (q) { where.push('(b.name LIKE ? OR b.phone LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
    const rows = db.prepare(`SELECT b.*, u.name AS assigned_name FROM businesses b LEFT JOIN users u ON u.id = b.assigned_to
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.city, b.area, b.name LIMIT 500`).all(...args);
    return { businesses: rows };
  });

  function readBusinessInput(body, partial = false) {
    const out = {
      name: str(body.name, 120), category: str(body.category, 60), owner_name: str(body.owner_name, 80),
      phone: body.phone ? normalizePhone(body.phone) : null, address: str(body.address, 300),
      city: str(body.city, 60), area: str(body.area, 80), lat: num(body.lat), lng: num(body.lng),
    };
    if (body.phone && !out.phone) throw bad('Shop phone must be a valid 10-digit Indian mobile number');
    if (body.maps_link) {
      const ll = parseLatLng(body.maps_link);
      if (!ll) throw bad('Could not read a location from that Google Maps link. Paste a link that contains @lat,lng or type "lat, lng".');
      out.lat = ll.lat; out.lng = ll.lng;
    }
    if ((out.lat === null) !== (out.lng === null)) throw bad('Give both latitude and longitude, or neither');
    if (out.lat !== null && (Math.abs(out.lat) > 90 || Math.abs(out.lng) > 180)) throw bad('Location is out of range');
    if (!partial && (!out.name || !out.city || !out.area)) throw bad('Business name, city and area are required');
    return out;
  }

  // This app is only for shops WITHOUT a website, so a shop that has one is never added.
  route('POST', /^\/api\/businesses$/, ['owner', 'admin', 'agent'], ({ body, user }) => {
    if (body.has_website === true || body.has_website === 'yes') throw bad('This shop already has a website, so there is no need to visit it.');
    const b = readBusinessInput(body);
    // A field partner asks for the owner's name and number during the visit, together with the owner's agreement. Not here.
    if (user.role === 'agent') { b.phone = null; b.owner_name = null; }
    if (user.role === 'agent' && b.lat === null) throw bad('Stand at the shop and turn on location, so the shop goes on the map');
    if (b.lat !== null) {
      const twin = db.prepare('SELECT lat, lng FROM businesses WHERE lower(name) = lower(?) AND lat IS NOT NULL').all(b.name)
        .some((x) => distanceMeters(x.lat, x.lng, b.lat, b.lng) < 80);
      if (twin) throw new HttpError(409, 'This shop is already in the app');
    }
    const r = db.prepare(`INSERT INTO businesses (name, category, owner_name, phone, address, city, area, lat, lng, created_by, source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(b.name, b.category, b.owner_name, b.phone, b.address, b.city, b.area, b.lat, b.lng, user.id, user.role === 'agent' ? 'agent' : 'owner');
    return { business: db.prepare('SELECT * FROM businesses WHERE id = ?').get(r.lastInsertRowid) };
  });

  // Look on the open map for shops around the agent that list no website, and add the new ones.
  route('POST', /^\/api\/businesses\/discover$/, ['owner', 'admin', 'agent'], ({ body, user }) => {
    const lat = num(body.lat); const lng = num(body.lng);
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw bad('Turn on location first');
    return discovery.find({ lat, lng, radiusM: (num(body.radius_km) || 2) * 1000, user });
  });

  // The agent is at the counter and learns the shop already has a website: take it off everyone's list.
  route('POST', /^\/api\/businesses\/(\d+)\/has-website$/, ['owner', 'admin', 'agent'], ({ params, user }) => {
    const b = db.prepare('SELECT * FROM businesses WHERE id = ?').get(Number(params[0]));
    if (!b || (user.role === 'agent' && b.assigned_to && b.assigned_to !== user.id)) throw new HttpError(404, 'Business not found');
    db.prepare('UPDATE businesses SET has_website = 1 WHERE id = ?').run(b.id);
    return { ok: true };
  });

  // Bulk add: CSV lines "name,category,phone,address,area,city,lat,lng" (header optional).
  route('POST', /^\/api\/businesses\/import$/, ['owner', 'admin'], ({ body, user }) => {
    const lines = String(body.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length && /^name\s*,/i.test(lines[0])) lines.shift();
    if (lines.length > 500) throw bad('Import at most 500 rows at a time');
    const ins = db.prepare(`INSERT INTO businesses (name, category, phone, address, area, city, lat, lng, created_by) VALUES (?,?,?,?,?,?,?,?,?)`);
    const errors = []; let added = 0;
    lines.forEach((line, i) => {
      const [name, category, phone, address, area, city, lat, lng] = line.split(',').map((s) => s.trim());
      try {
        const b = readBusinessInput({ name, category, phone, address, area, city, lat, lng });
        ins.run(b.name, b.category, b.phone, b.address, b.area, b.city, b.lat, b.lng, user.id); added++;
      } catch (e) { errors.push(`Row ${i + 1}: ${e.message}`); }
    });
    return { added, errors };
  });

  route('PATCH', /^\/api\/businesses\/(\d+)$/, ['owner', 'admin'], ({ body, params }) => {
    const id = Number(params[0]);
    if (!db.prepare('SELECT id FROM businesses WHERE id = ?').get(id)) throw new HttpError(404, 'Business not found');
    const b = readBusinessInput(body, true);
    const sets = []; const args = [];
    for (const [k, v] of Object.entries(b)) {
      const fromLink = body.maps_link && (k === 'lat' || k === 'lng');
      if (body[k] === undefined && !fromLink) continue;
      if ((k === 'name' || k === 'city' || k === 'area') && !v) throw bad(`${k} cannot be empty`);
      sets.push(`${k} = ?`); args.push(v);
    }
    if (body.status !== undefined) {
      if (!['new', 'visited', 'lead', 'not_interested'].includes(body.status)) throw bad('Unknown status');
      sets.push('status = ?'); args.push(body.status);
    }
    if (body.assigned_to !== undefined) {
      const aid = body.assigned_to === null || body.assigned_to === '' ? null : Number(body.assigned_to);
      if (aid !== null && !db.prepare(`SELECT id FROM users WHERE id = ? AND role = 'agent' AND active = 1`).get(aid)) throw bad('Pick an active agent');
      sets.push('assigned_to = ?'); args.push(aid);
    }
    if (sets.length) db.prepare(`UPDATE businesses SET ${sets.join(', ')} WHERE id = ?`).run(...args, id);
    return { business: db.prepare('SELECT * FROM businesses WHERE id = ?').get(id) };
  });

  // ----- admin: team -----
  route('GET', /^\/api\/users$/, ['owner', 'admin'], () => ({
    users: db.prepare(`SELECT u.id, u.name, u.phone, u.role, u.agent_type, u.city, u.active, u.created_at,
      (SELECT COUNT(*) FROM bookings k WHERE k.agent_id = u.id) AS visits,
      (SELECT COUNT(*) FROM bookings k WHERE k.agent_id = u.id AND k.outcome = 'interested') AS leads,
      (SELECT COUNT(*) FROM bookings k WHERE k.agent_id = u.id AND k.status = 'won') AS won,
      (SELECT COALESCE(SUM(pay_total + pay_commission), 0) FROM bookings k WHERE k.agent_id = u.id) AS earned,
      EXISTS (SELECT 1 FROM duty_sessions d WHERE d.agent_id = u.id AND d.ended_at IS NULL) AS on_duty
      FROM users u ORDER BY u.role, u.name`).all().map((u) => {
      const s = settings.get();
      const conversion = u.visits ? Math.round((u.won / u.visits) * 100) : null;
      return { ...u, conversion, flagged: u.role === 'agent' && u.visits >= 20 && conversion < s.min_conversion_pct };
    }),
  }));

  route('POST', /^\/api\/users$/, ['owner', 'admin'], ({ body, user }) => {
    const role = body.role || 'agent';
    if (!['admin', 'agent'].includes(role)) throw bad('Role must be admin or agent');
    if (role === 'admin' && user.role !== 'owner') throw new HttpError(403, 'Only the owner can add admins');
    const phone = normalizePhone(body.phone); const name = str(body.name, 80);
    if (!name || !phone) throw bad('Name and a valid 10-digit mobile number are required');
    checkNewPin(body.pin);
    const agentType = role === 'agent' ? (body.agent_type === 'freelancer' ? 'freelancer' : 'staff') : null;
    if (db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)) throw new HttpError(409, 'That mobile number is already registered');
    const r = db.prepare(`INSERT INTO users (name, phone, role, agent_type, city, pin_hash) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(name, phone, role, agentType, str(body.city, 60), hashPin(body.pin));
    return { user: userById(r.lastInsertRowid) };
  });

  route('PATCH', /^\/api\/users\/(\d+)$/, ['owner', 'admin'], ({ body, params, user }) => {
    const target = userById(Number(params[0]));
    if (!target) throw new HttpError(404, 'User not found');
    if (target.role === 'owner' || (target.role === 'admin' && user.role !== 'owner')) throw new HttpError(403, 'Not allowed');
    if (body.pin !== undefined) checkNewPin(body.pin);
    if (body.active !== undefined) {
      db.prepare('UPDATE users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, target.id);
      if (!body.active) endSessions(target.id);
    }
    if (body.pin !== undefined) {
      db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hashPin(body.pin), target.id);
      endSessions(target.id); // a new PIN logs them out of every phone, e.g. after a lost or stolen phone
    }
    if (body.agent_type !== undefined && target.role === 'agent') {
      db.prepare('UPDATE users SET agent_type = ? WHERE id = ?').run(body.agent_type === 'freelancer' ? 'freelancer' : 'staff', target.id);
    }
    if (body.city !== undefined) db.prepare('UPDATE users SET city = ? WHERE id = ?').run(str(body.city, 60), target.id);
    return { user: userById(target.id) };
  });

  // ----- field agent -----
  route('GET', /^\/api\/nearby$/, ['owner', 'admin', 'agent'], ({ query, user }) => {
    const lat = num(query.get('lat')); const lng = num(query.get('lng'));
    const radiusKm = Math.min(num(query.get('radius_km')) || 5, 50);
    const city = str(query.get('city')) || (lat === null ? user.city : null);
    const area = str(query.get('area'));
    const where = [`b.status IN ('new','visited')`, 'b.has_website = 0']; const args = [];
    if (lat !== null && lng !== null) { // only rows near the agent, so a big city list stays fast
      const dLat = radiusKm / 110; const dLng = dLat / Math.max(Math.cos((lat * Math.PI) / 180), 0.1);
      where.push('(b.lat IS NULL OR (b.lat BETWEEN ? AND ? AND b.lng BETWEEN ? AND ?))'); args.push(lat - dLat, lat + dLat, lng - dLng, lng + dLng);
    }
    if (user.role === 'agent') { where.push('(b.assigned_to IS NULL OR b.assigned_to = ?)'); args.push(user.id); }
    if (city) { where.push('b.city = ?'); args.push(city); }
    if (area) { where.push('b.area = ?'); args.push(area); }
    let rows = db.prepare(`SELECT b.* FROM businesses b WHERE ${where.join(' AND ')} LIMIT 2000`).all(...args);
    rows = rows.map((b) => ({ ...b,
      distance_m: lat !== null && lng !== null && b.lat != null ? distanceMeters(lat, lng, b.lat, b.lng) : null,
      directions_url: directionsUrl(b) }));
    if (lat !== null && lng !== null) {
      rows = rows.filter((b) => b.distance_m === null ? Boolean(area || city) : b.distance_m <= radiusKm * 1000);
      rows.sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity));
    } else {
      rows.sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
    }
    return { businesses: rows.slice(0, 100), radius_km: radiusKm };
  });

  route('GET', /^\/api\/businesses\/(\d+)$/, ['owner', 'admin', 'agent'], ({ params, user }) => {
    const b = db.prepare('SELECT * FROM businesses WHERE id = ?').get(Number(params[0]));
    if (!b || (user.role === 'agent' && b.assigned_to && b.assigned_to !== user.id)) throw new HttpError(404, 'Business not found');
    const history = db.prepare(`SELECT k.id, k.outcome, k.package_key, k.created_at, u.name AS agent_name FROM bookings k
      JOIN users u ON u.id = k.agent_id WHERE k.business_id = ? ORDER BY k.id DESC LIMIT 10`).all(b.id);
    return { business: { ...b, directions_url: directionsUrl(b) }, history };
  });

  route('POST', /^\/api\/bookings$/, ['owner', 'admin', 'agent'], ({ body, user }) => {
    requireTracking(user);
    const shop = db.prepare('SELECT * FROM businesses WHERE id = ?').get(Number(body.business_id));
    if (!shop || (user.role === 'agent' && shop.assigned_to && shop.assigned_to !== user.id)) throw new HttpError(404, 'Business not found');
    const outcome = body.outcome || 'interested';
    if (!['interested', 'not_interested', 'call_back'].includes(outcome)) throw bad('Unknown outcome');
    const k = {
      outcome,
      budget_band: str(body.budget_band, 20), budget_amount: num(body.budget_amount),
      package_key: str(body.package_key, 30),
      contact_name: str(body.contact_name, 80),
      contact_phone: body.contact_phone ? normalizePhone(body.contact_phone) : null,
      notes: str(body.notes, 1000), follow_up_date: str(body.follow_up_date, 10),
      agent_lat: num(body.lat), agent_lng: num(body.lng),
      owner_agreed_contact: body.owner_agreed_contact === true ? 1 : 0,
    };
    if (k.budget_band && !catalog.getBand(k.budget_band)) throw bad('Unknown budget option');
    if (k.budget_amount !== null && (k.budget_amount < 0 || k.budget_amount > 1e8)) throw bad('Budget amount looks wrong');
    if (k.budget_amount !== null) k.budget_amount = Math.round(k.budget_amount);
    if (k.package_key && !catalog.getPackage(k.package_key)) throw bad('Unknown package');
    if (body.contact_phone && !k.contact_phone) throw bad('Contact phone must be a valid 10-digit Indian mobile number');
    // The owner's name and number are kept only if they agreed. A request to stop always wins.
    const stopPhone = body.owner_asked_stop === true ? k.contact_phone : null;
    if (body.owner_asked_stop === true || optedOut(k.contact_phone)) k.owner_agreed_contact = 0;
    if (!k.owner_agreed_contact) { k.contact_name = null; k.contact_phone = null; }
    if (k.follow_up_date && !/^\d{4}-\d{2}-\d{2}$/.test(k.follow_up_date)) throw bad('Follow-up date must be YYYY-MM-DD');
    if (outcome === 'interested') {
      if (!k.budget_band && k.budget_amount === null) throw bad('Question 1: ask the owner for their budget');
      if (!k.package_key) throw bad('Question 2: ask which package they want');
    }
    k.distance_m = k.agent_lat !== null && k.agent_lng !== null && shop.lat != null
      ? distanceMeters(k.agent_lat, k.agent_lng, shop.lat, shop.lng) : null;
    const agent = userById(user.id);
    const summary = buildSummary({ booking: k, business: shop, agent });
    // Agent pay for this visit: petrol per km + time + visit fee (+ lead bonus). Only if they were at the shop.
    const session = tracking.activeSession(user.id);
    const anchor = session ? tracking.anchorFor(user.id, session) : null;
    const pay = user.role === 'agent' ? computeVisitPay({
      settings: settings.get(), agent, onDuty: Boolean(session), anchor, now: Date.now(),
      trail: session && anchor ? tracking.points(session.id, anchor.at) : [],
      here: k.agent_lat !== null && k.agent_lng !== null ? { lat: k.agent_lat, lng: k.agent_lng } : null,
      distanceFromShopM: k.distance_m, outcome, contactPhone: k.contact_phone,
    }) : { at_shop: null, travel_km: null, travel_minutes: null, pay_travel: 0, pay_time: 0, pay_visit: 0, pay_bonus: 0, pay_total: 0, pay_note: null };
    // An agent could type in a shop that does not exist, so point those visits out to the owner before paying.
    if (user.role === 'agent' && shop.source === 'agent' && shop.created_by === user.id) {
      pay.pay_note = [pay.pay_note, 'Agent added this shop — check it is real'].filter(Boolean).join('; ');
    }

    db.exec('BEGIN');
    let bookingId;
    try {
      const r = db.prepare(`INSERT INTO bookings (business_id, agent_id, outcome, budget_band, budget_amount, package_key, contact_name,
        contact_phone, notes, follow_up_date, agent_lat, agent_lng, distance_m, summary, session_id, travel_km, travel_minutes, at_shop,
        pay_travel, pay_time, pay_visit, pay_bonus, pay_total, pay_note, owner_agreed_contact)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(shop.id, user.id, k.outcome, k.budget_band, k.budget_amount,
        k.package_key, k.contact_name, k.contact_phone, k.notes, k.follow_up_date, k.agent_lat, k.agent_lng, k.distance_m, summary,
        session?.id ?? null, pay.travel_km, pay.travel_minutes, pay.at_shop, pay.pay_travel, pay.pay_time, pay.pay_visit, pay.pay_bonus,
        pay.pay_total, pay.pay_note, k.owner_agreed_contact);
      bookingId = Number(r.lastInsertRowid);
      const newStatus = outcome === 'interested' ? 'lead' : outcome === 'not_interested' ? 'not_interested' : 'visited';
      db.prepare('UPDATE businesses SET status = ? WHERE id = ?').run(newStatus, shop.id);
      if (body.owner_asked_stop === true) {
        for (const p of new Set([stopPhone, shop.phone && normalizePhone(shop.phone)])) if (p) addOptOut(p, 'asked at the visit', user.id);
        db.prepare('UPDATE businesses SET owner_name = NULL, phone = NULL WHERE id = ?').run(shop.id);
      }
      // Real messages are only QUEUED here. The owner must approve each one before it is sent.
      if (ownerWhatsApp) {
        outbox.queue({ bookingId, purpose: 'owner_summary', channel: 'whatsapp', recipient: ownerWhatsApp, body: summary, createdBy: user.id });
      }
      // Only when the owner agreed at the shop, and has not asked us to stop.
      if (outcome === 'interested' && k.contact_phone && k.owner_agreed_contact && !optedOut(k.contact_phone)) {
        const pkg = catalog.getPackage(k.package_key);
        const sender = business.get();
        const greet = k.contact_name ? `Namaste ${k.contact_name} ji` : 'Namaste';
        outbox.queue({ bookingId, purpose: 'shop_followup', channel: 'whatsapp', recipient: k.contact_phone, createdBy: user.id,
          body: `${greet}, thank you for your time today at ${shop.name}. As discussed, here are the details of our ${pkg.name} package: setup ${catalog.formatINR(pkg.setup)} + ${catalog.formatINR(pkg.monthly)}/month. ${sender ? `This is ${sender.company}. ` : ''}You agreed to this message at your shop. Reply STOP and we will not contact you again.` });
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    tracking.broadcast('booking', { agent_id: user.id, business_id: shop.id, outcome, lat: shop.lat, lng: shop.lng });
    return { booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) };
  });

  route('GET', /^\/api\/my-bookings$/, ['owner', 'admin', 'agent'], ({ user }) => ({
    bookings: db.prepare(`SELECT k.*, b.name AS business_name, b.category, b.area, b.city FROM bookings k JOIN businesses b ON b.id = k.business_id
      WHERE k.agent_id = ? ORDER BY k.id DESC LIMIT 100`).all(user.id),
  }));

  // ----- owner -----
  route('GET', /^\/api\/bookings$/, ['owner', 'admin'], ({ query }) => {
    const where = []; const args = [];
    const range = query.get('range');
    if (range === 'today') where.push(`date(k.created_at, '+330 minutes') = date('now', '+330 minutes')`);
    if (range === 'week') where.push(`k.created_at >= datetime('now', '-7 days')`);
    const outcome = str(query.get('outcome')); if (outcome) { where.push('k.outcome = ?'); args.push(outcome); }
    const rows = db.prepare(`SELECT k.*, b.name AS business_name, b.area, b.city, b.category, u.name AS agent_name, u.agent_type
      FROM bookings k JOIN businesses b ON b.id = k.business_id JOIN users u ON u.id = k.agent_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY k.id DESC LIMIT 300`).all(...args);
    return { bookings: rows };
  });

  route('PATCH', /^\/api\/bookings\/(\d+)$/, ['owner', 'admin'], ({ body, params }) => {
    if (!['new', 'contacted', 'won', 'lost'].includes(body.status)) throw bad('Unknown status');
    const k = db.prepare(`SELECT k.*, u.role AS agent_role FROM bookings k JOIN users u ON u.id = k.agent_id WHERE k.id = ?`).get(Number(params[0]));
    if (!k) throw new HttpError(404, 'Booking not found');
    // Commission is earned when the agent's shop actually agrees (you mark it Won). Frozen once paid out.
    let commission = k.pay_commission;
    if (!k.paid_at && k.agent_role === 'agent') commission = body.status === 'won' ? commissionFor(settings.get(), catalog.getPackage(k.package_key)) : 0;
    db.prepare('UPDATE bookings SET status = ?, pay_commission = ? WHERE id = ?').run(body.status, commission, k.id);
    return { booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(k.id) };
  });

  // Owner can set the visit pay by hand, e.g. for a genuine visit where GPS failed.
  route('POST', /^\/api\/bookings\/(\d+)\/pay$/, ['owner'], ({ body, params }) => {
    const amount = num(body.amount);
    if (amount === null || amount < 0 || amount > 100000) throw bad('Enter an amount in ₹');
    const r = db.prepare(`UPDATE bookings SET pay_total = ?, pay_note = 'Set by owner' WHERE id = ? AND paid_at IS NULL`).run(Math.round(amount), Number(params[0]));
    if (!r.changes) throw new HttpError(409, 'Booking not found or already paid out');
    return { booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(params[0])) };
  });

  // ----- live tracking -----
  route('GET', /^\/api\/duty$/, ['owner', 'admin', 'agent'], ({ user }) => {
    const session = tracking.activeSession(user.id);
    const today = db.prepare(`SELECT COUNT(*) AS visits, COALESCE(SUM(pay_total + pay_commission), 0) AS earned, COALESCE(SUM(travel_km), 0) AS km
      FROM bookings WHERE agent_id = ? AND date(created_at, '+330 minutes') = date('now', '+330 minutes')`).get(user.id);
    const sessionKm = session ? Math.round(trailKm(tracking.points(session.id)) * 10) / 10 : 0;
    return { on_duty: Boolean(session), session: session || null, session_km: sessionKm, today, cost_per_km: Math.round(costPerKm(settings.get()) * 100) / 100 };
  });
  route('POST', /^\/api\/duty\/start$/, ['agent'], ({ body, user }) => {
    requireTracking(user);
    const lat = num(body.lat); const lng = num(body.lng);
    return { session: tracking.startDuty(user, lat !== null && lng !== null ? { lat, lng, accuracy: num(body.accuracy) } : null) };
  });
  route('POST', /^\/api\/duty\/stop$/, ['agent'], ({ user }) => ({ session: tracking.stopDuty(user) }));
  route('POST', /^\/api\/location$/, ['agent'], ({ body, user }) => { requireTracking(user); return tracking.addPoints(user, Array.isArray(body.points) ? body.points : [body]); });
  route('GET', /^\/api\/live$/, ['owner', 'admin'], () => ({
    agents: tracking.liveSnapshot(),
    shops: db.prepare('SELECT id, name, area, city, category, status, lat, lng, assigned_to FROM businesses WHERE lat IS NOT NULL AND has_website = 0 LIMIT 3000').all(),
  }));
  route('GET', /^\/api\/live\/stream$/, ['owner', 'admin'], ({ res }) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 5000\n\n');
    tracking.subscribe(res);
    return STREAMING;
  });

  // ----- earnings & payouts -----
  route('GET', /^\/api\/earnings$/, ['owner', 'admin', 'agent'], ({ user, query }) => {
    const agentId = user.role === 'agent' ? user.id : num(query.get('agent_id'));
    const rows = db.prepare(`SELECT k.id, k.created_at, k.outcome, k.status, k.package_key, k.travel_km, k.travel_minutes, k.at_shop,
      k.pay_travel, k.pay_time, k.pay_visit, k.pay_bonus, k.pay_commission, k.pay_total, k.pay_note, k.paid_at, k.agent_id,
      b.name AS business_name, b.category, b.area, u.name AS agent_name, u.agent_type
      FROM bookings k JOIN businesses b ON b.id = k.business_id JOIN users u ON u.id = k.agent_id
      WHERE u.role = 'agent' ${agentId ? 'AND k.agent_id = ?' : ''} ORDER BY k.id DESC LIMIT 300`).all(...(agentId ? [agentId] : []));
    const totals = db.prepare(`SELECT u.id AS agent_id, u.name, u.agent_type, COUNT(k.id) AS visits,
      COALESCE(SUM(CASE WHEN k.paid_at IS NULL THEN k.pay_total + k.pay_commission END), 0) AS unpaid,
      COALESCE(SUM(CASE WHEN k.paid_at IS NOT NULL THEN k.pay_total + k.pay_commission END), 0) AS paid,
      COALESCE(SUM(k.travel_km), 0) AS km, SUM(k.at_shop = 0) AS needs_review
      FROM users u LEFT JOIN bookings k ON k.agent_id = u.id WHERE u.role = 'agent' ${agentId ? 'AND u.id = ?' : ''}
      GROUP BY u.id ORDER BY unpaid DESC`).all(...(agentId ? [agentId] : []));
    const s = settings.get();
    return { rows, totals, rates: { cost_per_km: Math.round(costPerKm(s) * 100) / 100, time_rate_per_hour: s.time_rate_per_hour,
      visit_fee: s.visit_fee, lead_bonus: s.lead_bonus, commission_pct: s.commission_pct, verify_radius_m: s.verify_radius_m } };
  });
  route('POST', /^\/api\/earnings\/mark-paid$/, ['owner'], ({ body }) => {
    const agentId = num(body.agent_id); if (!agentId) throw bad('Pick an agent');
    const total = db.prepare(`SELECT COALESCE(SUM(pay_total + pay_commission), 0) AS n FROM bookings WHERE agent_id = ? AND paid_at IS NULL`).get(agentId).n;
    db.prepare(`UPDATE bookings SET paid_at = datetime('now') WHERE agent_id = ? AND paid_at IS NULL`).run(agentId);
    return { paid: total };
  });

  // ----- settings (owner) -----
  // ---------- consent, opt-outs and erasing personal data ----------
  // An agent agrees (or withdraws) for location tracking. Withdrawing also ends any duty session.
  route('POST', /^\/api\/consent$/, ['agent'], ({ body, user }) => {
    if (body.tracking === true) {
      requireBusiness();
      db.prepare(`UPDATE users SET tracking_consent_at = datetime('now'), tracking_consent_version = ? WHERE id = ?`).run(LEGAL_VERSION, user.id);
      audit(user.id, 'tracking_consent_given', LEGAL_VERSION);
    } else if (body.tracking === false) {
      if (tracking.activeSession(user.id)) tracking.stopDuty(user);
      db.prepare('UPDATE users SET tracking_consent_at = NULL, tracking_consent_version = NULL WHERE id = ?').run(user.id);
      audit(user.id, 'tracking_consent_withdrawn');
    } else throw bad('Say whether you agree to location tracking');
    return { user: userById(user.id) };
  });
  // Public: who is responsible for the data, how long it is kept, and which version of the notice is in force.
  route('GET', /^\/api\/public\/notice$/, null, () => ({ version: LEGAL_VERSION, business: business.get(), retention: RETENTION }));
  route('PUT', /^\/api\/privacy\/business$/, ['owner'], ({ body, user }) => {
    const saved = business.set(body); audit(user.id, 'business_details_changed');
    return { business: saved };
  });
  // Public: a shop owner stops all messages and calls, without needing an account.
  const stopHits = new Map();
  route('POST', /^\/api\/public\/stop$/, null, ({ body, req }) => {
    const phone = normalizePhone(body.phone);
    if (!phone) throw bad('Enter a valid 10-digit mobile number');
    const ip = clientIp(req); const now = Date.now();
    for (const [k, v] of stopHits) if (!v.some((t) => t > now - 3600000)) stopHits.delete(k);
    const hits = (stopHits.get(ip) || []).filter((t) => t > now - 3600000);
    if (hits.length >= 5) throw new HttpError(429, 'Too many requests from this network. Try later.');
    stopHits.set(ip, [...hits, now]);
    addOptOut(phone, 'asked on the website', null);
    return { ok: true };
  });
  // WhatsApp replies (Meta webhook). A reply that says STOP puts the number on the do-not-contact list. Other replies are not stored.
  route('GET', /^\/api\/whatsapp\/webhook$/, null, ({ query, res }) => {
    if (!env.WHATSAPP_VERIFY_TOKEN || query.get('hub.verify_token') !== env.WHATSAPP_VERIFY_TOKEN) throw new HttpError(403, 'Not allowed');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end(String(query.get('hub.challenge') || '').slice(0, 200));
    return STREAMING;
  });
  route('POST', /^\/api\/whatsapp\/webhook$/, null, ({ body, req }) => {
    if (!env.WHATSAPP_APP_SECRET) throw new HttpError(403, 'Not allowed');
    const good = Buffer.from('sha256=' + nodeCrypto.createHmac('sha256', env.WHATSAPP_APP_SECRET).update(req.rawBody || '').digest('hex'));
    const got = Buffer.from(String(req.headers['x-hub-signature-256'] || ''));
    if (got.length !== good.length || !nodeCrypto.timingSafeEqual(got, good)) throw new HttpError(403, 'Not allowed');
    const list = (v) => (Array.isArray(v) ? v : []);
    for (const m of list(body.entry).flatMap((e) => list(e?.changes)).flatMap((c) => list(c?.value?.messages))) {
      const words = String(m?.text?.body || m?.button?.text || '').trim().toLowerCase();
      const phone = normalizePhone(m?.from);
      if (phone && /^(stop|unsubscribe|cancel|band karo|बंद करो|बंद|रोको)\b|^(बंद|रोको)/.test(words)) addOptOut(phone, 'replied STOP on WhatsApp', null);
    }
    return { ok: true };
  });
  // A field partner closes their own account. Location goes at once; pay records stay for the accounts.
  route('POST', /^\/api\/privacy\/close-account$/, ['agent'], ({ body, user }) => {
    if (body.confirm !== true) throw bad('Confirm that you want to close your account');
    if (tracking.activeSession(user.id)) tracking.stopDuty(user);
    db.exec('BEGIN');
    try {
      eraseLocations(user.id);
      db.prepare('UPDATE users SET active = 0, city = NULL, tracking_consent_at = NULL, tracking_consent_version = NULL WHERE id = ?').run(user.id);
      db.prepare('DELETE FROM applications WHERE phone = ?').run(user.phone);
      endSessions(user.id);
      audit(user.id, 'account_closed_self');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { ok: true };
  });
  // Someone asks us to stop contacting their number.
  route('POST', /^\/api\/optouts$/, ['owner', 'agent'], ({ body, user }) => {
    const phone = normalizePhone(body.phone);
    if (!phone) throw bad('Enter a valid 10-digit mobile number');
    addOptOut(phone, 'asked to stop', user.id);
    return { ok: true };
  });
  // Erase one shop owner's details everywhere in the app, and stop all future messages to them.
  // Sent messages stay in the log, but their text and number are replaced.
  route('POST', /^\/api\/privacy\/erase-phone$/, ['owner'], ({ body, user }) => {
    const phone = normalizePhone(body.phone);
    if (!phone) throw bad('Enter a valid 10-digit mobile number');
    const bookingIds = db.prepare('SELECT id FROM bookings WHERE contact_phone = ?').all(phone).map((r) => r.id);
    const businessIds = db.prepare('SELECT id, phone FROM businesses WHERE phone IS NOT NULL').all()
      .filter((b) => normalizePhone(b.phone) === phone).map((b) => b.id);
    db.exec('BEGIN');
    try {
      for (const id of bookingIds) {
        db.prepare(`UPDATE bookings SET contact_name = NULL, contact_phone = NULL, notes = NULL, follow_up_date = NULL,
          summary = 'Visit saved. Contact details were erased at the owner’s request.' WHERE id = ?`).run(id);
        db.prepare(`UPDATE outbox SET recipient = 'erased', body = '[erased]',
          status = CASE WHEN status = 'pending_approval' THEN 'rejected' ELSE status END WHERE booking_id = ?`).run(id);
      }
      for (const id of businessIds) db.prepare('UPDATE businesses SET owner_name = NULL, phone = NULL WHERE id = ?').run(id);
      db.prepare(`UPDATE outbox SET recipient = 'erased', body = '[erased]' WHERE recipient = ?`).run(phone);
      addOptOut(phone, 'erased at owner request', user.id);
      audit(user.id, 'erase_contact', `${bookingIds.length} visits, ${businessIds.length} shops`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { erased_visits: bookingIds.length, erased_shops: businessIds.length };
  });
  // A copy of what the app holds about a field partner. Contact details of shop owners are left out.
  route('GET', /^\/api\/privacy\/my-data$/, ['agent'], ({ user }) => {
    const me = db.prepare(`SELECT name, phone, city, agent_type, tracking_consent_at, tracking_consent_version, created_at
      FROM users WHERE id = ?`).get(user.id);
    const duty = db.prepare('SELECT started_at, ended_at FROM duty_sessions WHERE agent_id = ? ORDER BY id').all(user.id);
    const location_points = db.prepare('SELECT lat, lng, accuracy, at FROM locations WHERE agent_id = ? ORDER BY at').all(user.id);
    const visits = db.prepare(`SELECT k.created_at, b.name AS shop, k.outcome, k.distance_m, k.pay_total
      FROM bookings k JOIN businesses b ON b.id = k.business_id WHERE k.agent_id = ? ORDER BY k.id`).all(user.id);
    audit(user.id, 'data_copy_self');
    return { exported_at: new Date().toISOString(), me, duty_sessions: duty, location_points, visits };
  });
  // A copy of what the app holds about one shop owner's number, for a request from that person.
  route('GET', /^\/api\/privacy\/export$/, ['owner'], ({ query, user }) => {
    const phone = normalizePhone(query.get('phone'));
    if (!phone) throw bad('Enter a valid 10-digit mobile number');
    const shops = db.prepare('SELECT id, name, category, owner_name, phone, address, city, area, status, created_at FROM businesses WHERE phone IS NOT NULL')
      .all().filter((b) => normalizePhone(b.phone) === phone);
    const visits = db.prepare(`SELECT k.id, k.created_at, k.outcome, k.budget_band, k.package_key, k.contact_name, k.contact_phone, k.notes,
      k.summary, b.name AS shop FROM bookings k JOIN businesses b ON b.id = k.business_id
      WHERE k.contact_phone = ? ORDER BY k.id`).all(phone);
    const messages = db.prepare('SELECT id, created_at, purpose, channel, status, sent_at, body FROM outbox WHERE recipient = ? ORDER BY id').all(phone);
    const optout = db.prepare('SELECT reason, at FROM contact_optouts WHERE phone = ?').get(phone) || null;
    audit(user.id, 'data_copy_contact');
    return { exported_at: new Date().toISOString(), shops, visits, messages, do_not_contact: optout };
  });

  // Erase one field agent's location history. Pay and visit records are kept.
  route('POST', /^\/api\/privacy\/erase-locations\/(\d+)$/, ['owner'], ({ params, user }) => {
    const id = Number(params[0]);
    if (!userById(id)) throw new HttpError(404, 'Person not found');
    if (tracking.activeSession(id)) throw new HttpError(409, 'Ask them to go off duty first');
    db.exec('BEGIN');
    let deleted;
    try {
      deleted = eraseLocations(id);
      audit(user.id, 'erase_locations', `agent ${id}, ${deleted} points`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { deleted_points: deleted };
  });

  route('GET', /^\/api\/settings$/, ['owner', 'admin'], () => ({ settings: settings.get(), cost_per_km: costPerKm(settings.get()) }));
  route('PUT', /^\/api\/settings$/, ['owner'], ({ body }) => { const s2 = settings.update(body); return { settings: s2, cost_per_km: costPerKm(s2) }; });

  // The Android app checks this before saving a website address; hosts use it to see that the site is up.
  route('GET', /^\/api\/health$/, null, ({ res }) => {
    db.prepare('SELECT 1').get(); res.setHeader('X-App', 'website-sales'); return { ok: true };
  });

  // Public: what a field partner earns (shown on the Join page calculator).
  route('GET', /^\/api\/public\/rates$/, null, () => {
    const s = settings.get();
    return { cost_per_km: Math.round(costPerKm(s) * 100) / 100, time_rate_per_hour: s.time_rate_per_hour, visit_fee: s.visit_fee,
      lead_bonus: s.lead_bonus, commission_pct: s.commission_pct, packages: catalog.PACKAGES.map((p) => ({ name: p.name, setup: p.setup })) };
  });

  // ----- join requests: only people you approve become agents -----
  route('POST', /^\/api\/apply$/, null, ({ body, req }) => {
    const ip = clientIp(req); const now = Date.now();
    const hits = (applyHits.get(ip) || []).filter((t) => t > now - 3600000);
    if (hits.length >= 5) throw new HttpError(429, 'Too many applications from this network. Try later.');
    applyHits.set(ip, [...hits, now]);
    const phone = normalizePhone(body.phone); const name = str(body.name, 80);
    if (!name || !phone) throw bad('Name and a valid 10-digit mobile number are required');
    requireBusiness();
    if (body.adult !== true) throw bad('You must be 18 or older to apply');
    if (body.consent !== true) throw bad('Read the privacy notice and tick the box to agree before you apply');
    if (db.prepare('SELECT id FROM users WHERE phone = ?').get(phone)) throw new HttpError(409, 'This number already has an account. Log in instead.');
    if (db.prepare(`SELECT id FROM applications WHERE phone = ? AND status = 'pending'`).get(phone)) return { ok: true };
    db.prepare(`INSERT INTO applications (name, phone, city, area, vehicle, experience, pitch, consent_at, consent_version) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), ?)`)
      .run(name, phone, str(body.city, 60), str(body.area, 80), str(body.vehicle, 30), str(body.experience, 300), str(body.pitch, 600), LEGAL_VERSION);
    return { ok: true };
  });
  route('GET', /^\/api\/applications$/, ['owner', 'admin'], () => ({
    applications: db.prepare(`SELECT * FROM applications ORDER BY status = 'pending' DESC, id DESC LIMIT 200`).all(),
  }));
  route('POST', /^\/api\/applications\/(\d+)\/(approve|reject)$/, ['owner'], ({ params, body, user }) => {
    const a = db.prepare(`SELECT * FROM applications WHERE id = ? AND status = 'pending'`).get(Number(params[0]));
    if (!a) throw new HttpError(404, 'Application not found or already decided');
    if (params[1] === 'approve') {
      if (!validPin(body.pin)) throw bad('Set a starting PIN (4–8 digits) to give them');
      if (weakPin(body.pin)) throw bad('That PIN is too easy to guess (like 1234 or 1111). Pick another.');
      if (db.prepare('SELECT id FROM users WHERE phone = ?').get(a.phone)) throw new HttpError(409, 'That number already has an account');
      db.prepare(`INSERT INTO users (name, phone, role, agent_type, city, pin_hash) VALUES (?, ?, 'agent', ?, ?, ?)`)
        .run(a.name, a.phone, body.agent_type === 'staff' ? 'staff' : 'freelancer', a.city, hashPin(body.pin));
    }
    db.prepare(`UPDATE applications SET status = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?`)
      .run(params[1] === 'approve' ? 'approved' : 'rejected', user.id, a.id);
    return { ok: true };
  });

  route('GET', /^\/api\/stats$/, ['owner', 'admin'], () => {
    const one = (sql) => db.prepare(sql).get();
    const byPackage = db.prepare(`SELECT package_key, COUNT(*) AS n FROM bookings WHERE outcome='interested' GROUP BY package_key`).all();
    const pipeline = db.prepare(`SELECT package_key, COUNT(*) AS n FROM bookings WHERE outcome='interested' AND status IN ('new','contacted') GROUP BY package_key`).all()
      .reduce((sum, r) => { const p = catalog.getPackage(r.package_key); return sum + (p ? (p.setup + p.monthly * 12) * r.n : 0); }, 0);
    return {
      visits_today: one(`SELECT COUNT(*) AS n FROM bookings WHERE date(created_at, '+330 minutes') = date('now', '+330 minutes')`).n,
      leads_total: one(`SELECT COUNT(*) AS n FROM bookings WHERE outcome='interested'`).n,
      won: one(`SELECT COUNT(*) AS n FROM bookings WHERE status='won'`).n,
      to_visit: one(`SELECT COUNT(*) AS n FROM businesses WHERE status='new' AND has_website = 0`).n,
      pending_messages: one(`SELECT COUNT(*) AS n FROM outbox WHERE status='pending_approval'`).n,
      agents_on_duty: one(`SELECT COUNT(*) AS n FROM duty_sessions WHERE ended_at IS NULL`).n,
      unpaid_agent_pay: one(`SELECT COALESCE(SUM(k.pay_total + k.pay_commission), 0) AS n FROM bookings k JOIN users u ON u.id = k.agent_id WHERE u.role = 'agent' AND k.paid_at IS NULL`).n,
      pending_applications: one(`SELECT COUNT(*) AS n FROM applications WHERE status = 'pending'`).n,
      open_pipeline_inr_year1: pipeline,
      by_package: byPackage,
      messaging_mode: (adapter || pickAdapter(env)).name,
      owner_whatsapp_set: Boolean(ownerWhatsApp),
      business_ready: Boolean(business.get()),
    };
  });

  route('GET', /^\/api\/outbox$/, ['owner'], ({ query }) => ({ messages: outbox.list(str(query.get('status'))) }));
  route('PATCH', /^\/api\/outbox\/(\d+)$/, ['owner'], ({ body, params }) => {
    const text = str(body.body, 4000); if (!text) throw bad('Message cannot be empty');
    if (!outbox.edit(Number(params[0]), text)) throw new HttpError(409, 'Only messages waiting for approval can be edited');
    return { ok: true };
  });
  route('POST', /^\/api\/outbox\/(\d+)\/approve$/, ['owner'], async ({ params, user }) => ({ message: await outbox.approve(Number(params[0]), user) }));
  route('POST', /^\/api\/outbox\/(\d+)\/reject$/, ['owner'], ({ params, user }) => {
    if (!outbox.reject(Number(params[0]), user)) throw new HttpError(409, 'Message was already decided');
    return { ok: true };
  });

  // ---------- plumbing ----------
  function setCookie(req, res, value, maxAge) {
    const secure = env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader('Set-Cookie', `sid=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  function currentUser(req) {
    const m = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '');
    const s = m && sessions.read(m[1]);
    const u = s && userById(s.uid);
    if (!u || !u.active) return null;
    const ver = db.prepare('SELECT session_ver FROM users WHERE id = ?').get(u.id).session_ver;
    return (s.v || 0) === ver ? u : null;
  }
  function send(res, status, data) {
    const json = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
    res.end(json);
  }
  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'Request too large')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        req.rawBody = Buffer.concat(chunks); // webhooks sign the exact bytes
        try { const v = JSON.parse(req.rawBody.toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
        catch { reject(bad('Invalid JSON')); }
      });
      req.on('error', reject);
    });
  }
  function serveStatic(req, res, pathname) {
    let rel = pathname === '/' ? 'index.html' : pathname.slice(1);
    let file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC_DIR, 'index.html');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
    fs.createReadStream(file).pipe(res);
  }

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      return serveStatic(req, res, url.pathname);
    }
    try {
      const r = routes.find((x) => x.method === req.method && x.pattern.test(url.pathname));
      if (!r) throw new HttpError(404, 'Not found');
      let body = {};
      if (req.method !== 'GET') {
        // CSRF guard: browsers cannot send cross-site JSON without a CORS preflight, which we never allow.
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Send JSON');
        body = await readBody(req);
      }
      const user = currentUser(req);
      if (r.roles) {
        if (!user) throw new HttpError(401, 'Please log in');
        if (!r.roles.includes(user.role)) throw new HttpError(403, 'You do not have access to this');
      }
      const params = url.pathname.match(r.pattern).slice(1);
      const data = await r.handler({ req, res, body, user, params, query: url.searchParams });
      if (data !== STREAMING) send(res, 200, data);
    } catch (err) {
      const status = err.status || 500;
      if (status === 500) console.error(err);
      send(res, status, { error: status === 500 ? 'Something went wrong' : err.message });
    }
  };
}

// First run: create the owner account from env, or print a one-time PIN to the server log.
function ensureOwner(db, env = process.env, log = console.log) {
  if (db.prepare(`SELECT id FROM users WHERE role = 'owner'`).get()) return null;
  const phone = normalizePhone(env.OWNER_PHONE);
  if (!phone) throw new Error('First run: set OWNER_PHONE (your 10-digit mobile) so the owner account can be created');
  let pin = env.OWNER_PIN; let generated = false;
  if (!validPin(pin) || weakPin(pin)) { pin = String(require('node:crypto').randomInt(100000, 1000000)); generated = true; }
  db.prepare(`INSERT INTO users (name, phone, role, pin_hash) VALUES (?, ?, 'owner', ?)`).run(env.OWNER_NAME || 'Owner', phone, hashPin(pin));
  if (generated) log(`[setup] Owner account created for ${phone}. One-time PIN: ${pin} — log in and keep it safe.`);
  else log(`[setup] Owner account created for ${phone} using OWNER_PIN.`);
  return { phone, generated };
}

module.exports = { createApp, ensureOwner, HttpError };
