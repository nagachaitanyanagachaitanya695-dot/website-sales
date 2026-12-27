'use strict';
const { getBand, getPackage, formatINR, fitsBudget } = require('./catalog');

const OUTCOME_LABEL = { interested: 'Interested', not_interested: 'Not interested', call_back: 'Call back later' };

function budgetText(b) {
  if (b.budget_amount) return formatINR(b.budget_amount);
  const band = getBand(b.budget_band);
  return band ? band.label : 'Not asked';
}

// Plain-text booking summary for the owner. Kept short enough for one WhatsApp message.
function buildSummary({ booking, business, agent }) {
  const pkg = getPackage(booking.package_key);
  const fit = pkg ? fitsBudget(pkg, booking.budget_band, booking.budget_amount) : null;
  const lines = [
    `New field visit — ${OUTCOME_LABEL[booking.outcome] || booking.outcome}`,
    `Business: ${business.name}${business.category ? ` (${business.category})` : ''}`,
    `Location: ${business.area}, ${business.city}`,
    ...(business.lat != null ? [`Map: https://www.google.com/maps?q=${business.lat},${business.lng}`] : []),
    `1) Budget: ${budgetText(booking)}`,
    `2) Package: ${pkg ? `${pkg.name} — setup ${formatINR(pkg.setup)} + ${formatINR(pkg.monthly)}/month` : 'Not chosen'}`,
  ];
  if (fit === false) lines.push('   ⚠ Package costs more than the stated budget for month 1');
  if (booking.contact_name || booking.contact_phone) {
    lines.push(`Contact: ${[booking.contact_name, booking.contact_phone].filter(Boolean).join(', ')}`);
  }
  if (booking.follow_up_date) lines.push(`Follow up: ${booking.follow_up_date}`);
  if (booking.notes) lines.push(`Notes: ${booking.notes}`);
  lines.push(`Agent: ${agent.name} (${agent.agent_type || agent.role})`);
  if (booking.distance_m != null) lines.push(`Agent was ${booking.distance_m} m from the shop when submitting`);
  return lines.join('\n');
}

module.exports = { buildSummary, budgetText, OUTCOME_LABEL };
