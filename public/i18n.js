'use strict';
// UI text. English now; add Hindi by filling STRINGS.hi (missing keys fall back to English).
const STRINGS = {
  en: {
    login_title: 'Log in', mobile: 'Mobile number', pin: 'PIN', login: 'Log in',
    tab_nearby: 'Nearby', tab_my_visits: 'My visits', tab_bookings: 'Bookings', tab_approvals: 'Approvals',
    tab_businesses: 'Businesses', tab_team: 'Team', tab_live: 'Live map', tab_earnings: 'Earnings',
    tab_payouts: 'Payouts', tab_settings: 'Settings',
    nearby_title: 'Shops to visit', use_location: 'Use my location', radius: 'Within',
    no_location: 'Location is off — showing shops in your city. Turn on location to sort by distance.',
    no_shops: 'No shops to visit here yet. Ask your admin to add businesses for your area.',
    directions: 'Directions', start_visit: 'Start visit', away: 'away',
    q1: 'Question 1 — Ask the owner: "What is your budget?"',
    q1_amount: 'Or exact amount (₹)',
    q2: 'Question 2 — Ask: "Which package do you want?"',
    fits: 'Fits budget', over: 'Above budget',
    contact: 'Owner contact (optional)', contact_name: 'Name', contact_phone: 'Mobile',
    notes: 'Notes', follow_up: 'Follow-up date',
    submit_lead: 'Submit booking', not_interested: 'Not interested', call_back: 'Call back later',
    submitted: 'Booking submitted. Summary sent to the owner’s dashboard.',
    approvals_title: 'Messages waiting for your approval',
    approvals_help: 'Nothing is sent to anyone until you press Approve.',
    approve: 'Approve & send', reject: 'Reject', edit: 'Edit', save: 'Save',
  },
  hi: {
    // Hindi coming later, e.g. login: 'लॉग इन',
  },
};
let LANG = localStorage.getItem('lang') || 'en';
function t(key) { return (STRINGS[LANG] && STRINGS[LANG][key]) || STRINGS.en[key] || key; }
