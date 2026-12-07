'use strict';
const { distanceMeters } = require('./geo');
const { costPerKm } = require('./settings');

const MAX_SPEED_KMH = 120;   // faster jumps between pings are GPS glitches, not travel
const MAX_ACCURACY_M = 100;  // ignore very fuzzy fixes

// Sum of real movement along a GPS trail (points sorted by time, `at` in ms).
function trailKm(points) {
  let m = 0; let prev = null;
  for (const p of points) {
    if (p.accuracy != null && p.accuracy > MAX_ACCURACY_M) continue;
    if (prev) {
      const d = distanceMeters(prev.lat, prev.lng, p.lat, p.lng);
      const hours = Math.max((p.at - prev.at) / 3600000, 1 / 3600);
      if (d / 1000 / hours > MAX_SPEED_KMH) continue; // teleport — skip this point
      if (d >= 10) m += d;                             // ignore jitter while standing still
    }
    prev = p;
  }
  return m / 1000;
}

/**
 * Pay for one visit. Everything is rounded to whole rupees.
 * travel: km since the previous visit (or since going on duty), from the GPS trail;
 *         falls back to straight line × road factor when the trail is missing.
 * time:   minutes since that same starting point, capped.
 * Not at the shop (or no GPS) → nothing is paid; the owner sees a "needs review" note.
 */
function computeVisitPay({ settings: s, agent, onDuty, trail, anchor, here, now, distanceFromShopM, outcome, contactPhone }) {
  const atShop = distanceFromShopM != null && distanceFromShopM <= s.verify_radius_m;
  const base = { at_shop: atShop ? 1 : 0, travel_km: 0, travel_minutes: 0, pay_travel: 0, pay_time: 0, pay_visit: 0, pay_bonus: 0 };
  if (!atShop) {
    const why = distanceFromShopM == null ? 'No GPS at submit' : `Submitted ${Math.round(distanceFromShopM)} m from the shop`;
    return { ...base, pay_total: 0, pay_note: `${why} — needs review` };
  }
  let km = 0; let minutes = 0;
  if (onDuty && anchor) {
    if (trail.length >= 2) {
      // GPS trail from the starting point through every ping up to where the agent submitted.
      const full = [...(anchor.lat != null ? [anchor] : []), ...trail, ...(here ? [{ ...here, at: now }] : [])];
      km = trailKm(full);
    } else if (anchor.lat != null && here) {
      // Phone sent no trail (GPS off / app closed): straight line × road factor.
      km = (distanceMeters(anchor.lat, anchor.lng, here.lat, here.lng) / 1000) * s.road_factor;
    }
    minutes = Math.max(0, Math.round((now - anchor.at) / 60000));
  }
  km = Math.min(km, s.max_km_per_visit);
  minutes = Math.min(minutes, s.max_minutes_per_visit);
  const paysTime = agent.agent_type === 'freelancer' || s.staff_paid_for_time;
  const pay = {
    ...base,
    travel_km: Math.round(km * 100) / 100,
    travel_minutes: minutes,
    pay_travel: Math.round(km * costPerKm(s)),
    pay_time: paysTime ? Math.round((minutes / 60) * s.time_rate_per_hour) : 0,
    pay_visit: agent.agent_type === 'freelancer' ? Math.round(s.visit_fee) : 0,
    pay_bonus: agent.agent_type === 'freelancer' && outcome === 'interested' && contactPhone ? Math.round(s.lead_bonus) : 0,
  };
  const notes = [];
  if (!onDuty) notes.push('Was not on duty — travel & time not counted');
  if (!paysTime) notes.push('Staff: petrol only');
  return { ...pay, pay_total: pay.pay_travel + pay.pay_time + pay.pay_visit + pay.pay_bonus, pay_note: notes.join('; ') || null };
}

function commissionFor(s, pkg) { return pkg ? Math.round((pkg.setup * s.commission_pct) / 100) : 0; }

module.exports = { trailKm, computeVisitPay, commissionFor, MAX_SPEED_KMH };
