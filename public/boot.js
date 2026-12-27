'use strict';
/* global state, api, render, tracker */
(async () => {
  try { state.user = (await api('/api/me')).user; } catch { state.user = null; }
  if (state.user && state.user.role === 'agent') await tracker.resume();
  render();
})();
