'use strict';
const crypto = require('node:crypto');

const SESSION_DAYS = 14;

function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pin), salt, 32);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

function verifyPin(pin, stored) {
  const [algo, saltHex, keyHex] = String(stored).split('$');
  if (algo !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = crypto.scryptSync(String(pin), Buffer.from(saltHex, 'hex'), 32);
  const expected = Buffer.from(keyHex, 'hex');
  return expected.length === key.length && crypto.timingSafeEqual(key, expected);
}

function validPin(pin) { return /^\d{4,8}$/.test(String(pin || '')); }

// Indian mobile: keep digits, drop leading 0 / +91 / 91, expect 10 digits starting 6-9.
function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

function makeSessions(secret) {
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  const sign = (payload) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return {
    issue(userId) {
      const exp = Date.now() + SESSION_DAYS * 86400000;
      const payload = Buffer.from(JSON.stringify({ uid: userId, exp })).toString('base64url');
      return `${payload}.${sign(payload)}`;
    },
    read(token) {
      if (!token || !token.includes('.')) return null;
      const [payload, sig] = token.split('.');
      const good = sign(payload);
      if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
      try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
        return data.exp > Date.now() ? data : null;
      } catch { return null; }
    },
  };
}

module.exports = { hashPin, verifyPin, validPin, normalizePhone, makeSessions, SESSION_DAYS };
