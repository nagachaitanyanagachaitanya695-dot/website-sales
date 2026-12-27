'use strict';
// Live tracking: agents go "on duty", their phone sends GPS points, the owner's map updates live (Server-Sent Events).
// Location is only recorded while an agent is on duty.

const { trailKm } = require('./pay');

const { MAX_DUTY_HOURS } = require('./legal');

function makeTracking(db) {
  const listeners = new Set();
  const broadcast = (event, data) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of listeners) res.write(msg);
  };

  // Nobody is tracked past a full day's work because they forgot to go off duty.
  const endLongDuty = () => {
    const over = `ended_at IS NULL AND started_at <= datetime('now', '-${MAX_DUTY_HOURS} hours')`;
    if (!db.prepare(`SELECT 1 FROM duty_sessions WHERE ${over}`).get()) return;
    db.prepare(`UPDATE duty_sessions SET ended_at = datetime(started_at, '+${MAX_DUTY_HOURS} hours') WHERE ${over}`).run();
  };
  const activeSession = (agentId) => {
    endLongDuty();
    return db.prepare('SELECT * FROM duty_sessions WHERE agent_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1').get(agentId);
  };
  const points = (sessionId, sinceMs = 0) =>
    db.prepare('SELECT lat, lng, accuracy, speed, at FROM locations WHERE session_id = ? AND at >= ? ORDER BY at').all(sessionId, sinceMs);
  const lastPoint = (sessionId) =>
    db.prepare('SELECT lat, lng, accuracy, speed, at FROM locations WHERE session_id = ? ORDER BY at DESC LIMIT 1').get(sessionId);

  function startDuty(agent, pos) {
    const existing = activeSession(agent.id);
    if (existing) return existing;
    const r = db.prepare('INSERT INTO duty_sessions (agent_id, start_lat, start_lng) VALUES (?, ?, ?)').run(agent.id, pos?.lat ?? null, pos?.lng ?? null);
    const s = db.prepare('SELECT * FROM duty_sessions WHERE id = ?').get(r.lastInsertRowid);
    if (pos?.lat != null) addPoints(agent, [{ ...pos, at: Date.now() }]);
    broadcast('duty', { agent_id: agent.id, name: agent.name, on: true });
    return s;
  }
  function stopDuty(agent) {
    const s = activeSession(agent.id);
    if (!s) return null;
    db.prepare(`UPDATE duty_sessions SET ended_at = datetime('now') WHERE id = ?`).run(s.id);
    broadcast('duty', { agent_id: agent.id, name: agent.name, on: false });
    return s;
  }
  function addPoints(agent, pts) {
    const s = activeSession(agent.id);
    if (!s) throw Object.assign(new Error('Go on duty first'), { status: 409 });
    const now = Date.now();
    const ins = db.prepare('INSERT INTO locations (agent_id, session_id, lat, lng, accuracy, speed, at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    let last = null;
    for (const p of (pts || []).slice(0, 100)) {
      const lat = Number(p.lat); const lng = Number(p.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      // Phones can batch points taken while offline; accept up to 6 h old, never from the future.
      let at = Number(p.at) || now; if (at > now) at = now; if (at < now - 6 * 3600000) continue;
      const acc = Number.isFinite(Number(p.accuracy)) ? Number(p.accuracy) : null;
      const spd = Number.isFinite(Number(p.speed)) ? Number(p.speed) : null;
      ins.run(agent.id, s.id, lat, lng, acc, spd, Math.round(at));
      last = { lat, lng, accuracy: acc, at };
    }
    if (last) broadcast('location', { agent_id: agent.id, name: agent.name, ...last });
    return { stored: Boolean(last), session_id: s.id };
  }

  // Where the current paid stretch started: the agent's last visit in this duty session, else duty start.
  function anchorFor(agentId, session) {
    const lastVisit = db.prepare(`SELECT agent_lat AS lat, agent_lng AS lng, created_at FROM bookings
      WHERE agent_id = ? AND session_id = ? ORDER BY id DESC LIMIT 1`).get(agentId, session.id);
    const toMs = (s) => Date.parse(s.replace(' ', 'T') + 'Z');
    if (lastVisit) return { lat: lastVisit.lat, lng: lastVisit.lng, at: toMs(lastVisit.created_at) };
    return { lat: session.start_lat, lng: session.start_lng, at: toMs(session.started_at) };
  }

  function liveSnapshot() {
    endLongDuty();
    const sessions = db.prepare(`SELECT d.*, u.name, u.agent_type, u.phone FROM duty_sessions d JOIN users u ON u.id = d.agent_id
      WHERE d.ended_at IS NULL`).all();
    const startOfDay = new Date(); startOfDay.setHours(0, 0, 0, 0);
    return sessions.map((s) => {
      const trail = points(s.id, Math.max(startOfDay.getTime(), Date.now() - 12 * 3600000));
      const today = db.prepare(`SELECT COUNT(*) AS visits, COALESCE(SUM(pay_total),0) AS earned FROM bookings
        WHERE agent_id = ? AND session_id = ?`).get(s.agent_id, s.id);
      return { agent_id: s.agent_id, name: s.name, agent_type: s.agent_type, phone: s.phone, session_id: s.id, started_at: s.started_at,
        last: lastPoint(s.id) || null, trail: trail.map((p) => [p.lat, p.lng]), km: Math.round(trailKm(trail) * 10) / 10, ...today };
    });
  }

  function subscribe(res) {
    listeners.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    res.on('close', () => { clearInterval(ping); listeners.delete(res); });
  }

  return { activeSession, startDuty, stopDuty, addPoints, points, anchorFor, liveSnapshot, subscribe, broadcast, endLongDuty };
}

module.exports = { makeTracking };
