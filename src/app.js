'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { hashPin, verifyPin, validPin, normalizePhone, makeSessions, SESSION_DAYS } = require('./auth');
const catalog = require('./catalog');
const { distanceMeters, directionsUrl, parseLatLng } = require('./geo');
const { buildSummary } = require('./summary');
const { makeOutbox, pickAdapter } = require('./messaging');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; connect-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
};
const MAX_BODY = 64 * 1024;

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

function createApp({ db, env = process.env, adapter } = {}) {
  const sessions = makeSessions(env.SESSION_SECRET);
  const outbox = makeOutbox(db, adapter || pickAdapter(env));
  const ownerWhatsApp = normalizePhone(env.OWNER_WHATSAPP);
  const loginFails = new Map();

  const userById = (id) => db.prepare('SELECT id, name, phone, role, agent_type, city, active FROM users WHERE id = ?').get(id);
  const isStaff = (u) => u.role === 'owner' || u.role === 'admin';

  // ---------- routes ----------
  const routes = [];
  const route = (method, pattern, roles, handler) => routes.push({ method, pattern, roles, handler });

  route('POST', /^\/api\/login$/, null, ({ body, res, req }) => {
    const phone = normalizePhone(body.phone);
    if (!phone || !validPin(body.pin)) throw bad('Enter a 10-digit mobile number and your 4–8 digit PIN');
    const f = loginFails.get(phone);
    if (f && f.until > Date.now()) throw new HttpError(429, 'Too many wrong PINs. Try again in 10 minutes.');
    const u = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone);
    if (!u || !u.active || !verifyPin(body.pin, u.pin_hash)) {
      const lockExpired = f && f.until && f.until <= Date.now();
      const fails = (lockExpired ? 0 : f?.fails || 0) + 1;
      loginFails.set(phone, { fails, until: fails >= 5 ? Date.now() + 600000 : 0 });
      throw new HttpError(401, 'Wrong mobile number or PIN');
    }
    loginFails.delete(phone);
    setCookie(req, res, sessions.issue(u.id), SESSION_DAYS * 86400);
    return { user: userById(u.id) };
  });

  route('POST', /^\/api\/logout$/, null, ({ res, req }) => { setCookie(req, res, '', 0); return { ok: true }; });
  route('GET', /^\/api\/me$/, ['owner', 'admin', 'agent'], ({ user }) => ({ user }));
  route('GET', /^\/api\/catalog$/, ['owner', 'admin', 'agent'], () => ({
    currency: catalog.CURRENCY, locale: catalog.LOCALE, budgetBands: catalog.BUDGET_BANDS, packages: catalog.PACKAGES,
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

  route('POST', /^\/api\/businesses$/, ['owner', 'admin'], ({ body, user }) => {
    const b = readBusinessInput(body);
    const r = db.prepare(`INSERT INTO businesses (name, category, owner_name, phone, address, city, area, lat, lng, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(b.name, b.category, b.owner_name, b.phone, b.address, b.city, b.area, b.lat, b.lng, user.id);
    return { business: db.prepare('SELECT * FROM businesses WHERE id = ?').get(r.lastInsertRowid) };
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
      (SELECT COUNT(*) FROM bookings k WHERE k.agent_id = u.id AND k.outcome = 'interested') AS leads
      FROM users u ORDER BY u.role, u.name`).all(),
  }));

  route('POST', /^\/api\/users$/, ['owner', 'admin'], ({ body, user }) => {
    const role = body.role || 'agent';
    if (!['admin', 'agent'].includes(role)) throw bad('Role must be admin or agent');
    if (role === 'admin' && user.role !== 'owner') throw new HttpError(403, 'Only the owner can add admins');
    const phone = normalizePhone(body.phone); const name = str(body.name, 80);
    if (!name || !phone) throw bad('Name and a valid 10-digit mobile number are required');
    if (!validPin(body.pin)) throw bad('PIN must be 4–8 digits');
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
    if (body.active !== undefined) db.prepare('UPDATE users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, target.id);
    if (body.pin !== undefined) {
      if (!validPin(body.pin)) throw bad('PIN must be 4–8 digits');
      db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hashPin(body.pin), target.id);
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
    const where = [`b.status IN ('new','visited')`]; const args = [];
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
    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(Number(body.business_id));
    if (!business || (user.role === 'agent' && business.assigned_to && business.assigned_to !== user.id)) throw new HttpError(404, 'Business not found');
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
    };
    if (k.budget_band && !catalog.getBand(k.budget_band)) throw bad('Unknown budget option');
    if (k.budget_amount !== null && (k.budget_amount < 0 || k.budget_amount > 1e8)) throw bad('Budget amount looks wrong');
    if (k.budget_amount !== null) k.budget_amount = Math.round(k.budget_amount);
    if (k.package_key && !catalog.getPackage(k.package_key)) throw bad('Unknown package');
    if (body.contact_phone && !k.contact_phone) throw bad('Contact phone must be a valid 10-digit Indian mobile number');
    if (k.follow_up_date && !/^\d{4}-\d{2}-\d{2}$/.test(k.follow_up_date)) throw bad('Follow-up date must be YYYY-MM-DD');
    if (outcome === 'interested') {
      if (!k.budget_band && k.budget_amount === null) throw bad('Question 1: ask the owner for their budget');
      if (!k.package_key) throw bad('Question 2: ask which package they want');
    }
    k.distance_m = k.agent_lat !== null && k.agent_lng !== null && business.lat != null
      ? distanceMeters(k.agent_lat, k.agent_lng, business.lat, business.lng) : null;
    const agent = userById(user.id);
    const summary = buildSummary({ booking: k, business, agent });

    db.exec('BEGIN');
    let bookingId;
    try {
      const r = db.prepare(`INSERT INTO bookings (business_id, agent_id, outcome, budget_band, budget_amount, package_key, contact_name,
        contact_phone, notes, follow_up_date, agent_lat, agent_lng, distance_m, summary)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(business.id, user.id, k.outcome, k.budget_band, k.budget_amount,
        k.package_key, k.contact_name, k.contact_phone, k.notes, k.follow_up_date, k.agent_lat, k.agent_lng, k.distance_m, summary);
      bookingId = Number(r.lastInsertRowid);
      const newStatus = outcome === 'interested' ? 'lead' : outcome === 'not_interested' ? 'not_interested' : 'visited';
      db.prepare('UPDATE businesses SET status = ? WHERE id = ?').run(newStatus, business.id);
      // Real messages are only QUEUED here. The owner must approve each one before it is sent.
      if (ownerWhatsApp) {
        outbox.queue({ bookingId, purpose: 'owner_summary', channel: 'whatsapp', recipient: ownerWhatsApp, body: summary, createdBy: user.id });
      }
      if (outcome === 'interested' && k.contact_phone) {
        const pkg = catalog.getPackage(k.package_key);
        const greet = k.contact_name ? `Namaste ${k.contact_name} ji` : 'Namaste';
        outbox.queue({ bookingId, purpose: 'shop_followup', channel: 'whatsapp', recipient: k.contact_phone, createdBy: user.id,
          body: `${greet}, thank you for your time today at ${business.name}. As discussed, here are the details of our ${pkg.name} package: setup ${catalog.formatINR(pkg.setup)} + ${catalog.formatINR(pkg.monthly)}/month. Our team will call you shortly to take it forward.` });
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) };
  });

  route('GET', /^\/api\/my-bookings$/, ['owner', 'admin', 'agent'], ({ user }) => ({
    bookings: db.prepare(`SELECT k.*, b.name AS business_name, b.area, b.city FROM bookings k JOIN businesses b ON b.id = k.business_id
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
    const r = db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(body.status, Number(params[0]));
    if (!r.changes) throw new HttpError(404, 'Booking not found');
    return { booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(params[0])) };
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
      to_visit: one(`SELECT COUNT(*) AS n FROM businesses WHERE status='new'`).n,
      pending_messages: one(`SELECT COUNT(*) AS n FROM outbox WHERE status='pending_approval'`).n,
      open_pipeline_inr_year1: pipeline,
      by_package: byPackage,
      messaging_mode: (adapter || pickAdapter(env)).name,
      owner_whatsapp_set: Boolean(ownerWhatsApp),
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
  }
  function currentUser(req) {
    const m = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.cookie || '');
    const s = m && sessions.read(m[1]);
    const u = s && userById(s.uid);
    return u && u.active ? u : null;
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
        try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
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
      send(res, 200, data);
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
  if (!validPin(pin)) { pin = String(require('node:crypto').randomInt(100000, 1000000)); generated = true; }
  db.prepare(`INSERT INTO users (name, phone, role, pin_hash) VALUES (?, ?, 'owner', ?)`).run(env.OWNER_NAME || 'Owner', phone, hashPin(pin));
  if (generated) log(`[setup] Owner account created for ${phone}. One-time PIN: ${pin} — log in and keep it safe.`);
  else log(`[setup] Owner account created for ${phone} using OWNER_PIN.`);
  return { phone, generated };
}

module.exports = { createApp, ensureOwner, HttpError };
