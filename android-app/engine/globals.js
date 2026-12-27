// Node's timers have .unref(); browser timers are plain numbers.
export { Buffer } from 'buffer/';
export const process = { env: {} };
export const __dirname = '/';
const g = globalThis;
export const setInterval = (fn, ms) => { const id = g.setInterval(fn, ms); return { id, unref() { return this; } }; };
export const clearInterval = (x) => g.clearInterval(x && x.id !== undefined ? x.id : x);
