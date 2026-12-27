'use strict';
// The rules the app keeps about personal data. The wording people read is in public/legal.js.

// Version of the privacy notice. Bump it whenever the notice changes in meaning: every field partner is then
// asked to agree again, because an old agreement does not cover new wording.
const LEGAL_VERSION = '2026-12-27.2';

// How long things are kept. The notice shows these same numbers (sent by GET /api/public/notice).
const RETENTION = {
  location_days: 30,      // GPS points, and the positions stored with visits and duty sessions
  lead_months: 12,        // name, number and notes of a shop owner who did not buy
  records_years: 8,       // customers who bought, and pay records, for accounts and tax
  application_months: 6,  // people who applied to join
  audit_years: 3,         // log of agreements, stop requests and erasures
};
const MAX_DUTY_HOURS = 12; // duty ends by itself, so a forgotten switch never tracks someone at home

// Who is responsible for the data. The owner fills this in; people must be able to see it before they agree.
const BUSINESS_FIELDS = { company: 120, contact_name: 80, phone: 20, email: 120, address: 300 };

function makeBusiness(db, normalizePhone) {
  const get = () => {
    const row = db.prepare("SELECT value FROM settings WHERE key = 'legal_business'").get();
    return row ? JSON.parse(row.value) : null;
  };
  return {
    get,
    set(input) {
      const fail = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
      const b = {};
      for (const [k, max] of Object.entries(BUSINESS_FIELDS)) b[k] = String(input[k] ?? '').trim().slice(0, max) || null;
      if (!b.company || !b.contact_name) fail('Enter your business name and the person who answers privacy requests');
      if (!b.phone && !b.email) fail('Enter a mobile number or an email people can write to');
      if (b.phone && !(b.phone = normalizePhone(b.phone))) fail('Enter a valid 10-digit mobile number');
      if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) fail('That email address does not look right');
      db.prepare("INSERT INTO settings (key, value) VALUES ('legal_business', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(b));
      return b;
    },
  };
}

// Deletes personal data whose time is up. Pay amounts, shop names and outcomes stay for the accounts.
function pruneOldData(db) {
  const R = RETENTION;
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM locations WHERE at < ?').run(Date.now() - R.location_days * 86400000);
    const locAge = `-${R.location_days} days`;
    db.prepare(`UPDATE bookings SET agent_lat = NULL, agent_lng = NULL WHERE agent_lat IS NOT NULL AND created_at < datetime('now', ?)`).run(locAge);
    db.prepare(`UPDATE duty_sessions SET start_lat = NULL, start_lng = NULL WHERE start_lat IS NOT NULL AND started_at < datetime('now', ?)`).run(locAge);
    const old = `(k.created_at < datetime('now', '-${R.records_years} years') OR (k.status <> 'won' AND k.created_at < datetime('now', '-${R.lead_months} months')))`;
    db.exec(`UPDATE outbox SET recipient = 'erased', body = '[erased]', status = CASE WHEN status = 'pending_approval' THEN 'rejected' ELSE status END
      WHERE recipient <> 'erased' AND booking_id IN (SELECT k.id FROM bookings k WHERE ${old})`);
    db.exec(`UPDATE bookings AS k SET contact_name = NULL, contact_phone = NULL, notes = NULL, follow_up_date = NULL, owner_agreed_contact = 0,
      summary = 'Visit saved. Contact details were deleted because their time was up.'
      WHERE ${old} AND (contact_name IS NOT NULL OR contact_phone IS NOT NULL OR notes IS NOT NULL OR summary NOT LIKE 'Visit saved. Contact%')`);
    db.exec(`UPDATE businesses SET owner_name = NULL, phone = NULL WHERE (owner_name IS NOT NULL OR phone IS NOT NULL) AND source IS NOT 'map'
      AND created_at < datetime('now', '-${R.lead_months} months')
      AND id NOT IN (SELECT business_id FROM bookings WHERE status = 'won' OR created_at > datetime('now', '-${R.lead_months} months'))`);
    db.exec(`DELETE FROM applications WHERE COALESCE(decided_at, created_at) < datetime('now', '-${R.application_months} months')`);
    db.exec(`DELETE FROM audit_log WHERE at < datetime('now', '-${R.audit_years} years')`);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { LEGAL_VERSION, RETENTION, MAX_DUTY_HOURS, makeBusiness, pruneOldData };
