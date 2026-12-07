'use strict';

function toRad(d) { return (d * Math.PI) / 180; }

// Great-circle distance in metres.
function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

// Google Maps directions link. Works without any API key; opens the Maps app on phones.
function directionsUrl(biz) {
  const base = 'https://www.google.com/maps/dir/?api=1&travelmode=two-wheeler&destination=';
  if (biz.lat != null && biz.lng != null) return base + encodeURIComponent(`${biz.lat},${biz.lng}`);
  const q = [biz.name, biz.address, biz.area, biz.city, 'India'].filter(Boolean).join(', ');
  return base + encodeURIComponent(q);
}

// Pull "lat,lng" out of a pasted Google Maps link or plain "12.97, 77.59".
function parseLatLng(text) {
  if (!text) return null;
  const s = String(text);
  const patterns = [/@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&](?:q|query|destination|ll)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/, /^\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)\s*$/];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

module.exports = { distanceMeters, directionsUrl, parseLatLng };
