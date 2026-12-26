'use strict';
// Package menu and budget questions. Country: India, currency: INR.
// PRICES BELOW ARE EXAMPLES — edit them to match your real rates.

const CURRENCY = 'INR';
const LOCALE = 'en-IN';

const BUDGET_BANDS = [
  { key: 'under_10k', label: 'Under ₹10,000', min: 0, max: 10000 },
  { key: '10k_25k', label: '₹10,000 – ₹25,000', min: 10000, max: 25000 },
  { key: '25k_50k', label: '₹25,000 – ₹50,000', min: 25000, max: 50000 },
  { key: '50k_1l', label: '₹50,000 – ₹1,00,000', min: 50000, max: 100000 },
  { key: 'above_1l', label: 'Above ₹1,00,000', min: 100000, max: null },
  { key: 'not_sure', label: 'Not sure yet', min: null, max: null },
];

const PACKAGES = [
  {
    key: 'website',
    name: 'Business Website',
    pitch: 'Get found on Google. Mobile-friendly site with your shop details, photos, map and WhatsApp button.',
    setup: 9999,
    monthly: 499,
    includes: ['5-page mobile website', 'Google Maps & WhatsApp button', 'Domain + hosting for 1 year', 'Google Business Profile setup'],
  },
  {
    key: 'whatsapp_bot',
    name: 'WhatsApp Bot',
    pitch: 'Answer customer questions, share price lists and take orders on WhatsApp 24×7.',
    setup: 4999,
    monthly: 999,
    includes: ['Auto-replies for FAQs & prices', 'Order / booking capture', 'Catalogue sharing', 'Hand-off to you for anything new'],
  },
  {
    key: 'call_answering',
    name: 'Call Answering',
    pitch: 'Never miss a customer call. Calls are answered, noted and sent to you as a summary.',
    setup: 2999,
    monthly: 1499,
    includes: ['Answers calls when you are busy', 'Takes name, need and callback time', 'Daily call summary', 'Hindi & English (Hindi coming soon)'],
  },
];

const formatter = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: CURRENCY, minimumFractionDigits: 0, maximumFractionDigits: 0 });
function formatINR(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return formatter.format(Number(n));
}

function getBand(key) { return BUDGET_BANDS.find((b) => b.key === key) || null; }
function getPackage(key) { return PACKAGES.find((p) => p.key === key) || null; }

// Effective budget ceiling: an exact amount wins, otherwise the band's max.
function budgetCeiling(bandKey, amount) {
  if (amount && Number(amount) > 0) return Number(amount);
  const band = getBand(bandKey);
  if (!band) return null;
  return band.max === null && band.min !== null ? Infinity : band.max;
}

// Does the first-month cost (setup + 1 month) fit the budget? null = unknown.
function fitsBudget(pkg, bandKey, amount) {
  const ceiling = budgetCeiling(bandKey, amount);
  if (ceiling === null) return null;
  return pkg.setup + pkg.monthly <= ceiling;
}

module.exports = { CURRENCY, LOCALE, BUDGET_BANDS, PACKAGES, formatINR, getBand, getPackage, budgetCeiling, fitsBudget };
