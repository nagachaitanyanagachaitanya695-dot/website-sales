# Sales Agent — Android app for field agents

Opens straight into the shops around the agent that have **no website**. There is nothing to connect or type except a name, mobile number and city.

Two ways to build it:

| Build | What it does |
|---|---|
| `npm run build:debug` | **Works by itself.** The same rules as the server (`../src`) run inside the app and everything is saved on that phone. Good for one person: they are both the owner and the field agent, and switch views under **Me**. Uninstalling the app deletes the data. |
| `APP_SERVER_URL=https://your-site.in npm run build:debug` | **For a team.** The app opens your hosted server, so the owner and all agents share the same shops, leads and live map. Agents never see the address. |

How it works:
- **Going on duty** starts a native foreground service that shows a notification: "On duty — sharing location".
- **GPS points** in a team build go to `/api/location` through native HTTP. Android slows WebView requests after about 5 minutes in the background; native HTTP doesn't.
- **Going off duty** stops the service and removes the notification. The app never tracks off duty.
- **Offline** points are saved on the phone and sent when the internet comes back.
- **Updates:** a team build shows website changes at once. A build that works by itself needs a new APK for every change.

## Build

Needs Node 22+, Java 21 and the Android SDK (platform 36, build-tools 36).

```bash
cd android-app
npm install
npm run build:debug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

- `GOOGLE_MAPS_API_KEY=...` in the build environment switches the by-itself build to Google Maps. A team build uses the key set on the server. Restrict the key in Google Cloud: it can be read out of any app or web page that shows a map.
- Plain `http://192.168.x.x:3000` works only through `APP_SERVER_URL`, for testing on your own Wi-Fi.
- Optional variables:
  - `APP_ID`: default `in.websitesales.agent`. **Can't be changed after publishing on Play.**
  - `APP_NAME`: default "Sales Agent".
  - `APP_DEBUG=1`: allows Chrome remote debugging.

## Install for testing (no Play Store)

1. Send `app-debug.apk` to the agent, for example by WhatsApp or Drive.
2. On the phone, open the file and allow "install unknown apps".
3. Open the app, enter a name, mobile number and city, and tap **Find shops near me**.
4. **Slide to start work**. Allow **location** and **notifications**.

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
   - **Privacy policy URL**. Use `https://YOUR-SITE/#/privacy` (it opens without logging in).
   - **Account deletion URL**. Use the same page. Field partners close their account at the bottom of it.
   - **Data safety**. Declare precise location, collected and shared with the business owner, not sold.
4. Release to **Internal testing** first and add your agents' Gmail IDs. That's the fastest route and needs no full review.

## What is in this folder

| Path | Purpose |
|---|---|
| `capacitor.config.js` | App id/name; optional team server (`APP_SERVER_URL`) |
| `engine/` | Runs `../src` inside the app: SQLite (sql.js), small stand-ins for Node modules, saving to the phone |
| `scripts/build-web.js` | Fills `www/` from `../public`, plus the engine or the offline page |
| `scripts/offline.template.html` | Shown by a team build when the server can't be reached |
| `android/` | Native project: permissions, icon, notification text |

The app logic itself is the website's `public/map.js` (`nativeApp` + `tracker`): it uses the native GPS
service when it runs inside the app, and the browser's GPS otherwise.
