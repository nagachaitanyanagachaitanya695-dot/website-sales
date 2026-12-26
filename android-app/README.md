# Sales Agent — Android app for field agents

The app opens your hosted website, so agents log in and work exactly as on the web.
It adds one thing a website cannot do: **GPS keeps running with the screen off** while
the agent is on duty, so every km of petrol is paid.

How it works:
- **Going on duty** starts a native foreground service that shows a notification: "On duty — sharing location".
- **GPS points** go to `/api/location` through native HTTP. Android slows WebView requests after about 5 minutes in the background; native HTTP doesn't.
- **Going off duty** stops the service and removes the notification. The app never tracks off duty.
- **Offline** points are saved on the phone and sent when the internet comes back.
- **Website updates** reach agents at once. A new app is needed only when this folder changes.

## Build

Needs Node 22+, Java 21 and the Android SDK (platform 36, build-tools 36).

```bash
cd android-app
npm install
npm run build:debug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

- The app asks for the website address (https) on first open and checks that this website answers there. One APK works for any address.
- To change it later: hold the app icon → **Change website**, or use the link on the "Can't reach" page.
- Optional: `APP_SERVER_URL=https://your-site.in npm run build:debug` fixes the address in the app, so agents never see that question.
- Plain `http://192.168.x.x:3000` works only through `APP_SERVER_URL`, for testing on your own Wi-Fi.
- Optional variables:
  - `APP_ID`: default `in.websitesales.agent`. **Can't be changed after publishing on Play.**
  - `APP_NAME`: default "Sales Agent".
  - `APP_DEBUG=1`: allows Chrome remote debugging.

## Install for testing (no Play Store)

1. Send `app-debug.apk` to the agent, for example by WhatsApp or Drive.
2. On the phone, open the file and allow "install unknown apps".
3. Open the app, type the website address, and log in.
4. Tap **Go on duty**. Allow **location** and **notifications**.

**Phone brands that stop background apps** (Xiaomi, Oppo, Vivo, Realme, Samsung): in
Settings → Apps → Sales Agent → Battery, choose **No restrictions / Allow background
activity**. Otherwise some phones pause GPS after a while.

## Publish on Google Play (one-time US$25 developer account)

1. Create a signing key. Keep it safe and never commit it; `.gitignore` already excludes `*.jks` and `keystore.properties`:
   ```bash
   keytool -genkey -v -keystore sales-agent.jks -keyalg RSA -keysize 2048 -validity 10000 -alias agent
   ```
2. Build with `npm run build:release`, then sign the bundle in Android Studio (Build → Generate Signed Bundle) or with a `signingConfig`.
3. Play Console → App content:
   - **Foreground service: location**. Explain that agents share their location only while on duty, to calculate petrol pay, and upload a short video showing the On duty switch and the notification.
   - **Privacy policy URL**. Say that location is collected only on duty, used for pay and the owner's live map, and deleted after 30 days.
   - **Data safety**. Declare precise location, collected and shared with the business owner, not sold.
4. Release to **Internal testing** first and add your agents' Gmail IDs. That's the fastest route and needs no full review.

## What is in this folder

| Path | Purpose |
|---|---|
| `capacitor.config.js` | App id/name; optional fixed website address (`APP_SERVER_URL`) |
| `www/` | Placeholder start page; the build adds `offline.html` (shown when the site can't be reached) |
| `android/` | Native project: permissions, notification icon and text, notification-permission prompt, first-open address screen (`SetupActivity`) |
| `scripts/check-config.js` | Refuses a wrong `APP_SERVER_URL`; adds the offline page |
| `scripts/offline.template.html` | The offline page, self-contained so it shows even when the site is down |

The app logic itself is the website's `public/map.js` (`nativeApp` + `tracker`): it uses the native GPS
service when it runs inside the app, and the browser's GPS otherwise.
