'use strict';
// Owner-editable settings, mainly how field agents are paid. All money in ₹.
// Defaults are starting points — change them in the app under Settings.

const DEFAULTS = {
  petrol_price_per_litre: 103,   // ₹ per litre (check today's price in your city)
  mileage_km_per_litre: 45,      // typical 100–125cc bike
  upkeep_per_km: 0.5,            // tyres, servicing, wear
  road_factor: 1.3,              // straight-line → road distance, used only when GPS trail is missing
  time_rate_per_hour: 120,       // ₹ for the agent's time while travelling + at the shop
  max_minutes_per_visit: 60,     // time pay cap per visit
  max_km_per_visit: 15,          // travel pay cap per visit
  visit_fee: 20,                 // per verified visit (agent was at the shop)
  lead_bonus: 50,                // owner said "interested" and gave a mobile number
  commission_pct: 10,            // % of the setup fee when you mark the booking Won
  verify_radius_m: 300,          // agent must submit within this distance of the shop to be paid
  staff_paid_for_time: false,    // salaried staff: travel (petrol) only; freelancers: everything
  min_conversion_pct: 10,        // agents below this after 20+ visits are flagged for review
};

const LIMITS = {
  petrol_price_per_litre: [50, 300], mileage_km_per_litre: [5, 120], upkeep_per_km: [0, 20], road_factor: [1, 3],
  time_rate_per_hour: [0, 2000], max_minutes_per_visit: [5, 480], max_km_per_visit: [1, 200], visit_fee: [0, 5000],
  lead_bonus: [0, 10000], commission_pct: [0, 100], verify_radius_m: [50, 5000], min_conversion_pct: [0, 100],
};

function makeSettings(db) {
  const read = () => {
    const out = { ...DEFAULTS };
    for (const { key, value } of db.prepare('SELECT key, value FROM settings').all()) {
      if (key in DEFAULTS) out[key] = JSON.parse(value);
    }
    return out;
  };
  return {
    get: read,
    update(patch) {
      const errors = [];
      const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      for (const [k, v] of Object.entries(patch || {})) {
        if (!(k in DEFAULTS)) continue;
        if (typeof DEFAULTS[k] === 'boolean') { up.run(k, JSON.stringify(Boolean(v))); continue; }
        const n = Number(v);
        const [lo, hi] = LIMITS[k];
        if (!Number.isFinite(n) || n < lo || n > hi) { errors.push(`${k} must be between ${lo} and ${hi}`); continue; }
        up.run(k, JSON.stringify(n));
      }
      if (errors.length) throw Object.assign(new Error(errors.join('; ')), { status: 400 });
      return read();
    },
  };
}

function costPerKm(s) { return s.petrol_price_per_litre / s.mileage_km_per_litre + s.upkeep_per_km; }

module.exports = { DEFAULTS, makeSettings, costPerKm };
