'use strict';
// UI text used in more than one place. English now; add Hindi by filling STRINGS.hi (missing keys fall back to English).
const STRINGS = {
  en: {
    tab_shops: 'Shops', tab_add: 'Add shop', tab_earnings: 'Earnings', tab_visits: 'Visits', tab_me: 'Me',
    tab_today: 'Today', tab_leads: 'Leads', tab_approve: 'Approve', tab_team: 'Team', tab_more: 'More',
    interested: 'Said yes', call_back: 'Call back', not_interested: 'Said no',
    new: 'New', contacted: 'Contacted', won: 'Won', lost: 'Lost', visited: 'Call back', lead: 'Said yes',
    pending_approval: 'Waiting', approved: 'Approved', sent: 'Sent', rejected: 'Not sent', failed: 'Failed',
  },
  hi: {
    // Hindi coming later, e.g. tab_shops: 'दुकानें',
  },
};
const LANG = localStorage.getItem('lang') || 'en';
function t(key) { return (STRINGS[LANG] && STRINGS[LANG][key]) || STRINGS.en[key] || key; }
