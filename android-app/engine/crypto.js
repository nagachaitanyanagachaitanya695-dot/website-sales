// The few node:crypto calls that src/ uses.
import { scrypt } from '@noble/hashes/scrypt.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { Buffer } from 'buffer/';

const bytes = (x) => (typeof x === 'string' ? new TextEncoder().encode(x) : x);
export const randomBytes = (n) => Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
export const scryptSync = (pw, salt, len) => Buffer.from(scrypt(bytes(pw), bytes(salt), { N: 16384, r: 8, p: 1, dkLen: len }));
export const createHmac = (_algo, key) => {
  const h = hmac.create(sha256, bytes(key));
  return { update(d) { h.update(bytes(d)); return this; }, digest: (enc) => Buffer.from(h.digest()).toString(enc) };
};
export function timingSafeEqual(a, b) { let d = a.length ^ b.length; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i]; return d === 0; }
export function randomInt(lo, hi) { return lo + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (hi - lo)); }
export default { randomBytes, scryptSync, createHmac, timingSafeEqual, randomInt };
