'use strict';
/* global state, api, render, tracker, phone, put, h, view, mountPoint */
(async () => {
  // Load the fonts first, so the first screen does not jump.
  if (document.fonts) {
    const fonts = ['600 20px "Baloo 2"', '700 20px "Baloo 2"', '400 17px Mukta', '600 17px Mukta'].map((f) => document.fonts.load(f, '₹0'));
    await Promise.race([Promise.all(fonts), new Promise((r) => { setTimeout(r, 2500); })]).catch(() => {});
  }
  if (phone) {
    try { await phone.ready; } catch (e) {
      put(h('section', { class: 'welcome' }, h('h1', { text: 'The app could not start' }), h('div', { class: 'stack' },
        h('p', { text: 'Update “Android System WebView” and Chrome in the Play Store, then open the app again. Your saved data is not deleted.' }), h('p', { class: 'hint', text: String((e && e.message) || e) }))));
      mountPoint.replaceChildren(view); document.body.className = 'signed-out'; return;
    }
  }
  try { state.user = (await api('/api/me')).user; } catch { state.user = null; }
  if (state.user && state.user.role === 'agent') await tracker.resume();
  render();
})();
