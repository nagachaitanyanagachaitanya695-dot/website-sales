// Without APP_SERVER_URL the whole app is inside the APK and works on the phone by itself.
// With it, e.g.  APP_SERVER_URL=https://sales.example.in npm run build:debug, every agent's app opens that shared server.
const url = process.env.APP_SERVER_URL || '';
const http = url.startsWith('http://');

/** @type {import('@capacitor/cli').CapacitorConfig} */
module.exports = {
  appId: process.env.APP_ID || 'in.websitesales.agent',
  appName: process.env.APP_NAME || 'Sales Agent',
  webDir: 'www', // filled by scripts/build-web.js
  server: url ? {
    url,
    cleartext: http, // plain http only for testing on your Wi-Fi; use https for real agents
    errorPath: 'offline.html',
  } : undefined,
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: process.env.APP_DEBUG === '1',
  },
  plugins: {
    CapacitorHttp: { enabled: false }, // only GPS uploads use native HTTP, called directly
  },
};
